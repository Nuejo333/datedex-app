/**
 * @module features/pokedex/PokedexDashboard
 * Searchable, chronologically ordered Pokédex card feed featuring sequential `#N` badges,
 * Encounter & Intimacy dates, official 0–10 ratings, and synchronized city filters
 * (`All Cities`, `Born in`, `Lives in`, `Met in`). Global journey analytics live in `StatsDashboard`.
 */
import { useMemo, useState } from 'react';
import { Calendar, Flame, Lock, MapPin, Search, X } from 'lucide-react';
import { assignChronologicalNumbers } from '../../domain/analytics/chronology';
import {
  filterPins,
  getPinTenScaleScore,
  type PokedexFilter,
} from '../../domain/analytics/pokedexStats';
import { COUNTRY_BY_CODE, getCountryFlag, normalizeGeoText } from '../../domain/countries/countries';
import {
  EMPTY_CITY_FILTER,
  getCityOptionsForDimension,
  toCityFilterCriteria,
  type ActiveCityFilter,
  type CityFilterDimension,
} from '../../domain/filters/pinCityFilters';
import {
  MetChannelSchema,
  RelationshipStatusSchema,
  formatCompactBadgeDate,
  type DecryptedPin,
  type MetChannel,
  type RelationshipStatus,
} from '../../domain/models/pin';
import { maskPinForDiscreet } from '../../domain/vault/masking';
import { useTranslation } from '../../platform/i18n/LanguageContext';
import type { TranslationKey } from '../../platform/i18n/translations';

const STATUS_TRANSLATION_KEY: Record<RelationshipStatus, TranslationKey> = {
  talking: 'status.talking',
  first_date: 'status.first_date',
  dating: 'status.dating',
  situationship: 'status.situationship',
  exclusive: 'status.exclusive',
  standby_ghosted: 'status.standby_ghosted',
  standby_ghosting: 'status.standby_ghosting',
  friends: 'status.friends',
  archived: 'status.archived',
};

/**
 * Props for `PokedexDashboard`.
 */
export interface PokedexDashboardProps {
  pins: DecryptedPin[];
  discreetMode: boolean;
  /** Optional shared city filter controlled by the root app shell so Pokédex and Map stay in sync. */
  cityFilter?: ActiveCityFilter;
  /** Callback when the user changes or clears the city filter. */
  onCityFilterChange?: (next: ActiveCityFilter) => void;
  onSelectPin: (pin: DecryptedPin) => void;
}

/**
 * Renders the searchable, chronologically ordered Pokédex cards and global dating analytics dashboard.
 * @param {PokedexDashboardProps} props - Pins, discreet toggle, city filter state, and card click callback.
 * @returns {React.JSX.Element} Pokédex analytics & card feed.
 */
