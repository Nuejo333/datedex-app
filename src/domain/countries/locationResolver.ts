/**
 * @module domain/countries/locationResolver
 * Pure pin coordinate & label resolution hierarchy:
 * (1) Geocodable `birthCity` -> city coordinates & label
 * (2) Fallback to capital of primary nationality (`Main Roots`), then secondary roots
 * (3) Final fallback coordinate if no valid nationality is supplied.
 */
import {
  COUNTRY_BY_CODE,
  GLOBAL_CITIES,
  normalizeGeoText,
  type CityCoordinateEntry,
  type CountryEntry,
} from './countries';

/**
 * Origin of the resolved WGS84 pin coordinates.
 */
export type LocationResolutionSource =
  | 'birth_city'
  | 'primary_nationality_capital'
  | 'secondary_nationality_capital'
  | 'fallback_coordinate';

/**
 * Input parameters for pin coordinate resolution.
 */
export interface PinLocationResolutionInput {
  /** Optional city where the person was born (sets primary pin label and preferred coordinates). */
  birthCity?: string;
  /** Ordered ISO alpha-2 heritage roots (`[mainRoots, secondRoots, thirdRoots, ...]`). */
  nationalities: readonly string[];
  /** Optional fallback coordinate (e.g. map-drop coordinate) used only if no roots match. */
  fallbackCoordinate?: { latitude: number; longitude: number } | null;
}

/**
 * Resolved pin display city label, WGS84 coordinates, and provenance.
 */
export interface ResolvedPinLocation {
  city: string;
  region?: string | null;
  latitude: number;
  longitude: number;
  nationalityCode: string;
  source: LocationResolutionSource;
  capitalCity: string | null;
}

const DEFAULT_FALLBACK_COORDINATE = {
  city: 'Paris',
  nationalityCode: 'FR',
  latitude: 48.8566,
  longitude: 2.3522,
};

/**
 * Attempts offline geocoding of a city name against `GLOBAL_CITIES` (capitals + major hubs),
 * prioritizing entries matching the user's ordered nationality roots when city names collide.
 * @param {string} cityName - Raw city name typed or selected by the user.
 * @param {readonly string[]} [preferredCountries] - Ordered ISO alpha-2 country codes for tie-breaking.
 * @returns {CityCoordinateEntry | null} Matching city coordinate record or null when unknown.
 */
export function geocodeOfflineCity(
  cityName: string,
  preferredCountries: readonly string[] = [],
): CityCoordinateEntry | null {
  const normalized = normalizeGeoText(cityName);
  if (!normalized) return null;

  const preferredOrder = preferredCountries.map((code) => code.trim().toUpperCase());

  // Strip optional ", Country" or " — Region" suffix if present (e.g. "Milan, Italy" or "Cannigione — Sardinia")
  const primarySegment = normalized.split(/[,—]/)[0]?.trim() ?? normalized;

  const exactMatches = GLOBAL_CITIES.filter(
    (entry) => normalizeGeoText(entry.city) === primarySegment,
  );

  if (exactMatches.length === 1) {
    return exactMatches[0] ?? null;
  }

  if (exactMatches.length > 1) {
    for (const code of preferredOrder) {
      const preferred = exactMatches.find((entry) => entry.countryCode === code);
      if (preferred) return preferred;
    }
    return exactMatches[0] ?? null;
  }

  return null;
}

/**
 * Resolves the capital city entry for an ISO alpha-2 country code.
 * @param {string} countryCode - 2-letter ISO alpha-2 code.
 * @returns {CountryEntry | null} Matching country metadata with capital coordinates, or null.
 */
export function getCountryCapital(countryCode: string): CountryEntry | null {
  const normalized = countryCode.trim().toUpperCase();
  return COUNTRY_BY_CODE.get(normalized) ?? null;
}

/**
 * Resolved map location for a contact's second nationality (`2nd Roots`).
 */
export interface ResolvedSecondaryNationalityLocation {
  nationalityCode: string;
  city: string;
  latitude: number;
  longitude: number;
}

/**
 * Input parameters for resolving a contact's 2nd nationality coordinates.
 */
