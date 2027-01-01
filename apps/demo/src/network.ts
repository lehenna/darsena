/*
 * Takes the panel's requests to the server running in this same page. The panel
 * does not know it is in a demo. Everything else passes through untouched.
 */
export interface Server {
  fetch(request: Request): Response | Promise<Response>;
}

export const ORIGIN = 'http://demo.darsena';

/** The browser does not allow setting "cookie" or "origin" on a request: its headers are replaced. */
export function request(method: string, path: string, session: string, body?: string) {
  const built = new Request(`${ORIGIN}${path}`, { method, body });
  const headers = new Headers({ origin: ORIGIN, cookie: `session=${session}`, 'content-type': 'application/json' });
  headers.set('content-length', String(new TextEncoder().encode(body ?? '').length));
  Object.defineProperty(built, 'headers', { value: headers });
  return built;
}

export function installNetwork(server: Server, session: string) {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const at = url.pathname.indexOf('/api/v1');
    if (at < 0) return real(input, init);
    // A short wait, so the loading states can be seen.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return server.fetch(request(init.method ?? 'GET', url.pathname.slice(at) + url.search, session, init.body as string | undefined));
  };
  // "Sign in with GitHub" would go to GitHub: in the demo, reloading is already signed in.
  document.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('a[href*="/api/v1/"]')) return;
    event.preventDefault();
    location.reload();
  }, true);
}
