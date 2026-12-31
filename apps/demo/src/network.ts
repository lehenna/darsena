/*
 * Lleva las peticiones del panel al servidor que corre en esta misma página. El
 * panel no sabe que está en una demo. Todo lo demás pasa sin tocar.
 */
export interface Server {
  fetch(request: Request): Response | Promise<Response>;
}

export const ORIGIN = 'http://demo.darsena';

/** El navegador no deja poner "cookie" ni "origin" en una petición: se sustituyen sus cabeceras. */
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
    // Un instante de espera, para que se vean los estados de carga.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return server.fetch(request(init.method ?? 'GET', url.pathname.slice(at) + url.search, session, init.body as string | undefined));
  };
  // "Entrar con GitHub" iría a GitHub: en la demo recargar ya deja la sesión iniciada.
  document.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('a[href*="/api/v1/"]')) return;
    event.preventDefault();
    location.reload();
  }, true);
}
