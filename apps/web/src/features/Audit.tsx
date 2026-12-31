import type { AuditEntry } from '@deploy/contracts';
import { DataTable, Loading, Notice, PageHeader } from '@deploy/ui';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Audit() {
  const { data, error } = useLoad<AuditEntry[]>('/audit');
  return (
    <>
      <PageHeader title={PLACES.audit.name} term={PLACES.audit.term} subtitle="Últimas 300 acciones." />
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption="Auditoría" columns={['Cuándo', 'Quién', 'Acción', 'Sobre qué']}
          rows={data.map((e, i) => ({ id: String(i), cells: [new Date(e.at).toLocaleString(), e.login ?? '—', e.action, e.target] }))} />
      )}
    </>
  );
}
