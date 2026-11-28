/**
 * @module domain/map/__tests__/nationalityScope.test
 * Unit tests verifying `expandMarkersForNationalityScope` and `resolveSecondaryNationalityLocation`
 * across `main` vs `main_and_second` scopes, city metadata propagation, and single-nationality contacts.
 */
import { describe, expect, it } from 'vitest';
import type { DecryptedPin } from '../../models/pin';
import type { MapMarker } from '../types';
import { expandMarkersForNationalityScope, getMarkerPinId } from '../nationalityScope';

const DUAL_PIN: DecryptedPin = {
  id: 'pin-dual',
  name: 'Sofia Conti',
  age: 26,
  nationalityCode: 'IT',
  nationalities: ['IT', 'ES'],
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
  dateMet: '2026-09-10',
  notes: '',
  vaultLocked: false,
  vaultAlias: '',
  photoDataUrl: null,
  photoStoragePath: null,
  createdAt: '2026-09-10T10:00:00Z',
  updatedAt: '2026-09-10T10:00:00Z',
  deletedAt: null,
  syncPending: false,
};

const SINGLE_PIN: DecryptedPin = {
  ...DUAL_PIN,
  id: 'pin-single',
  name: 'Camille',
  nationalityCode: 'FR',
  nationalities: ['FR'],
  city: 'Lyon',
  birthCity: 'Lyon',
  livingCity: 'Paris',
  metCity: 'Madrid',
  latitude: 45.764,
  longitude: 4.8357,
};

const BASE_MARKERS: MapMarker[] = [DUAL_PIN, SINGLE_PIN].map((p) => ({
  id: p.id,
  label: p.name,
  city: p.city,
  nationalityCode: p.nationalityCode,
  latitude: p.latitude,
  longitude: p.longitude,
  rating: p.rating,
  isVaultLocked: p.vaultLocked,
}));

describe('nationalityScope', () => {
  it('renders 1 primary pin per contact in main scope and 2 pins for dual-nationality contacts in main_and_second scope', () => {
    const lookup = new Map<string, DecryptedPin>([
      [DUAL_PIN.id, DUAL_PIN],
      [SINGLE_PIN.id, SINGLE_PIN],
    ]);

    const mainOnly = expandMarkersForNationalityScope(BASE_MARKERS, lookup, 'main');
    expect(mainOnly).toHaveLength(2);
    expect(mainOnly.every((m) => m.nationalityRole === 'primary')).toBe(true);
    expect(mainOnly[0]?.birthCity).toBe('Milan');
    expect(mainOnly[0]?.livingCity).toBe('London');
    expect(mainOnly[0]?.metCity).toBe('Lisbon');

    const withSecond = expandMarkersForNationalityScope(BASE_MARKERS, lookup, 'main_and_second');
    expect(withSecond).toHaveLength(3);

    const dualPins = withSecond.filter((m) => getMarkerPinId(m) === DUAL_PIN.id);
    expect(dualPins).toHaveLength(2);
    expect(dualPins[0]).toMatchObject({
      id: 'pin-dual',
      nationalityRole: 'primary',
      nationalityCode: 'IT',
      birthCity: 'Milan',
      livingCity: 'London',
      metCity: 'Lisbon',
    });
    expect(dualPins[1]).toMatchObject({
      id: 'pin-dual::secondary::ES',
      pinId: 'pin-dual',
      nationalityRole: 'secondary',
      nationalityCode: 'ES',
      city: 'Madrid',
      birthCity: 'Milan',
      livingCity: 'London',
      metCity: 'Lisbon',
    });

    // Single-nationality contact still renders exactly 1 pin
    const singlePins = withSecond.filter((m) => getMarkerPinId(m) === SINGLE_PIN.id);
    expect(singlePins).toHaveLength(1);
  });
});
