/**
 * @module features/map/components/MapPinPreviewCard
 * Compact square (`aspect-square`) contact preview card displayed when tapping an
 * individual map pin. Follows semantic `<article>` card structure (`<header>`, `<dl>`,
 * `<footer>`), respects Vault / Discreet mode masking, and provides quick edit/close actions.
 */
import { useEffect } from 'react';
import { MapPin, Pencil, X } from 'lucide-react';
import { getPinTenScaleScore } from '../../../domain/analytics/pokedexStats';
import { COUNTRY_BY_CODE, getCountryFlag } from '../../../domain/countries/countries';
import type { MapMarker } from '../../../domain/map/types';
import type { DecryptedPin, RelationshipStatus } from '../../../domain/models/pin';
import type { DisplayPin } from '../../../domain/vault/masking';
import { useTranslation } from '../../../platform/i18n/LanguageContext';
import type { TranslationKey } from '../../../platform/i18n/translations';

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
 * Props for `MapPinPreviewCard`.
 */
export interface MapPinPreviewCardProps {
  /** Tapped map marker (primary or 2nd nationality pin). */
  marker: MapMarker;
  /** Masked/unmasked display projection resolved through `maskPinForDiscreet`. */
  display: DisplayPin;
  /** Full decrypted pin record when available in `pinLookup`. */
  pin: DecryptedPin | null;
  /** Whether global Vault / Discreet mode is active. */
  discreetMode: boolean;
  /** Extract 1- or 2-letter uppercase initials for badge rendering. */
  initials: string;
  /** Dismisses the preview card. */
  onClose: () => void;
  /** Optional quick action to open full contact details / editor modal. */
  onEdit?: () => void;
}

/**
 * Renders a compact square contact preview overlay over the map canvas with core details
 * (avatar/flag/initials, masked-safe name, age/status/rating, nationality & cities) and quick actions.
 * @param {MapPinPreviewCardProps} props - Marker, display projection, pin metadata, and callbacks.
 * @returns {React.JSX.Element} Square contact preview card.
 */
