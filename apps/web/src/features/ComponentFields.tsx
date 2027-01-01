import type { ComponentDetail, ComponentInput } from '@deploy/contracts';
import { Button, CheckField, More, msg, SelectField, t, TextArea, TextField } from '@deploy/ui';
import { useState } from 'react';

const SOURCES = [
  { value: 'release', label: msg('Image published on each release') },
  { value: 'build', label: msg('Built by this panel from the repository') },
  { value: 'fixed', label: msg('Fixed image (databases, cache…)') },
];

export function ComponentFields({ value, fixedName, port, image }: { value?: ComponentDetail; fixedName?: boolean; port?: number; image?: string }) {
  const [source, setSource] = useState<string>(value?.source ?? 'release');
  const [files, setFiles] = useState(value?.files?.length ?? 0);
  const health = value?.healthcheck;
  return (
    <>
      {!fixedName && <TextField name="name" label={t('Component name')} hint={t('e.g. web, api, worker')} defaultValue={port ? 'web' : undefined} required />}
      <SelectField name="source" label={t('Where the image comes from')} options={SOURCES.map((s) => ({ value: s.value, label: t(s.label) }))} defaultValue={value?.source ?? 'release'} onChange={setSource} />
      <TextField name="image" label={t('Image (without tag)')} defaultValue={value?.image ?? image}
        hint={source === 'fixed' ? t('e.g. postgres') : 'ghcr.io/organization/app'} required />
      {source === 'fixed' && <TextField name="fixedTag" label={t('Tag')} hint={t('e.g. 18-alpine')} defaultValue={value?.fixedTag} required />}
      <TextField name="internalPort" label={t('Internal port')} hint={t('Empty if it receives no web traffic')} defaultValue={(value?.internalPort ?? port)?.toString()} />
      <More summary={t('Advanced options')}>
        {source === 'release' && <TextField name="tagTemplate" label={t('Tag format')} hint={t('{tag} or sha-{commit}')} defaultValue={value?.tagTemplate ?? '{tag}'} />}
        {source === 'build' && <TextField name="dockerfile" label="Dockerfile" defaultValue={value?.dockerfile ?? 'Dockerfile'} />}
        {source === 'build' && <TextField name="context" label={t('Context folder')} defaultValue={value?.context ?? '.'} />}
        {source === 'build' && <TextField name="target" label={t('Dockerfile stage')} hint={t('Empty: the last one')} defaultValue={value?.target} />}
        {source === 'build' && (
          <TextField name="versionFile" label={t('Update only when this version changes')} hint={t('A file with a "version", e.g. apps/bot/package.json. Empty: on every new commit.')} defaultValue={value?.versionFile} />
        )}
        <TextField name="releaseCommand" label={t('Command before each deployment')} hint={t('Runs once with the new image, e.g. database migrations')} defaultValue={value?.releaseCommand} />
        <TextField name="hostname" label={t('Host name')} hint={t('e.g. worker-{slot} gives each replica a stable name', { slot: '{{.Task.Slot}}' })} defaultValue={value?.hostname} />
        <TextField name="volumePath" label={t('Folder with persistent data')} defaultValue={value?.volumePath}
          hint={t('e.g. /var/lib/postgresql. The panel never deletes that data.')} />
        <SelectField name="updateOrder" label={t('When updating')} defaultValue={value?.updateOrder ?? 'start-first'}
          options={[{ value: 'start-first', label: t('Start the new one before stopping the old one') }, { value: 'stop-first', label: t('Stop before starting') }]} />
        <TextField name="stopGraceSeconds" label={t('Seconds to shut down')} defaultValue={value?.stopGraceSeconds?.toString()} />
      </More>
      <More summary={t('Startup and health')}>
        <TextField name="command" label={t('Command')} defaultValue={value?.command} hint={t("Empty: the image's own. e.g. bun run dist/main.js")} />
        <TextField name="healthCommand" label={t('Health check')} defaultValue={health?.command} hint={t('Command that succeeds if the service responds')} />
        <TextField name="healthInterval" label={t('Every how many seconds')} defaultValue={String(health?.intervalSeconds ?? 10)} />
        <TextField name="healthStart" label={t('Startup grace (seconds)')} defaultValue={String(health?.startSeconds ?? 20)} />
        <CheckField name="sharedNetwork" label={t('Needs to talk to Blobgate or other shared services')} defaultChecked={value?.sharedNetwork} />
      </More>
      <More summary={t('Configuration files')}>
        {Array.from({ length: files }, (_, i) => (
          <div key={i}>
            <TextField name={`filePath${i}`} label={t('Path in the container')} hint={t('Leave the path empty to remove it')} defaultValue={value?.files?.[i]?.path} />
            <TextArea name={`fileContent${i}`} label={t('Content (do not put secrets)')} defaultValue={value?.files?.[i]?.content} />
          </div>
        ))}
        {files < 5 && <div><Button onClick={() => setFiles(files + 1)}>{t('Add file')}</Button></div>}
      </More>
    </>
  );
}

/** Empty fields are omitted so the server applies its default; what has no field is kept. */
export const componentFrom = (values: Record<string, string>, name = values.name, current?: ComponentDetail) => {
  const { image, internalPort, source, tagTemplate, fixedTag, dockerfile, context, updateOrder, volumePath } = values;
  const { target, versionFile, releaseCommand, hostname } = values;
  const { command, stopGraceSeconds, healthCommand, healthInterval, healthStart } = values;
  const all = {
    name, image, internalPort, source, tagTemplate, fixedTag, dockerfile, context, updateOrder, volumePath, command, stopGraceSeconds,
    target, versionFile, releaseCommand, hostname, buildArgs: current?.buildArgs, buildSecrets: current?.buildSecrets, defaults: current?.defaults,
  };
  const files = [0, 1, 2, 3, 4].flatMap((i) => (values[`filePath${i}`] ? [{ path: values[`filePath${i}`]!, content: values[`fileContent${i}`] ?? '' }] : []));
  return {
    ...Object.fromEntries(Object.entries(all).filter(([, v]) => v)),
    sharedNetwork: values.sharedNetwork === 'on',
    files,
    healthcheck: healthCommand ? { command: healthCommand, intervalSeconds: healthInterval || undefined, startSeconds: healthStart || undefined } : undefined,
  } as unknown as ComponentInput;
};
