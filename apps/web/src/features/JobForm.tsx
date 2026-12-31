import type { Job, JobInput } from '@deploy/contracts';
import { Button, CheckField, Form, Muted, Row, SecretField, SelectField, TextField } from '@deploy/ui';
import { useState } from 'react';

const UNITS = [{ value: 'minutes', label: 'minutos' }, { value: 'hours', label: 'horas' }, { value: 'days', label: 'días' }];
const option = (value: string, label: string) => ({ value, label });

export function JobForm({ job, onSave }: { job?: Job; onSave: (input: JobInput) => void }) {
  const task = job?.task;
  const backup = task?.type === 'backup' ? task : undefined;
  const [type, setType] = useState<string>(task?.type ?? 'backup');
  const [preset, setPreset] = useState<string>(backup?.preset ?? 'postgres');
  const [kind, setKind] = useState<string>(job?.schedule.kind ?? 'every');
  const [retention, setRetention] = useState<string>(backup?.retention.kind ?? 'for');
  const every = job?.schedule.kind === 'every' ? job.schedule : undefined;
  const keep = backup?.retention.kind === 'for' ? backup.retention : undefined;

  function submit(v: Record<string, string>) {
    const schedule = kind === 'every' ? { kind, amount: v.every!, unit: v.everyUnit! } : { kind, time: v.time! };
    onSave({ name: v.name!, enabled: v.enabled === 'on', schedule, task: taskFrom(v) } as JobInput);
  }

  function taskFrom(v: Record<string, string>) {
    if (type === 'http') return { type, method: v.method!, url: v.url! };
    if (type === 'command') return { type, command: v.command! };
    return {
      type, preset, command: preset === 'custom' ? v.command : undefined,
      restoreCommand: preset === 'custom' ? v.restoreCommand || undefined : undefined,
      s3: { url: v.s3Url!, app: v.s3App!, token: v.s3Token || undefined, prefix: v.s3Prefix ?? '' },
      retention: kept(v),
    };
  }

  function kept(v: Record<string, string>) {
    if (retention === 'for') return { kind: retention, amount: v.keep!, unit: v.keepUnit! };
    return retention === 'until' ? { kind: retention, date: v.until! } : { kind: retention };

  }

  return (
    <Form onSubmit={submit}>
      <TextField name="name" label="Nombre" defaultValue={job?.name} required />
      <SelectField name="type" label="Tipo" defaultValue={task?.type ?? 'backup'} onChange={setType}
        options={[option('backup', 'Backup a S3 (Blobgate)'), option('command', 'Comando en el servicio'), option('http', 'Llamada a una URL')]} />
      {type === 'backup' && (
        <SelectField name="preset" label="Qué se respalda" defaultValue={backup?.preset ?? 'postgres'} onChange={setPreset}
          options={[option('postgres', 'PostgreSQL'), option('mysql', 'MySQL'), option('mariadb', 'MariaDB'), option('mongodb', 'MongoDB'), option('redis', 'Redis'), option('custom', 'Comando propio')]} />
      )}
      {(type === 'command' || (type === 'backup' && preset === 'custom')) && (
        <TextField name="command" label="Comando" defaultValue={task && 'command' in task ? task.command : undefined}
          hint={type === 'backup' ? 'Escribe la copia en $BACKUP_FILE; $HOST es el servicio' : 'Corre en un contenedor aparte con la misma imagen y variables'} required />
      )}
      {type === 'backup' && preset === 'custom' && (
        <TextField name="restoreCommand" label="Comando de restauración (opcional)" defaultValue={backup?.restoreCommand} hint="Lee la copia de $BACKUP_FILE" />
      )}
      {type === 'http' && (
        <Row>
          <SelectField name="method" label="Método" defaultValue={task?.type === 'http' ? task.method : 'GET'} options={[option('GET', 'GET'), option('POST', 'POST')]} />
          <TextField name="url" label="URL" defaultValue={task?.type === 'http' ? task.url : undefined} required />
        </Row>
      )}

      <SelectField name="kind" label="Cuándo" defaultValue={job?.schedule.kind ?? 'every'} onChange={setKind}
        options={[option('every', 'Cada cierto tiempo'), option('daily', 'Una vez al día')]} />
      {kind === 'every' ? (
        <Row>
          <TextField name="every" label="Cada" defaultValue={String(every?.amount ?? 6)} required />
          <SelectField name="everyUnit" label="Unidad" defaultValue={every?.unit ?? 'hours'} options={UNITS} />
        </Row>
      ) : <TextField name="time" label="Hora (UTC)" hint="HH:MM" defaultValue={job?.schedule.kind === 'daily' ? job.schedule.time : '03:00'} required />}

      {type === 'backup' && (
        <>
          <Muted>Destino en Blobgate. Usa una app y un token solo para estas copias.</Muted>
          <TextField name="s3Url" label="URL de Blobgate" defaultValue={backup?.s3.url ?? 'http://blobgate:2563'} required />
          <TextField name="s3App" label="App de Blobgate" defaultValue={backup?.s3.app} required />
          <SecretField name="s3Token" label="Token" hint={backup ? 'Vacío: conserva el actual' : 'Con permiso de escritura y borrado'} required={!backup} />
          <TextField name="s3Prefix" label="Carpeta (opcional)" defaultValue={backup?.s3.prefix} />
          <SelectField name="retention" label="Cuánto se guardan" defaultValue={backup?.retention.kind ?? 'for'} onChange={setRetention}
            options={[option('for', 'Durante un tiempo'), option('until', 'Hasta una fecha'), option('forever', 'Sin vencimiento')]} />
          {retention === 'for' && (
            <Row>
              <TextField name="keep" label="Duración" defaultValue={String(keep?.amount ?? 7)} required />
              <SelectField name="keepUnit" label="Unidad" defaultValue={keep?.unit ?? 'days'} options={UNITS} />
            </Row>
          )}
          {retention === 'for' && <Muted>La última copia correcta se conserva siempre.</Muted>}
          {retention === 'until' && <TextField name="until" label="Fecha de vencimiento" hint="AAAA-MM-DD. Ese día se borran todas y la tarea se detiene."
            defaultValue={backup?.retention.kind === 'until' ? backup.retention.date : undefined} required />}
        </>
      )}
      <CheckField name="enabled" label="Activada" defaultChecked={job?.enabled ?? true} />
      <div><Button intent="primary" submit>Guardar</Button></div>
    </Form>
  );
}
