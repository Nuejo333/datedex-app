/**
 * @module features/map/components/DatedexMap
 * Production Datédex Monochrome 3D-to-2D-to-3D Mapbox GL JS v3+ component implementing
 * `IMapProvider` (`MapProviderProps`) with globe space fog, street-level 3D extrusions,
 * auto-pitch lifecycle, pointer-anchored map pins (flag + initials, zero score),
 * proximity clustering with zoom-to-expand, Vault/Discreet masking, and strict cleanup.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, SlidersHorizontal, X } from 'lucide-react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { getCountryFlag, normalizeGeoText } from '../../../domain/countries/countries';
import {
  EMPTY_CITY_FILTER,
  filterByActiveCityFilter,
  getCityOptionsForDimension,
  type ActiveCityFilter,
  type CityFilterDimension,
} from '../../../domain/filters/pinCityFilters';
import {
  expandMarkersForNationalityScope,
  getMarkerPinId,
  resolveMarkersForCityDimension,
} from '../../../domain/map/nationalityScope';
import type {
  MapCoordinate,
  MapMarker,
  MapNationalityScope,
  MapProviderProps,
} from '../../../domain/map/types';
import type { DecryptedPin } from '../../../domain/models/pin';
import { maskPinForDiscreet, type DisplayPin } from '../../../domain/vault/masking';
import { useTranslation } from '../../../platform/i18n/LanguageContext';
import {
  AUTO_PITCH_ENTER_ZOOM,
  AUTO_PITCH_TARGET_DEGREES,
  BUILDINGS_3D_LAYER_ID,
  DEFAULT_GLOBE_ZOOM,
  MONOCHROME_BASE_STYLE,
  applyMonochromeStyle,
  evaluateAutoPitchTransition,
  isCoordinateVisibleOnGlobe,
  type AutoPitchState,
} from '../utils/monochromeStyle';
import { MapFloatingControls } from './MapFloatingControls';
import { MapPinPreviewCard } from './MapPinPreviewCard';

/**
 * Payload emitted when a user long-presses (2s) an existing pin and drags/moves it to a new coordinate.
 */
export interface PinRepositionPayload {
  /** Owning `DecryptedPin.id` of the repositioned pin. */
  pinId: string;
  /** Final WGS84 coordinate where the pin was placed. */
  coordinate: MapCoordinate;
  /** Active Map city filter dimension so the matching city field is updated. */
  dimension: CityFilterDimension;
}

/**
 * Extended props for `DatedexMap`, strictly satisfying `MapProviderProps` (`IMapProvider`)
 * while supporting full pin masking via `maskPinForDiscreet`, dual-nationality scope,
 * long-press pin repositioning, and quick-edit callbacks from the compact square contact preview card.
 */
export interface DatedexMapProps extends MapProviderProps {
  /** Optional full decrypted pins used by `maskPinForDiscreet` for vault aliases & preview cards. */
  pins?: DecryptedPin[];
  /** Optional shared city filter synchronized with `Pokédex`. */
  cityFilter?: ActiveCityFilter;
  /** Callback when the user changes or clears the map city filter. */
  onCityFilterChange?: (next: ActiveCityFilter) => void;
  /** Optional controlled nationality display scope (`'main'` vs `'main_and_second'`). */
  nationalityScope?: MapNationalityScope;
  /** Callback when the user switches nationality display scope. */
  onNationalityScopeChange?: (next: MapNationalityScope) => void;
  /** Optional callback triggered from the square contact preview card's `Edit / Details` button. */
  onEditPin?: (pinId: string) => void;
  /** Optional callback triggered when the user long-presses (2s) and drags/moves an existing pin. */
  onRepositionPin?: (payload: PinRepositionPayload) => void;
  /** Optional token override; defaults strictly to `import.meta.env.VITE_MAPBOX_ACCESS_TOKEN`. */
  accessToken?: string;
}

/**
 * Single pin renderable item returned by `clusterMapMarkers`.
 */
export interface SingleMapClusterItem {
  type: 'pin';
  id: string;
  marker: MapMarker;
  latitude: number;
  longitude: number;
  /** Original co-located center latitude when spiderfied into a radial ring at max zoom. */
  originLatitude?: number;
  /** Original co-located center longitude when spiderfied into a radial ring at max zoom. */
  originLongitude?: number;
  /** True when two or more co-located pins are fanned out in a circular ring. */
  isSpiderfied?: boolean;
  /** Screen-space pixel offset for spiderfied pins in the tokenless fallback canvas. */
  spiderfyOffsetPx?: { x: number; y: number };
}

/**
 * Grouped cluster renderable item returned by `clusterMapMarkers` when pins overlap or sit close together.
 */
export interface GroupedMapClusterItem {
  type: 'cluster';
  id: string;
  markers: MapMarker[];
  latitude: number;
  longitude: number;
}

/**
 * Union of individual pin and cluster items rendered on the map.
 */
export type MapRenderItem = SingleMapClusterItem | GroupedMapClusterItem;

interface MountedMarkerHandle {
  key: string;
  signature: string;
  latitude: number;
  longitude: number;
  marker: mapboxgl.Marker;
  element: HTMLElement;
  cleanup: () => void;
}

interface RepositioningPinState {
  markerId: string;
  pinId: string;
  originLatitude: number;
  originLongitude: number;
  latitude: number;
  longitude: number;
  isPointerDragging: boolean;
  hasMoved: boolean;
}

interface ActiveHoldSession {
  timerId: ReturnType<typeof setTimeout>;
  startX: number;
  startY: number;
  cleanup: () => void;
}

/** Minimum continuous press-and-hold duration (<= 2 seconds) to trigger map/pin long-press actions. */
export const MAP_LONG_PRESS_DURATION_MS = 2000;
/** Maximum pointer movement (CSS pixels) allowed during a long-press before cancelling. */
export const MAP_LONG_PRESS_MOVE_TOLERANCE_PX = 8;

const DEFAULT_GLOBE_CENTER: [number, number] = [0, 20];
const CLUSTER_DISABLE_ZOOM = 15;
const CLUSTER_EXPANSION_MAX_ZOOM = 16;
const SPIDERFY_CO_LOCATED_THRESHOLD_DEG = 0.0008;
const SPIDERFY_LINES_SOURCE_ID = 'datedex-spiderfy-lines';
const SPIDERFY_LINES_LAYER_ID = 'datedex-spiderfy-lines-layer';

function extractClientPoint(
  event: Event,
): { clientX: number; clientY: number } | null {
  if ('touches' in event) {
    const touchEvent = event as TouchEvent;
    const touch = touchEvent.touches[0] ?? touchEvent.changedTouches[0];
    if (touch) {
      return { clientX: touch.clientX, clientY: touch.clientY };
    }
    return null;
  }
  if ('clientX' in event && 'clientY' in event) {
    const mouseEvent = event as MouseEvent;
    return { clientX: mouseEvent.clientX, clientY: mouseEvent.clientY };
  }
  return null;
}

function isPrimaryPointerAction(event: Event): boolean {
  if ('touches' in event) {
    return (event as TouchEvent).touches.length <= 1;
  }
  if ('button' in event) {
    return (event as MouseEvent).button === 0;
  }
  return true;
}

function clampCoordinate(latitude: number, longitude: number): MapCoordinate {
  const clampedLat = Math.max(-85, Math.min(85, latitude));
  let normalizedLng = ((longitude + 180) % 360 + 360) % 360 - 180;
  if (normalizedLng === -180 && longitude > 0) {
    normalizedLng = 180;
  }
  return {
    latitude: Number(clampedLat.toFixed(5)),
    longitude: Number(normalizedLng.toFixed(5)),
  };
}

function shouldUpdateClusterZoom(prevZoom: number, nextZoom: number): boolean {
  if ((prevZoom < 4) !== (nextZoom < 4)) return true;
  if ((prevZoom < CLUSTER_DISABLE_ZOOM) !== (nextZoom < CLUSTER_DISABLE_ZOOM)) return true;
  return Math.floor(prevZoom * 2) !== Math.floor(nextZoom * 2);
}

function applyElementGlobeVisibility(
  element: HTMLElement,
  markerLat: number,
  markerLng: number,
  centerLat: number,
  centerLng: number,
  projectionName: string | undefined,
): void {
  const visible = isCoordinateVisibleOnGlobe(
    markerLat,
    markerLng,
    centerLat,
    centerLng,
    projectionName,
  );
  element.dataset.globeOccluded = visible ? 'false' : 'true';
  element.style.visibility = visible ? 'visible' : 'hidden';
  element.style.opacity = visible ? '1' : '0';
  element.style.pointerEvents = visible ? '' : 'none';
}

/**
 * Extracts 1- or 2-letter uppercase initials from a person's name:
 * first letter of the first word and first letter of the last/second word (if present).
 * @param {string} name - Full or masked display name (e.g. `"Julia Vance"` or `"Julia"`).
 * @returns {string} Uppercase initials (e.g. `"JV"` or `"J"`), or empty string if blank.
 */
export function extractPinInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0);
  const first = parts[0];
  if (!first) return '';
  const firstChar = Array.from(first)[0] ?? '';
  if (parts.length === 1) {
    return firstChar.toUpperCase();
  }
  const last = parts[parts.length - 1] ?? '';
  const lastChar = Array.from(last)[0] ?? '';
  return `${firstChar}${lastChar}`.toUpperCase();
}

/**
 * Resolves a map marker through `maskPinForDiscreet` (`src/domain/vault/masking.ts`) so
 * Vault / Discreet mode redacts sensitive fields consistently across features.
 * @param {MapMarker} marker - Lightweight `IMapProvider` marker.
 * @param {ReadonlyMap<string, DecryptedPin>} pinLookup - Optional lookup of full decrypted pins.
 * @param {boolean} discreetMode - Whether global Vault / Discreet mode is active.
 * @returns {DisplayPin} Masked or unmasked display projection.
 */
