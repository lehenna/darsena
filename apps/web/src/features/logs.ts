export type Level = 'error' | 'warn' | 'info' | 'debug' | 'other';

const NAMES: Record<string, Level> = {
  fatal: 'error', panic: 'error', error: 'error', err: 'error', e: 'error', f: 'error', 50: 'error', 60: 'error',
  warn: 'warn', warning: 'warn', w: 'warn', 40: 'warn',
  info: 'info', log: 'info', notice: 'info', i: 'info', 30: 'info',
  debug: 'debug', trace: 'debug', d: 'debug', 10: 'debug', 20: 'debug',
};

/** Understands JSON (pino, zap, Mongo), "level=warn", "[error]" and upper-case words. */
export function levelOf(text: string): Level {
  const found = text.match(/"(?:level|severity|lvl)"\s*:\s*"?(\w+)/i)?.[1]
    ?? text.match(/"s"\s*:\s*"([FEWID])\d?"/)?.[1]
    ?? text.match(/\blevel=(\w+)/i)?.[1]
    ?? text.match(/\[(fatal|error|warn|warning|info|debug|trace)\]/i)?.[1]
    ?? text.match(/\b(FATAL|PANIC|ERROR|ERR|WARN|WARNING|INFO|LOG|NOTICE|DEBUG|TRACE)\b/)?.[1]
    ?? (/^\s*(\w*Error:|at )/.test(text) ? 'error' : undefined);
  if (found) return NAMES[found.toLowerCase()] ?? 'other';
  // The steps the panel writes down.
  return text.startsWith('==>') ? 'info' : 'other';
}

const STAMP = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\s+(?:\S+@\S+\s+\|\s+)?(.*)$/;

/** Splits off the time Docker adds and strips terminal colors. */
export function parseLog(log: string) {
  const seen = new Map<string, number>();
  return log.split('\n').filter(Boolean).map((raw) => {
    const clean = raw.replace(/\u001b\[[0-9;]*m/g, '');
    const [, stamp, rest] = clean.match(STAMP) ?? [];
    const text = rest ?? clean;
    // The identifier does not depend on position: loading older lines does not move painted ones.
    const times = seen.get(clean) ?? 0;
    seen.set(clean, times + 1);
    return { id: `${clean}#${times}`, time: stamp ? new Date(stamp).toLocaleTimeString([], { hour12: false }) : '', level: levelOf(text), text };
  });
}

/** Joins two stretches of the same log without repeating lines, in time order. */
export function mergeLogs(current: string, incoming: string) {
  const lines = new Set([...current.split('\n'), ...incoming.split('\n')].filter(Boolean));
  return [...lines].sort((a, b) => (a.match(STAMP)?.[1] ?? '').localeCompare(b.match(STAMP)?.[1] ?? '')).join('\n');
}
export const lastStamp = (log: string) => log.slice(log.lastIndexOf('\n') + 1).match(STAMP)?.[1];
