import type { ComponentDetail } from '@deploy/contracts';
import { Chip, Empty, Loading, LogView, Row, SearchField, Toggle } from '@deploy/ui';
import { useMemo, useState } from 'react';
import { Topic } from './help.tsx';
import { parseLog, type Level } from './logs.ts';
import { useServiceLog } from './useServiceLog.ts';

const LEVELS: [Level, string][] = [['error', 'Errores'], ['warn', 'Avisos'], ['info', 'Info'], ['debug', 'Depuración'], ['other', 'Otros']];

export function LogsTab({ appId, component, environment }: { appId: string; component: ComponentDetail; environment: string }) {
  const [live, setLive] = useState(true);
  const [hidden, setHidden] = useState<Level[]>([]);
  const [search, setSearch] = useState('');
  const { log, error, loading, older } = useServiceLog(`/apps/${appId}/${environment}/logs/${component.id}`, live);
  const lines = useMemo(() => parseLog(log ?? ''), [log]);
  const shown = useMemo(() => lines.filter((l) => !hidden.includes(l.level) && l.text.toLowerCase().includes(search.toLowerCase())), [lines, hidden, search]);
  if (log === undefined) return error ? <Empty title={error} /> : <Loading />;

  return (
    <>
      <Topic id="logs" />
      <div><Chip tone={live ? 'ok' : 'off'}>{live ? 'En vivo' : 'En pausa'}</Chip></div>
      <Row>
        <Toggle pressed={!live} onClick={() => setLive(!live)}>Pausar</Toggle>
        {LEVELS.map(([level, label]) => (
          <Toggle key={level} pressed={!hidden.includes(level)}
            onClick={() => setHidden(hidden.includes(level) ? hidden.filter((h) => h !== level) : [...hidden, level])}>
            {label} {lines.filter((l) => l.level === level).length}
          </Toggle>
        ))}
        <SearchField label="Buscar" value={search} onChange={setSearch} />
      </Row>
      <LogView lines={shown} onOlder={older} loadingOlder={loading} />
      <p className="ui-note">{lines.length} líneas cargadas{older ? '. Sube para ver las anteriores.' : ': es todo lo que Docker conserva.'}</p>
    </>
  );
}
