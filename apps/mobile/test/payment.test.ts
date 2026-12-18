import * as WebBrowser from 'expo-web-browser';

import { endpoints } from '@/api/endpoints';
import { payOrder } from '@/lib/payment';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('@/api/endpoints', () => ({ endpoints: { initPayment: jest.fn(), payment: jest.fn() } }));

const init = jest.mocked(endpoints.initPayment);
const open = jest.mocked(WebBrowser.openAuthSessionAsync);

describe('Konnect payment of an order', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(endpoints.payment).mockResolvedValue({} as never);
  });

  it('opens the page created with the order, without initialising the payment a second time', async () => {
    await payOrder({ id: 'o1', paymentId: 'p1', paymentUrl: 'https://pay/1' }, 'a+b');
    expect(init).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('https://pay/1', 'ordery://order/o1?t=a%2Bb');
    expect(endpoints.payment).toHaveBeenCalledWith('p1', 'a+b');
  });

  it('asks the server for the page when there is none yet ("Pay now")', async () => {
    init.mockResolvedValue({ paymentUrl: 'https://pay/2' } as never);
    await payOrder({ id: 'o1', paymentId: 'p1' }, null);
    expect(init).toHaveBeenCalledWith('p1', 'ordery://order/o1', null);
    expect(open).toHaveBeenCalledWith('https://pay/2', 'ordery://order/o1');
  });
});
