import { render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { HomeContent } from '../app/(tabs)/index';
import { i18n } from '@/lib/i18n';

import { homeFeed } from './fixtures';

describe('home feed', () => {
  it('renders every rail and labels boosted venues as sponsored', async () => {
    await render(
      <I18nextProvider i18n={i18n}>
        <HomeContent feed={homeFeed} />
      </I18nextProvider>,
    );
    expect(screen.getByText('Featured near you')).toBeTruthy();
    expect(screen.getByText('Open now near you')).toBeTruthy();
    expect(screen.getByText('Events this week')).toBeTruthy();
    expect(screen.getByText('Top rated in La Marsa')).toBeTruthy();
    expect(screen.getByText('Rooftop Sidi Bou')).toBeTruthy();
    expect(screen.getByText('Match night: EST vs CA')).toBeTruthy();
    // Exactly one boosted card → exactly one "Sponsorisé" label.
    expect(screen.getAllByTestId('sponsored-badge')).toHaveLength(1);
    expect(screen.getAllByText('Open · closes 00:00').length).toBeGreaterThan(0);
  });
});