export interface SecondaryNationalityInput {
  nationalityCode: string;
  nationalities?: readonly string[];
}

/**
 * Resolves valid map coordinates for a contact's second nationality (`2nd Roots`) when present
 * and distinct from the primary `nationalityCode`.
 * @param {SecondaryNationalityInput} input - Primary code and ordered heritage roots list.
 * @returns {ResolvedSecondaryNationalityLocation | null} Secondary capital coordinates or null if single-nationality.
 */
export function resolveSecondaryNationalityLocation(
  input: SecondaryNationalityInput,
): ResolvedSecondaryNationalityLocation | null {
  const roots = input.nationalities ?? [];
  if (roots.length < 2) return null;

  const primaryCode = input.nationalityCode.trim().toUpperCase();
  for (let i = 1; i < roots.length; i += 1) {
    const code = (roots[i] ?? '').trim().toUpperCase();
    if (!code || code === primaryCode) continue;
    const country = COUNTRY_BY_CODE.get(code);
    if (
      country &&
      Number.isFinite(country.capitalLatitude) &&
      Number.isFinite(country.capitalLongitude)
    ) {
      return {
        nationalityCode: country.code,
        city: country.capital,
        latitude: country.capitalLatitude,
        longitude: country.capitalLongitude,
      };
    }
  }

  return null;
}

/**
 * Reverse-geocoded city and country metadata resolved from a held/dropped WGS84 coordinate.
 */
export interface ReverseGeocodedLocation {
  city: string;
  countryCode: string;
  region?: string | null;
  latitude: number;
  longitude: number;
  /** True when the coordinate matched a known city/town in `GLOBAL_CITIES` within proximity threshold. */
  isCatalogMatch: boolean;
  /** Approximate great-circle distance in kilometers to the matched city or country capital. */
  distanceKm: number;
}

const EARTH_RADIUS_KM = 6371;
const REVERSE_GEOCODE_CITY_MAX_KM = 250;

/**
 * Computes the great-circle Haversine distance in kilometers between two WGS84 coordinates.
 * @param {number} latA - First point latitude in degrees.
 * @param {number} lngA - First point longitude in degrees.
 * @param {number} latB - Second point latitude in degrees.
 * @param {number} lngB - Second point longitude in degrees.
 * @returns {number} Distance in kilometers.
 */
