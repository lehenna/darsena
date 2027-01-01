import type { AuditEntry } from '@deploy/contracts';
import { DataTable, formatDateTime, Loading, Notice, PageHeader, t } from '@deploy/ui';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Audit() {
  const { data, error } = useLoad<AuditEntry[]>('/audit');
  return (
    <>
      <PageHeader title={t(PLACES.audit.name)} term={t(PLACES.audit.term)} subtitle={t('Last 300 actions.')} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption={t('Audit log')} columns={[t('When'), t('Who'), t('Action'), t('On what')]}
          rows={data.map((e, i) => ({ id: String(i), cells: [formatDateTime(e.at), e.login ?? '—', e.action, e.target] }))} />
      )}
    </>
  );
}
