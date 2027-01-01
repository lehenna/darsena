import type { Member, SetupStatus } from '@deploy/contracts';
import { Loading, Narrow, Notice } from '@deploy/ui';
import { useCallback, useEffect, useState } from 'react';
import { api, RequestError } from './api.ts';
import { Home } from './features/Home.tsx';
import { Login } from './features/Login.tsx';
import { Setup } from './features/Setup.tsx';

type State = { status: SetupStatus; me: Member | undefined };

export function App() {
  const [state, setState] = useState<State>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const status = await api<SetupStatus>('GET', '/setup/status');
      const me = status.initialized
        ? await api<Member>('GET', '/me').catch((e) => {
            if (e instanceof RequestError && e.status === 401) return undefined;
            throw e;
          })
        : undefined;
      setState({ status, me });
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (error) return <Narrow><Notice tone="danger">{error}</Notice></Narrow>;
  if (!state) return <Narrow><Loading /></Narrow>;
  if (!state.status.initialized) return <Setup callbackUrl={state.status.callbackUrl} onDone={load} />;
  if (!state.me) return <Login hasOwner={state.status.hasOwner} denied={state.status.denied} />;
  return <Home me={state.me} onSignOut={load} />;
}
