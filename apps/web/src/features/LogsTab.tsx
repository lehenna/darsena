import type { ComponentDetail } from '@deploy/contracts';
import { Chip, Empty, Loading, LogView, Row, SearchField, Toggle } from '@deploy/ui';
import { useMemo, useState } from 'react';
import { Topic } from './help.tsx';
import { parseLog, type Level } from './logs.ts';
import { useLoad } from './useLoad.ts';

const LEVELS: [Level, string][] = [['error', 'Errores'], ['warn', 'Avisos'], ['info', 'Info'], ['debug', 'Depuración'], ['other', 'Otros']];

export function LogsTab({ appId, component, environment }: { appId: string; component: ComponentDetail; environment: string }) {
  const [live, setLive] = useState(true);
  const [hidden, setHidden] = useState<Level[]>([]);
  const [search, setSearch] = useState('');
  const { data, error } = useLoad<{ log: string }>(`/apps/${appId}/${environment}/logs/${component.id}`, live ? 2000 : undefined);
  const lines = useMemo(() => parseLog(data?.log ?? ''), [data?.log]);
  if (!data) return error ? <Empty title={error} /> : <Loading />;

  const shown = lines.filter((l) => !hidden.includes(l.level) && l.text.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <Topic id="logs" />
      <Row>
        <Chip tone={live ? 'ok' : 'off'}>{live ? 'En vivo' : 'En pausa'}</Chip>
        <Toggle pressed={!live} onClick={() => setLive(!live)}>Pausar</Toggle>
        {LEVELS.map(([level, label]) => (
          <Toggle key={level} pressed={!hidden.includes(level)}
            onClick={() => setHidden(hidden.includes(level) ? hidden.filter((h) => h !== level) : [...hidden, level])}>
            {label} {lines.filter((l) => l.level === level).length}
          </Toggle>
        ))}
        <SearchField label="Buscar" value={search} onChange={setSearch} />
      </Row>
      <LogView lines={shown} />
    </>
  );
}
