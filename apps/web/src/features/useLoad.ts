import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';

/** Carga una ruta y permite ejecutar acciones que la vuelven a cargar. */
export function useLoad<T>(path: string, refreshMs?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const reload = useCallback(() => api<T>('GET', path).then(setData), [path]);

  useEffect(() => {
    setData(undefined);
    setError(undefined);
    reload().catch((e: Error) => setError(e.message));
    if (!refreshMs) return;
    const timer = setInterval(() => void reload().catch(() => {}), refreshMs);
    return () => clearInterval(timer);
  }, [reload, refreshMs]);

  const act = useCallback(async (work: () => Promise<unknown>) => {
    setError(undefined);
    try {
      await work();
      await reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, [reload]);

  return { data, error, act, reload };
}
