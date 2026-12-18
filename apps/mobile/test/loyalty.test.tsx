import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import LoyaltyScreen from '../app/loyalty';
import { api } from '@/api/client';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ isSignedIn: true, me: { id: 'customer' }, requireAuth: jest.fn() }),
}));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));

it('celebrates only the receipt for the displayed QR and replaces it after redemption', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ['loyalty', 'customer'];
  const issue = jest.spyOn(api, 'post');
  const read = jest.spyOn(api, 'get').mockResolvedValue({ cards: [], result: null });
  const motion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const announce = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => {});
  const date = new Date(Date.now() + 120_000).toISOString();
  const qr = 'data:image/png;base64,example';
  issue
    .mockResolvedValueOnce({ id: 'first', qr, expiresAt: date })
    .mockResolvedValueOnce({ id: 'second', qr, expiresAt: date });
  const initialMetrics = {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 0, left: 0, right: 0, bottom: 0 },
  };
  const view = await render(
    <SafeAreaProvider initialMetrics={initialMetrics}>
      <QueryClientProvider client={queryClient}>
        <LoyaltyScreen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  try {
    const base = { venue: 'Jasmin', visits: 2, reward: 'Café offert' };
    await fireEvent.press(screen.getByText('Afficher mon QR'));
    await screen.findByText('Renouveler le QR');
    await act(async () => {
      queryClient.setQueryData(key, {
        cards: [],
        result: { ...base, id: 'old', action: 'stamp', balance: 2 },
      });
    });
    expect(screen.queryByText('Votre récompense vous attend !')).toBeNull();
    await act(async () => {
      queryClient.setQueryData(key, {
        cards: [],
        result: { ...base, id: 'first', action: 'stamp', balance: 2 },
      });
    });
    await screen.findByText('Votre récompense vous attend !');
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText('Afficher mon QR'));
    await screen.findByText('Renouveler le QR');
    await act(async () => {
      queryClient.setQueryData(key, {
        cards: [],
        result: { ...base, id: 'second', action: 'redeem', balance: 0 },
      });
    });
    await screen.findByText('Récompense remise !');
    expect(screen.queryByText('Renouveler le QR')).toBeNull();
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(2);
  } finally {
    await view.unmount();
    queryClient.clear();
    issue.mockRestore();
    read.mockRestore();
    motion.mockRestore();
    announce.mockRestore();
  }
});