export function MapPinPreviewCard({
  marker,
  display,
  pin,
  discreetMode,
  initials,
  onClose,
  onEdit,
}: MapPinPreviewCardProps): React.JSX.Element {
  const { t } = useTranslation();

  // Allow dismissing the floating preview card via Escape key
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isMasked = discreetMode || display.isMasked;
  const isSecondaryPin = marker.nationalityRole === 'secondary';
  const roots =
    pin?.nationalities && pin.nationalities.length > 0
      ? pin.nationalities
      : marker.nationalities && marker.nationalities.length > 0
        ? marker.nationalities
        : [marker.nationalityCode];

  const primaryCountry = COUNTRY_BY_CODE.get(roots[0] ?? marker.nationalityCode);
  const secondaryCountry = roots[1] ? COUNTRY_BY_CODE.get(roots[1]) : undefined;
  const tenScaleScore = pin
    ? getPinTenScaleScore(pin)
    : Number((marker.rating * 2).toFixed(1));

  const birthCity = (pin?.birthCity ?? marker.birthCity ?? '').trim();
  const livingCity = (pin?.livingCity ?? marker.livingCity ?? '').trim();
  const metCity = (pin?.metCity ?? marker.metCity ?? '').trim();
  const statusLabel = pin ? t(STATUS_TRANSLATION_KEY[pin.relationshipStatus]) : '';

  const citySummaryRows: Array<{ label: string; value: string }> = [];
  if (!isMasked) {
    if (birthCity) citySummaryRows.push({ label: t('map.previewBorn'), value: birthCity });
    if (livingCity) citySummaryRows.push({ label: t('map.previewLives'), value: livingCity });
    if (metCity) citySummaryRows.push({ label: t('map.previewMet'), value: metCity });
    if (citySummaryRows.length === 0 && display.displayCity) {
      citySummaryRows.push({ label: t('map.previewBorn'), value: display.displayCity });
    }
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+5.5rem)] z-30 flex justify-center px-4">
      <article
        data-testid="map-pin-preview-card"
        data-nationality-role={isSecondaryPin ? 'secondary' : 'primary'}
        aria-label={t('map.previewCardAria', { name: display.displayName })}
        className="pointer-events-auto flex aspect-square w-[252px] max-w-[calc(100vw-2rem)] flex-col justify-between overflow-hidden rounded-2xl border border-white/20 bg-[#080808]/95 p-3.5 text-white shadow-2xl shadow-black/95 backdrop-blur-md"
      >
        {/* Header: Avatar/Flag/Initials + Name + Close button */}
        <header className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {display.displayPhotoUrl ? (
              <img
                src={display.displayPhotoUrl}
                alt={display.displayName}
                className="h-11 w-11 shrink-0 rounded-xl border border-white/20 object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-[#111111] text-lg"
              >
                {isMasked ? getCountryFlag(marker.nationalityCode) : pin?.avatarEmoji || getCountryFlag(marker.nationalityCode)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1">
                <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#111111] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  <span aria-hidden="true">{getCountryFlag(marker.nationalityCode)}</span>
                  {!isMasked && initials && <span>{initials}</span>}
                </span>
                {pin?.entryNumber !== undefined && (
                  <span className="font-mono text-[10px] font-semibold text-neutral-400">
                    #{pin.entryNumber}
                  </span>
                )}
                {!isMasked && (
                  <span
                    data-testid="map-preview-rating"
                    className="rounded-full bg-red-600/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-400"
                  >
                    {tenScaleScore.toFixed(1)}/10
                  </span>
                )}
              </div>

              <h3
                data-testid="map-preview-name"
                className="mt-1 truncate text-sm font-bold leading-tight text-white"
              >
                {display.displayName}
              </h3>

              <p className="truncate text-[11px] text-neutral-400">
                {!isMasked && pin?.age ? `${t('map.previewAge', { age: pin.age })}` : ''}
                {!isMasked && pin?.age && statusLabel ? ' · ' : ''}
                {!isMasked ? statusLabel : t('map.previewPrivateLocation')}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="map-preview-close"
            aria-label={t('map.previewCloseAria')}
            onClick={onClose}
            className="inline-flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#111111] text-neutral-300 transition hover:border-white/35 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </header>

        {/* Body: Nationality heritage + key city lines */}
        <div className="my-2 min-h-0 flex-1 space-y-1.5 overflow-hidden border-y border-white/10 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {primaryCountry && (
              <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#111111] px-1.5 py-0.5 text-[10px] font-medium text-neutral-200">
                <span aria-hidden="true">{primaryCountry.flag}</span>
                <span className="truncate max-w-[92px]">{primaryCountry.name}</span>
              </span>
            )}
            {secondaryCountry && (
              <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-600/15 px-1.5 py-0.5 text-[10px] font-medium text-neutral-100">
                <span aria-hidden="true">{secondaryCountry.flag}</span>
                <span className="truncate max-w-[82px]">{secondaryCountry.name}</span>
              </span>
            )}
            {isSecondaryPin && (
              <span
                data-testid="map-preview-secondary-badge"
                className="rounded-md bg-red-600 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase"
              >
                {t('map.secondaryPinBadge')}
              </span>
            )}
          </div>

          {isMasked ? (
            <p className="flex items-center gap-1 text-[11px] text-neutral-400">
              <MapPin className="h-3 w-3 shrink-0 text-neutral-500" aria-hidden="true" />
              <span className="truncate">{t('map.previewPrivateLocation')}</span>
            </p>
          ) : (
            <dl className="space-y-0.5">
              {citySummaryRows.slice(0, 3).map((row) => (
                <div key={row.label} className="flex items-center gap-1.5">
                  <dt className="shrink-0 text-[10px] font-semibold tracking-wide text-neutral-400 uppercase">
                    {row.label}:
                  </dt>
                  <dd className="min-w-0 truncate text-[11px] font-medium text-neutral-100">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {/* Footer: Quick Edit/Details action */}
        <footer className="flex items-center gap-2">
          {onEdit && (
            <button
              type="button"
              data-testid="map-preview-open-edit"
              onClick={onEdit}
              className="inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {t('map.previewEditDetails')}
            </button>
          )}
        </footer>
      </article>
    </div>
  );
}