export function computeHaversineDistanceKm(
  latA: number,
  lngA: number,
  latB: number,
  lngB: number,
): number {
  const toRad = Math.PI / 180;
  const dLat = (latB - latA) * toRad;
  const dLng = (lngB - lngA) * toRad;
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(latA * toRad) * Math.cos(latB * toRad) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Reverse-geocodes an arbitrary WGS84 `(latitude, longitude)` coordinate against the offline
 * `GLOBAL_CITIES` and `COUNTRIES` catalogs. Matches the nearest catalog city/town within 250 km,
 * or falls back cleanly to formatted coordinates paired with the nearest country code.
 * @param {number} latitude - WGS84 latitude in degrees (`-90..90`).
 * @param {number} longitude - WGS84 longitude in degrees (`-180..180`).
 * @returns {ReverseGeocodedLocation} Resolved city label, country code, and exact held coordinates.
 */
export function reverseGeocodeOfflineCoordinate(
  latitude: number,
  longitude: number,
): ReverseGeocodedLocation {
  const clampedLat = Number(Math.min(90, Math.max(-90, latitude)).toFixed(5));
  const clampedLng = Number(Math.min(180, Math.max(-180, longitude)).toFixed(5));

  let bestCity: CityCoordinateEntry | null = null;
  let bestDistanceKm = Infinity;

  for (const entry of GLOBAL_CITIES) {
    const dist = computeHaversineDistanceKm(
      clampedLat,
      clampedLng,
      entry.latitude,
      entry.longitude,
    );
    if (dist < bestDistanceKm) {
      bestDistanceKm = dist;
      bestCity = entry;
    }
  }

  if (bestCity && bestDistanceKm <= REVERSE_GEOCODE_CITY_MAX_KM) {
    return {
      city: bestCity.city,
      countryCode: bestCity.countryCode,
      region: bestCity.region ?? null,
      latitude: clampedLat,
      longitude: clampedLng,
      isCatalogMatch: true,
      distanceKm: Number(bestDistanceKm.toFixed(1)),
    };
  }

  return {
    city: `${clampedLat.toFixed(2)}, ${clampedLng.toFixed(2)}`,
    countryCode: bestCity?.countryCode ?? DEFAULT_FALLBACK_COORDINATE.nationalityCode,
    region: null,
    latitude: clampedLat,
    longitude: clampedLng,
    isCatalogMatch: false,
    distanceKm: Number((Number.isFinite(bestDistanceKm) ? bestDistanceKm : 0).toFixed(1)),
  };
}

/**
 * Resolves map pin coordinates and display city label using the Datédex hierarchy:
 * 1. If `birthCity` is provided and geocodable, pin uses that city's coordinates and label.
 * 2. Otherwise fall back to the capital of the primary nationality (`Main Roots`),
 *    then secondary roots (`2nd Roots`, `3rd Roots`, ...) if needed.
 *    If `birthCity` was provided as a non-geocodable label, keep it as the display label
 *    while anchoring coordinates on the nationality capital.
 * @param {PinLocationResolutionInput} input - Birth city and ordered nationality stack.
 * @returns {ResolvedPinLocation} Resolved city label, WGS84 coordinates, and resolution source.
 */
export function resolvePinLocation(input: PinLocationResolutionInput): ResolvedPinLocation {
  const normalizedRoots = input.nationalities
    .map((code) => code.trim().toUpperCase())
    .filter((code) => COUNTRY_BY_CODE.has(code));

  const trimmedBirthCity = (input.birthCity ?? '').trim();
  const primaryCode = (input.nationalities[0] ?? '').trim().toUpperCase();
  const primaryCountry = COUNTRY_BY_CODE.get(primaryCode) ?? null;

  // Step 1: Birth city wins when provided and geocodable
  if (trimmedBirthCity.length > 0) {
    const geocoded = geocodeOfflineCity(trimmedBirthCity, normalizedRoots);
    if (geocoded) {
      return {
        city: geocoded.city,
        region: geocoded.region ?? null,
        latitude: geocoded.latitude,
        longitude: geocoded.longitude,
        nationalityCode: primaryCountry?.code ?? normalizedRoots[0] ?? geocoded.countryCode,
        source: 'birth_city',
        capitalCity: primaryCountry?.capital ?? COUNTRY_BY_CODE.get(geocoded.countryCode)?.capital ?? null,
      };
    }
  }

  // Step 2: Primary nationality capital (`Main Roots`) fallback
  if (primaryCountry) {
    return {
      city: trimmedBirthCity || primaryCountry.capital,
      latitude: primaryCountry.capitalLatitude,
      longitude: primaryCountry.capitalLongitude,
      nationalityCode: primaryCountry.code,
      source: 'primary_nationality_capital',
      capitalCity: primaryCountry.capital,
    };
  }

  // Step 3: Secondary roots fallback if primary root was absent or invalid
  for (let i = 1; i < input.nationalities.length; i += 1) {
    const candidateCode = (input.nationalities[i] ?? '').trim().toUpperCase();
    const secondary = COUNTRY_BY_CODE.get(candidateCode);
    if (secondary) {
      return {
        city: trimmedBirthCity || secondary.capital,
        latitude: secondary.capitalLatitude,
        longitude: secondary.capitalLongitude,
        nationalityCode: secondary.code,
        source: 'secondary_nationality_capital',
        capitalCity: secondary.capital,
      };
    }
  }

  // Step 4: Final fallback coordinate
  const fallback = input.fallbackCoordinate;
  return {
    city: trimmedBirthCity || DEFAULT_FALLBACK_COORDINATE.city,
    latitude: fallback?.latitude ?? DEFAULT_FALLBACK_COORDINATE.latitude,
    longitude: fallback?.longitude ?? DEFAULT_FALLBACK_COORDINATE.longitude,
    nationalityCode: DEFAULT_FALLBACK_COORDINATE.nationalityCode,
    source: 'fallback_coordinate',
    capitalCity: DEFAULT_FALLBACK_COORDINATE.city,
  };
}