export function resolveMaskedMapPin(
  marker: MapMarker,
  pinLookup: ReadonlyMap<string, DecryptedPin>,
  discreetMode: boolean,
): DisplayPin {
  const ownerId = getMarkerPinId(marker);
  const existing = pinLookup.get(ownerId);
  const pinRecord: DecryptedPin = existing ?? {
    id: ownerId,
    name: marker.label,
    age: null,
    nationalityCode: marker.nationalityCode,
    nationalities: marker.nationalities,
    city: marker.city,
    birthCity: marker.birthCity,
    livingCity: marker.livingCity,
    metCity: marker.metCity,
    latitude: marker.latitude,
    longitude: marker.longitude,
    rating: marker.rating,
    relationshipStatus: 'first_date',
    intimacyLevel: 'none',
    metChannel: 'Other',
    dateMet: '2026-01-01',
    notes: '',
    vaultLocked: marker.isVaultLocked,
    vaultAlias: '',
    photoDataUrl: null,
    photoStoragePath: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    syncPending: false,
  };

  return maskPinForDiscreet(pinRecord, discreetMode);
}

/**
 * Computes the angular clustering radius in degrees for a given zoom level (~56px screen proximity
 * on a 512px Web Mercator tile), preventing overlapping markers at globe, regional, and city zooms.
 * @param {number} zoom - Current map zoom level.
 * @returns {number} Angular grouping threshold in degrees.
 */
export function getClusterThresholdDegrees(zoom: number): number {
  const clampedZoom = Math.max(0, zoom);
  return 39.375 / Math.pow(2, clampedZoom);
}

/**
 * Disaggregates co-located pins (sharing the same city/coordinates) into a clean,
 * evenly spaced circular ring around their shared center once the map reaches high/max zoom,
 * ensuring every overlapping pin is individually visible and tappable.
 * @param {MapMarker[]} markers - Active markers to position.
 * @param {number} zoom - Current map zoom level (`>= CLUSTER_DISABLE_ZOOM`).
 * @returns {SingleMapClusterItem[]} Standalone and circularly spiderfied pin items.
 */
export function spiderfyCoLocatedPins(
  markers: MapMarker[],
  zoom: number,
): SingleMapClusterItem[] {
  const groups: Array<{ markers: MapMarker[]; sumLat: number; sumLng: number }> = [];

  for (const marker of markers) {
    let matched: { markers: MapMarker[]; sumLat: number; sumLng: number } | null = null;
    for (const group of groups) {
      const centerLat = group.sumLat / group.markers.length;
      const centerLng = group.sumLng / group.markers.length;
      if (
        Math.hypot(marker.latitude - centerLat, marker.longitude - centerLng) <=
        SPIDERFY_CO_LOCATED_THRESHOLD_DEG
      ) {
        matched = group;
        break;
      }
    }
    if (matched) {
      matched.markers.push(marker);
      matched.sumLat += marker.latitude;
      matched.sumLng += marker.longitude;
    } else {
      groups.push({
        markers: [marker],
        sumLat: marker.latitude,
        sumLng: marker.longitude,
      });
    }
  }

  const clampedZoom = Math.max(CLUSTER_DISABLE_ZOOM, Math.min(20, zoom));
  const degPerPixel = 360 / (512 * Math.pow(2, clampedZoom));
  const results: SingleMapClusterItem[] = [];

  for (const group of groups) {
    const first = group.markers[0];
    if (group.markers.length === 1 && first) {
      results.push({
        type: 'pin',
        id: first.id,
        marker: first,
        latitude: first.latitude,
        longitude: first.longitude,
        isSpiderfied: false,
      });
      continue;
    }

    const centerLat = group.sumLat / group.markers.length;
    const centerLng = group.sumLng / group.markers.length;
    const screenRadiusPx = Math.min(72, 38 + group.markers.length * 5);
    const latRadiusDeg = degPerPixel * screenRadiusPx;
    const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));

    group.markers.forEach((marker, idx) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * idx) / group.markers.length;
      const offsetLat = Math.sin(angle) * latRadiusDeg;
      const offsetLng = (Math.cos(angle) * latRadiusDeg) / cosLat;
      results.push({
        type: 'pin',
        id: marker.id,
        marker,
        latitude: Number((centerLat + offsetLat).toFixed(6)),
        longitude: Number((centerLng + offsetLng).toFixed(6)),
        originLatitude: centerLat,
        originLongitude: centerLng,
        isSpiderfied: true,
        spiderfyOffsetPx: {
          x: Math.round(Math.cos(angle) * screenRadiusPx),
          y: Math.round(Math.sin(angle) * screenRadiusPx),
        },
      });
    });
  }

  return results;
}

/**
 * Clusters spatially close or overlapping pins at lower-to-mid zoom levels (`zoom < 15`)
 * and disaggregates co-located pins into a neat circular ring once at high/max zoom (`zoom >= 15`).
 * @param {MapMarker[]} markers - Active markers to plot.
 * @param {number} zoom - Current map zoom level.
 * @returns {MapRenderItem[]} Renderable clusters and standalone/spiderfied pins.
 */
export function clusterMapMarkers(markers: MapMarker[], zoom: number): MapRenderItem[] {
  if (markers.length <= 1) {
    return markers.map((marker) => ({
      type: 'pin',
      id: marker.id,
      marker,
      latitude: marker.latitude,
      longitude: marker.longitude,
      isSpiderfied: false,
    }));
  }

  if (zoom >= CLUSTER_DISABLE_ZOOM) {
    return spiderfyCoLocatedPins(markers, zoom);
  }

  const thresholdDeg = getClusterThresholdDegrees(zoom);
  const buckets: Array<{ markers: MapMarker[]; sumLat: number; sumLng: number }> = [];

  for (const marker of markers) {
    let matchedBucket: { markers: MapMarker[]; sumLat: number; sumLng: number } | null = null;
    for (const bucket of buckets) {
      const centerLat = bucket.sumLat / bucket.markers.length;
      const centerLng = bucket.sumLng / bucket.markers.length;
      const dLat = marker.latitude - centerLat;
      const dLng = marker.longitude - centerLng;
      if (Math.hypot(dLat, dLng) <= thresholdDeg) {
        matchedBucket = bucket;
        break;
      }
    }

    if (matchedBucket) {
      matchedBucket.markers.push(marker);
      matchedBucket.sumLat += marker.latitude;
      matchedBucket.sumLng += marker.longitude;
    } else {
      buckets.push({
        markers: [marker],
        sumLat: marker.latitude,
        sumLng: marker.longitude,
      });
    }
  }

  return buckets.map((bucket) => {
    const first = bucket.markers[0];
    if (bucket.markers.length === 1 && first) {
      return {
        type: 'pin',
        id: first.id,
        marker: first,
        latitude: first.latitude,
        longitude: first.longitude,
      };
    }

    const avgLat = bucket.sumLat / bucket.markers.length;
    const avgLng = bucket.sumLng / bucket.markers.length;
    const sortedMemberIds = [...bucket.markers].map((m) => m.id).sort();
    return {
      type: 'cluster',
      id: `cluster-${sortedMemberIds.join('|')}`,
      markers: bucket.markers,
      latitude: avgLat,
      longitude: avgLng,
    };
  });
}

/**
 * Calculates the target zoom level needed to expand a cluster into its constituent pins
 * (or progressive sub-clusters) when the user clicks the cluster marker.
 * @param {GroupedMapClusterItem} cluster - Clicked cluster group.
 * @param {number} currentZoom - Current map zoom level.
 * @returns {number} Target expansion zoom level (`<= 16`).
 */
export function computeClusterExpansionZoom(
  cluster: GroupedMapClusterItem,
  currentZoom: number,
): number {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const marker of cluster.markers) {
    if (marker.latitude < minLat) minLat = marker.latitude;
    if (marker.latitude > maxLat) maxLat = marker.latitude;
    if (marker.longitude < minLng) minLng = marker.longitude;
    if (marker.longitude > maxLng) maxLng = marker.longitude;
  }

  const spanDeg = Math.hypot(maxLat - minLat, maxLng - minLng);
  // Co-located pins expand directly past CLUSTER_DISABLE_ZOOM so individual markers appear
  if (spanDeg < 0.0005) {
    return CLUSTER_EXPANSION_MAX_ZOOM;
  }

  const minStepZoom = currentZoom < 4 ? Math.max(currentZoom + 3.5, 6) : currentZoom + 2.5;
  let targetZoom = Math.min(CLUSTER_EXPANSION_MAX_ZOOM, minStepZoom);

  // Advance zoom until clustering threshold drops below cluster spread so pins break apart cleanly
  while (
    targetZoom < CLUSTER_EXPANSION_MAX_ZOOM &&
    getClusterThresholdDegrees(targetZoom) > spanDeg * 0.45
  ) {
    targetZoom = Math.min(CLUSTER_EXPANSION_MAX_ZOOM, targetZoom + 1);
  }

  return Number(targetZoom.toFixed(1));
}

