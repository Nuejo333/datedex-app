/**
 * @module domain/map/nationalityScope
 * Pure domain helper expanding `MapMarker` projections according to the active
 * `MapNationalityScope` (`'main'` vs `'main_and_second'`) while enriching city
 * and nationality metadata from full `DecryptedPin` records.
 */
import { resolveSecondaryNationalityLocation } from '../countries/locationResolver';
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
