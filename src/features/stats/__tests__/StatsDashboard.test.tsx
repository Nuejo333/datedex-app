/**
 * @module features/stats/__tests__/StatsDashboard.test
 * Component tests for the dedicated Stats page covering moved Pokédex analytics
 * (World Coverage, Top Nationalities, Achievement Badges) plus Money, New Dates,
 * Intimacy Frequency stats, Discreet mode masking, and localization.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DecryptedPin } from '../../../domain/models/pin';
import { LanguageProvider } from '../../../platform/i18n/LanguageContext';
import { StatsDashboard } from '../StatsDashboard';

function makePin(overrides: Partial<DecryptedPin> = {}): DecryptedPin {
  return {
    id: crypto.randomUUID(),
    name: 'Elena',
    age: 26,
    nationalityCode: 'FR',
    city: 'Paris',
    latitude: 48.8566,
    longitude: 2.3522,
    rating: 4.5,
    generalVote: 9,
    relationshipStatus: 'dating',
    intimacyLevel: 'sex',
    metChannel: 'IRL',
    dateMet: '2026-11-20',
    firstIntimateDate: '2026-11-22',
    datesToBed: '2',
    spentCurrency: 'EUR',
    spentAmount: 90,
    notes: 'Marais wine bar',
    vaultLocked: false,
    vaultAlias: '',
    photoDataUrl: null,
    photoStoragePath: null,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    deletedAt: null,
    syncPending: true,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
});

describe('StatsDashboard', () => {
  const samplePins: DecryptedPin[] = [
    makePin({
      nationalityCode: 'FR',
      city: 'Paris',
      spentCurrency: 'EUR',
      spentAmount: 100,
      intimacyLevel: 'sex',
      datesToBed: '2',
      dateMet: '2026-11-20',
      firstIntimateDate: '2026-11-22',
    }),
    makePin({
      nationalityCode: 'IT',
      city: 'Milan',
      spentCurrency: 'USD',
      spentAmount: 50,
      intimacyLevel: 'kiss',
      datesToBed: null,
      dateMet: '2026-10-12',
      firstIntimateDate: '',
    }),
  ];

  it('renders World Coverage, Top Nationalities, Money stats, New Dates momentum, Intimacy Frequency, and Badges', () => {
    render(
      <LanguageProvider initialLocale="en">
        <StatsDashboard pins={samplePins} discreetMode={false} />
      </LanguageProvider>,
    );

    expect(screen.getByTestId('stats-dashboard')).toBeInTheDocument();
    expect(screen.getByTestId('stats-world-coverage')).toHaveTextContent('2/195');
    expect(screen.getByTestId('stats-top-nationalities')).toHaveTextContent('France');
    expect(screen.getByTestId('stats-top-nationalities')).toHaveTextContent('Italy');

    // Money stats
    expect(screen.getByTestId('stats-money-total')).toHaveTextContent('€100');
    expect(screen.getByTestId('stats-money-currency-EUR')).toHaveTextContent('€100');
    expect(screen.getByTestId('stats-money-currency-USD')).toHaveTextContent('$50');

    // New dates stats
    expect(screen.getByTestId('stats-new-dates-card')).toHaveTextContent('New Dates Momentum');
    expect(screen.getByTestId('stats-new-dates-avg')).toHaveTextContent('1.0');

    // Intimacy frequency + Dates2Bed moved here
    expect(screen.getByTestId('stats-intimacy-any')).toHaveTextContent('100%');
    expect(screen.getByTestId('stats-intimacy-sex')).toHaveTextContent('50%');
    expect(screen.getByTestId('stats-intimacy-dates2bed')).toHaveTextContent('50%');
    expect(screen.getByTestId('stats-intimacy-avg-d2b')).toHaveTextContent('2.0');
    expect(screen.getByTestId('stats-intimacy-level-sex')).toHaveTextContent('1 (50%)');
    expect(screen.getByTestId('stats-intimacy-level-kiss')).toHaveTextContent('1 (50%)');

    // Achievement badges
    expect(screen.getByTestId('stats-badges-card')).toHaveTextContent('Passport Stamped');
  });

  it('masks sensitive spend and intimacy figures in Discreet mode and localizes headings in Italian', () => {
    render(
      <LanguageProvider initialLocale="it">
        <StatsDashboard pins={samplePins} discreetMode />
      </LanguageProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Statistiche' })).toBeInTheDocument();
    expect(screen.getByTestId('stats-money-total')).toHaveTextContent('•••');
    expect(screen.getByTestId('stats-intimacy-sex')).toHaveTextContent('•••');
    expect(screen.getByTestId('stats-intimacy-dates2bed')).toHaveTextContent('•••');
  });
});
