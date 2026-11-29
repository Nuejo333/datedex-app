/**
 * @module domain/analytics/journeyStats
 * Pure TypeScript calculators for Datédex extended analytics: Money stats (totals,
 * averages, per-currency breakdown), New Dates momentum (recent windows + 6-month trend),
 * and Intimacy Frequency stats (overall rates, Dates2Bed conversion, level breakdown).
 */
import {
  CANONICAL_INTIMACY_LEVELS,
  normalizeIntimacyLevelForEditor,
  type CanonicalIntimacyLevel,
  type DatesToBedOption,
  type DecryptedPin,
  type SpentCurrency,
} from '../models/pin';

const CURRENCY_SYMBOLS: Record<SpentCurrency, string> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
};

const DATES_TO_BED_NUMERIC: Record<DatesToBedOption, number> = {
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5+': 5,
};

const SHORT_MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Aggregated spend summary for a single currency.
 */
export interface CurrencySpendSummary {
  currency: SpentCurrency;
  symbol: string;
  total: number;
  average: number;
  highest: number;
  count: number;
}

/**
 * Money & date spending analytics across active connections.
 */
export interface MoneyStats {
  totalActiveConnections: number;
  trackedCount: number;
  primaryCurrency: SpentCurrency;
  primarySymbol: string;
  totalSpentPrimary: number;
  avgSpentPerTrackedDate: number;
  highestSpendPrimary: number;
  byCurrency: CurrencySpendSummary[];
}

/**
 * Single calendar month bucket in the new dates momentum series.
 */
export interface MonthlyDateBucket {
  monthKey: string;
  label: string;
  count: number;
}

/**
 * New dates velocity and recent timeline breakdown.
 */
export interface NewDatesStats {
  totalDates: number;
  last30Days: number;
  thisMonth: number;
  thisYear: number;
  avgPerMonth: number;
  monthlyTrend: MonthlyDateBucket[];
  busiestMonth: MonthlyDateBucket | null;
}

/**
 * Frequency count and percentage for one canonical intimacy level.
 */
export interface IntimacyLevelStat {
  level: CanonicalIntimacyLevel;
  count: number;
  percentage: number;
}

/**
 * Intimacy frequency and Dates2Bed progression analytics.
 */
export interface IntimacyFrequencyStats {
  totalConnections: number;
  anyIntimacyCount: number;
  anyIntimacyPercent: number;
  sexCount: number;
  sexPercent: number;
  dates2BedCount: number;
  dates2BedPercent: number;
  intimateDateLoggedCount: number;
  avgDatesToBed: number | null;
  levelBreakdown: IntimacyLevelStat[];
}

/**
 * Formats a numeric currency value with its symbol and clean decimal precision.
 * @param {number} amount - Numeric monetary amount.
 * @param {SpentCurrency} currency - ISO currency code (`EUR` | `USD` | `GBP`).
 * @returns {string} Formatted monetary string (e.g. `"€120"` or `"$42.50"`).
 */
