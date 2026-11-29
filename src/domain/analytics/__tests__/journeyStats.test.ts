/**
 * @module domain/analytics/__tests__/journeyStats.test
 * Unit tests for Money stats, New Dates momentum, and Intimacy Frequency calculators.
 */
import { describe, expect, it } from 'vitest';
import type { DecryptedPin } from '../../models/pin';
import {
  computeIntimacyFrequencyStats,
  computeMoneyStats,
  computeNewDatesStats,
  formatCurrencyAmount,
} from '../journeyStats';

function makePin(overrides: Partial<DecryptedPin> = {}): DecryptedPin {
  return {
    id: crypto.randomUUID(),
    name: 'Sofia',
    age: 26,
    nationalityCode: 'IT',
    city: 'Milan',
    latitude: 45.4642,
    longitude: 9.19,
    rating: 4.5,
    generalVote: 9,
    relationshipStatus: 'dating',
    intimacyLevel: 'kiss',
    metChannel: 'Hinge',
    dateMet: '2026-11-15',
    firstIntimateDate: '',
    notes: 'Great espresso',
    vaultLocked: false,
    vaultAlias: '',
    photoDataUrl: null,
    photoStoragePath: null,
    createdAt: '2026-11-15T10:00:00.000Z',
    updatedAt: '2026-11-15T10:00:00.000Z',
    deletedAt: null,
    syncPending: true,
    ...overrides,
  };
}

describe('journeyStats', () => {
  it('computes money totals, per-date averages, highest spend, and multi-currency breakdown', () => {
    const pins = [
      makePin({ spentCurrency: 'EUR', spentAmount: 120 }),
      makePin({ spentCurrency: 'EUR', spentAmount: 60 }),
      makePin({ spentCurrency: 'USD', spentAmount: 85.5 }),
      makePin({ spentCurrency: 'EUR', spentAmount: null }),
      makePin({ spentCurrency: 'GBP', spentAmount: 200, deletedAt: '2026-11-20T00:00:00.000Z' }),
    ];

    const stats = computeMoneyStats(pins);
    expect(stats.totalActiveConnections).toBe(4);
    expect(stats.trackedCount).toBe(3);
    expect(stats.primaryCurrency).toBe('EUR');
    expect(stats.totalSpentPrimary).toBe(180);
    expect(stats.avgSpentPerTrackedDate).toBe(90);
    expect(stats.highestSpendPrimary).toBe(120);
    expect(stats.byCurrency).toEqual([
      { currency: 'EUR', symbol: '€', total: 180, average: 90, highest: 120, count: 2 },
      { currency: 'USD', symbol: '$', total: 85.5, average: 85.5, highest: 85.5, count: 1 },
    ]);

    expect(formatCurrencyAmount(180, 'EUR')).toBe('€180');
    expect(formatCurrencyAmount(85.5, 'USD')).toBe('$85.50');
    expect(formatCurrencyAmount(40, 'GBP')).toBe('£40');
  });

  it('computes new dates momentum across 30 days, current month, current year, and 6-month trend', () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const pins = [
      makePin({ dateMet: '2026-11-25' }),
      makePin({ dateMet: '2026-11-05' }),
      makePin({ dateMet: '2026-10-15' }),
      makePin({ dateMet: '2026-09-02' }),
      makePin({ dateMet: '2026-11-20', deletedAt: '2026-11-22T00:00:00.000Z' }),
    ];

    const stats = computeNewDatesStats(pins, now);
    expect(stats.totalDates).toBe(4);
    expect(stats.last30Days).toBe(2);
    expect(stats.thisMonth).toBe(2);
    expect(stats.thisYear).toBe(4);
    // Span is Sep..Nov = 3 months -> 4 / 3 = 1.3
    expect(stats.avgPerMonth).toBe(1.3);
    expect(stats.busiestMonth).toEqual({ monthKey: '2026-11', label: 'Nov 26', count: 2 });
    expect(stats.monthlyTrend).toHaveLength(6);
    expect(stats.monthlyTrend[stats.monthlyTrend.length - 1]).toEqual({
      monthKey: '2026-11',
      label: 'Nov 26',
      count: 2,
    });
  });

  it('computes intimacy frequency rates, Dates2Bed average, and canonical level breakdown', () => {
    const pins = [
      makePin({ intimacyLevel: 'sex', datesToBed: '1', firstIntimateDate: '2026-11-16' }),
      makePin({ intimacyLevel: 'home_run', datesToBed: '3', firstIntimateDate: '2026-10-20' }),
      makePin({ intimacyLevel: 'third_base', datesToBed: '2', firstIntimateDate: '' }),
      makePin({ intimacyLevel: 'second_base', datesToBed: null }),
      makePin({ intimacyLevel: 'none', datesToBed: null }),
      makePin({ intimacyLevel: 'sex', deletedAt: '2026-11-21T00:00:00.000Z' }),
    ];

    const stats = computeIntimacyFrequencyStats(pins);
    expect(stats.totalConnections).toBe(5);
    expect(stats.anyIntimacyCount).toBe(4);
    expect(stats.anyIntimacyPercent).toBe(80);
    expect(stats.sexCount).toBe(2);
    expect(stats.sexPercent).toBe(40);
    expect(stats.dates2BedCount).toBe(3);
    expect(stats.dates2BedPercent).toBe(60);
    expect(stats.intimateDateLoggedCount).toBe(2);
    expect(stats.avgDatesToBed).toBe(2);

    const byLevel = Object.fromEntries(stats.levelBreakdown.map((row) => [row.level, row.count]));
    expect(byLevel).toEqual({
      none: 1,
      kiss: 0,
      passionate_kiss: 0,
      hand_foreplay: 1,
      oral_foreplay: 1,
      sex: 2,
    });
  });
});
