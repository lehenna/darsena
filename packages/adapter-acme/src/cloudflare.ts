const API = 'https://api.cloudflare.com/client/v4';

/** TXT records in whichever zone of the token holds the name. */
export function cloudflareZone(token: string, api = API) {
  async function call(method: string, path: string, body?: object) {
    const response = await fetch(`${api}${path}`, {
      method,
      signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const answer = (await response.json().catch(() => ({}))) as { success?: boolean; result?: any; errors?: { message: string }[] };
    if (!answer.success) throw new Error(`Cloudflare: ${answer.errors?.[0]?.message ?? response.status}`);
    return answer.result;
  }

  /** "_acme-challenge.quality.example.com" lives in the zone "example.com". */
  async function zoneOf(name: string) {
    const labels = name.split('.');
    for (let from = 0; from < labels.length - 1; from++) {
      const [zone] = await call('GET', `/zones?name=${encodeURIComponent(labels.slice(from).join('.'))}`);
      if (zone) return String(zone.id);
    }
    throw new Error(`Cloudflare: the token cannot see the zone of ${name}`);
  }

  return {
    /** Returns what removes the record. */
    async addText(name: string, content: string) {
      const zone = await zoneOf(name);
      const record = await call('POST', `/zones/${zone}/dns_records`, { type: 'TXT', name, content, ttl: 60 });
      return async () => void (await call('DELETE', `/zones/${zone}/dns_records/${record.id}`));
    },
  };
}
