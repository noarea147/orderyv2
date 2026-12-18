import * as Notifications from 'expo-notifications';

import { configureApiClient } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { canRegisterPush, registerForPush } from '@/lib/push';

jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock('@/api/endpoints', () => ({ endpoints: { registerPushToken: jest.fn() } }));

const permission = jest.mocked(Notifications.getPermissionsAsync);
const ask = jest.mocked(Notifications.requestPermissionsAsync);
const register = jest.mocked(endpoints.registerPushToken);
const status = (granted: boolean, canAskAgain = true) => ({ granted, canAskAgain }) as never;

describe('push registration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'ExponentPushToken[x]' } as never);
    configureApiClient({ getToken: () => 'bearer' });
  });

  it('allows Android emulators and Android devices, but blocks other simulators', () => {
    expect(canRegisterPush('android', false)).toBe(true);
    expect(canRegisterPush('android', true)).toBe(true);
    expect(canRegisterPush('ios', false)).toBe(false);
    expect(canRegisterPush('ios', true)).toBe(true);
  });

  it('does not show the system question on its own (start of the app)', async () => {
    permission.mockResolvedValue(status(false));
    expect(await registerForPush()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks after an order or a follow, then registers the token', async () => {
    permission.mockResolvedValue(status(false));
    ask.mockResolvedValue(status(true));
    expect(await registerForPush(true)).toBe('ExponentPushToken[x]');
    expect(register).toHaveBeenCalledWith('ExponentPushToken[x]', expect.any(String));
  });

  it('does not ask again once declined for good', async () => {
    permission.mockResolvedValue(status(false, false));
    expect(await registerForPush(true)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks guests too (local "ready" alert) without registering a token', async () => {
    configureApiClient({ getToken: () => null });
    permission.mockResolvedValue(status(false));
    ask.mockResolvedValue(status(true));
    expect(await registerForPush(true)).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(register).not.toHaveBeenCalled();
  });
});