export function formatCurrencyAmount(amount: number, currency: SpentCurrency): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? '€';
  if (!Number.isFinite(amount)) return `${symbol}0`;
  const rounded = Math.round(amount * 100) / 100;
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${symbol}${formatted}`;
}

function parseIsoDateUtc(isoDate: string): { year: number; month: number; day: number; ms: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const ms = Date.UTC(year, month - 1, day);
  return { year, month, day, ms };
}

function formatMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatMonthLabel(year: number, month: number): string {
  const monthName = SHORT_MONTH_LABELS[month - 1] ?? String(month);
  return `${monthName} ${String(year).slice(2)}`;
}

/**
 * Computes date spending statistics grouped by currency across all active pins.
 * @param {readonly DecryptedPin[]} pins - Active or soft-deleted decrypted pins.
 * @returns {MoneyStats} Totals, per-date averages, peak spend, and currency breakdown.
 */
export function computeMoneyStats(pins: readonly DecryptedPin[]): MoneyStats {
  const active = pins.filter((pin) => !pin.deletedAt);
  const buckets = new Map<SpentCurrency, { total: number; highest: number; count: number }>();

  let trackedCount = 0;

  for (const pin of active) {
    if (
      typeof pin.spentAmount !== 'number' ||
      !Number.isFinite(pin.spentAmount) ||
      pin.spentAmount < 0
    ) {
      continue;
    }
    trackedCount += 1;
    const currency: SpentCurrency = pin.spentCurrency ?? 'EUR';
    const current = buckets.get(currency) ?? { total: 0, highest: 0, count: 0 };
    current.total += pin.spentAmount;
    current.highest = Math.max(current.highest, pin.spentAmount);
    current.count += 1;
    buckets.set(currency, current);
  }

  const byCurrency: CurrencySpendSummary[] = Array.from(buckets.entries())
    .map(([currency, agg]) => ({
      currency,
      symbol: CURRENCY_SYMBOLS[currency],
      total: Number(agg.total.toFixed(2)),
      average: Number((agg.total / agg.count).toFixed(2)),
      highest: Number(agg.highest.toFixed(2)),
      count: agg.count,
    }))
    .sort((a, b) => b.total - a.total || b.count - a.count);

  const primary = byCurrency[0];

  return {
    totalActiveConnections: active.length,
    trackedCount,
    primaryCurrency: primary?.currency ?? 'EUR',
    primarySymbol: primary?.symbol ?? '€',
    totalSpentPrimary: primary?.total ?? 0,
    avgSpentPerTrackedDate: primary?.average ?? 0,
    highestSpendPrimary: primary?.highest ?? 0,
    byCurrency,
  };
}

/**
 * Computes new dates momentum metrics (last 30 days, current month, current year,
 * monthly average, peak month, and 6-month trend) from encounter dates (`dateMet`).
 * @param {readonly DecryptedPin[]} pins - Active or soft-deleted decrypted pins.
 * @param {Date} [now] - Reference clock date (defaults to current date).
 * @returns {NewDatesStats} Time-window counts and 6-month trend buckets.
 */
export function computeNewDatesStats(
  pins: readonly DecryptedPin[],
  now: Date = new Date(),
): NewDatesStats {
  const active = pins.filter((pin) => !pin.deletedAt);
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  const nowDay = now.getUTCDate();
  const nowUtcMs = Date.UTC(nowYear, nowMonth - 1, nowDay);
  const currentMonthKey = formatMonthKey(nowYear, nowMonth);
  const currentYearPrefix = `${nowYear}-`;
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  let last30Days = 0;
  let thisMonth = 0;
  let thisYear = 0;

  const monthCounts = new Map<string, { year: number; month: number; count: number }>();
  let earliestMonthIndex: number | null = null;
  let latestMonthIndex: number | null = null;

  for (const pin of active) {
    const parsed = parseIsoDateUtc(pin.dateMet);
    if (!parsed) continue;

    const deltaMs = nowUtcMs - parsed.ms;
    if (deltaMs >= 0 && deltaMs <= thirtyDaysMs) {
      last30Days += 1;
    }

    const monthKey = formatMonthKey(parsed.year, parsed.month);
    if (monthKey === currentMonthKey) {
      thisMonth += 1;
    }
    if (monthKey.startsWith(currentYearPrefix)) {
      thisYear += 1;
    }

    const existing = monthCounts.get(monthKey) ?? {
      year: parsed.year,
      month: parsed.month,
      count: 0,
    };
    existing.count += 1;
    monthCounts.set(monthKey, existing);

    const monthIndex = parsed.year * 12 + (parsed.month - 1);
    if (earliestMonthIndex === null || monthIndex < earliestMonthIndex) {
      earliestMonthIndex = monthIndex;
    }
    if (latestMonthIndex === null || monthIndex > latestMonthIndex) {
      latestMonthIndex = monthIndex;
    }
  }

  const nowMonthIndex = nowYear * 12 + (nowMonth - 1);
  // Anchor the 6-month trend to the latest observed month (or current month if later)
  // so logged dates stay visible even when browsing historical or upcoming test entries.
  const trendEndIndex =
    latestMonthIndex !== null ? Math.max(nowMonthIndex, latestMonthIndex) : nowMonthIndex;

  const monthlyTrend: MonthlyDateBucket[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const idx = trendEndIndex - offset;
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const key = formatMonthKey(year, month);
    monthlyTrend.push({
      monthKey: key,
      label: formatMonthLabel(year, month),
      count: monthCounts.get(key)?.count ?? 0,
    });
  }

  let busiestMonth: MonthlyDateBucket | null = null;
  for (const [key, entry] of monthCounts.entries()) {
    if (
      !busiestMonth ||
      entry.count > busiestMonth.count ||
      (entry.count === busiestMonth.count && key > busiestMonth.monthKey)
    ) {
      busiestMonth = {
        monthKey: key,
        label: formatMonthLabel(entry.year, entry.month),
        count: entry.count,
      };
    }
  }

  const spanMonths =
    earliestMonthIndex !== null && latestMonthIndex !== null
      ? Math.max(1, latestMonthIndex - earliestMonthIndex + 1)
      : 0;
  const totalDated = Array.from(monthCounts.values()).reduce((sum, entry) => sum + entry.count, 0);
  const avgPerMonth = spanMonths > 0 ? Number((totalDated / spanMonths).toFixed(1)) : 0;

  return {
    totalDates: active.length,
    last30Days,
    thisMonth,
    thisYear,
    avgPerMonth,
    monthlyTrend,
    busiestMonth,
  };
}

/**
 * Computes intimacy frequency rates, Dates2Bed averages, and canonical level breakdown
 * across all active connections.
 * @param {readonly DecryptedPin[]} pins - Active or soft-deleted decrypted pins.
 * @returns {IntimacyFrequencyStats} Intimacy percentages, Dates2Bed metrics, and per-level counts.
 */
export function computeIntimacyFrequencyStats(
  pins: readonly DecryptedPin[],
): IntimacyFrequencyStats {
  const active = pins.filter((pin) => !pin.deletedAt);
  const counts = new Map<CanonicalIntimacyLevel, number>();
  for (const level of CANONICAL_INTIMACY_LEVELS) {
    counts.set(level, 0);
  }

  let anyIntimacyCount = 0;
  let sexCount = 0;
  let dates2BedCount = 0;
  let intimateDateLoggedCount = 0;
  let datesToBedSum = 0;
  let datesToBedEntries = 0;

  for (const pin of active) {
    const canonical = normalizeIntimacyLevelForEditor(pin.intimacyLevel);
    counts.set(canonical, (counts.get(canonical) ?? 0) + 1);

    if (canonical !== 'none') {
      anyIntimacyCount += 1;
    }
    if (canonical === 'sex') {
      sexCount += 1;
    }
    if (canonical === 'oral_foreplay' || canonical === 'sex') {
      dates2BedCount += 1;
    }
    if (pin.firstIntimateDate && pin.firstIntimateDate.trim().length > 0) {
      intimateDateLoggedCount += 1;
    }
    if (pin.datesToBed && pin.datesToBed in DATES_TO_BED_NUMERIC) {
      datesToBedSum += DATES_TO_BED_NUMERIC[pin.datesToBed];
      datesToBedEntries += 1;
    }
  }

  const total = active.length;
  const toPercent = (count: number): number =>
    total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0;

  const levelBreakdown: IntimacyLevelStat[] = CANONICAL_INTIMACY_LEVELS.map((level) => {
    const count = counts.get(level) ?? 0;
    return {
      level,
      count,
      percentage: toPercent(count),
    };
  });

  return {
    totalConnections: total,
    anyIntimacyCount,
    anyIntimacyPercent: toPercent(anyIntimacyCount),
    sexCount,
    sexPercent: toPercent(sexCount),
    dates2BedCount,
    dates2BedPercent: toPercent(dates2BedCount),
    intimateDateLoggedCount,
    avgDatesToBed:
      datesToBedEntries > 0 ? Number((datesToBedSum / datesToBedEntries).toFixed(1)) : null,
    levelBreakdown,
  };
}
