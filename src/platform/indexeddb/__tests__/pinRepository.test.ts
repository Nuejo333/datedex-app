/**
 * @module platform/indexeddb/__tests__/pinRepository.test
 * Integration tests for local-first Dexie persistence, encrypted storage,
 * and encrypted JSON backup export/restore round-trip.
 */
import { describe, expect, it } from 'vitest';
import { WebCryptoService } from '../../crypto/webCryptoService';
import { DatedexDb } from '../db';
import { LocalPinRepository } from '../pinRepository';

describe('LocalPinRepository', () => {
  it('encrypts sensitive fields at rest in Dexie and supports encrypted backup restore', async () => {
    const db1 = new DatedexDb(`test_db_${crypto.randomUUID()}`);
    const cryptoSvc = new WebCryptoService(() => 'repo-test-secret-key-001');
    const repo1 = new LocalPinRepository(db1, cryptoSvc);

    const saved = await repo1.savePin({
      name: 'Elena',
      age: 27,
      nationalityCode: 'ES',
      city: 'Barcelona',
      latitude: 41.3874,
      longitude: 2.1686,
      rating: 4.5,
      relationshipStatus: 'dating',
      intimacyLevel: 'third_base',
      metChannel: 'Hinge',
      dateMet: '2026-10-05',
      notes: 'Tapas in El Born',
      vaultLocked: false,
      vaultAlias: '',
    });

    const rawRows = await repo1.listRawStoredPins();
    expect(rawRows).toHaveLength(1);
    expect(rawRows[0]?.encryptedSensitive.ciphertext).not.toContain('Tapas in El Born');

    const loaded = await repo1.listPins();
    expect(loaded[0]?.id).toBe(saved.id);
    expect(loaded[0]?.notes).toBe('Tapas in El Born');
    expect(loaded[0]?.intimacyLevel).toBe('third_base');

    // Export and restore into a brand new Dexie DB
    const bundle = await repo1.exportEncryptedBackup('strong-passphrase');
    const db2 = new DatedexDb(`test_db_${crypto.randomUUID()}`);
    const repo2 = new LocalPinRepository(db2, cryptoSvc);
    const restored = await repo2.restoreEncryptedBackup(bundle, 'strong-passphrase');

    expect(restored.restoredPins).toBe(1);
    const reloaded = await repo2.listPins();
    expect(reloaded[0]?.name).toBe('Elena');
    expect(reloaded[0]?.notes).toBe('Tapas in El Born');

    await db1.delete();
    await db2.delete();
  });

  it('hydrates birthCity, livingCity, and metCity from encryptedSensitive when cloud-synced top-level fields are blank', async () => {
    const db1 = new DatedexDb(`test_db_sync_${crypto.randomUUID()}`);
    const db2 = new DatedexDb(`test_db_sync_${crypto.randomUUID()}`);
    const cryptoSvc = new WebCryptoService(() => 'repo-test-secret-key-002');
    const repo1 = new LocalPinRepository(db1, cryptoSvc);
    const repo2 = new LocalPinRepository(db2, cryptoSvc);

    await repo1.savePin({
      name: 'Camille',
      age: 26,
      nationalityCode: 'FR',
      city: 'Lyon',
      birthCity: 'Lyon',
      livingCity: 'London',
      metCity: 'Madrid',
      latitude: 45.764,
      longitude: 4.8357,
      rating: 4.5,
      relationshipStatus: 'dating',
      intimacyLevel: 'kiss',
      metChannel: 'Hinge',
      dateMet: '2026-09-12',
      notes: 'Evening rooftop',
      vaultLocked: false,
      vaultAlias: '',
    });

    // Simulate a Supabase cloud pull where plaintext top-level city columns are blank strings
    const rawRows = await repo1.listRawStoredPins();
    const remoteRows = rawRows.map((row) => ({
      ...row,
      birthCity: '',
      livingCity: '',
      metCity: '',
      syncPending: false,
    }));

    await repo2.mergeRemotePins(remoteRows);
    const hydrated = await repo2.listPins();

    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.birthCity).toBe('Lyon');
    expect(hydrated[0]?.livingCity).toBe('London');
    expect(hydrated[0]?.metCity).toBe('Madrid');

    // Also verify raw merged row in Dexie hydrated city columns and newer edits override stale top-level values
    const rawMerged = await repo2.listRawStoredPins();
    expect(rawMerged[0]?.birthCity).toBe('Lyon');
    expect(rawMerged[0]?.livingCity).toBe('London');
    expect(rawMerged[0]?.metCity).toBe('Madrid');

    // Edit on repo1 (clear metCity, update livingCity -> 'Paris') and sync to repo2
    const existingId = hydrated[0]!.id;
    await repo1.savePin({
      id: existingId,
      name: 'Camille',
      age: 26,
      nationalityCode: 'FR',
      city: 'Lyon',
      birthCity: 'Lyon',
      livingCity: 'Paris',
      metCity: '',
      latitude: 45.764,
      longitude: 4.8357,
      rating: 4.5,
      relationshipStatus: 'dating',
      intimacyLevel: 'kiss',
      metChannel: 'Hinge',
      dateMet: '2026-09-12',
      notes: 'Evening rooftop',
      vaultLocked: false,
      vaultAlias: '',
    });

    const updatedRaw = await repo1.listRawStoredPins();
    await repo2.mergeRemotePins(
      updatedRaw.map((row) => ({
        ...row,
        birthCity: '',
        livingCity: '',
        metCity: '',
        updatedAt: '2099-01-01T00:00:00.000Z',
        syncPending: false,
      })),
    );
    const rehydrated = await repo2.listPins();
    expect(rehydrated[0]?.birthCity).toBe('Lyon');
    expect(rehydrated[0]?.livingCity).toBe('Paris');
    expect(rehydrated[0]?.metCity).toBe('');

    await db1.delete();
    await db2.delete();
  });
});
