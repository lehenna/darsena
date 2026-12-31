/** Líneas CLAVE=valor. Admite comentarios, "export" y comillas que rodean el valor. */
export function parseDotenv(text: string): { key: string; value: string }[] {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const [, key, raw] = match;
    out.set(key!, /^(["']).*\1$/.test(raw!) ? raw!.slice(1, -1) : raw!);
  }
  return [...out].map(([key, value]) => ({ key, value }));
}
