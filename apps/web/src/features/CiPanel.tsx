import type { AppDetail, Workflow } from '@deploy/contracts';
import { Button, Loading, Muted, Notice, Panel, SegmentedField, SwitchList, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

type Mode = 'automatic' | 'chosen';

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));

function WorkflowList({ appId, selected, saved, onChange }: {
  appId: string; selected: string[]; saved: string[]; onChange: (selected: string[]) => void;
}) {
  const { data, error } = useLoad<Workflow[]>(`/apps/${appId}/workflows`);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Loading />;
  // A saved workflow that is gone stays in the list so it can be turned off.
  const gone = [...new Set([...saved, ...selected])].filter((path) => !data.some((w) => w.path === path));
  const items = [
    ...data.map((w) => ({ name: w.path, label: `${w.name} · ${w.path}` })),
    ...gone.map((path) => ({ name: path, label: t('{path} (not in the repository)', { path }) })),
  ];
  if (!items.length) return <Muted>{t('The repository has no active workflows. Add one on GitHub or use Automatic.')}</Muted>;
  return (
    <SwitchList label={t('Workflows')} items={items.map((item) => ({ ...item, checked: selected.includes(item.name) }))}
      onChange={(path, checked) => onChange(checked ? [...selected, path] : selected.filter((p) => p !== path))} />
  );
}

/** Which workflows of the repository count as CI. */
export function CiPanel({ app, canEdit, act }: { app: AppDetail; canEdit: boolean; act: (work: () => Promise<unknown>) => Promise<boolean> }) {
  const [mode, setMode] = useState<Mode>(app.ciWorkflows.length ? 'chosen' : 'automatic');
  const [selected, setSelected] = useState(app.ciWorkflows);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const workflows = mode === 'chosen' ? selected : [];
  const incomplete = mode === 'chosen' && !selected.length;
  const changed = !sameSet(workflows, app.ciWorkflows);

  async function save() {
    setSaving(true);
    setSaved(await act(() => api('PUT', `/apps/${app.id}/ci`, { workflows })));
    setSaving(false);
  }

  return (
    <Panel title={t('Continuous integration (CI)')}>
      {!canEdit ? <Muted>{app.ciWorkflows.join(', ') || t('Automatic')}</Muted> : (
        <>
          <SegmentedField name="ciMode" label={t('Which checks count')} value={mode}
            onChange={(value) => { setMode(value); setSaved(false); }}
            options={[{ value: 'automatic', label: t('Automatic') }, { value: 'chosen', label: t('Chosen workflows') }]} />
          <Muted>{mode === 'automatic' ? t('Everything a push or pull request runs has to pass.') : t('Each chosen workflow has to pass on the commit; one that did not run blocks the deploy.')}</Muted>
          {mode === 'chosen' && <WorkflowList appId={app.id} selected={selected} saved={app.ciWorkflows} onChange={(next) => { setSelected(next); setSaved(false); }} />}
          {incomplete && <Notice tone="warning">{t('Choose at least one workflow.')}</Notice>}
          {saved && !changed && <Notice tone="success">{t('Saved.')}</Notice>}
          <div><Button intent="primary" loading={saving} disabled={!changed || incomplete} onClick={() => void save()}>{t('Save')}</Button></div>
        </>
      )}
      <Muted>{t('Only applies in environments that require passing CI.')}</Muted>
      <Topic id="ci" />
    </Panel>
  );
}
