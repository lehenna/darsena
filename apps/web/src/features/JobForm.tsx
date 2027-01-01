import type { Job, JobInput } from '@deploy/contracts';
import { Button, CheckField, Form, msg, Muted, Row, SecretField, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';

const UNITS = [{ value: 'minutes', label: msg('minutes') }, { value: 'hours', label: msg('hours') }, { value: 'days', label: msg('days') }];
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
  const units = UNITS.map((u) => ({ value: u.value, label: t(u.label) }));

  function submit(v: Record<string, string>) {
    const schedule = kind === 'every' ? { kind, amount: v.every!, unit: v.everyUnit! } : { kind, time: v.time! };
    onSave({ name: v.name!, enabled: v.enabled === 'on', schedule, task: taskFrom(v) } as JobInput);
  }

  function taskFrom(v: Record<string, string>) {
    if (type === 'http') return { type, method: v.method!, url: v.url! };
    if (type === 'command') return { type, command: v.command! };
    return {
      type, preset, beforeDeploy: v.beforeDeploy === 'on', command: preset === 'custom' ? v.command : undefined,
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
      <TextField name="name" label={t('Name')} defaultValue={job?.name} required />
      <SelectField name="type" label={t('Type')} defaultValue={task?.type ?? 'backup'} onChange={setType}
        options={[option('backup', t('Backup to S3 (Blobgate)')), option('command', t('Command in the service')), option('http', t('Call to a URL'))]} />
      {type === 'backup' && (
        <SelectField name="preset" label={t('What gets backed up')} defaultValue={backup?.preset ?? 'postgres'} onChange={setPreset}
          options={[option('postgres', 'PostgreSQL'), option('mysql', 'MySQL'), option('mariadb', 'MariaDB'), option('mongodb', 'MongoDB'), option('redis', 'Redis'), option('custom', t('Custom command'))]} />
      )}
      {(type === 'command' || (type === 'backup' && preset === 'custom')) && (
        <TextField name="command" label={t('Command')} defaultValue={task && 'command' in task ? task.command : undefined}
          hint={type === 'backup' ? t('Write the copy to $BACKUP_FILE; $HOST is the service') : t('It runs in a separate container with the same image and variables')} required />
      )}
      {type === 'backup' && preset === 'custom' && (
        <TextField name="restoreCommand" label={t('Restore command (optional)')} defaultValue={backup?.restoreCommand} hint={t('Read the copy from $BACKUP_FILE')} />
      )}
      {type === 'http' && (
        <Row>
          <SelectField name="method" label={t('Method')} defaultValue={task?.type === 'http' ? task.method : 'GET'} options={[option('GET', 'GET'), option('POST', 'POST')]} />
          <TextField name="url" label="URL" defaultValue={task?.type === 'http' ? task.url : undefined} required />
        </Row>
      )}

      <SelectField name="kind" label={t('When')} defaultValue={job?.schedule.kind ?? 'every'} onChange={setKind}
        options={[option('every', t('Every so often')), option('daily', t('Once a day'))]} />
      {kind === 'every' ? (
        <Row>
          <TextField name="every" label={t('Every')} defaultValue={String(every?.amount ?? 6)} required />
          <SelectField name="everyUnit" label={t('Unit')} defaultValue={every?.unit ?? 'hours'} options={units} />
        </Row>
      ) : <TextField name="time" label={t('Time (UTC)')} hint="HH:MM" defaultValue={job?.schedule.kind === 'daily' ? job.schedule.time : '03:00'} required />}

      {type === 'backup' && (
        <>
          <Muted>{t('Destination in Blobgate. Use an app and a token only for these copies.')}</Muted>
          <TextField name="s3Url" label={t('Blobgate URL')} defaultValue={backup?.s3.url ?? 'http://blobgate:2563'} required />
          <TextField name="s3App" label={t('Blobgate app')} defaultValue={backup?.s3.app} required />
          <SecretField name="s3Token" label="Token" hint={backup ? t('Empty: keeps the current one') : t('With write and delete permission')} required={!backup} />
          <TextField name="s3Prefix" label={t('Folder (optional)')} defaultValue={backup?.s3.prefix} />
          <SelectField name="retention" label={t('How long they are kept')} defaultValue={backup?.retention.kind ?? 'for'} onChange={setRetention}
            options={[option('for', t('For a period')), option('until', t('Until a date')), option('forever', t('No expiry'))]} />
          {retention === 'for' && (
            <Row>
              <TextField name="keep" label={t('Duration')} defaultValue={String(keep?.amount ?? 7)} required />
              <SelectField name="keepUnit" label={t('Unit')} defaultValue={keep?.unit ?? 'days'} options={units} />
            </Row>
          )}
          {retention === 'for' && <Muted>{t('The last successful copy is always kept.')}</Muted>}
          {retention === 'until' && <TextField name="until" label={t('Expiry date')} hint={t('YYYY-MM-DD. On that day they are all deleted and the job stops.')}
            defaultValue={backup?.retention.kind === 'until' ? backup.retention.date : undefined} required />}
        </>
      )}
      {type === 'backup' && <CheckField name="beforeDeploy" label={t("Also before each deployment of this project's apps")} defaultChecked={backup?.beforeDeploy} />}
      <CheckField name="enabled" label={t('Enabled')} defaultChecked={job?.enabled ?? true} />
      <div><Button intent="primary" submit>{t('Save')}</Button></div>
    </Form>
  );
}
