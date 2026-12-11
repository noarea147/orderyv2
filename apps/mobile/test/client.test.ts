import { api, authRequest, configureApiClient } from '@/api/client';
import { subscribeSse } from '@/lib/sse';

const mockExpoFetch = jest.fn();
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockExpoFetch(...args) }));

function answer(body: unknown) {
  return { ok: true, status: 200, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) };
}

describe('API client', () => {
  const realFetch = global.fetch;
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(answer({ token: 'tok' }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    configureApiClient({ getToken: () => null });
  });

  it('never stores or sends cookies: a stale session cookie would fail the CSRF check of guest writes', async () => {
    await api.post('/orders', { venueId: 'v1' });
    await api.get('/home');
    await authRequest('/sign-in/email', { email: 'a@b.c', password: 'x' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) expect(init).toMatchObject({ credentials: 'omit' });

    mockExpoFetch.mockReturnValue(new Promise(() => undefined));
    subscribeSse('http://x/stream', {}, jest.fn(), jest.fn())();
    expect(mockExpoFetch.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit' });
  });

  it('authenticates with the bearer token only', async () => {
    configureApiClient({ getToken: () => 'secret' });
    await api.get('/me');
    expect(fetchMock.mock.calls[0]?.[1].headers).toMatchObject({ Authorization: 'Bearer secret' });
  });
});
