/**
 * @module features/monetization/__tests__/AdBannerSlot.test
 * Unit tests verifying the top-left mini `X` dismiss button on `AdBannerSlot` and
 * `AffiliateSlot`, per-page hiding, automatic reset on navigation (`resetKey` change),
 * and localized accessibility labels (`en`, `it`, `es`).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AffiliateOffer } from '../../../domain/models/monetization';
import { LanguageProvider } from '../../../platform/i18n/LanguageContext';
import { AdBannerSlot } from '../AdBannerSlot';
import { AffiliateSlot } from '../AffiliateSlot';

vi.mock('../../../platform/supabase/monetization', () => ({
  recordMonetizationEvent: vi.fn().mockResolvedValue(undefined),
}));

const SAMPLE_OFFERS: AffiliateOffer[] = [
  {
    id: 'offer-1',
    placement: 'pokedex_feed',
    title: 'Date Night Guide',
    subtitle: 'Curated cocktail spots',
    ctaLabel: 'Explore',
    targetUrl: 'https://example.com/offer',
    badge: 'Partner',
    priority: 1,
  },
];

describe('Sponsor banners mini X dismiss & navigation reset', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('hides AdBannerSlot when top-left mini X is clicked and restores it when resetKey changes', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <LanguageProvider initialLocale="en">
        <AdBannerSlot
          isPro={false}
          resetKey="map:0:0"
          onDismiss={onDismiss}
          onUpgradeClick={vi.fn()}
        />
      </LanguageProvider>,
    );

    const dismissBtn = screen.getByTestId('ad-banner-dismiss');
    expect(dismissBtn).toHaveAttribute('aria-label', 'Dismiss sponsored banner');
    expect(dismissBtn.className).toContain('top-1.5');
    expect(dismissBtn.className).toContain('left-1.5');

    fireEvent.click(dismissBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('ad-banner-slot')).toBeNull();

    // Navigating to another page (resetKey changes) restores the sponsor banner
    rerender(
      <LanguageProvider initialLocale="en">
        <AdBannerSlot
          isPro={false}
          resetKey="pokedex:0:0"
          onDismiss={onDismiss}
          onUpgradeClick={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('ad-banner-slot')).toBeInTheDocument();
  });

  it('renders localized dismiss aria-labels in Italian and Spanish', () => {
    const { unmount } = render(
      <LanguageProvider initialLocale="it">
        <AdBannerSlot isPro={false} resetKey="map" onUpgradeClick={vi.fn()} />
      </LanguageProvider>,
    );
    expect(screen.getByTestId('ad-banner-dismiss')).toHaveAttribute(
      'aria-label',
      'Chiudi banner sponsorizzato',
    );
    unmount();

    render(
      <LanguageProvider initialLocale="es">
        <AdBannerSlot isPro={false} resetKey="rizz" onUpgradeClick={vi.fn()} />
      </LanguageProvider>,
    );
    expect(screen.getByTestId('ad-banner-dismiss')).toHaveAttribute(
      'aria-label',
      'Cerrar banner patrocinado',
    );
  });

  it('hides AffiliateSlot when its top-left mini X is clicked and restores it when resetKey changes', () => {
    const { rerender } = render(
      <LanguageProvider initialLocale="en">
        <AffiliateSlot
          offers={SAMPLE_OFFERS}
          placement="pokedex_feed"
          discreetMode={false}
          resetKey="pokedex:0:0"
        />
      </LanguageProvider>,
    );

    const dismissBtn = screen.getByTestId('affiliate-slot-dismiss');
    expect(dismissBtn).toHaveAttribute('aria-label', 'Dismiss sponsored banner');
    fireEvent.click(dismissBtn);
    expect(screen.queryByTestId('affiliate-slot')).toBeNull();

    rerender(
      <LanguageProvider initialLocale="en">
        <AffiliateSlot
          offers={SAMPLE_OFFERS}
          placement="pokedex_feed"
          discreetMode={false}
          resetKey="map:0:0"
        />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('affiliate-slot')).toBeInTheDocument();
  });
});
