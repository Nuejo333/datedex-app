/**
 * @module features/stats/StatsDashboard
 * Dedicated Datédex Stats view aggregating all journey analytics moved out of Pokédex
 * (World Coverage, Top Nationalities, Achievement Badges, Dates2Bed) alongside new
 * Money stats, New Dates momentum, and Intimacy Frequency breakdown with Discreet masking.
 */
import { useMemo } from 'react';
import { Award, CalendarPlus, Flame, Globe, Wallet } from 'lucide-react';
import {
  computeIntimacyFrequencyStats,
  computeMoneyStats,
  computeNewDatesStats,
  formatCurrencyAmount,
} from '../../domain/analytics/journeyStats';
import {
  computeBadges,
  computeTopNationalities,
  computeWorldCoverage,
} from '../../domain/analytics/pokedexStats';
import type { CanonicalIntimacyLevel, DecryptedPin } from '../../domain/models/pin';
import { formatHudDates2Bed } from '../../domain/vault/masking';
import { useTranslation } from '../../platform/i18n/LanguageContext';
import type { TranslationKey } from '../../platform/i18n/translations';

const BADGE_TRANSLATION_KEYS: Record<string, { title: TranslationKey; desc: TranslationKey }> = {
  'first-stamp': {
    title: 'pokedex.badge.first-stamp.title',
    desc: 'pokedex.badge.first-stamp.desc',
  },
  polyglot: {
    title: 'pokedex.badge.polyglot.title',
    desc: 'pokedex.badge.polyglot.desc',
  },
  jetsetter: {
    title: 'pokedex.badge.jetsetter.title',
    desc: 'pokedex.badge.jetsetter.desc',
  },
  chemistry: {
    title: 'pokedex.badge.chemistry.title',
    desc: 'pokedex.badge.chemistry.desc',
  },
  'irl-charm': {
    title: 'pokedex.badge.irl-charm.title',
    desc: 'pokedex.badge.irl-charm.desc',
  },
};

const INTIMACY_LEVEL_KEYS: Record<CanonicalIntimacyLevel, TranslationKey> = {
  none: 'intimacy.none',
  kiss: 'intimacy.kiss',
  passionate_kiss: 'intimacy.passionate_kiss',
  hand_foreplay: 'intimacy.hand_foreplay',
  oral_foreplay: 'intimacy.oral_foreplay',
  sex: 'intimacy.sex',
};

/**
 * Props for `StatsDashboard`.
 */
export interface StatsDashboardProps {
  /** Active decrypted pins stored locally or synced from cloud. */
  pins: DecryptedPin[];
  /** Masks sensitive spend and intimacy statistics when Vault / Discreet mode is active. */
  discreetMode: boolean;
}

/**
 * Renders the dedicated Stats page with World Coverage, Top Nationalities, Money stats,
 * New Dates momentum, Intimacy Frequency breakdown, and Achievement Badges.
 * @param {StatsDashboardProps} props - Active pins and Discreet mode flag.
 * @returns {React.JSX.Element} Full Stats dashboard.
 */
