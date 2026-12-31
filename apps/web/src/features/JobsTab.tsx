import type { ComponentDetail, EnvironmentDef, Job, JobRun } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, Loading, Log, Modal, More, Muted, Notice, Panel, Row } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { JobForm } from './JobForm.tsx';
import { useLoad } from './useLoad.ts';

const UNIT = { minutes: 'min', hours: 'h', days: 'días' };
const STATE = { running: ['En curso', 'warning'], succeeded: ['Correcta', 'success'], failed: ['Falló', 'danger'] } as const;
const when = (date: string) => new Date(date).toLocaleString();

type Retention = Extract<Job['task'], { type: 'backup' }>['retention'];

function keeps(retention: Retention) {
  if (retention.kind === 'forever') return 'sin vencimiento';
  if (retention.kind === 'for') return `se guarda ${retention.amount} ${UNIT[retention.unit]}`;
  return `vence el ${retention.date}`;
}

function describe({ schedule, task }: Job) {
  const often = schedule.kind === 'every' ? `cada ${schedule.amount} ${UNIT[schedule.unit]}` : `a diario a las ${schedule.time} UTC`;
  if (task.type === 'http') return `${task.method} ${task.url} · ${often}`;
  if (task.type === 'command') return `Comando · ${often}`;
  return `Backup ${task.preset} · ${often} · ${keeps(task.retention)}`;
}

function artifact(run: JobRun) {
  if (!run.objectPath) return '—';
  if (run.deletedAt) return 'Vencida y borrada';
  return <>{run.objectPath}{run.expiresAt && <Muted>vence {when(run.expiresAt)}</Muted>}</>;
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
  const create = canEdit && <Button intent="primary" onClick={() => setEditing('new')}>Nueva tarea o backup</Button>;

  return (
    <>
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {data.length === 0 ? <Empty title="Sin tareas ni backups">{create}</Empty> : <div>{create}</div>}
      {data.map((job) => (
        <Panel key={job.id}>
          <div className="ui-bar">
            <div>
              <strong>{job.name}</strong>
              <Muted>{describe(job)}</Muted>
              <Muted>{job.enabled ? `Próxima: ${when(job.nextRunAt)}` : 'Desactivada'}</Muted>
            </div>
            {job.runs[0] && <Badge tone={STATE[job.runs[0].status][1]}>{STATE[job.runs[0].status][0]}</Badge>}
          </div>
          <Row>
            {canRun && (
              <Button onClick={() => setPending({ title: `Ejecutar ${job.name} ahora`, label: 'Ejecutar', phrase: environment.requiresConfirm ? phrase : undefined,
                run: (confirm) => void act(() => api('POST', `/jobs/${job.id}/run`, { confirm })) })}>Ejecutar ahora</Button>
            )}
            {canEdit && <Button onClick={() => setEditing(job)}>Editar</Button>}
            {canEdit && (
              <Button intent="danger" onClick={() => setPending({ title: `¿Borrar ${job.name}?`, label: 'Borrar', description: 'Las copias ya subidas se quedan en el almacenamiento.',
                run: () => void act(() => api('DELETE', `/jobs/${job.id}`)) })}>Borrar</Button>
            )}
          </Row>
          {job.runs.length > 0 && (
            <More summary="Ejecuciones">
              <DataTable caption="Ejecuciones" columns={['Cuándo', 'Estado', 'Copia', '']}
                rows={job.runs.map((run) => ({
                  id: run.id,
                  cells: [
                    when(run.startedAt),
                    <Badge tone={STATE[run.status][1]}>{STATE[run.status][0]}</Badge>,
                    artifact(run),
                    <Row>
                      <Button onClick={() => setLog(run.log)}>Salida</Button>
                      {canEdit && job.task.type === 'backup' && job.task.preset !== 'redis' && run.objectPath && !run.deletedAt && (
                        <Button intent="danger" onClick={() => setPending({
                          title: 'Restaurar esta copia', label: 'Restaurar', phrase,
                          description: `Sustituye los datos actuales de ${component.name} en ${environment.name} por los de la copia.`,
                          run: (confirm) => void act(() => api('POST', `/jobs/${job.id}/runs/${run.id}/restore`, { confirm })),
                        })}>Restaurar</Button>
                      )}
                    </Row>,
                  ],
                }))} />
            </More>
          )}
        </Panel>
      ))}
      {editing && (
        <Modal title={editing === 'new' ? 'Nueva tarea o backup' : editing.name} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <JobForm job={editing === 'new' ? undefined : editing} onSave={async (input) => {
            const ok = await act(() => (editing === 'new' ? api('POST', base, input) : api('PUT', `${base}/${editing.id}`, input)));
            if (ok) setEditing(undefined);
          }} />
        </Modal>
      )}
      {pending && <ConfirmAction action={pending} onClose={() => setPending(undefined)} />}
      {log !== undefined && <Modal title="Salida" onClose={() => setLog(undefined)}><Log text={log} /></Modal>}
    </>
  );
}
