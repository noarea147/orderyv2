import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { Platform } from 'react-native';

import { pinIcon } from '@/components/map/MapControls';
import { MiniMap } from '@/components/map/MiniMap';
import { VenueMap } from '@/components/map/VenueMap';
import { regionAround } from '@/components/map/types';
import { i18n } from '@/lib/i18n';

import { card } from './fixtures';

const mockCamera = { easeTo: jest.fn(), zoomTo: jest.fn() };
const mockNativeCamera = { animateCamera: jest.fn(), animateToRegion: jest.fn() };
const mockNativeMap = jest.fn((_props: object) => null);
const mockLibreMap = jest.fn((_props: object) => null);
const mockLibreMarker = jest.fn((_props: { onPress?: () => void }) => null);
jest.mock('@maplibre/maplibre-react-native', () => {
  return {
    Map: (props: { children?: React.ReactNode }) => {
      mockLibreMap(props);
      return props.children ?? null;
    },
    Camera: ({ ref }: { ref: React.Ref<typeof mockCamera> }) => {
      jest.requireActual('react').useImperativeHandle(ref, () => mockCamera);
      return null;
    },
    Marker: (props: { children?: React.ReactNode; onPress?: () => void }) => {
      mockLibreMarker(props);
      return props.children ?? null;
    },
    UserLocation: () => null,
  };
});
jest.mock('react-native-maps', () => ({
  __esModule: true,
  default: (props: { children?: unknown; ref: React.Ref<typeof mockNativeCamera> }) => {
    jest.requireActual('react').useImperativeHandle(props.ref, () => mockNativeCamera);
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

  it('renders the no-key map and selects a venue when its pin is tapped', async () => {
    const onSelect = jest.fn();
    await render(
      <I18nextProvider i18n={i18n}>
        <VenueMap venues={[card()]} initialRegion={regionAround(36.8, 10.1)} onSelect={onSelect} testID="fallback-map" />
        <MiniMap lat={36.8} lng={10.1} title="Café" />
      </I18nextProvider>,
    );
    expect(mockLibreMap).toHaveBeenCalledWith(expect.objectContaining({ testID: 'fallback-map' }));
    expect(mockLibreMap.mock.calls[0]?.[0]).toHaveProperty('mapStyle', 'https://tiles.openfreemap.org/styles/liberty');
    mockLibreMarker.mock.calls[0]?.[0].onPress?.();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: 'Café El Marsa' }));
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

it.each(['android', 'ios'] as const)('recenters and zooms on %s after a pan', async (os) => {
  const previous = Platform.OS;
  Platform.OS = os;
  try {
    const props = {
      initialRegion: regionAround(36.8, 10.1),
      recenterTarget: { lat: 36.88, lng: 10.32 },
      venues: [card()],
      onSelect: jest.fn(),
    };
    const view = await render(<VenueMap {...props} />);
    if (os === 'android') {
      const map = mockLibreMap.mock.calls.at(-1)?.[0] as { onRegionDidChange: (event: object) => void };
      map.onRegionDidChange({ nativeEvent: { zoom: 10, center: [10, 36], bounds: [9, 35, 11, 37] } });
    } else {
      const map = mockNativeMap.mock.calls.at(-1)?.[0] as { onRegionChangeComplete: (region: typeof props.initialRegion) => void };
      await fireEvent.press(screen.getByTestId('map-zoom-in'));
      expect(mockNativeCamera.animateToRegion).toHaveBeenCalledWith(regionAround(36.8, 10.1, 0.03), 250);
      await act(() => map.onRegionChangeComplete(regionAround(36, 10)));
    }
    await fireEvent.press(screen.getByTestId('map-zoom-out'));
    await fireEvent.press(screen.getByTestId('map-recenter'));
    if (os === 'android') {
      expect(mockCamera.zoomTo).toHaveBeenCalledWith(9, { duration: 250 });
      expect(mockCamera.easeTo).toHaveBeenCalledWith({ center: [10.32, 36.88], duration: 400 });
    } else {
      expect(mockNativeCamera.animateToRegion).toHaveBeenLastCalledWith(regionAround(36, 10, 0.12), 250);
      expect(mockNativeCamera.animateCamera).toHaveBeenCalledWith({ center: { latitude: 36.88, longitude: 10.32 } }, { duration: 400 });
    }
    await view.rerender(<VenueMap {...props} selectedId="v1" />);
    expect(screen.queryByTestId('map-recenter')).toBeNull();
  } finally {
    Platform.OS = previous;
  }
});

it('distinguishes venue types and keeps highlighted stars', () => {
  expect(pinIcon(card())).toBe('cafe');
  expect(pinIcon(card({ types: ['restaurant'] }))).toBe('restaurant');
  expect(pinIcon(card({ types: ['restaurant'], highlightedPin: true }))).toBe('star');
});
