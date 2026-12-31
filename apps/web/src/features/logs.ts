export type Level = 'error' | 'warn' | 'info' | 'debug' | 'other';

const NAMES: Record<string, Level> = {
  fatal: 'error', panic: 'error', error: 'error', err: 'error', e: 'error', f: 'error', 50: 'error', 60: 'error',
  warn: 'warn', warning: 'warn', w: 'warn', 40: 'warn',
  info: 'info', log: 'info', notice: 'info', i: 'info', 30: 'info',
  debug: 'debug', trace: 'debug', d: 'debug', 10: 'debug', 20: 'debug',
};

/** Entiende JSON (pino, zap, Mongo), "level=warn", "[error]" y las palabras en mayúsculas. */
export function levelOf(text: string): Level {
  const found = text.match(/"(?:level|severity|lvl)"\s*:\s*"?(\w+)/i)?.[1]
    ?? text.match(/"s"\s*:\s*"([FEWID])\d?"/)?.[1]
    ?? text.match(/\blevel=(\w+)/i)?.[1]
    ?? text.match(/\[(fatal|error|warn|warning|info|debug|trace)\]/i)?.[1]
    ?? text.match(/\b(FATAL|PANIC|ERROR|ERR|WARN|WARNING|INFO|LOG|NOTICE|DEBUG|TRACE)\b/)?.[1]
    ?? (/^\s*(\w*Error:|at )/.test(text) ? 'error' : undefined);
  return (found && NAMES[found.toLowerCase()]) || 'other';
}

/** Separa la hora que añade Docker y quita los colores de terminal. */
export function parseLog(log: string) {
  return log.split('\n').filter(Boolean).map((raw, id) => {
    const clean = raw.replace(/\u001b\[[0-9;]*m/g, '');
    const [, stamp, rest] = clean.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\s+(?:\S+@\S+\s+\|\s+)?(.*)$/) ?? [];
    const text = rest ?? clean;
    return { id, time: stamp ? new Date(stamp).toLocaleTimeString([], { hour12: false }) : '', level: levelOf(text), text };
  });
}