export function StatsDashboard({
  pins,
  discreetMode,
}: StatsDashboardProps): React.JSX.Element {
  const { t } = useTranslation();

  const coverage = useMemo(() => computeWorldCoverage(pins), [pins]);
  const topNationalities = useMemo(() => computeTopNationalities(pins, 5), [pins]);
  const badges = useMemo(() => computeBadges(pins), [pins]);
  const moneyStats = useMemo(() => computeMoneyStats(pins), [pins]);
  const newDatesStats = useMemo(() => computeNewDatesStats(pins), [pins]);
  const intimacyStats = useMemo(() => computeIntimacyFrequencyStats(pins), [pins]);

  const maxMonthlyCount = useMemo(
    () => Math.max(1, ...newDatesStats.monthlyTrend.map((b) => b.count)),
    [newDatesStats.monthlyTrend],
  );

  const maskValue = (value: string): string => (discreetMode ? '•••' : value);

  return (
    <div
      data-testid="stats-dashboard"
      className="w-full max-w-full space-y-4 overflow-x-hidden overscroll-x-none touch-pan-y"
    >
      <header className="space-y-1">
        <h1 className="text-base font-extrabold tracking-tight text-white">
          {t('stats.title')}
        </h1>
        <p className="text-xs text-neutral-400">{t('stats.subtitle')}</p>
      </header>

      {/* 1. World Coverage + Top Nationalities (moved from Pokédex) */}
      <section className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div
          data-testid="stats-world-coverage"
          className="min-w-0 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-neutral-200 uppercase">
              <Globe className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
              <span className="truncate">{t('pokedex.worldCoverage')}</span>
            </h2>
            <span className="shrink-0 text-sm font-bold text-red-400">
              {coverage.unlockedCount}/{coverage.totalCountries} ({coverage.percentage}%)
            </span>
          </div>
          <progress
            max={coverage.totalCountries}
            value={coverage.unlockedCount}
            aria-label={t('pokedex.worldCoverageAria')}
            className="dd-progress h-2.5 w-full overflow-hidden rounded-full"
          />
          <p className="mt-2 text-[11px] text-neutral-400">
            {coverage.unlockedCount === 0
              ? t('pokedex.coverageEmpty')
              : coverage.unlockedCount === 1
                ? t('pokedex.coverageStampedSingle', { count: coverage.unlockedCount })
                : t('pokedex.coverageStampedPlural', { count: coverage.unlockedCount })}
          </p>
        </div>

        <div
          data-testid="stats-top-nationalities"
          className="min-w-0 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
        >
          <h2 className="mb-2.5 text-xs font-semibold text-neutral-200 uppercase">
            {t('pokedex.topNationalities')}
          </h2>
          {topNationalities.length === 0 ? (
            <p className="text-xs text-neutral-400">{t('pokedex.noEntriesYet')}</p>
          ) : (
            <ul className="space-y-1.5">
              {topNationalities.map((nat) => (
                <li key={nat.code} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-neutral-200">
                    {nat.flag} {nat.name}
                  </span>
                  <span className="shrink-0 font-mono text-neutral-400">
                    {nat.count} • {nat.avgRating.toFixed(1)} / 10
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 2. Money Stats */}
      <section
        data-testid="stats-money-card"
        className="min-w-0 space-y-3 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-200 uppercase">
            <Wallet className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            {t('stats.money.title')}
          </h2>
          <span className="text-[11px] text-neutral-400">
            {t('stats.money.trackedCount', {
              count: moneyStats.trackedCount,
              total: moneyStats.totalActiveConnections,
            })}
          </span>
        </div>

        {moneyStats.trackedCount === 0 ? (
          <p className="text-xs text-neutral-400">{t('stats.money.empty')}</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
                <div
                  data-testid="stats-money-total"
                  className="text-sm font-bold text-white"
                >
                  {maskValue(
                    formatCurrencyAmount(moneyStats.totalSpentPrimary, moneyStats.primaryCurrency),
                  )}
                </div>
                <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
                  {t('stats.money.totalSpent')}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
                <div
                  data-testid="stats-money-average"
                  className="text-sm font-bold text-red-400"
                >
                  {maskValue(
                    formatCurrencyAmount(
                      moneyStats.avgSpentPerTrackedDate,
                      moneyStats.primaryCurrency,
                    ),
                  )}
                </div>
                <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
                  {t('stats.money.avgPerDate')}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
                <div
                  data-testid="stats-money-highest"
                  className="text-sm font-bold text-white"
                >
                  {maskValue(
                    formatCurrencyAmount(
                      moneyStats.highestSpendPrimary,
                      moneyStats.primaryCurrency,
                    ),
                  )}
                </div>
                <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
                  {t('stats.money.highestSpend')}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-white/10 pt-2.5">
              <p className="text-[11px] font-medium text-neutral-400">
                {t('stats.money.currencyBreakdown')}
              </p>
              <ul className="space-y-1">
                {moneyStats.byCurrency.map((row) => (
                  <li
                    key={row.currency}
                    data-testid={`stats-money-currency-${row.currency}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-neutral-200">
                      {row.currency} ({row.count})
                    </span>
                    <span className="font-mono text-neutral-300">
                      {maskValue(formatCurrencyAmount(row.total, row.currency))} ·{' '}
                      <span className="text-neutral-400">
                        {t('stats.money.avgShort', {
                          amount: maskValue(formatCurrencyAmount(row.average, row.currency)),
                        })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </section>

      {/* 3. New Dates Momentum */}
      <section
        data-testid="stats-new-dates-card"
        className="min-w-0 space-y-3 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-200 uppercase">
            <CalendarPlus className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            {t('stats.newDates.title')}
          </h2>
          {newDatesStats.busiestMonth && (
            <span className="text-[11px] text-neutral-400">
              {t('stats.newDates.busiestMonth', {
                month: newDatesStats.busiestMonth.label,
                count: newDatesStats.busiestMonth.count,
              })}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-new-dates-30d" className="text-sm font-bold text-white">
              {newDatesStats.last30Days}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.newDates.last30Days')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-new-dates-month" className="text-sm font-bold text-white">
              {newDatesStats.thisMonth}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.newDates.thisMonth')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-new-dates-year" className="text-sm font-bold text-white">
              {newDatesStats.thisYear}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.newDates.thisYear')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-new-dates-avg" className="text-sm font-bold text-red-400">
              {newDatesStats.avgPerMonth.toFixed(1)}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.newDates.avgPerMonth')}
            </div>
          </div>
        </div>

        {newDatesStats.totalDates === 0 ? (
          <p className="text-xs text-neutral-400">{t('stats.newDates.empty')}</p>
        ) : (
          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <p className="text-[11px] font-medium text-neutral-400">
              {t('stats.newDates.monthlyTrend')}
            </p>
            <div className="grid grid-cols-6 items-end gap-1.5 pt-1">
              {newDatesStats.monthlyTrend.map((bucket) => {
                const heightPct =
                  bucket.count === 0
                    ? 8
                    : Math.max(18, Math.round((bucket.count / maxMonthlyCount) * 100));
                return (
                  <div
                    key={bucket.monthKey}
                    data-testid={`stats-month-bucket-${bucket.monthKey}`}
                    className="flex flex-col items-center gap-1"
                  >
                    <span className="font-mono text-[10px] text-neutral-300">{bucket.count}</span>
                    <div className="flex h-14 w-full items-end rounded-md bg-[#111111] p-1">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-sm transition-all ${
                          bucket.count > 0 ? 'bg-red-600' : 'bg-white/10'
                        }`}
                      />
                    </div>
                    <span className="truncate text-[10px] text-neutral-400">{bucket.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 4. Intimacy Frequency Stats (includes Dates2Bed moved out of top HUD) */}
      <section
        data-testid="stats-intimacy-card"
        className="min-w-0 space-y-3 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-200 uppercase">
            <Flame className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            {t('stats.intimacy.title')}
          </h2>
          <span className="text-[11px] text-neutral-400">
            {discreetMode
              ? '•••'
              : t('stats.intimacy.loggedDates', {
                  count: intimacyStats.intimateDateLoggedCount,
                })}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-intimacy-any" className="text-sm font-bold text-white">
              {maskValue(`${intimacyStats.anyIntimacyPercent.toFixed(0)}%`)}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.intimacy.anyRate')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-intimacy-sex" className="text-sm font-bold text-red-400">
              {maskValue(`${intimacyStats.sexPercent.toFixed(0)}%`)}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.intimacy.sexRate')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-intimacy-dates2bed" className="text-sm font-bold text-red-400">
              {formatHudDates2Bed(intimacyStats.dates2BedPercent, discreetMode)}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.intimacy.dates2Bed')}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] px-2.5 py-2">
            <div data-testid="stats-intimacy-avg-d2b" className="text-sm font-bold text-white">
              {intimacyStats.avgDatesToBed === null
                ? '—'
                : maskValue(intimacyStats.avgDatesToBed.toFixed(1))}
            </div>
            <div className="text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
              {t('stats.intimacy.avgDatesToBed')}
            </div>
          </div>
        </div>

        {intimacyStats.totalConnections === 0 ? (
          <p className="text-xs text-neutral-400">{t('stats.intimacy.empty')}</p>
        ) : (
          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <p className="text-[11px] font-medium text-neutral-400">
              {t('stats.intimacy.breakdownTitle')}
            </p>
            <ul className="space-y-1.5">
              {intimacyStats.levelBreakdown.map((item) => (
                <li
                  key={item.level}
                  data-testid={`stats-intimacy-level-${item.level}`}
                  className="space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-200">{t(INTIMACY_LEVEL_KEYS[item.level])}</span>
                    <span className="font-mono text-neutral-400">
                      {maskValue(`${item.count} (${item.percentage.toFixed(0)}%)`)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#111111]">
                    <div
                      style={{ width: discreetMode ? '0%' : `${item.percentage}%` }}
                      className={`h-full rounded-full ${
                        item.level === 'sex' || item.level === 'oral_foreplay'
                          ? 'bg-red-600'
                          : 'bg-white/70'
                      }`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 5. Achievement Badges (moved from Pokédex) */}
      <section
        data-testid="stats-badges-card"
        className="min-w-0 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4"
      >
        <h2 className="mb-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-200 uppercase">
          <Award className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
          {t('pokedex.achievementBadges')}
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {badges.map((badge) => {
            const badgeKeys = BADGE_TRANSLATION_KEYS[badge.id];
            const badgeTitle = badgeKeys ? t(badgeKeys.title) : badge.title;
            const badgeDesc = badgeKeys ? t(badgeKeys.desc) : badge.description;
            return (
              <span
                key={badge.id}
                title={badgeDesc}
                className={`max-w-full rounded-lg border px-2.5 py-1 text-[11px] font-medium break-words ${
                  badge.unlocked
                    ? 'border-red-500/50 bg-red-600/20 text-white'
                    : 'border-white/15 bg-[#111111] text-neutral-400'
                }`}
              >
                {badge.unlocked ? '✓ ' : ''}
                {badgeTitle} ({badge.progressText})
              </span>
            );
          })}
        </div>
      </section>
    </div>
  );
}
