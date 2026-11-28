/**
 * @module domain/map/nationalityScope
 * Pure domain helper expanding `MapMarker` projections according to the active
 * `MapNationalityScope` (`'main'` vs `'main_and_second'`) while enriching city
 * and nationality metadata from full `DecryptedPin` records.
 */
import {
  computeHaversineDistanceKm,
  geocodeOfflineCity,
  resolvePinLocation,
  resolveSecondaryNationalityLocation,
} from '../countries/locationResolver';

const CUSTOM_COORD_PRESERVE_RADIUS_KM = 250;
import type { CityFilterDimension } from '../filters/pinCityFilters';
import type { DecryptedPin } from '../models/pin';
import type { MapMarker, MapNationalityScope } from './types';

/**
 * Returns the canonical owning `DecryptedPin.id` for a primary or secondary `MapMarker`.
 * @param {MapMarker} marker - Map marker instance.
 * @returns {string} Owning pin identifier.
 */
export function getMarkerPinId(marker: MapMarker): string {
  return marker.pinId ?? marker.id;
}

/**
 * Enriches lightweight markers with full `DecryptedPin` city and nationality metadata,
 * and when `scope === 'main_and_second'`, emits a second coordinate-resolved pin for
 * every connection that has a distinct second nationality (`2nd Roots`).
 * @param {readonly MapMarker[]} markers - Base primary map markers.
 * @param {ReadonlyMap<string, DecryptedPin>} pinLookup - Lookup of full decrypted pins by ID.
 * @param {MapNationalityScope} scope - `'main'` (primary only) or `'main_and_second'`.
 * @returns {MapMarker[]} Scoped and enriched markers ready for city filtering and clustering.
 */
export function expandMarkersForNationalityScope(
  markers: readonly MapMarker[],
  pinLookup: ReadonlyMap<string, DecryptedPin>,
  scope: MapNationalityScope,
): MapMarker[] {
  const expanded: MapMarker[] = [];

  for (const marker of markers) {
    const ownerId = getMarkerPinId(marker);
    const fullPin = pinLookup.get(ownerId);

    const birthCity = fullPin?.birthCity?.trim() || marker.birthCity?.trim() || '';
    const livingCity = fullPin?.livingCity?.trim() || marker.livingCity?.trim() || '';
    const metCity = fullPin?.metCity?.trim() || marker.metCity?.trim() || '';
    const nationalities =
      fullPin?.nationalities && fullPin.nationalities.length > 0
        ? fullPin.nationalities
        : marker.nationalities && marker.nationalities.length > 0
          ? marker.nationalities
          : [marker.nationalityCode];

    const primaryMarker: MapMarker = {
      ...marker,
      pinId: ownerId,
      nationalityRole: marker.nationalityRole ?? 'primary',
      nationalities,
      birthCity,
      livingCity,
      metCity,
    };

    expanded.push(primaryMarker);

    if (scope === 'main_and_second') {
      const secondary = resolveSecondaryNationalityLocation({
        nationalityCode: primaryMarker.nationalityCode,
        nationalities,
      });
      if (secondary) {
        expanded.push({
          ...primaryMarker,
          id: `${ownerId}::secondary::${secondary.nationalityCode}`,
          pinId: ownerId,
          nationalityRole: 'secondary',
          nationalityCode: secondary.nationalityCode,
          city: secondary.city,
          latitude: secondary.latitude,
          longitude: secondary.longitude,
        });
      }
    }
  }

  return expanded;
}

/**
 * Resolves a single `MapMarker`'s plotted WGS84 coordinates and display city label for
 * the active Map city filter dimension:
 * - `'livingCity'` (`Lives in`): geocodes `marker.livingCity` (falling back to `marker.latitude/longitude`
 *   only when `livingCity` has no known coordinates).
 * - `'metCity'` (`Met in`): geocodes `marker.metCity` (falling back to `marker.latitude/longitude`
 *   only when `metCity` has no known coordinates).
 * - `'birthCity'` (`Born in`) or `'all'` (`All Cities`):
 *   - Secondary (`2nd Roots`) pins retain their `2nd Roots` capital coordinates.
 *   - Primary pins follow the standard `birthCity` -> `Main Roots` capital hierarchy.
 * @param {MapMarker} marker - Enriched primary or secondary map marker.
 * @param {CityFilterDimension} dimension - Active Map city filter dimension.
 * @returns {MapMarker} Marker with dimension-resolved WGS84 coordinates and city label.
 */
