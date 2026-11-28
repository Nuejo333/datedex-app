/**
 * @module features/pins/RealCitySelector
 * Accessible live typeahead city combobox backed by the offline world city + coordinates
 * dataset (including smaller coastal/regional towns such as Olbia and Cannigione).
 * Keeps the suggestion dropdown completely hidden until the user types a non-empty query,
 * prioritizing cities from the selected heritage roots (`Main Roots` / `2nd Roots`) while
 * always accepting custom/unlisted town names.
 */
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import {
  getCountryFlag,
  normalizeGeoText,
  suggestCitiesForTypeahead,
  type CityCoordinateEntry,
} from '../../domain/countries/countries';
import { useTranslation } from '../../platform/i18n/LanguageContext';

/**
 * Props for `RealCitySelector`.
 */
export interface RealCitySelectorProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (nextCity: string) => void;
  /** Ordered ISO alpha-2 country codes whose cities rank first in typeahead proposals. */
  countryCodes: readonly string[];
  /** Retained for prop compatibility; typeahead searches all real cities while prioritizing `countryCodes`. */
  allowAllCountries?: boolean;
  /** Optional placeholder shown in the empty input (defaults to localized typeahead hint). */
  emptyOptionLabel?: string;
  /** Optional test ID applied to the wrapper. */
  testId?: string;
}

/**
 * Renders a live typeahead city combobox that stays completely clean (zero pre-rendered
 * list) until the user types a query, then shows matching real cities/towns and supports
 * custom/unlisted city names seamlessly.
 * @param {RealCitySelectorProps} props - Field metadata, active country roots, and change handler.
 * @returns {React.JSX.Element} Accessible live typeahead city input.
 */
export function RealCitySelector({
  id,
  name,
  label,
  value,
  onChange,
  countryCodes,
  emptyOptionLabel,
  testId,
}: RealCitySelectorProps): React.JSX.Element {
  const { t } = useTranslation();
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = value.trim();

  const suggestions = useMemo<CityCoordinateEntry[]>(
    () => (trimmedQuery.length > 0 ? suggestCitiesForTypeahead(trimmedQuery, countryCodes, 8) : []),
    [trimmedQuery, countryCodes],
  );

  const hasExactSuggestion = useMemo(() => {
    const norm = normalizeGeoText(trimmedQuery);
    if (!norm) return false;
    return suggestions.some((entry) => normalizeGeoText(entry.city) === norm);
  }, [trimmedQuery, suggestions]);

  const showCustomProposal = trimmedQuery.length > 0 && !hasExactSuggestion;
  const totalOptions = suggestions.length + (showCustomProposal ? 1 : 0);
  // Only show suggestions when the user is actively typing a non-empty query
  const showListbox = isOpen && trimmedQuery.length > 0 && totalOptions > 0;

  const commitSelection = (nextCity: string): void => {
    onChange(nextCity.trim());
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!showListbox) {
      if (event.key === 'ArrowDown' && trimmedQuery.length > 0 && totalOptions > 0) {
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex(0);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % totalOptions);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? totalOptions - 1 : prev - 1));
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      if (activeIndex >= 0 && activeIndex < suggestions.length) {
        event.preventDefault();
        const picked = suggestions[activeIndex];
        if (picked) commitSelection(picked.city);
      } else if (activeIndex === suggestions.length && showCustomProposal) {
        event.preventDefault();
        commitSelection(trimmedQuery);
      } else {
        setIsOpen(false);
      }
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const activeDescendantId =
    showListbox && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div data-testid={testId} className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-neutral-300">
        {label}
      </label>

      <div className="relative flex min-w-0 items-center">
        <input
          id={id}
          name={name}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showListbox}
          aria-controls={showListbox ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          maxLength={120}
          value={value}
          placeholder={emptyOptionLabel ?? t('citySelector.typePlaceholder')}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next);
            setIsOpen(next.trim().length > 0);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            if (value.trim().length > 0) {
              setIsOpen(true);
            }
          }}
          onBlur={() => {
            setIsOpen(false);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          className={`dd-input min-w-0 text-base sm:text-sm ${value.length > 0 ? 'pr-9' : ''}`}
        />

        {value.length > 0 && (
          <button
            type="button"
            aria-label={t('citySelector.clearAria', { label })}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              setIsOpen(false);
              setActiveIndex(-1);
            }}
            className="absolute right-2 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full text-neutral-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {showListbox && (
        <ul
          id={listboxId}
          role="listbox"
          data-testid={`${id}-suggestions`}
          aria-label={t('citySelector.suggestionsAria', { label })}
          className="max-h-48 overflow-y-auto overscroll-y-contain rounded-xl border border-white/20 bg-[#111111] p-1 shadow-xl shadow-black/80"
        >
          {suggestions.map((entry, idx) => {
            const isHighlighted = idx === activeIndex;
            return (
              <li
                key={`${entry.city}-${entry.countryCode}`}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isHighlighted}
                onMouseDown={(e) => {
                  // Prevent input blur before selection commits on mouse/touch
                  e.preventDefault();
                  commitSelection(entry.city);
                }}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                  isHighlighted
                    ? 'bg-red-600 text-white'
                    : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="min-w-0 truncate font-medium">
                  {entry.region ? `${entry.city} — ${entry.region}` : entry.city}
                </span>
                <span className="shrink-0 font-mono text-[10px] opacity-80">
                  {getCountryFlag(entry.countryCode)} {entry.countryCode}
                </span>
              </li>
            );
          })}

          {showCustomProposal && (
            <li
              id={`${listboxId}-opt-${suggestions.length}`}
              role="option"
              data-testid={`${id}-custom-option`}
              aria-selected={activeIndex === suggestions.length}
              onMouseDown={(e) => {
                e.preventDefault();
                commitSelection(trimmedQuery);
              }}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border-t border-white/10 px-2.5 py-2 text-xs transition ${
                activeIndex === suggestions.length
                  ? 'bg-red-600 text-white'
                  : 'text-neutral-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="truncate font-medium">
                {t('citySelector.useCustom', { city: trimmedQuery })}
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
