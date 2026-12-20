import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { Keyboard } from 'react-native';

import MapScreen from '../app/(tabs)/map';
import SearchScreen from '../app/search';
import type { VenueMapProps } from '@/components/map/types';
import { i18n } from '@/lib/i18n';
import { card } from './fixtures';

const mockMap = jest.fn((_props: VenueMapProps) => null);
const mockSearch = jest.fn();
jest.mock('@/lib/location', () => ({ useLocation: () => ({}), areaQuery: () => ({}) }));
jest.mock('@/components/map/VenueMap', () => ({ VenueMap: (props: VenueMapProps) => mockMap(props) }));
jest.mock('@tanstack/react-query', () => ({
  useInfiniteQuery: () => mockSearch(),
  useQuery: () => ({}),
}));

beforeEach(() => {
  mockSearch.mockReturnValue({ data: { pages: [{ items: [], total: 0 }] } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function openSearch() {
  await render(
    <I18nextProvider i18n={i18n}>
      <SearchScreen />
    </I18nextProvider>,
  );
}

it('keeps the filters compact and dismisses the keyboard when switching to the map', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await openSearch();
  expect(screen.getByTestId('search-filters')).toHaveStyle({ flexGrow: 0 });
  await fireEvent.press(screen.getByTestId('view-map'));
  expect(dismiss).toHaveBeenCalled();
  expect(screen.queryByTestId('search-results')).toBeNull();
  expect(screen.getByTestId('search-filters')).toHaveStyle({ flexGrow: 0 });
  expect(screen.getByTestId('open-filters')).toBeOnTheScreen();
}, 30_000);

it('loads additional map results in French and closes stale previews on a filter change', async () => {
  const venue = card();
  const fetchNextPage = jest.fn();
  mockSearch.mockReturnValue({ data: { pages: [{ items: [venue], total: 21 }] }, hasNextPage: true, fetchNextPage });
  await i18n.changeLanguage('fr');
  try {
    await openSearch();
    await fireEvent.press(screen.getByTestId('view-map'));
    await fireEvent.press(screen.getByText('Voir plus'));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    await act(() => mockMap.mock.calls.at(-1)![0].onSelect(venue));
    expect(screen.getByTestId('map-preview')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('sort-rating'));
    expect(screen.queryByTestId('map-preview')).toBeNull();
  } finally {
    await act(async () => { await i18n.changeLanguage('en'); });
  }
});

it('retries failed searches from map mode', async () => {
  const refetch = jest.fn();
  mockSearch.mockReturnValue({ isError: true, refetch });
  await openSearch();
  await fireEvent.press(screen.getByTestId('view-map'));
  await fireEvent.press(screen.getByTestId('map-results-action'));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it('only prompts to search after the initial viewport has moved', async () => {
  await render(<I18nextProvider i18n={i18n}><MapScreen /></I18nextProvider>);
  const { initialRegion, onRegionChange } = mockMap.mock.calls.at(-1)![0];
  const viewport = { ...initialRegion, latitudeDelta: 0.13 };
  await act(() => onRegionChange?.({ ...initialRegion, latitude: 0, longitude: 0 }));
  await act(() => onRegionChange?.(initialRegion));
  await act(() => onRegionChange?.(viewport));
  expect(screen.queryByTestId('search-this-area')).toBeNull();
  await fireEvent(screen.getByTestId('map-viewport'), 'touchStart');
  await act(() => onRegionChange?.({ ...viewport, longitude: viewport.longitude + 0.03 }));
  await fireEvent.press(screen.getByTestId('search-this-area'));
  expect(screen.queryByTestId('search-this-area')).toBeNull();
});
