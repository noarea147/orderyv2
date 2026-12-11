import { render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { Platform } from 'react-native';

import { MiniMap } from '@/components/map/MiniMap';
import { VenueMap } from '@/components/map/VenueMap';
import { regionAround } from '@/components/map/types';
import { i18n } from '@/lib/i18n';

import { card } from './fixtures';

const mockNativeMap = jest.fn((_props: object) => null);
jest.mock('react-native-maps', () => ({
  __esModule: true,
  default: (props: { children?: unknown }) => {
    mockNativeMap(props);
    return props.children ?? null;
  },
  Marker: ({ children }: { children?: unknown }) => children ?? null,
  UrlTile: () => null,
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'standalone', expoConfig: { extra: { androidMaps: false } } },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

describe('maps in an Android build without a Google Maps key', () => {
  const os = Platform.OS;
  beforeAll(() => {
    Platform.OS = 'android';
  });
  afterAll(() => {
    Platform.OS = os;
  });

  it('lists the venues instead of mounting the native map, which would crash the app', async () => {
    await render(
      <I18nextProvider i18n={i18n}>
        <VenueMap venues={[card()]} initialRegion={regionAround(36.8, 10.1)} onSelect={jest.fn()} />
        <MiniMap lat={36.8} lng={10.1} title="Café" />
      </I18nextProvider>,
    );
    expect(screen.getByText('Café El Marsa')).toBeTruthy();
    expect(screen.getByText(/map is not available/)).toBeTruthy();
    expect(mockNativeMap).not.toHaveBeenCalled();
  });
});

describe('native map pins', () => {
  const os = Platform.OS;
  beforeAll(() => {
    Platform.OS = 'ios';
  });
  afterAll(() => {
    Platform.OS = os;
  });

  it('labels boosted map_pin venues "Sponsorisé" and leaves the others unlabelled', async () => {
    await render(
      <I18nextProvider i18n={i18n}>
        <VenueMap
          venues={[
            card({ id: 'v1', lat: 36.88, lng: 10.32, highlightedPin: true, sponsored: true, boostId: 'b1' }),
            card({ id: 'v2', name: 'Café Lac', lat: 36.84, lng: 10.24 }),
          ]}
          initialRegion={regionAround(36.86, 10.28, 0.12)}
          onSelect={jest.fn()}
        />
      </I18nextProvider>,
    );
    expect(mockNativeMap).toHaveBeenCalled();
    expect(screen.getAllByTestId('sponsored-badge')).toHaveLength(1);
  });
});
