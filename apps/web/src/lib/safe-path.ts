/**
 * Same-origin relative path check shared by the login/signup pages (server), the auth forms
 * (client) and the payment return URL. It resolves the value the way a browser would (the URL
 * parser drops ASCII tab/newline, turns `\` into `/`, …) and only accepts it when the origin
 * stays the same, so `//evil.com`, `/\evil.com` and `/%09/evil.com` (tab bypass) are rejected.
 * Returns the normalized path + search + hash, or `null`.
 */
export function sameOriginPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/')) return null;
  // Control characters and whitespace have no business in a redirect target.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(value)) return null;
  const base = 'http://same-origin.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  // `/..//evil.com` normalizes to the path `//evil.com`, which a second resolution takes off-origin.
  if (url.pathname.startsWith('//')) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