export function PokedexDashboard({
  pins,
  discreetMode,
  cityFilter: controlledCityFilter,
  onCityFilterChange,
  onSelectPin,
}: PokedexDashboardProps): React.JSX.Element {
  const { t } = useTranslation();
  const [internalCityFilter, setInternalCityFilter] =
    useState<ActiveCityFilter>(EMPTY_CITY_FILTER);
  const activeCityFilter = controlledCityFilter ?? internalCityFilter;
  const updateCityFilter = onCityFilterChange ?? setInternalCityFilter;

  const [filter, setFilter] = useState<PokedexFilter>({
    searchQuery: '',
    nationalityCode: 'ALL',
    status: 'all',
    channel: 'all',
    minRating: 0,
    sortBy: 'chronological',
  });

  // Always compute canonical chronological #1..#N profile numbers deterministically
  const numberedPins = useMemo(() => assignChronologicalNumbers(pins), [pins]);

  const cityOptions = useMemo(
    () => getCityOptionsForDimension(numberedPins, activeCityFilter.dimension),
    [numberedPins, activeCityFilter.dimension],
  );

  const filtered = useMemo(() => {
    const cityCriteria = toCityFilterCriteria(activeCityFilter);
    return filterPins(numberedPins, {
      ...filter,
      birthCity: cityCriteria.birthCity,
      livingCity: cityCriteria.livingCity,
      metCity: cityCriteria.metCity,
      anyCity: cityCriteria.anyCity,
    });
  }, [numberedPins, filter, activeCityFilter]);

  const representedCountries = useMemo(() => {
    const codes = Array.from(new Set(numberedPins.map((p) => p.nationalityCode)));
    return codes.sort((a, b) => a.localeCompare(b));
  }, [numberedPins]);

  const hasActiveCityFilter =
    activeCityFilter.dimension !== 'all' || activeCityFilter.city.trim().length > 0;

  return (
    <div
      data-testid="pokedex-dashboard"
      className="w-full max-w-full space-y-4 overflow-x-hidden overscroll-x-none touch-pan-y"
    >
      {/* Search & Filters (including synchronized Birth / Living / Met City filters) */}
      <section className="min-w-0 space-y-2.5 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-neutral-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label={t('pokedex.searchAria')}
            value={filter.searchQuery}
            onChange={(e) => setFilter((prev) => ({ ...prev, searchQuery: e.target.value }))}
            placeholder={t('pokedex.searchPlaceholder')}
            className="dd-input pl-9 text-base sm:text-sm"
          />
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
          <select
            aria-label={t('pokedex.filterCountryAria')}
            value={filter.nationalityCode}
            onChange={(e) => setFilter((prev) => ({ ...prev, nationalityCode: e.target.value }))}
            className="dd-input min-w-0 text-base sm:text-xs"
          >
            <option value="ALL">{t('pokedex.allCountries')}</option>
            {representedCountries.map((code) => (
              <option key={code} value={code}>
                {getCountryFlag(code)} {COUNTRY_BY_CODE.get(code)?.name ?? code}
              </option>
            ))}
          </select>

          <select
            aria-label={t('pokedex.filterStatusAria')}
            value={filter.status}
            onChange={(e) =>
              setFilter((prev) => ({
                ...prev,
                status: e.target.value as RelationshipStatus | 'all',
              }))
            }
            className="dd-input min-w-0 text-base sm:text-xs"
          >
            <option value="all">{t('pokedex.allStatuses')}</option>
            {RelationshipStatusSchema.options.map((opt) => (
              <option key={opt} value={opt}>
                {t(STATUS_TRANSLATION_KEY[opt])}
              </option>
            ))}
          </select>

          <select
            aria-label={t('pokedex.filterChannelAria')}
            value={filter.channel}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, channel: e.target.value as MetChannel | 'all' }))
            }
            className="dd-input min-w-0 text-base sm:text-xs"
          >
            <option value="all">{t('pokedex.allChannels')}</option>
            {MetChannelSchema.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>

          <select
            aria-label={t('pokedex.sortAria')}
            value={filter.sortBy}
            onChange={(e) =>
              setFilter((prev) => ({
                ...prev,
                sortBy: e.target.value as PokedexFilter['sortBy'],
              }))
            }
            className="dd-input min-w-0 text-base sm:text-xs"
          >
            <option value="chronological">{t('pokedex.sortChronological')}</option>
            <option value="recent">{t('pokedex.sortRecent')}</option>
            <option value="rating">{t('pokedex.sortRating')}</option>
            <option value="name">{t('pokedex.sortName')}</option>
          </select>
        </div>

        {/* Synchronized City Filter Row: All Cities / Born in / Lives in / Met in */}
        <div
          data-testid="pokedex-city-filter"
          className="flex min-w-0 flex-wrap items-center gap-2 border-t border-white/15 pt-2.5"
        >
          <MapPin className="h-3.5 w-3.5 shrink-0 text-red-500" aria-hidden="true" />
          <select
            data-testid="pokedex-city-dimension"
            aria-label={t('cityFilter.dimensionAria')}
            value={activeCityFilter.dimension}
            onChange={(e) => {
              const nextDimension = e.target.value as CityFilterDimension;
              const nextOptions = getCityOptionsForDimension(numberedPins, nextDimension);
              const normalizedCurrent = normalizeGeoText(activeCityFilter.city);
              const keepCity =
                nextOptions.find((option) => normalizeGeoText(option) === normalizedCurrent) ?? '';
              updateCityFilter({ dimension: nextDimension, city: keepCity });
            }}
            className="dd-input min-w-0 flex-1 py-1.5 text-base sm:text-xs"
          >
            <option value="all">{t('cityFilter.allCities')}</option>
            <option value="birthCity">{t('cityFilter.bornIn')}</option>
            <option value="livingCity">{t('cityFilter.livesIn')}</option>
            <option value="metCity">{t('cityFilter.metIn')}</option>
          </select>

          <select
            data-testid="pokedex-city-value"
            aria-label={t('cityFilter.cityAria')}
            value={activeCityFilter.city}
            onChange={(e) =>
              updateCityFilter({
                ...activeCityFilter,
                city: e.target.value,
              })
            }
            className="dd-input min-w-0 flex-1 py-1.5 text-base sm:text-xs"
          >
            <option value="">{t('cityFilter.allValues')}</option>
            {cityOptions.map((cityName) => (
              <option key={cityName} value={cityName}>
                {cityName}
              </option>
            ))}
          </select>

          {hasActiveCityFilter && (
            <button
              type="button"
              data-testid="pokedex-city-filter-clear"
              aria-label={t('cityFilter.clearAria')}
              onClick={() => updateCityFilter(EMPTY_CITY_FILTER)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-[#111111] px-2.5 py-1.5 text-xs font-medium text-neutral-200 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {t('cityFilter.clear')}
            </button>
          )}
        </div>
      </section>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#080808] p-8 text-center">
          <p className="text-sm font-medium text-neutral-200">{t('pokedex.emptyTitle')}</p>
          <p className="mt-1 text-xs text-neutral-400">{t('pokedex.emptySubtitle')}</p>
        </div>
      ) : (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2" data-testid="pokedex-cards">
          {filtered.map((pin) => {
            const display = maskPinForDiscreet(pin, discreetMode);
            const flag = getCountryFlag(pin.nationalityCode);
            const encounterDateStr = formatCompactBadgeDate(pin.dateMet) || pin.dateMet;
            const intimacyDateStr = display.isMasked
              ? '•••'
              : formatCompactBadgeDate(pin.firstIntimateDate) ||
                t('pokedex.card.noIntimacyDate');

            return (
              <button
                key={pin.id}
                type="button"
                data-testid={`pokedex-card-${pin.id}`}
                onClick={() => onSelectPin(pin)}
                className="flex min-w-0 max-w-full items-start gap-3 overflow-x-hidden rounded-2xl border border-white/15 bg-[#080808] p-3.5 text-left transition hover:border-red-500/60 hover:bg-[#111111]"
              >
                {display.displayPhotoUrl ? (
                  <img
                    src={display.displayPhotoUrl}
                    alt={display.displayName}
                    className="h-16 w-16 shrink-0 rounded-xl object-cover"
                  />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#111111] text-2xl">
                    {display.isMasked ? (
                      <Lock className="h-6 w-6 text-red-500" />
                    ) : (
                      pin.avatarEmoji || flag
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-sm font-bold text-white">
                      <span
                        data-testid={`pokedex-card-number-${pin.id}`}
                        className="shrink-0 rounded border border-white/15 bg-[#111111] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white"
                      >
                        #{pin.entryNumber}
                      </span>
                      <span className="truncate">
                        {flag} {display.displayName}
                        {!display.isMasked && pin.age ? `, ${pin.age}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-md border border-red-500/40 bg-red-600/20 px-1.5 py-0.5 text-[11px] font-bold text-red-300">
                      {getPinTenScaleScore(pin).toFixed(1)} / 10
                    </span>
                  </div>

                  <p className="truncate text-xs text-neutral-300">
                    {display.displayCity} • {pin.metChannel} •{' '}
                    {t(STATUS_TRANSLATION_KEY[pin.relationshipStatus])}
                  </p>

                  {/* Chronological Encounter Date + Intimacy Date strip */}
                  <div
                    data-testid={`pokedex-card-dates-${pin.id}`}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-300"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-neutral-300" aria-hidden="true" />
                      <span className="text-neutral-400">{t('pokedex.card.encounterDate')}:</span>{' '}
                      <span className="font-mono text-neutral-200">{encounterDateStr}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flame className="h-3 w-3 text-red-500" aria-hidden="true" />
                      <span className="text-neutral-400">{t('pokedex.card.intimacyDate')}:</span>{' '}
                      <span className="font-mono text-red-300">{intimacyDateStr}</span>
                    </span>
                  </div>

                  <p className="line-clamp-2 text-[11px] text-neutral-400">
                    {display.displayNotes || t('pokedex.noPrivateNotes')}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
