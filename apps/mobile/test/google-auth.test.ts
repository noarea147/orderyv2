import { endpoints } from '@/api/endpoints';

describe('Google auth', () => {
  it('exchanges a Google ID token for Ordery’s bearer session', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ redirect: false, user: { id: 'google-user' } }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-auth-token': 'ordery-session-token' },
      }),
    );
    global.fetch = fetchMock;

    try {
      const result = await endpoints.signInGoogle('google-id-token');
      expect(result.token).toBe('ordery-session-token');
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/sign-in/social'),
        expect.objectContaining({
          method: 'POST',
          credentials: 'omit',
          body: JSON.stringify({ provider: 'google', idToken: { token: 'google-id-token' } }),
        }),
      );
    } finally {
      global.fetch = originalFetch;
    }
  });
});
