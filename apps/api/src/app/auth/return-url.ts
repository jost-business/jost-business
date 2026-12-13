const PARSE_BASE = 'https://login.invalid';

/**
 * Where to send someone after the login: only paths on this site, so a
 * crafted link cannot send people to another site with a page that looks
 * like ours (open redirect).
 *
 * Parsed the way browsers parse it (WHATWG URL): they drop tabs and line
 * breaks and read backslashes as slashes, so `/\\host` or `/<tab>/host` would
 * lead elsewhere. Whatever does not stay on our origin becomes `/`. The
 * result is percent-encoded, so it is also a valid Location header (Node
 * refuses characters like `ł` there).
 */
export function safeReturnUrl(url: string | undefined): string {
  if (!url?.startsWith('/')) return '/';
  try {
    const parsed = new URL(url, PARSE_BASE);
    if (parsed.origin !== PARSE_BASE) return '/';
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return '/';
  }
}
