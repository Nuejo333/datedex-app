/**
 * @module features/map/__tests__/DatedexMap.test
 * Vitest unit and integration test suite verifying Datédex Mapbox GL v3 monochrome overrides,
 * space fog, 3D building fill-extrusion (minzoom 14), auto-pitch lifecycle (>15 -> 55°, <13.5 -> 0°),
 * pointer-anchored map pins (flag + initials only, zero score), proximity clustering with
 * zoom-to-expand, removal of search/drop-pin/manual-coord/search-area controls, Discreet mode,
 * and map.remove() cleanup.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapMarker } from '../../../domain/map/types';
import type { DecryptedPin } from '../../../domain/models/pin';
import {
  BUILDINGS_3D_LAYER_ID,
  DEFAULT_GLOBE_ZOOM,
  MONOCHROME_BASE_STYLE,
  MONOCHROME_FOG_SPEC,
  MONOCHROME_LAND_COLOR_EXPRESSION,
  MONOCHROME_WATER_COLOR_EXPRESSION,
} from '../utils/monochromeStyle';

type EventHandler = (event?: unknown) => void;

interface MockMapInstance {
  options: Record<string, unknown>;
  handlers: Map<string, Set<EventHandler>>;
  layers: Map<string, unknown>;
  zoomValue: number;
  pitchValue: number;
  centerValue: { lat: number; lng: number };
  projectionValue: { name: string };
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  emit: (event: string, payload?: unknown) => void;
  getStyle: ReturnType<typeof vi.fn>;
  getLayer: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  setPaintProperty: ReturnType<typeof vi.fn>;
  setLayoutProperty: ReturnType<typeof vi.fn>;
  setFog: ReturnType<typeof vi.fn>;
  setLights: ReturnType<typeof vi.fn>;
  getZoom: ReturnType<typeof vi.fn>;
  getPitch: ReturnType<typeof vi.fn>;
  getCenter: ReturnType<typeof vi.fn>;
  getProjection: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  flyTo: ReturnType<typeof vi.fn>;
  zoomIn: ReturnType<typeof vi.fn>;
  zoomOut: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  unproject: ReturnType<typeof vi.fn>;
  dragPan: {
    enable: ReturnType<typeof vi.fn>;
    disable: ReturnType<typeof vi.fn>;
  };
  remove: ReturnType<typeof vi.fn>;
}

interface MockMarkerInstance {
  element: HTMLElement;
  anchor: string | undefined;
  occludedOpacity: number | undefined;
  lngLat: [number, number] | null;
  setLngLat: ReturnType<typeof vi.fn>;
  addTo: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

const mapMockState = vi.hoisted(() => ({
  createdMaps: [] as MockMapInstance[],
  createdMarkers: [] as MockMarkerInstance[],
  accessToken: '',
}));

vi.mock('mapbox-gl', () => {
  class MockMap {
    options: Record<string, unknown>;
    handlers = new Map<string, Set<EventHandler>>();
    layers = new Map<string, unknown>();
    zoomValue: number;
    pitchValue: number;
    centerValue: { lat: number; lng: number };
    projectionValue: { name: string };

    constructor(options: Record<string, unknown>) {
      this.options = options;
      this.zoomValue = typeof options.zoom === 'number' ? options.zoom : 1.8;
      this.pitchValue = typeof options.pitch === 'number' ? options.pitch : 0;
      const centerOpt = options.center as [number, number] | undefined;
      this.centerValue = centerOpt
        ? { lng: centerOpt[0], lat: centerOpt[1] }
        : { lat: 48.8566, lng: 2.3522 };
      this.projectionValue = {
        name: typeof options.projection === 'string' ? options.projection : 'globe',
      };
      mapMockState.createdMaps.push(this as unknown as MockMapInstance);
    }

    on = vi.fn((event: string, handler: EventHandler) => {
      const bucket = this.handlers.get(event) ?? new Set<EventHandler>();
      bucket.add(handler);
      this.handlers.set(event, bucket);
      return this;
    });

    off = vi.fn((event: string, handler: EventHandler) => {
      this.handlers.get(event)?.delete(handler);
      return this;
    });

    emit = (event: string, payload?: unknown): void => {
      const bucket = this.handlers.get(event);
      if (!bucket) return;
      for (const fn of bucket) {
        fn(payload);
      }
    };

    getStyle = vi.fn(() => ({
      layers: [
        { id: 'land', type: 'background' },
        { id: 'water', type: 'fill' },
        { id: 'waterway', type: 'line' },
        { id: 'landuse', type: 'fill' },
        { id: 'road-primary', type: 'line' },
        { id: 'road-street', type: 'line' },
        { id: 'admin-0-boundary', type: 'line' },
        { id: 'poi-label', type: 'symbol', layout: { 'icon-image': 'cafe-15', 'text-field': ['get', 'name'] } },
        { id: 'road-number-shield', type: 'symbol', layout: { 'icon-image': 'us-interstate' } },
        { id: 'settlement-major-label', type: 'symbol', layout: { 'text-field': ['get', 'name'] } },
      ],
    }));

    getLayer = vi.fn((id: string) => this.layers.get(id));

    addLayer = vi.fn((layer: { id: string }) => {
      this.layers.set(layer.id, layer);
      return this;
    });

    setPaintProperty = vi.fn();
    setLayoutProperty = vi.fn();
    setFog = vi.fn();
    setLights = vi.fn();
    getZoom = vi.fn(() => this.zoomValue);
    getPitch = vi.fn(() => this.pitchValue);
    getCenter = vi.fn(() => this.centerValue);
    getProjection = vi.fn(() => this.projectionValue);

    easeTo = vi.fn((opts: { pitch?: number }) => {
      if (typeof opts.pitch === 'number') {
        this.pitchValue = opts.pitch;
      }
      return this;
    });

    flyTo = vi.fn((opts?: { zoom?: number }) => {
      if (opts && typeof opts.zoom === 'number') {
        this.zoomValue = opts.zoom;
      }
      return this;
    });
    zoomIn = vi.fn();
    zoomOut = vi.fn();
    resize = vi.fn();
    unproject = vi.fn((point: [number, number]) => ({
      lng: Number((point[0] * 0.1 - 10).toFixed(5)),
      lat: Number((55 - point[1] * 0.1).toFixed(5)),
    }));
    dragPan = {
      enable: vi.fn(),
      disable: vi.fn(),
    };
    remove = vi.fn();
  }

  class MockMarker {
    element: HTMLElement;
    anchor: string | undefined;
    occludedOpacity: number | undefined;
    lngLat: [number, number] | null = null;

    constructor(options?: { element?: HTMLElement; anchor?: string; occludedOpacity?: number }) {
      this.element = options?.element ?? document.createElement('div');
      this.anchor = options?.anchor;
      this.occludedOpacity = options?.occludedOpacity;
      mapMockState.createdMarkers.push(this as unknown as MockMarkerInstance);
    }

    setLngLat = vi.fn((coords: [number, number]) => {
      this.lngLat = coords;
      return this;
    });

    addTo = vi.fn(() => {
      document.body.appendChild(this.element);
      return this;
    });

    remove = vi.fn(() => {
      this.element.remove();
      return this;
    });
  }

  const defaultExport = {
    get accessToken(): string {
      return mapMockState.accessToken;
    },
    set accessToken(value: string) {
      mapMockState.accessToken = value;
    },
    Map: MockMap,
    Marker: MockMarker,
  };

  return {
    default: defaultExport,
    Map: MockMap,
    Marker: MockMarker,
  };
});

import {
  DatedexMap,
  MAP_LONG_PRESS_DURATION_MS,
  clusterMapMarkers,
  extractPinInitials,
  spiderfyCoLocatedPins,
} from '../components/DatedexMap';

const SAMPLE_PINS: DecryptedPin[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Julia Vance',
    age: 26,
    nationalityCode: 'DE',
    city: 'Milan',
    birthCity: 'Milan',
    livingCity: 'London',
    metCity: 'Lisbon',
    latitude: 45.4642,
    longitude: 9.19,
    rating: 4.5,
    relationshipStatus: 'dating',
    intimacyLevel: 'kiss',
    metChannel: 'Hinge',
    dateMet: '2026-05-10',
    notes: 'Brera espresso',
    vaultLocked: false,
    vaultAlias: 'Milan Espresso',
    photoDataUrl: 'data:image/webp;base64,AAAA',
    photoStoragePath: null,
    createdAt: '2026-05-10T10:00:00Z',
    updatedAt: '2026-05-10T10:00:00Z',
    deletedAt: null,
    syncPending: false,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Sofia',
    age: 25,
    nationalityCode: 'IT',
    city: 'Rome',
    birthCity: 'Rome',
    livingCity: 'Milan',
    metCity: 'Madrid',
    latitude: 41.9028,
    longitude: 12.4964,
    rating: 5.0,
    relationshipStatus: 'first_date',
    intimacyLevel: 'none',
    metChannel: 'IRL',
    dateMet: '2026-06-01',
    notes: 'Trastevere gelato',
    vaultLocked: false,
    vaultAlias: '',
    photoDataUrl: null,
    photoStoragePath: null,
    createdAt: '2026-06-01T10:00:00Z',
    updatedAt: '2026-06-01T10:00:00Z',
    deletedAt: null,
    syncPending: false,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Elena Moreau',
    age: 28,
    nationalityCode: 'FR',
    city: 'Paris',
    birthCity: 'Lyon',
    livingCity: 'Paris',
    metCity: 'Lisbon',
    latitude: 48.8566,
    longitude: 2.3522,
    rating: 5.0,
    relationshipStatus: 'exclusive',
    intimacyLevel: 'home_run',
    metChannel: 'IRL',
    dateMet: '2026-06-14',
    notes: 'Marais gallery',
    vaultLocked: true,
    vaultAlias: 'Marais Velvet',
    photoDataUrl: 'data:image/webp;base64,BBBB',
    photoStoragePath: null,
    createdAt: '2026-06-14T10:00:00Z',
    updatedAt: '2026-06-14T10:00:00Z',
    deletedAt: null,
    syncPending: false,
  },
];

const SAMPLE_MARKERS: MapMarker[] = SAMPLE_PINS.map((pin) => ({
  id: pin.id,
  label: pin.name,
  city: pin.city,
  birthCity: pin.birthCity,
  livingCity: pin.livingCity,
  metCity: pin.metCity,
  nationalityCode: pin.nationalityCode,
  latitude: pin.latitude,
  longitude: pin.longitude,
  rating: pin.rating,
  isVaultLocked: pin.vaultLocked,
}));

function latestMap(): MockMapInstance {
  const map = mapMockState.createdMaps[mapMockState.createdMaps.length - 1];
  if (!map) {
    throw new Error('Expected a mock Mapbox instance to be initialized');
  }
  return map;
}

describe('DatedexMap (Mapbox GL v3 Monochrome 3D-to-2D-to-3D)', () => {
  beforeEach(() => {
    mapMockState.createdMaps = [];
    mapMockState.createdMarkers = [];
    mapMockState.accessToken = '';
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'pk.test_public_token_for_vitest');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('extracts 1- or 2-letter uppercase initials cleanly from single and multi-word names', () => {
    expect(extractPinInitials('Julia Vance')).toBe('JV');
    expect(extractPinInitials('Julia')).toBe('J');
    expect(extractPinInitials('  ana maria silva  ')).toBe('AS');
    expect(extractPinInitials('')).toBe('');
  });

  it('renders graceful monochrome fallback when VITE_MAPBOX_ACCESS_TOKEN is missing', () => {
    vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', '');

    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 20, longitude: 0, zoom: DEFAULT_GLOBE_ZOOM }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    expect(screen.getByTestId('mapbox-missing-token-fallback')).toBeInTheDocument();
    expect(screen.getByText(/VITE_MAPBOX_ACCESS_TOKEN/)).toBeInTheDocument();
    expect(mapMockState.createdMaps).toHaveLength(0);
  });

  it('initializes globe projection, applies strict monochrome overrides, setFog, directional lights, and minzoom 14 3D buildings on style.load', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 20, longitude: 0, zoom: DEFAULT_GLOBE_ZOOM }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();
    expect(map.options).toMatchObject({
      style: MONOCHROME_BASE_STYLE,
      projection: 'globe',
      zoom: 1.8,
      pitch: 0,
      bearing: 0,
      dragRotate: true,
      pitchWithRotate: true,
      touchPitch: true,
      touchZoomRotate: true,
    });

    // Trigger Mapbox style.load lifecycle event
    map.emit('style.load');

    // Space fog atmosphere & lights
    expect(map.setFog).toHaveBeenCalledWith(MONOCHROME_FOG_SPEC);
    expect(map.setLights).toHaveBeenCalled();

    // Grayscale overrides for land, water, roads, borders, and labels
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      'land',
      'background-color',
      MONOCHROME_LAND_COLOR_EXPRESSION,
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      'water',
      'fill-color',
      MONOCHROME_WATER_COLOR_EXPRESSION,
    );
    expect(map.setPaintProperty).toHaveBeenCalledWith('waterway', 'line-color', '#0a0a0a');
    expect(map.setPaintProperty).toHaveBeenCalledWith('road-primary', 'line-color', '#707070');
    expect(map.setPaintProperty).toHaveBeenCalledWith('road-street', 'line-color', '#555555');
    expect(map.setPaintProperty).toHaveBeenCalledWith('admin-0-boundary', 'line-color', '#666666');
    expect(map.setPaintProperty).toHaveBeenCalledWith(
      'settlement-major-label',
      'text-color',
      '#888888',
    );

    // Commercial POIs and highway shields hidden
    expect(map.setLayoutProperty).toHaveBeenCalledWith('poi-label', 'visibility', 'none');
    expect(map.setLayoutProperty).toHaveBeenCalledWith('road-number-shield', 'visibility', 'none');

    // 3D fill-extrusion layer mounted with minzoom 14 and matte #333333 color below labels
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: BUILDINGS_3D_LAYER_ID,
        source: 'composite',
        'source-layer': 'building',
        filter: ['==', 'extrude', 'true'],
        type: 'fill-extrusion',
        minzoom: 14,
        paint: expect.objectContaining({
          'fill-extrusion-color': '#333333',
        }),
      }),
      'settlement-major-label',
    );
  });

  it('auto-eases pitch to 55° above zoom 15, eases back to 0° below zoom 13.5, and respects manual pitch override', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 48.8566, longitude: 2.3522, zoom: 12 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();

    act(() => {
      map.zoomValue = 15.4;
      map.pitchValue = 0;
      map.emit('zoom');
    });
    expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ pitch: 55 }));

    act(() => {
      map.emit('moveend');
    });
    map.easeTo.mockClear();

    act(() => {
      map.zoomValue = 13.0;
      map.pitchValue = 55;
      map.emit('zoom');
    });
    expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ pitch: 0 }));

    act(() => {
      map.emit('moveend');
    });
    map.easeTo.mockClear();

    act(() => {
      map.emit('pitchstart', { originalEvent: new MouseEvent('mousedown') });
      map.zoomValue = 16.0;
      map.pitchValue = 25;
      map.emit('zoom');
    });
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it('omits search bar, Drop Pin, manual coordinates, and Search this area while keeping 3D toggle and zoom controls intact', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 48.8566, longitude: 2.3522, zoom: 12 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();

    // Removed controls must be completely absent
    expect(screen.queryByTestId('map-top-toolbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Fly to city/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Drop Pin/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Toggle drop pin mode/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Manual latitude and longitude/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Search this area/i })).not.toBeInTheDocument();

    // 3D toggle above +/- zoom controls and recenter button remain intact and functional
    act(() => {
      map.emit('style.load');
    });
    const toggle3DBtn = screen.getByRole('button', { name: 'Disable 3D buildings' });
    fireEvent.click(toggle3DBtn);
    expect(map.setLayoutProperty).toHaveBeenCalledWith(BUILDINGS_3D_LAYER_ID, 'visibility', 'none');
    expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ pitch: 0 }));

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(map.zoomIn).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(map.zoomOut).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Recenter to 3D globe' }));
    expect(map.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ zoom: DEFAULT_GLOBE_ZOOM, pitch: 0, bearing: 0 }),
    );
  });

  it('renders single pins as pointer-anchored map pins with flag + initials only (no score) and hides initials in Discreet mode', () => {
    const { rerender } = render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    // Every individual marker uses bottom anchor for its pin tip
    expect(mapMockState.createdMarkers.every((m) => m.anchor === 'bottom')).toBe(true);

    // "Julia Vance" -> DE flag + "JV", NO full name, NO avatar img, NO score
    const juliaPin = screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`);
    expect(juliaPin).toHaveAttribute('data-pin-shape', 'teardrop');
    expect(juliaPin).toHaveTextContent('🇩🇪');
    expect(juliaPin).toHaveTextContent('JV');
    expect(juliaPin).not.toHaveTextContent('Julia');
    expect(juliaPin).not.toHaveTextContent('★');
    expect(juliaPin).not.toHaveTextContent('4.5');
    expect(juliaPin.querySelector('img')).toBeNull();

    // Single-word "Sofia" -> IT flag + "S", NO score
    const sofiaPin = screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`);
    expect(sofiaPin).toHaveTextContent('🇮🇹');
    expect(sofiaPin).toHaveTextContent('S');
    expect(sofiaPin).not.toHaveTextContent('Sofia');
    expect(sofiaPin).not.toHaveTextContent('5.0');

    // Vault-locked "Elena Moreau" (vaultAlias: "Marais Velvet") -> FR flag + "MV", NO real name/score
    const elenaPin = screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`);
    expect(elenaPin).toHaveTextContent('🇫🇷');
    expect(elenaPin).toHaveTextContent('MV');
    expect(elenaPin).not.toHaveTextContent('EM');
    expect(elenaPin).not.toHaveTextContent('Elena');
    expect(elenaPin).not.toHaveTextContent('★');

    // Discreet mode hides initials on map pins while keeping flags visible (and still zero score)
    rerender(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={true}
        viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const discreetJulia = screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`);
    expect(discreetJulia).toHaveTextContent('🇩🇪');
    expect(discreetJulia).not.toHaveTextContent('JV');
    expect(discreetJulia).not.toHaveTextContent('★');
    expect(discreetJulia).not.toHaveTextContent('4.5');
  });

  it('clusters nearby pins with aggregated flags + count and expands into individual pins when clicked', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 20, longitude: 0, zoom: 1.8 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();

    // Milan, Rome, and Paris cluster into a single pin of 3 at globe zoom 1.8
    const clusterBtn = screen.getByTestId('map-cluster-3');
    expect(clusterBtn).toHaveAttribute('data-pin-shape', 'cluster-teardrop');
    expect(clusterBtn).toHaveTextContent('🇩🇪');
    expect(clusterBtn).toHaveTextContent('🇮🇹');
    expect(clusterBtn).toHaveTextContent('🇫🇷');
    expect(clusterBtn).toHaveTextContent('3');

    // Milan (45.4642, 9.19), Rome (41.9028, 12.4964), and Elena's birthCity Lyon (45.764, 4.8357)
    const expectedCenterLng = (9.19 + 12.4964 + 4.8357) / 3;
    const expectedCenterLat = (45.4642 + 41.9028 + 45.764) / 3;

    // Clicking the cluster flies toward the cluster center at an expansion zoom
    fireEvent.click(clusterBtn);
    expect(map.flyTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [
          expect.closeTo(expectedCenterLng, 4),
          expect.closeTo(expectedCenterLat, 4),
        ],
        zoom: expect.any(Number),
      }),
    );

    const flyToArg = map.flyTo.mock.calls[0]?.[0] as { zoom: number } | undefined;
    expect(flyToArg?.zoom ?? 0).toBeGreaterThanOrEqual(6);

    // Simulating the resulting zoom/moveend expands the cluster into 3 individual pins
    act(() => {
      map.emit('moveend');
    });

    expect(screen.queryByTestId('map-cluster-3')).not.toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toHaveTextContent('JV');
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toHaveTextContent('S');
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toHaveTextContent('MV');
  });

  it('removes all listeners, clears markers, and calls map.remove() on unmount', () => {
    const { unmount } = render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();
    const mountedMarkers = [...mapMockState.createdMarkers];
    expect(mountedMarkers).toHaveLength(3);

    unmount();

    expect(map.off).toHaveBeenCalledWith('style.load', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('pitchstart', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('zoom', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('move', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('render', expect.any(Function));
    expect(map.off).toHaveBeenCalledWith('moveend', expect.any(Function));
    expect(map.remove).toHaveBeenCalledTimes(1);

    for (const marker of mountedMarkers) {
      expect(marker.remove).toHaveBeenCalled();
    }
  });

  it('filters map pins by birthCity, livingCity, and metCity and resets via Clear without adding a searchbox', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeInTheDocument();

    const dimensionSelect = screen.getByTestId('map-city-dimension');
    const citySelect = screen.getByTestId('map-city-value');

    // Filter by Born in Lyon -> only Elena Moreau ("MV") remains
    fireEvent.change(dimensionSelect, { target: { value: 'birthCity' } });
    fireEvent.change(citySelect, { target: { value: 'Lyon' } });
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeInTheDocument();

    // Filter by Met in Madrid -> only Sofia remains
    fireEvent.change(dimensionSelect, { target: { value: 'metCity' } });
    fireEvent.change(citySelect, { target: { value: 'Madrid' } });
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).not.toBeInTheDocument();

    // Filter by Lives in London -> only Julia Vance remains
    fireEvent.change(dimensionSelect, { target: { value: 'livingCity' } });
    fireEvent.change(citySelect, { target: { value: 'London' } });
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).not.toBeInTheDocument();

    // Clear resets all 3 pins
    fireEvent.click(screen.getByTestId('map-city-filter-clear'));
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeInTheDocument();
  });

  it('disaggregates co-located pins into a circular ring at max zoom so every overlapping pin is clickable', () => {
    const olbiaLat = 40.9236;
    const olbiaLng = 9.4964;
    const coLocatedMarkers: MapMarker[] = [
      {
        id: 'olbia-1',
        label: 'Sofia Rossi',
        city: 'Olbia',
        birthCity: 'Olbia',
        nationalityCode: 'IT',
        latitude: olbiaLat,
        longitude: olbiaLng,
        rating: 4.5,
        isVaultLocked: false,
      },
      {
        id: 'olbia-2',
        label: 'Chiara Serra',
        city: 'Olbia',
        birthCity: 'Olbia',
        nationalityCode: 'IT',
        latitude: olbiaLat,
        longitude: olbiaLng,
        rating: 4.5,
        isVaultLocked: false,
      },
      {
        id: 'olbia-3',
        label: 'Giulia Mura',
        city: 'Olbia',
        birthCity: 'Olbia',
        nationalityCode: 'IT',
        latitude: olbiaLat,
        longitude: olbiaLng,
        rating: 5,
        isVaultLocked: false,
      },
    ];

    // Below zoom 15 they cluster into 1 cluster pin
    const lowZoom = clusterMapMarkers(coLocatedMarkers, 10);
    expect(lowZoom).toHaveLength(1);
    expect(lowZoom[0]?.type).toBe('cluster');

    // At max zoom (16), spiderfy spreads them into 3 distinct points in a circle around Olbia
    const spiderfied = spiderfyCoLocatedPins(coLocatedMarkers, 16);
    expect(spiderfied).toHaveLength(3);
    expect(spiderfied.every((item) => item.isSpiderfied)).toBe(true);

    // Every spiderfied point is offset away from the center and distinct from every other pin
    const cosLat = Math.cos((olbiaLat * Math.PI) / 180);
    const radii = spiderfied.map((item) =>
      Math.hypot(item.latitude - olbiaLat, (item.longitude - olbiaLng) * cosLat),
    );
    expect(radii[0]).toBeGreaterThan(0.0002);
    expect(radii[0]).toBeCloseTo(radii[1]!, 5);
    expect(radii[1]).toBeCloseTo(radii[2]!, 5);

    const uniqueCoords = new Set(spiderfied.map((p) => `${p.latitude},${p.longitude}`));
    expect(uniqueCoords.size).toBe(3);

    // Clicking each spiderfied marker in the rendered map invokes onSelectMarker for its own ID
    const onSelectMarker = vi.fn();
    render(
      <DatedexMap
        markers={coLocatedMarkers}
        discreetMode={false}
        viewport={{ latitude: olbiaLat, longitude: olbiaLng, zoom: 16 }}
        onViewportChange={vi.fn()}
        onSelectMarker={onSelectMarker}
        onMapClick={vi.fn()}
      />,
    );

    for (const marker of coLocatedMarkers) {
      const btn = screen.getByTestId(`map-pin-${marker.id}`);
      expect(btn).toHaveAttribute('data-spiderfied', 'true');
      fireEvent.click(btn);
    }
    expect(onSelectMarker).toHaveBeenCalledTimes(3);
    expect(onSelectMarker).toHaveBeenNthCalledWith(1, 'olbia-1');
    expect(onSelectMarker).toHaveBeenNthCalledWith(2, 'olbia-2');
    expect(onSelectMarker).toHaveBeenNthCalledWith(3, 'olbia-3');
  });

  it('enriches marker city metadata from full pins and filters Born in, Lives in, and Met in accurately inside a full-viewport container', () => {
    const markersMissingCities: MapMarker[] = SAMPLE_MARKERS.map((marker) => ({
      ...marker,
      birthCity: '',
      livingCity: '',
      metCity: '',
    }));

    render(
      <DatedexMap
        markers={markersMissingCities}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 46, longitude: 8, zoom: 15 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const mapSection = screen.getByTestId('datedex-map-section');
    expect(mapSection.className).toContain('h-full');
    expect(mapSection.className).toContain('flex-1');
    expect(mapSection.className).toContain('min-h-0');
    expect(mapSection.className).toContain('overflow-hidden');

    // Born in -> Lyon matches only Elena Moreau
    fireEvent.change(screen.getByTestId('map-city-dimension'), { target: { value: 'birthCity' } });
    fireEvent.change(screen.getByTestId('map-city-value'), { target: { value: 'Lyon' } });
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeNull();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeNull();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeInTheDocument();

    // Lives in -> London matches only Julia Vance
    fireEvent.change(screen.getByTestId('map-city-dimension'), { target: { value: 'livingCity' } });
    fireEvent.change(screen.getByTestId('map-city-value'), { target: { value: 'London' } });
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeNull();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeNull();

    // Met in -> Madrid matches only Sofia
    fireEvent.change(screen.getByTestId('map-city-dimension'), { target: { value: 'metCity' } });
    fireEvent.change(screen.getByTestId('map-city-value'), { target: { value: 'Madrid' } });
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeNull();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeNull();

    // Clearing filter restores all 3 markers
    fireEvent.click(screen.getByTestId('map-city-filter-clear'));
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[2]!.id}`)).toBeInTheDocument();
  });

  it('opens a compact square contact preview card on pin click, supports Edit/Close, and masks details in Discreet mode', () => {
    const onEditPin = vi.fn();
    const { rerender } = render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 46, longitude: 8, zoom: 15 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onEditPin={onEditPin}
        onMapClick={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('map-pin-preview-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`));
    const card = screen.getByTestId('map-pin-preview-card');
    expect(card.tagName).toBe('ARTICLE');
    expect(card.className).toContain('aspect-square');
    expect(card).toHaveTextContent('Julia Vance');
    expect(card).toHaveTextContent('Milan');
    expect(card).toHaveTextContent('London');
    expect(card).toHaveTextContent('Lisbon');
    expect(screen.getByTestId('map-preview-rating')).toHaveTextContent('9.0/10');

    // Quick edit action fires onEditPin and closes card
    fireEvent.click(screen.getByTestId('map-preview-open-edit'));
    expect(onEditPin).toHaveBeenCalledWith(SAMPLE_PINS[0]!.id);
    expect(screen.queryByTestId('map-pin-preview-card')).not.toBeInTheDocument();

    // In Discreet mode, opening the square preview card masks real name & cities
    rerender(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode
        viewport={{ latitude: 46, longitude: 8, zoom: 15 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onEditPin={onEditPin}
        onMapClick={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`));
    const maskedCard = screen.getByTestId('map-pin-preview-card');
    expect(maskedCard).toHaveTextContent('Milan Espresso');
    expect(maskedCard).toHaveTextContent('Private Location');
    expect(maskedCard).not.toHaveTextContent('Julia Vance');

    fireEvent.click(screen.getByTestId('map-preview-close'));
    expect(screen.queryByTestId('map-pin-preview-card')).not.toBeInTheDocument();
  });

  it('switches between Main nationality only and Main + 2nd nationality to plot 1 vs 2 pins for dual-nationality contacts', () => {
    const dualPin: DecryptedPin = {
      ...SAMPLE_PINS[0]!,
      nationalities: ['DE', 'ES'],
    };
    const singlePin: DecryptedPin = {
      ...SAMPLE_PINS[1]!,
      nationalities: ['IT'],
    };
    const twoMarkers: MapMarker[] = [dualPin, singlePin].map((pin) => ({
      id: pin.id,
      pinId: pin.id,
      nationalityRole: 'primary',
      nationalities: pin.nationalities,
      label: pin.name,
      city: pin.city,
      birthCity: pin.birthCity,
      livingCity: pin.livingCity,
      metCity: pin.metCity,
      nationalityCode: pin.nationalityCode,
      latitude: pin.latitude,
      longitude: pin.longitude,
      rating: pin.rating,
      isVaultLocked: pin.vaultLocked,
    }));

    render(
      <DatedexMap
        markers={twoMarkers}
        pins={[dualPin, singlePin]}
        discreetMode={false}
        viewport={{ latitude: 45, longitude: 5, zoom: 15 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const scopeSelect = screen.getByTestId('map-nationality-scope');
    expect((scopeSelect as HTMLSelectElement).value).toBe('main');

    // Main nationality only -> 1 pin for dualPin, 1 pin for singlePin
    expect(screen.getByTestId(`map-pin-${dualPin.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${dualPin.id}::secondary::ES`)).not.toBeInTheDocument();

    // Switch to Main + 2nd nationality -> 2 pins for dualPin (DE + ES), still 1 pin for singlePin
    fireEvent.change(scopeSelect, { target: { value: 'main_and_second' } });
    expect(screen.getByTestId(`map-pin-${dualPin.id}`)).toBeInTheDocument();
    const secondaryBtn = screen.getByTestId(`map-pin-${dualPin.id}::secondary::ES`);
    expect(secondaryBtn).toBeInTheDocument();
    expect(secondaryBtn).toHaveAttribute('data-nationality-role', 'secondary');

    // Clicking the 2nd-nationality pin opens the square preview card with the 2nd Roots badge
    fireEvent.click(secondaryBtn);
    const previewCard = screen.getByTestId('map-pin-preview-card');
    expect(previewCard).toHaveTextContent('Julia Vance');
    expect(screen.getByTestId('map-preview-secondary-badge')).toHaveTextContent('2nd Roots');

    // Filtering by Lives in -> London keeps both pins of Julia Vance and hides Sofia
    fireEvent.change(screen.getByTestId('map-city-dimension'), { target: { value: 'livingCity' } });
    fireEvent.change(screen.getByTestId('map-city-value'), { target: { value: 'London' } });
    expect(screen.getByTestId(`map-pin-${dualPin.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${dualPin.id}::secondary::ES`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${singlePin.id}`)).not.toBeInTheDocument();
  });

  it('moves pin coordinates dynamically to Hong Kong (All/Born in), Paris (Lives in), and Cannigione (Met in)', () => {
    const hkPin: DecryptedPin = {
      ...SAMPLE_PINS[0]!,
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Mei Lin',
      nationalityCode: 'HK',
      nationalities: ['HK'],
      city: 'Hong Kong',
      birthCity: '',
      livingCity: 'Paris',
      metCity: 'Cannigione',
      latitude: 22.3193,
      longitude: 114.1694,
    };

    const hkMarker: MapMarker = {
      id: hkPin.id,
      pinId: hkPin.id,
      nationalityRole: 'primary',
      nationalities: hkPin.nationalities,
      label: hkPin.name,
      city: hkPin.city,
      birthCity: hkPin.birthCity,
      livingCity: hkPin.livingCity,
      metCity: hkPin.metCity,
      nationalityCode: hkPin.nationalityCode,
      latitude: hkPin.latitude,
      longitude: hkPin.longitude,
      rating: hkPin.rating,
      isVaultLocked: false,
    };

    render(
      <DatedexMap
        markers={[hkMarker]}
        pins={[hkPin]}
        discreetMode={false}
        viewport={{ latitude: 35, longitude: 60, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const dimensionSelect = screen.getByTestId('map-city-dimension');

    // All Cities -> Hong Kong (22.3193, 114.1694)
    let pinEl = screen.getByTestId(`map-pin-${hkPin.id}`);
    expect(pinEl).toHaveAttribute('data-resolved-city', 'Hong Kong');
    expect(Number(pinEl.dataset.lat)).toBeCloseTo(22.3193, 4);
    expect(Number(pinEl.dataset.lng)).toBeCloseTo(114.1694, 4);

    // Born in -> still Hong Kong (Main Roots capital fallback when birthCity is empty)
    fireEvent.change(dimensionSelect, { target: { value: 'birthCity' } });
    pinEl = screen.getByTestId(`map-pin-${hkPin.id}`);
    expect(pinEl).toHaveAttribute('data-resolved-city', 'Hong Kong');
    expect(Number(pinEl.dataset.lat)).toBeCloseTo(22.3193, 4);
    expect(Number(pinEl.dataset.lng)).toBeCloseTo(114.1694, 4);

    // Lives in -> moves to Paris (48.8566, 2.3522)
    fireEvent.change(dimensionSelect, { target: { value: 'livingCity' } });
    pinEl = screen.getByTestId(`map-pin-${hkPin.id}`);
    expect(pinEl).toHaveAttribute('data-resolved-city', 'Paris');
    expect(Number(pinEl.dataset.lat)).toBeCloseTo(48.8566, 4);
    expect(Number(pinEl.dataset.lng)).toBeCloseTo(2.3522, 4);

    // Met in -> moves to Cannigione (41.1086, 9.4397)
    fireEvent.change(dimensionSelect, { target: { value: 'metCity' } });
    pinEl = screen.getByTestId(`map-pin-${hkPin.id}`);
    expect(pinEl).toHaveAttribute('data-resolved-city', 'Cannigione');
    expect(Number(pinEl.dataset.lat)).toBeCloseTo(41.1086, 4);
    expect(Number(pinEl.dataset.lng)).toBeCloseTo(9.4397, 4);
  });

  it('occludes back-hemisphere pins (e.g. Argentina) on the 3D globe and keeps markers stable during globe pans', () => {
    const parisPin: DecryptedPin = {
      ...SAMPLE_PINS[0]!,
      id: '55555555-5555-4555-8555-555555555555',
      name: 'Camille Laurent',
      nationalityCode: 'FR',
      nationalities: ['FR'],
      city: 'Paris',
      birthCity: 'Paris',
      latitude: 48.8566,
      longitude: 2.3522,
    };
    const argentinaPin: DecryptedPin = {
      ...SAMPLE_PINS[1]!,
      id: '66666666-6666-4666-8666-666666666666',
      name: 'Valentina Gomez',
      nationalityCode: 'AR',
      nationalities: ['AR'],
      city: 'Buenos Aires',
      birthCity: 'Buenos Aires',
      latitude: -34.6037,
      longitude: -58.3816,
    };

    const globeMarkers: MapMarker[] = [parisPin, argentinaPin].map((p) => ({
      id: p.id,
      pinId: p.id,
      nationalityRole: 'primary',
      nationalities: p.nationalities,
      label: p.name,
      city: p.city,
      birthCity: p.birthCity,
      nationalityCode: p.nationalityCode,
      latitude: p.latitude,
      longitude: p.longitude,
      rating: p.rating,
      isVaultLocked: false,
    }));

    // Globe centered on Europe (Paris): Paris is front-hemisphere, Buenos Aires is back-hemisphere
    render(
      <DatedexMap
        markers={globeMarkers}
        pins={[parisPin, argentinaPin]}
        discreetMode={false}
        viewport={{ latitude: 48.8566, longitude: 2.3522, zoom: 1.8 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const map = latestMap();
    expect(mapMockState.createdMarkers.every((m) => m.occludedOpacity === 0)).toBe(true);

    const parisEl = screen.getByTestId(`map-pin-${parisPin.id}`);
    const argentinaEl = screen.getByTestId(`map-pin-${argentinaPin.id}`);

    expect(parisEl).toHaveAttribute('data-globe-occluded', 'false');
    expect(parisEl.style.visibility).toBe('visible');
    expect(parisEl.style.opacity).toBe('1');

    expect(argentinaEl).toHaveAttribute('data-globe-occluded', 'true');
    expect(argentinaEl.style.visibility).toBe('hidden');
    expect(argentinaEl.style.opacity).toBe('0');
    expect(argentinaEl.style.pointerEvents).toBe('none');

    const initialMarkerCount = mapMockState.createdMarkers.length;

    // Rotate globe slowly toward South America at constant zoom: no marker unmount/remount flicker,
    // Argentina smoothly becomes visible and Paris becomes occluded on the far hemisphere
    act(() => {
      map.centerValue = { lat: -34.6037, lng: -58.3816 };
      map.emit('move');
      map.emit('render');
      map.emit('moveend');
    });

    expect(mapMockState.createdMarkers).toHaveLength(initialMarkerCount);
    expect(argentinaEl).toHaveAttribute('data-globe-occluded', 'false');
    expect(argentinaEl.style.visibility).toBe('visible');
    expect(argentinaEl.style.opacity).toBe('1');

    expect(parisEl).toHaveAttribute('data-globe-occluded', 'true');
    expect(parisEl.style.visibility).toBe('hidden');
    expect(parisEl.style.opacity).toBe('0');
    expect(parisEl.style.pointerEvents).toBe('none');
  });

  it('calls map.resize() on visualViewport resize/scroll and window resize and renders zoom-safe filter classes', () => {
    const vvListeners: Record<string, Set<() => void>> = {
      resize: new Set(),
      scroll: new Set(),
    };
    const mockVV = {
      width: 390,
      height: 844,
      offsetTop: 0,
      scale: 1,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        vvListeners[event]?.add(cb);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        vvListeners[event]?.delete(cb);
      }),
    };
    const origVV = globalThis.visualViewport;
    Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: mockVV });

    try {
      const { unmount } = render(
        <DatedexMap
          markers={SAMPLE_MARKERS}
          pins={SAMPLE_PINS}
          discreetMode={false}
          viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
          onViewportChange={vi.fn()}
          onSelectMarker={vi.fn()}
          onMapClick={vi.fn()}
        />,
      );

      const map = latestMap();
      const filterBar = screen.getByTestId('map-city-filter');
      expect(filterBar.className).toContain('flex-wrap');
      expect(filterBar.className).toContain('min-w-0');
      expect(filterBar.className).toContain('overflow-hidden');

      act(() => {
        for (const cb of vvListeners.resize!) cb();
        for (const cb of vvListeners.scroll!) cb();
        window.dispatchEvent(new Event('resize'));
      });
      expect(map.resize).toHaveBeenCalledTimes(3);

      unmount();
      expect(mockVV.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(mockVV.removeEventListener).toHaveBeenCalledWith('scroll', expect.any(Function));
    } finally {
      Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: origVV });
    }
  });

  it('toggles visibility of the map filter bar via Hide/Show Filters without losing active filter state', () => {
    render(
      <DatedexMap
        markers={SAMPLE_MARKERS}
        pins={SAMPLE_PINS}
        discreetMode={false}
        viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
        onViewportChange={vi.fn()}
        onSelectMarker={vi.fn()}
        onMapClick={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByTestId('map-filters-toggle');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(toggleBtn).toHaveTextContent('Hide Filters');
    expect(screen.getByTestId('map-filters-controls')).toBeInTheDocument();

    // Activate a city filter (Lives in London -> only Julia Vance)
    fireEvent.change(screen.getByTestId('map-city-dimension'), { target: { value: 'livingCity' } });
    fireEvent.change(screen.getByTestId('map-city-value'), { target: { value: 'London' } });
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).not.toBeInTheDocument();

    // Collapse filters: controls disappear, active indicator dot appears, filtered pins remain intact
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(toggleBtn).toHaveTextContent('Show Filters');
    expect(screen.queryByTestId('map-filters-controls')).not.toBeInTheDocument();
    expect(screen.getByTestId('map-filters-active-dot')).toBeInTheDocument();
    expect(screen.getByTestId(`map-pin-${SAMPLE_PINS[0]!.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`map-pin-${SAMPLE_PINS[1]!.id}`)).not.toBeInTheDocument();

    // Re-expand filters: active selections are preserved
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('map-city-dimension')).toHaveValue('livingCity');
    expect(screen.getByTestId('map-city-value')).toHaveValue('London');
  });

  it('requires <=2s (2000ms) stationary hold on empty map canvas without moving >8px to trigger onMapClick with unprojected coordinate', () => {
    vi.useFakeTimers();
    const onMapClick = vi.fn();

    try {
      expect(MAP_LONG_PRESS_DURATION_MS).toBeLessThanOrEqual(2000);
      render(
        <DatedexMap
          markers={SAMPLE_MARKERS}
          pins={SAMPLE_PINS}
          discreetMode={false}
          viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
          onViewportChange={vi.fn()}
          onSelectMarker={vi.fn()}
          onMapClick={onMapClick}
        />,
      );

      const canvas = screen.getByTestId('mapbox-canvas');
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 390,
        bottom: 700,
        width: 390,
        height: 700,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      // 1. Short hold (< 2000ms) cancelled on release -> must NOT open modal
      fireEvent.mouseDown(canvas, { clientX: 120, clientY: 160, button: 0 });
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      fireEvent.mouseUp(window);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onMapClick).not.toHaveBeenCalled();

      // 2. Hold moved > 8px -> must cancel and NOT trigger onMapClick
      fireEvent.mouseDown(canvas, { clientX: 120, clientY: 160, button: 0 });
      act(() => {
        vi.advanceTimersByTime(900);
      });
      fireEvent.mouseMove(window, { clientX: 140, clientY: 160 });
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(onMapClick).not.toHaveBeenCalled();

      // 3. Steady hold for 2000ms -> triggers onMapClick with exact unprojected coordinates
      fireEvent.mouseDown(canvas, { clientX: 123.5, clientY: 61.4, button: 0 });
      act(() => {
        vi.advanceTimersByTime(MAP_LONG_PRESS_DURATION_MS);
      });
      expect(onMapClick).toHaveBeenCalledTimes(1);
      // MockMap unproject([123.5, 61.4]) => lng = 2.35, lat = 48.86
      expect(onMapClick).toHaveBeenCalledWith({
        latitude: 48.86,
        longitude: 2.35,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('activates pin repositioning after 2s (<=2000ms) hold on an existing pin, drags live, commits on release, and supports Cancel', () => {
    vi.useFakeTimers();
    const onRepositionPin = vi.fn();
    const onSelectMarker = vi.fn();

    try {
      render(
        <DatedexMap
          markers={SAMPLE_MARKERS}
          pins={SAMPLE_PINS}
          discreetMode={false}
          viewport={{ latitude: 47, longitude: 6, zoom: 7 }}
          onViewportChange={vi.fn()}
          onSelectMarker={onSelectMarker}
          onMapClick={vi.fn()}
          onRepositionPin={onRepositionPin}
        />,
      );

      const map = latestMap();
      const canvas = screen.getByTestId('mapbox-canvas');
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 390,
        bottom: 700,
        width: 390,
        height: 700,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      const firstPinId = SAMPLE_PINS[0]!.id;
      const pinEl = screen.getByTestId(`map-pin-${firstPinId}`);

      // Hold > 3s on existing pin -> enters repositioning mode, disables map dragPan, shows banner
      fireEvent.mouseDown(pinEl, { clientX: 192, clientY: 95, button: 0 });
      act(() => {
        vi.advanceTimersByTime(MAP_LONG_PRESS_DURATION_MS);
      });

      expect(map.dragPan.disable).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('map-reposition-banner')).toBeInTheDocument();
      expect(screen.getByTestId(`map-pin-${firstPinId}`)).toHaveAttribute(
        'data-repositioning',
        'true',
      );
      expect(onSelectMarker).not.toHaveBeenCalled();

      // Drag pointer across canvas and release -> commits new coordinates and re-enables dragPan
      fireEvent.mouseMove(window, { clientX: 123.5, clientY: 61.4 });
      fireEvent.mouseUp(window);

      expect(map.dragPan.enable).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('map-reposition-banner')).not.toBeInTheDocument();
      expect(onRepositionPin).toHaveBeenCalledTimes(1);
      expect(onRepositionPin).toHaveBeenCalledWith({
        pinId: firstPinId,
        coordinate: { latitude: 48.86, longitude: 2.35 },
        dimension: 'all',
      });

      // Hold > 3s again and lift in place, then click Cancel -> aborts without calling onRepositionPin
      const pinElAfter = screen.getByTestId(`map-pin-${firstPinId}`);
      fireEvent.mouseDown(pinElAfter, { clientX: 123.5, clientY: 61.4, button: 0 });
      act(() => {
        vi.advanceTimersByTime(MAP_LONG_PRESS_DURATION_MS);
      });
      fireEvent.mouseUp(window);
      expect(screen.getByTestId('map-reposition-banner')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('map-reposition-cancel'));
      expect(screen.queryByTestId('map-reposition-banner')).not.toBeInTheDocument();
      expect(onRepositionPin).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