function buildPinMarkerElement(
  marker: MapMarker,
  display: DisplayPin,
  discreetMode: boolean,
  isSelected: boolean,
  latitude: number,
  longitude: number,
  isSpiderfied: boolean = false,
  secondaryAriaFormatter?: (label: string) => string,
  isRepositioning: boolean = false,
): HTMLButtonElement {
  const initials = discreetMode ? '' : extractPinInitials(display.displayName);
  const isSecondary = marker.nationalityRole === 'secondary';
  const resolvedDisplayCity = display.isMasked
    ? display.displayCity
    : marker.city || display.displayCity;
  const baseAriaLabel = discreetMode
    ? `${marker.city}`
    : `${initials} — ${resolvedDisplayCity}`;

  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.testid = `map-pin-${marker.id}`;
  button.dataset.pinId = getMarkerPinId(marker);
  button.dataset.nationalityRole = isSecondary ? 'secondary' : 'primary';
  button.dataset.pinShape = 'teardrop';
  button.dataset.masked = String(display.isMasked);
  button.dataset.spiderfied = String(isSpiderfied);
  button.dataset.repositioning = String(isRepositioning);
  button.dataset.lat = String(latitude);
  button.dataset.lng = String(longitude);
  button.dataset.resolvedCity = marker.city;
  button.setAttribute(
    'aria-label',
    isSecondary && secondaryAriaFormatter ? secondaryAriaFormatter(baseAriaLabel) : baseAriaLabel,
  );
  button.className = [
    'group relative inline-flex select-none touch-none flex-col items-center',
    'transition-transform focus-visible:outline-none',
    isRepositioning
      ? 'z-30 scale-125 cursor-grabbing'
      : isSelected
        ? 'z-20 scale-110 cursor-pointer hover:scale-115'
        : 'z-10 cursor-pointer hover:scale-105',
  ].join(' ');

  // Teardrop / pointer-anchored pin head: flag + initials ONLY (zero numeric/star score)
  const head = document.createElement('span');
  head.className = [
    'relative z-10 inline-flex items-center justify-center gap-1 rounded-full border-2 text-xs font-bold leading-none',
    'shadow-xl shadow-black/85 group-focus-visible:ring-2 group-focus-visible:ring-white',
    initials ? 'px-2.5 py-1.5' : 'h-8 w-8 p-0',
    isRepositioning
      ? 'border-red-400 bg-red-600 text-white ring-4 ring-red-500/45 shadow-red-600/50'
      : isSelected
        ? 'border-white bg-white text-black'
        : isSecondary
          ? 'border-red-500/85 bg-[#111111]/95 text-white group-hover:border-red-400'
          : 'border-white/80 bg-[#111111]/95 text-white group-hover:border-white',
  ].join(' ');

  const flagSpan = document.createElement('span');
  flagSpan.setAttribute('aria-hidden', 'true');
  flagSpan.className = 'text-sm leading-none';
  flagSpan.textContent = getCountryFlag(marker.nationalityCode);
  head.appendChild(flagSpan);

  // On the map page, Discreet mode hides initials while keeping nationality flags visible
  if (initials) {
    const initialsSpan = document.createElement('span');
    initialsSpan.dataset.testid = `map-pin-initials-${marker.id}`;
    initialsSpan.className = 'tracking-wide uppercase';
    initialsSpan.textContent = initials;
    head.appendChild(initialsSpan);
  }

  button.appendChild(head);

  // Pointed pin tail seamlessly fused to the bottom of the pin head
  const pointer = document.createElement('span');
  pointer.setAttribute('aria-hidden', 'true');
  pointer.className = [
    '-mt-[5px] h-2.5 w-2.5 rotate-45 border-r-2 border-b-2 shadow-md',
    isRepositioning
      ? 'border-red-400 bg-red-600'
      : isSelected
        ? 'border-white bg-white'
        : isSecondary
          ? 'border-red-500/85 bg-[#111111] group-hover:border-red-400'
          : 'border-white/80 bg-[#111111] group-hover:border-white',
  ].join(' ');
  button.appendChild(pointer);

  // Coordinate anchor dot directly at the bottom tip
  const anchorDot = document.createElement('span');
  anchorDot.setAttribute('aria-hidden', 'true');
  anchorDot.className = isRepositioning
    ? 'mt-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white/80 shadow shadow-black'
    : isSecondary
      ? 'mt-0.5 h-1.5 w-1.5 rounded-full bg-red-500 shadow shadow-black'
      : 'mt-0.5 h-1.5 w-1.5 rounded-full bg-white/80 shadow shadow-black';
  button.appendChild(anchorDot);

  return button;
}

function buildClusterMarkerElement(
  cluster: GroupedMapClusterItem,
  ariaLabel: string,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.testid = `map-cluster-${cluster.markers.length}`;
  button.dataset.pinShape = 'cluster-teardrop';
  button.dataset.lat = String(cluster.latitude);
  button.dataset.lng = String(cluster.longitude);
  button.setAttribute('aria-label', ariaLabel);
  button.className = [
    'group relative inline-flex cursor-pointer flex-col items-center',
    'transition-transform hover:scale-105 focus-visible:outline-none z-20',
  ].join(' ');

  const uniqueFlags = Array.from(
    new Set(cluster.markers.map((m) => getCountryFlag(m.nationalityCode))),
  ).slice(0, 3);

  // Larger monochrome map-pin head displaying aggregated flags + count badge
  const head = document.createElement('span');
  head.className = [
    'relative z-10 inline-flex items-center gap-1.5 rounded-full border-2 border-white/90 bg-[#111111]/95',
    'px-3 py-1.5 text-xs font-bold text-white shadow-2xl shadow-black/90',
    'group-focus-visible:ring-2 group-focus-visible:ring-white',
  ].join(' ');

  const flagsSpan = document.createElement('span');
  flagsSpan.setAttribute('aria-hidden', 'true');
  flagsSpan.className = 'text-sm leading-none tracking-tight';
  flagsSpan.textContent = uniqueFlags.join('');
  head.appendChild(flagsSpan);

  const countSpan = document.createElement('span');
  countSpan.dataset.testid = 'map-cluster-count';
  countSpan.className =
    'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 font-mono text-[11px] font-extrabold text-black';
  countSpan.textContent = String(cluster.markers.length);
  head.appendChild(countSpan);

  button.appendChild(head);

  const pointer = document.createElement('span');
  pointer.setAttribute('aria-hidden', 'true');
  pointer.className = '-mt-[6px] h-3 w-3 rotate-45 border-r-2 border-b-2 border-white/90 bg-[#111111] shadow-md';
  button.appendChild(pointer);

  const anchorDot = document.createElement('span');
  anchorDot.setAttribute('aria-hidden', 'true');
  anchorDot.className = 'mt-0.5 h-1.5 w-1.5 rounded-full bg-white/85 shadow shadow-black';
  button.appendChild(anchorDot);

  return button;
}

function projectLngToPercent(lng: number): number {
  return ((lng + 180) / 360) * 100;
}

function projectLatToPercent(lat: number): number {
  return ((90 - lat) / 180) * 100;
}

/**
 * Datédex Monochrome 3D-to-2D-to-3D Mapbox GL JS v3+ component implementing `IMapProvider`.
 * Gracefully degrades to an interactive monochrome fallback when `VITE_MAPBOX_ACCESS_TOKEN` is absent.
 * @param {DatedexMapProps} props - Map markers, Vault flags, viewport, and interaction callbacks.
 * @returns {React.JSX.Element} Rendered Mapbox GL canvas or monochrome fallback.
 */