export function resolveMarkerForCityDimension(
  marker: MapMarker,
  dimension: CityFilterDimension,
): MapMarker {
  const roots =
    marker.nationalities && marker.nationalities.length > 0
      ? marker.nationalities
      : [marker.nationalityCode];

  if (dimension === 'livingCity') {
    const livingCity = (marker.livingCity ?? '').trim();
    if (livingCity) {
      const geocoded = geocodeOfflineCity(livingCity, roots);
      if (geocoded) {
        return {
          ...marker,
          city: geocoded.city,
          latitude: geocoded.latitude,
          longitude: geocoded.longitude,
        };
      }
      return { ...marker, city: livingCity };
    }
    return marker;
  }

  if (dimension === 'metCity') {
    const metCity = (marker.metCity ?? '').trim();
    if (metCity) {
      const geocoded = geocodeOfflineCity(metCity, roots);
      if (geocoded) {
        return {
          ...marker,
          city: geocoded.city,
          latitude: geocoded.latitude,
          longitude: geocoded.longitude,
        };
      }
      return { ...marker, city: metCity };
    }
    return marker;
  }

  // 'all' or 'birthCity': preserve 2nd Roots capital coordinates on secondary pins
  if (marker.nationalityRole === 'secondary') {
    return marker;
  }

  // Primary pin hierarchy: geocodable birthCity -> custom dragged coords -> Main Roots capital
  const birthCity = (marker.birthCity ?? '').trim();
  if (birthCity.length > 0) {
    const geocodedBirth = geocodeOfflineCity(birthCity, roots);
    if (geocodedBirth) {
      // Preserve exact user-dragged / long-pressed coordinates when already within the matched city's region
      const withinCityRegion =
        Number.isFinite(marker.latitude) &&
        Number.isFinite(marker.longitude) &&
        computeHaversineDistanceKm(
          marker.latitude,
          marker.longitude,
          geocodedBirth.latitude,
          geocodedBirth.longitude,
        ) <= CUSTOM_COORD_PRESERVE_RADIUS_KM;
      return {
        ...marker,
        city: geocodedBirth.city,
        latitude: withinCityRegion ? marker.latitude : geocodedBirth.latitude,
        longitude: withinCityRegion ? marker.longitude : geocodedBirth.longitude,
      };
    }
    // Preserve custom user-repositioned coordinates when birthCity is an unlisted/coordinate label
    if (Number.isFinite(marker.latitude) && Number.isFinite(marker.longitude)) {
      return {
        ...marker,
        city: birthCity,
      };
    }
  }

  const resolved = resolvePinLocation({
    birthCity,
    nationalities: roots,
    fallbackCoordinate: {
      latitude: marker.latitude,
      longitude: marker.longitude,
    },
  });

  return {
    ...marker,
    city: resolved.city,
    latitude: resolved.latitude,
    longitude: resolved.longitude,
  };
}

/**
 * Resolves coordinates for every marker in a filtered map collection according to the
 * active Map city filter dimension so pins, clusters, and spiderfied rings anchor on the
 * selected city dimension (`Born in`, `Lives in`, `Met in`, or `All Cities`).
 * @param {readonly MapMarker[]} markers - Filtered markers to position.
 * @param {CityFilterDimension} dimension - Active Map city filter dimension.
 * @returns {MapMarker[]} Dimension-positioned markers.
 */
export function resolveMarkersForCityDimension(
  markers: readonly MapMarker[],
  dimension: CityFilterDimension,
): MapMarker[] {
  return markers.map((marker) => resolveMarkerForCityDimension(marker, dimension));
}
