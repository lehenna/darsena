import type { DeploymentStatus } from '@deploy/contracts';
import { Chip, Loading, LogView, Notice } from '@deploy/ui';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { parseLog } from './logs.ts';

const active = (status?: DeploymentStatus) => status === 'building' || status === 'running';

/** Los pasos de un despliegue y la salida de su build, en vivo mientras dura. */
export function DeployLog({ id }: { id: string }) {
  const [data, setData] = useState<{ log: string; status: DeploymentStatus }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = true;
      try {
        const next = await api<{ log: string; status: DeploymentStatus }>('GET', `/deployments/${id}/log`);
        if (!mounted) return;
        setData(next);
        setError(undefined);
        again = active(next.status);
      } catch (e) {
        if (mounted) setError((e as Error).message);
      }
      if (mounted && again) timer = setTimeout(poll, 1500);
    };
    void poll();
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [id]);
  const lines = useMemo(() => parseLog(data?.log ?? ''), [data?.log]);
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  return (
    <>
      {active(data.status) && <div><Chip tone="busy">{data.status === 'building' ? 'Construyendo la imagen' : 'Arrancando réplicas'}</Chip></div>}
      <LogView lines={lines} />
    </>
  );
}
