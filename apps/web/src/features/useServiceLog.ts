import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { lastStamp, mergeLogs } from './logs.ts';

const PAGE = 300;
const count = (log: string) => log.split('\n').filter(Boolean).length;

/** El final del registro en vivo y, a petición, tramos anteriores hasta donde Docker los guarde. */
export function useServiceLog(path: string, live: boolean) {
  const [log, setLog] = useState<string>();
  const [error, setError] = useState<string>();
  const [complete, setComplete] = useState(false);
  const [loading, setLoading] = useState(false);
  const lines = useRef(PAGE);
  const current = useRef('');

  const add = useCallback((incoming: string) => {
    current.current = mergeLogs(current.current, incoming);
    setLog(current.current);
    setError(undefined);
  }, []);
  const read = useCallback((query: string) => api<{ log: string }>('GET', `${path}?${query}`), [path]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const since = lastStamp(current.current);
      try {
        const { log: next } = await read(since ? `since=${encodeURIComponent(since)}` : `lines=${PAGE}`);
        if (!active) return;
        if (!since) setComplete(count(next) < PAGE);
        add(next);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
      // Encadenado: una respuesta lenta no acumula peticiones.
      if (active && live) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [read, add, live]);

  const older = useCallback(async () => {
    setLoading(true);
    lines.current = Math.max(lines.current, count(current.current)) + PAGE * 2;
    try {
      const { log: next } = await read(`lines=${lines.current}`);
      setComplete(count(next) < lines.current);
      add(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [read, add]);

  return { log, error, loading, older: complete ? undefined : older };
}
