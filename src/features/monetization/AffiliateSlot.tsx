/**
 * @module features/monetization/AffiliateSlot
 * Organic affiliate & sponsor placement cards reading active rows from the public
 * read-only `affiliate_offers` Supabase table. Hidden in Vault / Discreet mode.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { AffiliateOffer, AffiliatePlacement } from '../../domain/models/monetization';
import { useTranslation } from '../../platform/i18n/LanguageContext';
import { recordMonetizationEvent } from '../../platform/supabase/monetization';

/**
 * Props for `AffiliateSlot`.
 */
export interface AffiliateSlotProps {
  offers: AffiliateOffer[];
  placement: AffiliatePlacement;
  discreetMode: boolean;
  /** Navigation key whose change resets any per-page dismissal so the slot reappears on other views. */
  resetKey?: string;
  /** Optional callback invoked when the user dismisses the affiliate slot for the current page view. */
  onDismiss?: () => void;
}

/**
 * Renders the top-priority active affiliate offer for a placement slot (hidden in Discreet mode).
 * Includes a subtle top-left mini `X` button that hides the slot for the current view and resets on navigation.
 * @param {AffiliateSlotProps} props - Active affiliate offers, target placement, discreet flag, and reset key.
 * @returns {React.JSX.Element | null} Affiliate card or null if empty, discreet mode is active, or dismissed.
 */
export function AffiliateSlot({
  offers,
  placement,
  discreetMode,
  resetKey,
  onDismiss,
}: AffiliateSlotProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(false);
  }, [resetKey]);

  const offer = offers.find((o) => o.placement === placement);
  const visible = Boolean(offer) && !discreetMode && !dismissed;

  useEffect(() => {
    if (!visible || !offer) return;
    void recordMonetizationEvent('affiliate_impression', placement, offer.id);
  }, [visible, placement, offer]);

  if (!visible || !offer) return null;

  return (
    <aside
      aria-label={t('ad.partnerAria')}
      data-testid="affiliate-slot"
      className="relative flex items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-[#080808] py-3 pr-4 pl-8 text-xs"
    >
      <button
        type="button"
        data-testid="affiliate-slot-dismiss"
        aria-label={t('ad.dismissBannerAria')}
        onClick={() => {
          setDismissed(true);
          onDismiss?.();
        }}
        className="absolute top-1.5 left-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#111111] text-neutral-400 transition hover:border-white/30 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>

      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2">
          <span className="rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-400 uppercase">
            {offer.badge ?? t('ad.partnerBadge')}
          </span>
          <span className="truncate font-semibold text-white">{offer.title}</span>
        </div>
        {offer.subtitle && <p className="truncate text-[11px] text-neutral-400">{offer.subtitle}</p>}
      </div>

      <a
        href={offer.targetUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={() => {
          void recordMonetizationEvent('affiliate_click', placement, offer.id);
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-500/40 bg-red-600/20 px-3 py-1.5 font-semibold text-white transition hover:bg-red-600/30"
      >
        {offer.ctaLabel}
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </aside>
  );
}
