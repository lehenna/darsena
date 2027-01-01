import type { ComponentDetail } from '@deploy/contracts';
import { Chip, Empty, Loading, LogView, msg, Row, SearchField, t, Toggle } from '@deploy/ui';
import { useMemo, useState } from 'react';
import { Topic } from './help.tsx';
import { parseLog, type Level } from './logs.ts';
import { useServiceLog } from './useServiceLog.ts';

const LEVELS: [Level, string][] = [['error', msg('Errors')], ['warn', msg('Warnings')], ['info', msg('Info')], ['debug', msg('Debug')], ['other', msg('Other')]];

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
      <div><Chip tone={live ? 'ok' : 'off'}>{live ? t('Live') : t('Paused')}</Chip></div>
      <Row>
        <Toggle pressed={!live} onClick={() => setLive(!live)}>{t('Pause')}</Toggle>
        {LEVELS.map(([level, label]) => (
          <Toggle key={level} pressed={!hidden.includes(level)}
            onClick={() => setHidden(hidden.includes(level) ? hidden.filter((h) => h !== level) : [...hidden, level])}>
            {t(label)} {lines.filter((l) => l.level === level).length}
          </Toggle>
        ))}
        <SearchField label={t('Search')} value={search} onChange={setSearch} />
      </Row>
      <LogView lines={shown} onOlder={older} loadingOlder={loading} />
      <p className="ui-note">{older
        ? t('{count} lines loaded. Scroll up to see older ones.', { count: lines.length })
        : t('{count} lines loaded: that is all Docker keeps.', { count: lines.length })}</p>
    </>
  );
}
