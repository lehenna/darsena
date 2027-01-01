import type { ComponentDetail, EnvironmentDef, Job, JobRun } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, formatDateTime, Loading, Log, Modal, More, msg, Muted, Notice, Panel, Row, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { JobForm } from './JobForm.tsx';
import { useLoad } from './useLoad.ts';

const UNIT = { minutes: 'min', hours: 'h', days: msg('days') };
const STATE = { running: [msg('In progress'), 'warning'], succeeded: [msg('Successful'), 'success'], failed: [msg('Failed'), 'danger'] } as const;

type Retention = Extract<Job['task'], { type: 'backup' }>['retention'];

function keeps(retention: Retention) {
  if (retention.kind === 'forever') return t('no expiry');
  if (retention.kind === 'for') return t('kept for {amount} {unit}', { amount: retention.amount, unit: t(UNIT[retention.unit]) });
  return t('expires on {date}', { date: retention.date });
}

function describe({ schedule, task }: Job) {
  const often = schedule.kind === 'every'
    ? t('every {amount} {unit}', { amount: schedule.amount, unit: t(UNIT[schedule.unit]) })
    : t('daily at {time} UTC', { time: schedule.time });
  if (task.type === 'http') return `${task.method} ${task.url} · ${often}`;
  if (task.type === 'command') return `${t('Command')} · ${often}`;
  return `Backup ${task.preset} · ${often} · ${keeps(task.retention)}`;
}

function artifact(run: JobRun) {
  if (!run.objectPath) return '—';
  if (run.deletedAt) return t('Expired and deleted');
  return <>{run.objectPath}{run.expiresAt && <Muted>{t('expires on {date}', { date: formatDateTime(run.expiresAt) })}</Muted>}</>;
}

export function JobsTab({ component, environment, canEdit, canRun, phrase }: {
  component: ComponentDetail; environment: EnvironmentDef; canEdit: boolean; canRun: boolean; phrase: string;
}) {
  const base = `/components/${component.id}/${environment.slug}/jobs`;
  const { data, error, act } = useLoad<Job[]>(base, 5000);
  const [editing, setEditing] = useState<Job | 'new'>();
  const [pending, setPending] = useState<PendingAction>();
  const [log, setLog] = useState<string>();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const create = canEdit && <Button intent="primary" onClick={() => setEditing('new')}>{t('New job or backup')}</Button>;

  return (
    <>
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {data.length === 0 ? <Empty title={t('No jobs or backups')}>{create}</Empty> : <div>{create}</div>}
      {data.map((job) => (
        <Panel key={job.id}>
          <div className="ui-bar">
            <div>
              <strong>{job.name}</strong>
              <Muted>{describe(job)}</Muted>
              <Muted>{job.enabled ? t('Next: {date}', { date: formatDateTime(job.nextRunAt) }) : t('Disabled')}</Muted>
            </div>
            {job.runs[0] && <Badge tone={STATE[job.runs[0].status][1]}>{t(STATE[job.runs[0].status][0])}</Badge>}
          </div>
          <Row>
            {canRun && (
              <Button onClick={() => setPending({ title: t('Run {name} now', { name: job.name }), label: t('Run'), phrase: environment.requiresConfirm ? phrase : undefined,
                run: (confirm) => void act(() => api('POST', `/jobs/${job.id}/run`, { confirm })) })}>{t('Run now')}</Button>
            )}
            {canEdit && <Button onClick={() => setEditing(job)}>{t('Edit')}</Button>}
            {canEdit && (
              <Button intent="danger" onClick={() => setPending({ title: t('Delete {name}?', { name: job.name }), label: t('Delete'), description: t('Copies already uploaded stay in storage.'),
                run: () => void act(() => api('DELETE', `/jobs/${job.id}`)) })}>{t('Delete')}</Button>
            )}
          </Row>
          {job.runs.length > 0 && (
            <More summary={t('Runs')}>
              <DataTable caption={t('Runs')} columns={[t('When'), t('Status'), t('Copy'), '']}
                rows={job.runs.map((run) => ({
                  id: run.id,
                  cells: [
                    formatDateTime(run.startedAt),
                    <Badge tone={STATE[run.status][1]}>{t(STATE[run.status][0])}</Badge>,
                    artifact(run),
                    <Row>
                      <Button onClick={() => setLog(run.log)}>{t('Output')}</Button>
                      {canEdit && job.task.type === 'backup' && job.task.preset !== 'redis' && run.objectPath && !run.deletedAt && (
                        <Button intent="danger" onClick={() => setPending({
                          title: t('Restore this copy'), label: t('Restore'), phrase,
                          description: t('It replaces the current data of {name} in {environment} with the data in the copy.', { name: component.name, environment: environment.name }),
                          run: (confirm) => void act(() => api('POST', `/jobs/${job.id}/runs/${run.id}/restore`, { confirm })),
                        })}>{t('Restore')}</Button>
                      )}
                    </Row>,
                  ],
                }))} />
            </More>
          )}
        </Panel>
      ))}
      {editing && (
        <Modal title={editing === 'new' ? t('New job or backup') : editing.name} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <JobForm job={editing === 'new' ? undefined : editing} onSave={async (input) => {
            const ok = await act(() => (editing === 'new' ? api('POST', base, input) : api('PUT', `${base}/${editing.id}`, input)));
            if (ok) setEditing(undefined);
          }} />
        </Modal>
      )}
      {pending && <ConfirmAction action={pending} onClose={() => setPending(undefined)} />}
      {log !== undefined && <Modal title={t('Output')} onClose={() => setLog(undefined)}><Log text={log} /></Modal>}
    </>
  );
}