export function DatedexMap({
  markers,
  pins,
  selectedPinId = null,
  discreetMode,
  viewport,
  onViewportChange,
  onSelectMarker,
  onMapClick,
  cityFilter: controlledCityFilter,
  onCityFilterChange,
  nationalityScope: controlledNationalityScope,
  onNationalityScopeChange,
  onEditPin,
  onRepositionPin,
  accessToken,
}: DatedexMapProps): React.JSX.Element {
  const { t } = useTranslation();
  const [internalCityFilter, setInternalCityFilter] =
    useState<ActiveCityFilter>(EMPTY_CITY_FILTER);
  const [internalNationalityScope, setInternalNationalityScope] =
    useState<MapNationalityScope>('main');
  const [previewMarkerId, setPreviewMarkerId] = useState<string | null>(null);
  const [repositioningPin, setRepositioningPin] = useState<RepositioningPinState | null>(null);
  const [filtersVisible, setFiltersVisible] = useState(true);
  const activeCityFilter = controlledCityFilter ?? internalCityFilter;
  const updateCityFilter = onCityFilterChange ?? setInternalCityFilter;
  const activeNationalityScope = controlledNationalityScope ?? internalNationalityScope;
  const updateNationalityScope = onNationalityScopeChange ?? setInternalNationalityScope;

  // Security: read public token strictly from Vite env (never hardcoded)
  const resolvedToken = (accessToken ?? import.meta.env.VITE_MAPBOX_ACCESS_TOKEN ?? '').trim();
  const hasMapboxToken = resolvedToken.length > 0;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fallbackCanvasRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const mountedMarkersRef = useRef<Map<string, MountedMarkerHandle>>(new Map());

  const autoPitchStateRef = useRef<AutoPitchState>({ manualOverride: false, regime: 'flat' });
  const isAutoEasingPitchRef = useRef(false);

  const [show3DBuildings, setShow3DBuildings] = useState(true);
  const [liveZoom, setLiveZoom] = useState<number>(viewport.zoom || DEFAULT_GLOBE_ZOOM);

  const show3DBuildingsRef = useRef(show3DBuildings);
  show3DBuildingsRef.current = show3DBuildings;

  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  const onSelectMarkerRef = useRef(onSelectMarker);
  onSelectMarkerRef.current = onSelectMarker;

  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  const onRepositionPinRef = useRef(onRepositionPin);
  onRepositionPinRef.current = onRepositionPin;

  const activeCityFilterRef = useRef(activeCityFilter);
  activeCityFilterRef.current = activeCityFilter;

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const repositioningPinRef = useRef<RepositioningPinState | null>(repositioningPin);
  repositioningPinRef.current = repositioningPin;

  const emptyHoldRef = useRef<ActiveHoldSession | null>(null);
  const pinHoldRef = useRef<ActiveHoldSession | null>(null);
  const suppressNextPinClickRef = useRef<string | null>(null);

  const translateRef = useRef(t);
  translateRef.current = t;

  const initialViewportRef = useRef(viewport);
  const lastHandledSelectedPinIdRef = useRef<string | null>(selectedPinId);
  const resolvedMarkersRef = useRef<MapMarker[]>([]);

  const pinLookup = useMemo(() => {
    const map = new Map<string, DecryptedPin>();
    if (pins) {
      for (const pin of pins) {
        map.set(pin.id, pin);
      }
    }
    return map;
  }, [pins]);

  const clearMountedMarkers = useCallback((): void => {
    for (const handle of mountedMarkersRef.current.values()) {
      handle.cleanup();
      handle.marker.remove();
    }
    mountedMarkersRef.current.clear();
  }, []);

  const syncAllMarkersGlobeOcclusion = useCallback((map: mapboxgl.Map): void => {
    const center = map.getCenter();
    const projectionName =
      typeof map.getProjection === 'function' ? map.getProjection()?.name : 'globe';

    for (const handle of mountedMarkersRef.current.values()) {
      applyElementGlobeVisibility(
        handle.element,
        handle.latitude,
        handle.longitude,
        center.lat,
        center.lng,
        projectionName,
      );
    }
  }, []);

  const resolveClientPointToCoordinate = useCallback(
    (clientX: number, clientY: number): MapCoordinate => {
      const map = mapRef.current;
      const mapEl = containerRef.current;
      if (map && mapEl && typeof map.unproject === 'function') {
        const rect = mapEl.getBoundingClientRect();
        const lngLat = map.unproject([clientX - rect.left, clientY - rect.top]);
        if (
          lngLat &&
          Number.isFinite(lngLat.lat) &&
          Number.isFinite(lngLat.lng)
        ) {
          return clampCoordinate(lngLat.lat, lngLat.lng);
        }
      }

      const fallbackEl = fallbackCanvasRef.current;
      if (fallbackEl) {
        const rect = fallbackEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const lng = ((clientX - rect.left) / rect.width) * 360 - 180;
          const lat = 90 - ((clientY - rect.top) / rect.height) * 180;
          return clampCoordinate(lat, lng);
        }
      }

      return clampCoordinate(viewportRef.current.latitude, viewportRef.current.longitude);
    },
    [],
  );

  const cancelEmptyLongPress = useCallback((): void => {
    const active = emptyHoldRef.current;
    if (!active) return;
    emptyHoldRef.current = null;
    clearTimeout(active.timerId);
    active.cleanup();
  }, []);

  const cancelPinLongPress = useCallback((): void => {
    const active = pinHoldRef.current;
    if (!active) return;
    pinHoldRef.current = null;
    clearTimeout(active.timerId);
    active.cleanup();
  }, []);

  const cancelRepositioning = useCallback((): void => {
    const active = repositioningPinRef.current;
    if (!active) return;
    repositioningPinRef.current = null;
    setRepositioningPin(null);
    suppressNextPinClickRef.current = null;

    const handle = mountedMarkersRef.current.get(active.markerId);
    if (handle) {
      handle.latitude = active.originLatitude;
      handle.longitude = active.originLongitude;
      handle.element.dataset.lat = String(active.originLatitude);
      handle.element.dataset.lng = String(active.originLongitude);
      handle.element.dataset.repositioning = 'false';
      handle.marker.setLngLat([active.originLongitude, active.originLatitude]);
    }
    mapRef.current?.dragPan?.enable?.();
  }, []);

  const commitRepositioning = useCallback(
    (pinId: string, coordinate: MapCoordinate): void => {
      repositioningPinRef.current = null;
      setRepositioningPin(null);
      mapRef.current?.dragPan?.enable?.();
      // Clear click suppression after current pointerup->click turn completes so subsequent taps work
      setTimeout(() => {
        suppressNextPinClickRef.current = null;
      }, 250);
      onRepositionPinRef.current?.({
        pinId,
        coordinate,
        dimension: activeCityFilterRef.current.dimension,
      });
    },
    [],
  );

  const startPinLongPress = useCallback(
    (
      event: Event,
      markerId: string,
      ownerPinId: string,
      currentLat: number,
      currentLng: number,
    ): void => {
      if (!isPrimaryPointerAction(event)) return;
      event.stopPropagation();
      cancelEmptyLongPress();

      // If this exact pin is already in repositioning mode and waiting for drag/tap, resume direct dragging
      const activeRepo = repositioningPinRef.current;
      if (activeRepo && activeRepo.markerId === markerId) {
        const nextState: RepositioningPinState = {
          ...activeRepo,
          isPointerDragging: true,
        };
        repositioningPinRef.current = nextState;
        setRepositioningPin(nextState);
        return;
      }

      if (pinHoldRef.current) return;
      const point = extractClientPoint(event);
      if (!point) return;

      const handleMove = (moveEvent: Event): void => {
        const movedPoint = extractClientPoint(moveEvent);
        if (!movedPoint) return;
        const dist = Math.hypot(
          movedPoint.clientX - point.clientX,
          movedPoint.clientY - point.clientY,
        );
        if (dist > MAP_LONG_PRESS_MOVE_TOLERANCE_PX) {
          cancelPinLongPress();
        }
      };

      const handleEnd = (): void => {
        cancelPinLongPress();
      };

      const cleanupListeners = (): void => {
        globalThis.removeEventListener('pointermove', handleMove);
        globalThis.removeEventListener('mousemove', handleMove);
        globalThis.removeEventListener('touchmove', handleMove);
        globalThis.removeEventListener('pointerup', handleEnd);
        globalThis.removeEventListener('pointercancel', handleEnd);
        globalThis.removeEventListener('mouseup', handleEnd);
        globalThis.removeEventListener('touchend', handleEnd);
        globalThis.removeEventListener('touchcancel', handleEnd);
      };

      globalThis.addEventListener('pointermove', handleMove, { passive: true });
      globalThis.addEventListener('mousemove', handleMove, { passive: true });
      globalThis.addEventListener('touchmove', handleMove, { passive: true });
      globalThis.addEventListener('pointerup', handleEnd);
      globalThis.addEventListener('pointercancel', handleEnd);
      globalThis.addEventListener('mouseup', handleEnd);
      globalThis.addEventListener('touchend', handleEnd);
      globalThis.addEventListener('touchcancel', handleEnd);

      const timerId = setTimeout(() => {
        cleanupListeners();
        pinHoldRef.current = null;
        suppressNextPinClickRef.current = markerId;
        setPreviewMarkerId(null);
        mapRef.current?.dragPan?.disable?.();

        const nextState: RepositioningPinState = {
          markerId,
          pinId: ownerPinId,
          originLatitude: currentLat,
          originLongitude: currentLng,
          latitude: currentLat,
          longitude: currentLng,
          isPointerDragging: true,
          hasMoved: false,
        };
        repositioningPinRef.current = nextState;
        setRepositioningPin(nextState);

        // Immediately reflect active visual state on mounted Mapbox DOM element
        const mounted = mountedMarkersRef.current.get(markerId);
        if (mounted) {
          mounted.element.dataset.repositioning = 'true';
        }
      }, MAP_LONG_PRESS_DURATION_MS);

      pinHoldRef.current = {
        timerId,
        startX: point.clientX,
        startY: point.clientY,
        cleanup: cleanupListeners,
      };
    },
    [cancelEmptyLongPress, cancelPinLongPress],
  );

  const handleCanvasPressStart = useCallback(
    (event: Event): void => {
      if (!isPrimaryPointerAction(event)) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          'button, select, input, a, [data-pin-id], [data-pin-shape], [data-testid="map-city-filter"], [data-testid="map-pin-preview"], [data-testid="map-reposition-banner"], .mapboxgl-ctrl',
        )
      ) {
        return;
      }

      const point = extractClientPoint(event);
      if (!point) return;

      // When a pin is already in tap-to-place repositioning mode (user lifted after 2s hold),
      // tapping empty map space places the pin directly at the tapped location
      const activeRepo = repositioningPinRef.current;
      if (activeRepo && !activeRepo.isPointerDragging) {
        const destination = resolveClientPointToCoordinate(point.clientX, point.clientY);
        commitRepositioning(activeRepo.pinId, destination);
        return;
      }

      if (activeRepo || emptyHoldRef.current) return;

      const handleMove = (moveEvent: Event): void => {
        const movedPoint = extractClientPoint(moveEvent);
        if (!movedPoint) return;
        const dist = Math.hypot(
          movedPoint.clientX - point.clientX,
          movedPoint.clientY - point.clientY,
        );
        if (dist > MAP_LONG_PRESS_MOVE_TOLERANCE_PX) {
          cancelEmptyLongPress();
        }
      };

      const handleEnd = (): void => {
        cancelEmptyLongPress();
      };

      const cleanupListeners = (): void => {
        globalThis.removeEventListener('pointermove', handleMove);
        globalThis.removeEventListener('mousemove', handleMove);
        globalThis.removeEventListener('touchmove', handleMove);
        globalThis.removeEventListener('pointerup', handleEnd);
        globalThis.removeEventListener('pointercancel', handleEnd);
        globalThis.removeEventListener('mouseup', handleEnd);
        globalThis.removeEventListener('touchend', handleEnd);
        globalThis.removeEventListener('touchcancel', handleEnd);
      };

      globalThis.addEventListener('pointermove', handleMove, { passive: true });
      globalThis.addEventListener('mousemove', handleMove, { passive: true });
      globalThis.addEventListener('touchmove', handleMove, { passive: true });
      globalThis.addEventListener('pointerup', handleEnd);
      globalThis.addEventListener('pointercancel', handleEnd);
      globalThis.addEventListener('mouseup', handleEnd);
      globalThis.addEventListener('touchend', handleEnd);
      globalThis.addEventListener('touchcancel', handleEnd);

      const timerId = setTimeout(() => {
        cleanupListeners();
        emptyHoldRef.current = null;
        setPreviewMarkerId(null);
        const coordinate = resolveClientPointToCoordinate(point.clientX, point.clientY);
        onMapClickRef.current?.(coordinate);
      }, MAP_LONG_PRESS_DURATION_MS);

      emptyHoldRef.current = {
        timerId,
        startX: point.clientX,
        startY: point.clientY,
        cleanup: cleanupListeners,
      };
    },
    [cancelEmptyLongPress, commitRepositioning, resolveClientPointToCoordinate],
  );

  // Clean up any pending long-press timers and re-enable Mapbox dragPan on unmount
  useEffect(() => {
    return () => {
      cancelEmptyLongPress();
      cancelPinLongPress();
      mapRef.current?.dragPan?.enable?.();
    };
  }, [cancelEmptyLongPress, cancelPinLongPress]);

  // Wire window drag/drop/cancel listeners while a pin is actively in repositioning mode
  const isRepositioningActive = repositioningPin !== null;
  useEffect(() => {
    if (!isRepositioningActive) return;

    const handleDragMove = (event: Event): void => {
      const active = repositioningPinRef.current;
      if (!active || !active.isPointerDragging) return;
      const point = extractClientPoint(event);
      if (!point) return;

      const nextCoord = resolveClientPointToCoordinate(point.clientX, point.clientY);
      const updated: RepositioningPinState = {
        ...active,
        latitude: nextCoord.latitude,
        longitude: nextCoord.longitude,
        hasMoved: true,
      };
      repositioningPinRef.current = updated;

      // Update live Mapbox marker directly for smooth 60fps feedback
      const mounted = mountedMarkersRef.current.get(active.markerId);
      if (mounted) {
        mounted.latitude = nextCoord.latitude;
        mounted.longitude = nextCoord.longitude;
        mounted.element.dataset.lat = String(nextCoord.latitude);
        mounted.element.dataset.lng = String(nextCoord.longitude);
        mounted.marker.setLngLat([nextCoord.longitude, nextCoord.latitude]);
      }

      setRepositioningPin(updated);
    };

    const handleDragEnd = (): void => {
      const active = repositioningPinRef.current;
      if (!active || !active.isPointerDragging) return;

      if (active.hasMoved) {
        commitRepositioning(active.pinId, {
          latitude: active.latitude,
          longitude: active.longitude,
        });
      } else {
        // User held 2s and lifted without dragging yet — stay in active mode for follow-up drag or tap-to-place
        const idleState: RepositioningPinState = {
          ...active,
          isPointerDragging: false,
        };
        repositioningPinRef.current = idleState;
        setRepositioningPin(idleState);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        cancelRepositioning();
      }
    };

    globalThis.addEventListener('pointermove', handleDragMove, { passive: true });
    globalThis.addEventListener('mousemove', handleDragMove, { passive: true });
    globalThis.addEventListener('touchmove', handleDragMove, { passive: true });
    globalThis.addEventListener('pointerup', handleDragEnd);
    globalThis.addEventListener('mouseup', handleDragEnd);
    globalThis.addEventListener('touchend', handleDragEnd);
    globalThis.addEventListener('pointercancel', cancelRepositioning);
    globalThis.addEventListener('touchcancel', cancelRepositioning);
    globalThis.addEventListener('keydown', handleKeyDown);

    return () => {
      globalThis.removeEventListener('pointermove', handleDragMove);
      globalThis.removeEventListener('mousemove', handleDragMove);
      globalThis.removeEventListener('touchmove', handleDragMove);
      globalThis.removeEventListener('pointerup', handleDragEnd);
      globalThis.removeEventListener('mouseup', handleDragEnd);
      globalThis.removeEventListener('touchend', handleDragEnd);
      globalThis.removeEventListener('pointercancel', cancelRepositioning);
      globalThis.removeEventListener('touchcancel', cancelRepositioning);
      globalThis.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isRepositioningActive,
    resolveClientPointToCoordinate,
    commitRepositioning,
    cancelRepositioning,
  ]);

  // Initialize Mapbox GL JS v3+ globe instance and wire lifecycle listeners + unmount cleanup
  useEffect(() => {
    if (!hasMapboxToken || !containerRef.current) {
      return;
    }

    mapboxgl.accessToken = resolvedToken;

    const initialZoom =
      Number.isFinite(initialViewportRef.current.zoom) && initialViewportRef.current.zoom > 0
        ? initialViewportRef.current.zoom
        : DEFAULT_GLOBE_ZOOM;

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: MONOCHROME_BASE_STYLE,
      projection: 'globe',
      center: [initialViewportRef.current.longitude, initialViewportRef.current.latitude],
      zoom: initialZoom,
      pitch: 0,
      bearing: 0,
      antialias: true,
      dragRotate: true,
      pitchWithRotate: true,
      touchPitch: true,
      touchZoomRotate: true,
      attributionControl: true,
    });

    mapRef.current = map;
    autoPitchStateRef.current = { manualOverride: false, regime: 'flat' };

    const handleStyleLoad = (): void => {
      applyMonochromeStyle(map, { show3DBuildings: show3DBuildingsRef.current });
    };

    const handlePitchStart = (event: unknown): void => {
      // Mark manual override whenever tilt originates from user pointer/touch gesture
      const hasUserOrigin =
        typeof event === 'object' &&
        event !== null &&
        'originalEvent' in event &&
        Boolean((event as { originalEvent?: unknown }).originalEvent);

      if (hasUserOrigin || !isAutoEasingPitchRef.current) {
        autoPitchStateRef.current = {
          ...autoPitchStateRef.current,
          manualOverride: true,
        };
      }
    };

    const handleZoom = (): void => {
      const currentZoom = map.getZoom();
      const currentPitch = map.getPitch();

      const decision = evaluateAutoPitchTransition(
        currentZoom,
        currentPitch,
        show3DBuildingsRef.current,
        autoPitchStateRef.current,
      );
      autoPitchStateRef.current = decision.nextState;

      if (decision.targetPitch !== null) {
        isAutoEasingPitchRef.current = true;
        map.easeTo({ pitch: decision.targetPitch, duration: 650 });
      }

      // Sync zoom state only across quantized cluster buckets so slow globe pans never churn markers
      setLiveZoom((prev) =>
        shouldUpdateClusterZoom(prev, currentZoom) ? Number(currentZoom.toFixed(2)) : prev,
      );
      syncAllMarkersGlobeOcclusion(map);
    };

    const handleGlobeMove = (): void => {
      syncAllMarkersGlobeOcclusion(map);
    };

    const handleGlobeRender = (): void => {
      syncAllMarkersGlobeOcclusion(map);
    };

    const handleMoveEnd = (): void => {
      isAutoEasingPitchRef.current = false;
      const center = map.getCenter();
      const zoom = map.getZoom();
      setLiveZoom((prev) =>
        shouldUpdateClusterZoom(prev, zoom) ? Number(zoom.toFixed(2)) : prev,
      );
      syncAllMarkersGlobeOcclusion(map);
      onViewportChangeRef.current({
        latitude: Number(center.lat.toFixed(5)),
        longitude: Number(center.lng.toFixed(5)),
        zoom: Number(zoom.toFixed(2)),
      });
    };

    const handleGestureCancelHold = (): void => {
      cancelEmptyLongPress();
    };

    const handleViewportResize = (): void => {
      if (typeof map.resize === 'function') {
        map.resize();
      }
      syncAllMarkersGlobeOcclusion(map);
    };

    map.on('style.load', handleStyleLoad);
    map.on('pitchstart', handlePitchStart);
    map.on('dragstart', handleGestureCancelHold);
    map.on('zoomstart', handleGestureCancelHold);
    map.on('rotatestart', handleGestureCancelHold);
    map.on('zoom', handleZoom);
    map.on('move', handleGlobeMove);
    map.on('render', handleGlobeRender);
    map.on('moveend', handleMoveEnd);

    // Keep Mapbox GL canvas synchronized across browser page zoom, visualViewport changes, and banner dismissal
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(handleViewportResize);
      resizeObserver.observe(containerRef.current);
    }

    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleViewportResize);
    }
    vv?.addEventListener('resize', handleViewportResize);
    vv?.addEventListener('scroll', handleViewportResize);

    return () => {
      resizeObserver?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleViewportResize);
      }
      vv?.removeEventListener('resize', handleViewportResize);
      vv?.removeEventListener('scroll', handleViewportResize);
      clearMountedMarkers();
      map.off('style.load', handleStyleLoad);
      map.off('pitchstart', handlePitchStart);
      map.off('dragstart', handleGestureCancelHold);
      map.off('zoomstart', handleGestureCancelHold);
      map.off('rotatestart', handleGestureCancelHold);
      map.off('zoom', handleZoom);
      map.off('move', handleGlobeMove);
      map.off('render', handleGlobeRender);
      map.off('moveend', handleMoveEnd);
      map.remove();
      mapRef.current = null;
    };
  }, [
    hasMapboxToken,
    resolvedToken,
    clearMountedMarkers,
    syncAllMarkersGlobeOcclusion,
    cancelEmptyLongPress,
  ]);

  // Enrich lightweight markers with decrypted pin city/nationality metadata and expand 2nd-nationality pins when active
  const scopedMarkers = useMemo<MapMarker[]>(
    () => expandMarkersForNationalityScope(markers, pinLookup, activeNationalityScope),
    [markers, pinLookup, activeNationalityScope],
  );

  const cityFilterOptions = useMemo(
    () => getCityOptionsForDimension(scopedMarkers, activeCityFilter.dimension),
    [scopedMarkers, activeCityFilter.dimension],
  );

  const resolvedSelectedCity = useMemo(() => {
    const normalized = normalizeGeoText(activeCityFilter.city);
    if (!normalized) return '';
    return (
      cityFilterOptions.find((option) => normalizeGeoText(option) === normalized) ??
      activeCityFilter.city
    );
  }, [activeCityFilter.city, cityFilterOptions]);

  const filteredMarkers = useMemo(
    () => filterByActiveCityFilter(scopedMarkers, activeCityFilter),
    [scopedMarkers, activeCityFilter],
  );

  // Resolve coordinates to the active city filter dimension (Lives in -> livingCity, Met in -> metCity, etc.)
  const resolvedMarkers = useMemo(
    () => resolveMarkersForCityDimension(filteredMarkers, activeCityFilter.dimension),
    [filteredMarkers, activeCityFilter.dimension],
  );
  resolvedMarkersRef.current = resolvedMarkers;

  const previewMarker = useMemo(
    () => (previewMarkerId ? resolvedMarkers.find((m) => m.id === previewMarkerId) ?? null : null),
    [previewMarkerId, resolvedMarkers],
  );

  // Automatically dismiss preview card if the previewed pin is filtered out or deleted
  useEffect(() => {
    if (previewMarkerId && !previewMarker) {
      setPreviewMarkerId(null);
    }
  }, [previewMarkerId, previewMarker]);

  const hasActiveCityFilter =
    activeCityFilter.dimension !== 'all' || activeCityFilter.city.trim().length > 0;

  const renderItems = useMemo(
    () => clusterMapMarkers(resolvedMarkers, liveZoom),
    [resolvedMarkers, liveZoom],
  );

  // Reconcile pin & cluster markers by stable key to prevent mount/unmount flicker during globe pans
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const center = map.getCenter();
    const projectionName =
      typeof map.getProjection === 'function' ? map.getProjection()?.name : 'globe';

    const desiredKeys = new Set<string>();
    const existingHandles = mountedMarkersRef.current;

    for (const item of renderItems) {
      desiredKeys.add(item.id);
    }

    // Remove markers that are no longer part of the current render set
    for (const [key, handle] of existingHandles.entries()) {
      if (!desiredKeys.has(key)) {
        handle.cleanup();
        handle.marker.remove();
        existingHandles.delete(key);
      }
    }

    for (const item of renderItems) {
      if (item.type === 'cluster') {
        const flagsKey = item.markers.map((m) => m.nationalityCode).join(',');
        const signature = `cluster|${item.markers.length}|${flagsKey}`;
        const existing = existingHandles.get(item.id);

        if (existing && existing.signature === signature) {
          if (existing.latitude !== item.latitude || existing.longitude !== item.longitude) {
            existing.latitude = item.latitude;
            existing.longitude = item.longitude;
            existing.element.dataset.lat = String(item.latitude);
            existing.element.dataset.lng = String(item.longitude);
            existing.marker.setLngLat([item.longitude, item.latitude]);
          }
          applyElementGlobeVisibility(
            existing.element,
            existing.latitude,
            existing.longitude,
            center.lat,
            center.lng,
            projectionName,
          );
          continue;
        }

        if (existing) {
          existing.cleanup();
          existing.marker.remove();
          existingHandles.delete(item.id);
        }

        const element = buildClusterMarkerElement(
          item,
          translateRef.current('map.clusterAria', { count: item.markers.length }),
        );
        // Apply front-hemisphere occlusion before attaching so back-side clusters never flash
        applyElementGlobeVisibility(
          element,
          item.latitude,
          item.longitude,
          center.lat,
          center.lng,
          projectionName,
        );
        const onClick = (): void => {
          setPreviewMarkerId(null);
          const nextZoom = computeClusterExpansionZoom(item, map.getZoom());
          map.flyTo({
            center: [item.longitude, item.latitude],
            zoom: nextZoom,
            duration: 850,
            essential: true,
          });
        };
        element.addEventListener('click', onClick);
        const mapboxMarker = new mapboxgl.Marker({
          element,
          anchor: 'bottom',
          occludedOpacity: 0,
        })
          .setLngLat([item.longitude, item.latitude])
          .addTo(map);
        existingHandles.set(item.id, {
          key: item.id,
          signature,
          latitude: item.latitude,
          longitude: item.longitude,
          marker: mapboxMarker,
          element,
          cleanup: () => {
            element.removeEventListener('click', onClick);
          },
        });
      } else {
        const ownerPinId = getMarkerPinId(item.marker);
        const display = resolveMaskedMapPin(item.marker, pinLookup, discreetMode);
        const isMarkerSelected =
          item.marker.id === previewMarkerId || ownerPinId === selectedPinId;
        const isRepositioning = repositioningPin?.markerId === item.marker.id;
        const effectiveLat = isRepositioning ? repositioningPin.latitude : item.latitude;
        const effectiveLng = isRepositioning ? repositioningPin.longitude : item.longitude;

        const signature = [
          'pin',
          item.marker.nationalityCode,
          item.marker.nationalityRole ?? 'primary',
          item.marker.city,
          display.displayName,
          display.displayCity,
          String(display.isMasked),
          String(discreetMode),
          String(isMarkerSelected),
          String(Boolean(item.isSpiderfied)),
          String(isRepositioning),
        ].join('|');

        const existing = existingHandles.get(item.id);
        if (existing && existing.signature === signature) {
          if (existing.latitude !== effectiveLat || existing.longitude !== effectiveLng) {
            existing.latitude = effectiveLat;
            existing.longitude = effectiveLng;
            existing.element.dataset.lat = String(effectiveLat);
            existing.element.dataset.lng = String(effectiveLng);
            existing.marker.setLngLat([effectiveLng, effectiveLat]);
          }
          applyElementGlobeVisibility(
            existing.element,
            existing.latitude,
            existing.longitude,
            center.lat,
            center.lng,
            projectionName,
          );
          continue;
        }

        if (existing) {
          existing.cleanup();
          existing.marker.remove();
          existingHandles.delete(item.id);
        }

        const element = buildPinMarkerElement(
          item.marker,
          display,
          discreetMode,
          isMarkerSelected,
          effectiveLat,
          effectiveLng,
          Boolean(item.isSpiderfied),
          (label) => translateRef.current('map.secondaryPinAria', { label }),
          isRepositioning,
        );
        // Apply front-hemisphere occlusion before attaching so back-side pins never flash
        applyElementGlobeVisibility(
          element,
          effectiveLat,
          effectiveLng,
          center.lat,
          center.lng,
          projectionName,
        );
        const onClick = (event: MouseEvent): void => {
          event.stopPropagation();
          // Suppress normal click preview immediately after a 2s long-press activates repositioning
          if (suppressNextPinClickRef.current === item.marker.id) {
            suppressNextPinClickRef.current = null;
            return;
          }
          if (repositioningPinRef.current) {
            return;
          }
          lastHandledSelectedPinIdRef.current = ownerPinId;
          setPreviewMarkerId(item.marker.id);
          map.flyTo({
            center: [effectiveLng, effectiveLat],
            zoom: Math.max(map.getZoom(), 14.5),
            duration: 900,
            essential: true,
          });
          onSelectMarkerRef.current(ownerPinId);
        };
        const onPressStart = (pressEvent: Event): void => {
          startPinLongPress(pressEvent, item.marker.id, ownerPinId, effectiveLat, effectiveLng);
        };
        element.addEventListener('click', onClick);
        element.addEventListener('pointerdown', onPressStart);
        element.addEventListener('mousedown', onPressStart);
        element.addEventListener('touchstart', onPressStart, { passive: true });
        const mapboxMarker = new mapboxgl.Marker({
          element,
          anchor: 'bottom',
          occludedOpacity: 0,
        })
          .setLngLat([effectiveLng, effectiveLat])
          .addTo(map);
        existingHandles.set(item.id, {
          key: item.id,
          signature,
          latitude: effectiveLat,
          longitude: effectiveLng,
          marker: mapboxMarker,
          element,
          cleanup: () => {
            element.removeEventListener('click', onClick);
            element.removeEventListener('pointerdown', onPressStart);
            element.removeEventListener('mousedown', onPressStart);
            element.removeEventListener('touchstart', onPressStart);
          },
        });
      }
    }

    // Draw subtle leader spokes from the co-located city center to each spiderfied pin when supported
    const spiderfiedFeatures = renderItems
      .filter(
        (item): item is SingleMapClusterItem =>
          item.type === 'pin' &&
          Boolean(item.isSpiderfied) &&
          typeof item.originLatitude === 'number' &&
          typeof item.originLongitude === 'number',
      )
      .map((item) => ({
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [item.originLongitude!, item.originLatitude!],
            [item.longitude, item.latitude],
          ],
        },
      }));

    const syncSpiderfyLines = (): void => {
      if (
        typeof map.getSource !== 'function' ||
        typeof map.addSource !== 'function' ||
        typeof map.addLayer !== 'function'
      ) {
        return;
      }
      const featureCollection = {
        type: 'FeatureCollection' as const,
        features: spiderfiedFeatures,
      };
      const existingSource = map.getSource(SPIDERFY_LINES_SOURCE_ID) as
        | { setData?: (data: typeof featureCollection) => void }
        | undefined;
      if (existingSource && typeof existingSource.setData === 'function') {
        existingSource.setData(featureCollection);
      } else if (spiderfiedFeatures.length > 0 && map.isStyleLoaded?.()) {
        map.addSource(SPIDERFY_LINES_SOURCE_ID, {
          type: 'geojson',
          data: featureCollection,
        });
        if (!map.getLayer(SPIDERFY_LINES_LAYER_ID)) {
          map.addLayer({
            id: SPIDERFY_LINES_LAYER_ID,
            type: 'line',
            source: SPIDERFY_LINES_SOURCE_ID,
            paint: {
              'line-color': 'rgba(255, 255, 255, 0.45)',
              'line-width': 1.5,
              'line-dasharray': [2, 2],
            },
          });
        }
      }
    };

    try {
      syncSpiderfyLines();
    } catch {
      // Ignore if map style is mid-reload
    }
  }, [
    renderItems,
    pinLookup,
    discreetMode,
    selectedPinId,
    previewMarkerId,
    repositioningPin,
    hasMapboxToken,
    startPinLongPress,
  ]);

  // Smoothly flyTo ONLY when an external `selectedPinId` changes (never on preview close or pin list re-renders)
  useEffect(() => {
    const map = mapRef.current;
    if (!selectedPinId) {
      lastHandledSelectedPinIdRef.current = null;
      return;
    }
    if (!map || selectedPinId === lastHandledSelectedPinIdRef.current) return;
    lastHandledSelectedPinIdRef.current = selectedPinId;
    const found = resolvedMarkersRef.current.find((m) => getMarkerPinId(m) === selectedPinId);
    if (!found) return;
    map.flyTo({
      center: [found.longitude, found.latitude],
      zoom: Math.max(map.getZoom(), 14),
      duration: 850,
      essential: true,
    });
  }, [selectedPinId]);

  const handleToggle3DBuildings = useCallback((): void => {
    setShow3DBuildings((prev) => {
      const next = !prev;
      const map = mapRef.current;
      if (map) {
        if (map.getLayer(BUILDINGS_3D_LAYER_ID)) {
          map.setLayoutProperty(
            BUILDINGS_3D_LAYER_ID,
            'visibility',
            next ? 'visible' : 'none',
          );
        }
        if (!next) {
          isAutoEasingPitchRef.current = true;
          autoPitchStateRef.current = { manualOverride: false, regime: 'flat' };
          map.easeTo({ pitch: 0, duration: 500 });
        } else if (map.getZoom() > AUTO_PITCH_ENTER_ZOOM) {
          isAutoEasingPitchRef.current = true;
          autoPitchStateRef.current = { manualOverride: false, regime: 'tilted' };
          map.easeTo({ pitch: AUTO_PITCH_TARGET_DEGREES, duration: 500 });
        }
      }
      return next;
    });
  }, []);

  const handleZoomIn = useCallback((): void => {
    if (mapRef.current) {
      mapRef.current.zoomIn({ duration: 300 });
      return;
    }
    const nextZoom = Math.min(18, Number((liveZoom + 1).toFixed(2)));
    setLiveZoom(nextZoom);
    onViewportChange({ ...viewport, zoom: nextZoom });
  }, [liveZoom, viewport, onViewportChange]);

  const handleZoomOut = useCallback((): void => {
    if (mapRef.current) {
      mapRef.current.zoomOut({ duration: 300 });
      return;
    }
    const nextZoom = Math.max(1, Number((liveZoom - 1).toFixed(2)));
    setLiveZoom(nextZoom);
    onViewportChange({ ...viewport, zoom: nextZoom });
  }, [liveZoom, viewport, onViewportChange]);

  const flyToGlobeOverview = useCallback((): void => {
    const map = mapRef.current;
    autoPitchStateRef.current = { manualOverride: false, regime: 'flat' };
    if (map) {
      isAutoEasingPitchRef.current = true;
      map.flyTo({
        center: DEFAULT_GLOBE_CENTER,
        zoom: DEFAULT_GLOBE_ZOOM,
        pitch: 0,
        bearing: 0,
        duration: 1000,
        essential: true,
      });
    } else {
      setLiveZoom(DEFAULT_GLOBE_ZOOM);
      onViewportChange({
        latitude: DEFAULT_GLOBE_CENTER[1],
        longitude: DEFAULT_GLOBE_CENTER[0],
        zoom: DEFAULT_GLOBE_ZOOM,
      });
    }
  }, [onViewportChange]);

  const handleLocateOrRecenter = useCallback((): void => {
    const map = mapRef.current;
    const currentZoom = map ? map.getZoom() : liveZoom;

    // When zoomed in, recenter directly to the 3D space globe overview
    if (currentZoom >= 4) {
      flyToGlobeOverview();
      return;
    }

    // At globe overview, attempt browser geolocation with graceful fallback to globe recenter
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          if (mapRef.current) {
            mapRef.current.flyTo({
              center: [longitude, latitude],
              zoom: 13.5,
              pitch: 0,
              duration: 1000,
              essential: true,
            });
          } else {
            setLiveZoom(13.5);
            onViewportChange({ latitude, longitude, zoom: 13.5 });
          }
        },
        () => {
          flyToGlobeOverview();
        },
        { enableHighAccuracy: false, timeout: 6000 },
      );
      return;
    }

    flyToGlobeOverview();
  }, [liveZoom, flyToGlobeOverview, onViewportChange]);

  return (
    <section
      aria-label={t('map.regionAria')}
      data-testid="datedex-map-section"
      className="relative h-full min-h-0 w-full flex-1 overflow-hidden bg-black"
    >
      {/* Mapbox GL JS v3 Canvas OR Graceful Monochrome Fallback when Token Missing */}
      {hasMapboxToken ? (
        <div
          ref={containerRef}
          data-testid="mapbox-canvas"
          onPointerDown={(e) => handleCanvasPressStart(e.nativeEvent)}
          onMouseDown={(e) => handleCanvasPressStart(e.nativeEvent)}
          onTouchStart={(e) => handleCanvasPressStart(e.nativeEvent)}
          className={`h-full w-full ${
            repositioningPin ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          }`}
        />
      ) : (
        <div
          ref={fallbackCanvasRef}
          data-testid="mapbox-missing-token-fallback"
          role="region"
          aria-label={t('map.fallbackAria')}
          onPointerDown={(e) => handleCanvasPressStart(e.nativeEvent)}
          onMouseDown={(e) => handleCanvasPressStart(e.nativeEvent)}
          onTouchStart={(e) => handleCanvasPressStart(e.nativeEvent)}
          className={`relative flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_45%,#171717_0%,#080808_58%,#000000_100%)] ${
            repositioningPin ? 'cursor-crosshair' : ''
          }`}
        >
          {/* Subtle grayscale globe graticule */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:16.666%_25%]"
          />

          {/* Render clustered or individual map-pin markers in tokenless fallback */}
          {renderItems.map((item) => {
            if (item.type === 'cluster') {
              const left = projectLngToPercent(item.longitude);
              const top = projectLatToPercent(item.latitude);
              const uniqueFlags = Array.from(
                new Set(item.markers.map((m) => getCountryFlag(m.nationalityCode))),
              ).slice(0, 3);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`fallback-cluster-${item.markers.length}`}
                  data-pin-shape="cluster-teardrop"
                  data-lat={String(item.latitude)}
                  data-lng={String(item.longitude)}
                  aria-label={t('map.clusterAria', { count: item.markers.length })}
                  onClick={() => {
                    const nextZoom = computeClusterExpansionZoom(item, liveZoom);
                    setLiveZoom(nextZoom);
                    onViewportChange({
                      latitude: item.latitude,
                      longitude: item.longitude,
                      zoom: nextZoom,
                    });
                  }}
                  style={{ left: `${left}%`, top: `${top}%` }}
                  className="group absolute z-20 inline-flex -translate-x-1/2 -translate-y-full flex-col items-center transition-transform hover:scale-105"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full border-2 border-white/90 bg-[#111111]/95 px-3 py-1.5 text-xs font-bold text-white shadow-2xl shadow-black/90">
                    <span aria-hidden="true" className="text-sm leading-none tracking-tight">
                      {uniqueFlags.join('')}
                    </span>
                    <span
                      data-testid="fallback-cluster-count"
                      className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 font-mono text-[11px] font-extrabold text-black"
                    >
                      {item.markers.length}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="-mt-[6px] h-3 w-3 rotate-45 border-r-2 border-b-2 border-white/90 bg-[#111111] shadow-md"
                  />
                  <span
                    aria-hidden="true"
                    className="mt-0.5 h-1.5 w-1.5 rounded-full bg-white/85 shadow shadow-black"
                  />
                </button>
              );
            }

            const marker = item.marker;
            const ownerPinId = getMarkerPinId(marker);
            const isSecondary = marker.nationalityRole === 'secondary';
            const display = resolveMaskedMapPin(marker, pinLookup, discreetMode);
            const initials = discreetMode ? '' : extractPinInitials(display.displayName);
            const isSelected = marker.id === previewMarkerId || ownerPinId === selectedPinId;
            const isRepositioning = repositioningPin?.markerId === marker.id;
            const effectiveLat = isRepositioning ? repositioningPin.latitude : item.latitude;
            const effectiveLng = isRepositioning ? repositioningPin.longitude : item.longitude;
            const left = projectLngToPercent(effectiveLng);
            const top = projectLatToPercent(effectiveLat);
            const spiderOffset =
              !isRepositioning && item.isSpiderfied ? item.spiderfyOffsetPx : undefined;
            const anchorLeft = projectLngToPercent(item.originLongitude ?? effectiveLng);
            const anchorTop = projectLatToPercent(item.originLatitude ?? effectiveLat);
            const resolvedDisplayCity = display.isMasked
              ? display.displayCity
              : marker.city || display.displayCity;
            const baseAriaLabel = discreetMode
              ? `${marker.city}`
              : `${initials} — ${resolvedDisplayCity}`;
            return (
              <button
                key={marker.id}
                type="button"
                data-testid={`fallback-pin-${marker.id}`}
                data-pin-id={ownerPinId}
                data-nationality-role={isSecondary ? 'secondary' : 'primary'}
                data-pin-shape="teardrop"
                data-spiderfied={String(Boolean(item.isSpiderfied))}
                data-repositioning={String(isRepositioning)}
                data-lat={String(effectiveLat)}
                data-lng={String(effectiveLng)}
                data-resolved-city={marker.city}
                aria-label={
                  isSecondary
                    ? t('map.secondaryPinAria', { label: baseAriaLabel })
                    : baseAriaLabel
                }
                onPointerDown={(e) =>
                  startPinLongPress(
                    e.nativeEvent,
                    marker.id,
                    ownerPinId,
                    effectiveLat,
                    effectiveLng,
                  )
                }
                onMouseDown={(e) =>
                  startPinLongPress(
                    e.nativeEvent,
                    marker.id,
                    ownerPinId,
                    effectiveLat,
                    effectiveLng,
                  )
                }
                onTouchStart={(e) =>
                  startPinLongPress(
                    e.nativeEvent,
                    marker.id,
                    ownerPinId,
                    effectiveLat,
                    effectiveLng,
                  )
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextPinClickRef.current === marker.id) {
                    suppressNextPinClickRef.current = null;
                    return;
                  }
                  if (repositioningPinRef.current) {
                    return;
                  }
                  lastHandledSelectedPinIdRef.current = ownerPinId;
                  setPreviewMarkerId(marker.id);
                  onSelectMarker(ownerPinId);
                }}
                style={
                  spiderOffset
                    ? {
                        left: `${anchorLeft}%`,
                        top: `${anchorTop}%`,
                        transform: `translate(calc(-50% + ${spiderOffset.x}px), calc(-100% + ${spiderOffset.y}px))`,
                      }
                    : { left: `${left}%`, top: `${top}%` }
                }
                className={`group absolute inline-flex select-none touch-none flex-col items-center transition-transform ${
                  spiderOffset ? '' : '-translate-x-1/2 -translate-y-full'
                } ${
                  isRepositioning
                    ? 'z-30 scale-125 cursor-grabbing'
                    : isSelected
                      ? 'z-20 scale-110 hover:scale-115'
                      : 'z-10 hover:scale-105'
                }`}
              >
                <span
                  className={`relative z-10 inline-flex items-center justify-center gap-1 rounded-full border-2 text-xs font-bold leading-none shadow-xl shadow-black/85 ${
                    initials ? 'px-2.5 py-1.5' : 'h-8 w-8 p-0'
                  } ${
                    isRepositioning
                      ? 'border-red-400 bg-red-600 text-white ring-4 ring-red-500/45 shadow-red-600/50'
                      : isSelected
                        ? 'border-white bg-white text-black'
                        : isSecondary
                          ? 'border-red-500/85 bg-[#111111]/95 text-white'
                          : 'border-white/80 bg-[#111111]/95 text-white'
                  }`}
                >
                  <span aria-hidden="true" className="text-sm leading-none">
                    {getCountryFlag(marker.nationalityCode)}
                  </span>
                  {initials && (
                    <span className="tracking-wide uppercase">{initials}</span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className={`-mt-[5px] h-2.5 w-2.5 rotate-45 border-r-2 border-b-2 shadow-md ${
                    isRepositioning
                      ? 'border-red-400 bg-red-600'
                      : isSelected
                        ? 'border-white bg-white'
                        : isSecondary
                          ? 'border-red-500/85 bg-[#111111]'
                          : 'border-white/80 bg-[#111111]'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`mt-0.5 rounded-full shadow shadow-black ${
                    isRepositioning
                      ? 'h-2 w-2 bg-red-500 ring-2 ring-white/80'
                      : isSecondary
                        ? 'h-1.5 w-1.5 bg-red-500'
                        : 'h-1.5 w-1.5 bg-white/80'
                  }`}
                />
              </button>
            );
          })}

          <div className="pointer-events-none relative z-10 mx-6 max-w-xs rounded-2xl border border-white/15 bg-[#111111]/90 px-4 py-3 text-center backdrop-blur">
            <p className="text-xs font-semibold text-white">{t('map.fallbackTitle')}</p>
            <p className="mt-1 text-[11px] text-neutral-400">
              {t('map.fallbackSubtitleBefore')}{' '}
              <code className="font-mono text-neutral-200">VITE_MAPBOX_ACCESS_TOKEN</code>{' '}
              {t('map.fallbackSubtitleAfter')}
            </p>
          </div>
        </div>
      )}

      {/* Compact Monochrome City & Nationality Scope Filter Pill with Hide/Show Toggle */}
      <div
        data-testid="map-city-filter"
        className="absolute top-3 right-3 left-3 z-20 flex w-fit max-w-[calc(100%-1.5rem)] min-w-0 flex-wrap items-center gap-1.5 overflow-hidden rounded-xl border border-white/15 bg-[#111111]/90 px-2 py-1.5 shadow-xl shadow-black/60 backdrop-blur-md"
      >
        <button
          type="button"
          data-testid="map-filters-toggle"
          aria-expanded={filtersVisible}
          aria-controls="map-filters-controls"
          aria-label={t('map.toggleFiltersAria')}
          onClick={() => setFiltersVisible((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/20 bg-black/80 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
        >
          <SlidersHorizontal className="h-3 w-3 text-neutral-300" aria-hidden="true" />
          <span>{filtersVisible ? t('map.hideFilters') : t('map.showFilters')}</span>
          {!filtersVisible && (hasActiveCityFilter || activeNationalityScope !== 'main') && (
            <span
              data-testid="map-filters-active-dot"
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-red-500"
            />
          )}
        </button>

        {filtersVisible && (
          <div
            id="map-filters-controls"
            data-testid="map-filters-controls"
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-neutral-300" aria-hidden="true" />
            <select
              data-testid="map-city-dimension"
              aria-label={t('cityFilter.dimensionAria')}
              value={activeCityFilter.dimension}
              onChange={(e) => {
                const nextDimension = e.target.value as CityFilterDimension;
                const nextOptions = getCityOptionsForDimension(scopedMarkers, nextDimension);
                const normalizedCurrent = normalizeGeoText(activeCityFilter.city);
                const keepCity =
                  nextOptions.find((option) => normalizeGeoText(option) === normalizedCurrent) ??
                  '';
                updateCityFilter({ dimension: nextDimension, city: keepCity });
              }}
              className="min-w-0 max-w-full shrink truncate rounded-lg border border-white/15 bg-black/80 px-2 py-1 text-[11px] font-medium text-white focus-visible:outline-2 focus-visible:outline-white"
            >
              <option value="all">{t('cityFilter.allCities')}</option>
              <option value="birthCity">{t('cityFilter.bornIn')}</option>
              <option value="livingCity">{t('cityFilter.livesIn')}</option>
              <option value="metCity">{t('cityFilter.metIn')}</option>
            </select>

            <select
              data-testid="map-city-value"
              aria-label={t('cityFilter.cityAria')}
              value={resolvedSelectedCity}
              onChange={(e) =>
                updateCityFilter({
                  ...activeCityFilter,
                  city: e.target.value,
                })
              }
              className="min-w-0 max-w-[min(100%,140px)] shrink truncate rounded-lg border border-white/15 bg-black/80 px-2 py-1 text-[11px] font-medium text-white focus-visible:outline-2 focus-visible:outline-white"
            >
              <option value="">{t('cityFilter.allValues')}</option>
              {cityFilterOptions.map((cityName) => (
                <option key={cityName} value={cityName}>
                  {cityName}
                </option>
              ))}
            </select>

            <select
              data-testid="map-nationality-scope"
              aria-label={t('map.nationalityScopeAria')}
              value={activeNationalityScope}
              onChange={(e) => updateNationalityScope(e.target.value as MapNationalityScope)}
              className="min-w-0 max-w-[min(100%,170px)] shrink truncate rounded-lg border border-white/15 bg-black/80 px-2 py-1 text-[11px] font-medium text-white focus-visible:outline-2 focus-visible:outline-white"
            >
              <option value="main">{t('map.nationalityScopeMain')}</option>
              <option value="main_and_second">{t('map.nationalityScopeMainAndSecond')}</option>
            </select>

            {hasActiveCityFilter && (
              <button
                type="button"
                data-testid="map-city-filter-clear"
                aria-label={t('cityFilter.clearAria')}
                onClick={() => updateCityFilter(EMPTY_CITY_FILTER)}
                className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                {t('cityFilter.clear')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Pin Repositioning Status Banner */}
      {repositioningPin && (
        <div
          role="status"
          data-testid="map-reposition-banner"
          className="absolute bottom-[calc(max(1rem,env(safe-area-inset-bottom,0px))+var(--dd-vv-bottom,0px)+9.25rem)] left-1/2 z-30 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-red-500/70 bg-[#111111]/95 px-3 py-1.5 text-[11px] font-medium text-white shadow-2xl shadow-black/80 backdrop-blur-md"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500"
          />
          <span className="truncate">{t('map.repositioningBanner')}</span>
          <button
            type="button"
            data-testid="map-reposition-cancel"
            aria-label={t('map.repositioningCancelAria')}
            onClick={cancelRepositioning}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Compact Square Contact Card Preview on Pin Tap */}
      {previewMarker && (() => {
        const ownerPinId = getMarkerPinId(previewMarker);
        const previewDisplay = resolveMaskedMapPin(previewMarker, pinLookup, discreetMode);
        const previewInitials = discreetMode ? '' : extractPinInitials(previewDisplay.displayName);
        return (
          <MapPinPreviewCard
            marker={previewMarker}
            display={previewDisplay}
            pin={pinLookup.get(ownerPinId) ?? null}
            discreetMode={discreetMode}
            initials={previewInitials}
            onClose={() => setPreviewMarkerId(null)}
            onEdit={
              onEditPin
                ? () => {
                    setPreviewMarkerId(null);
                    onEditPin(ownerPinId);
                  }
                : undefined
            }
          />
        );
      })()}

      {/* Floating Bottom-Right Monochrome Controls (3D toggle above +/- zoom & recenter) */}
      <MapFloatingControls
        show3DBuildings={show3DBuildings}
        isZoomedIn={liveZoom >= 4}
        onToggle3DBuildings={handleToggle3DBuildings}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onLocateOrRecenter={handleLocateOrRecenter}
      />
    </section>
  );
}
