import type { ComponentDetail, ComponentInput } from '@deploy/contracts';
import { Button, CheckField, More, SelectField, TextArea, TextField } from '@deploy/ui';
import { useState } from 'react';

const SOURCES = [
  { value: 'release', label: 'Imagen publicada en cada release' },
  { value: 'build', label: 'La construye este panel desde el repositorio' },
  { value: 'fixed', label: 'Imagen fija (bases de datos, caché…)' },
];

export function ComponentFields({ value, fixedName, port, image }: { value?: ComponentDetail; fixedName?: boolean; port?: number; image?: string }) {
  const [source, setSource] = useState<string>(value?.source ?? 'release');
  const [files, setFiles] = useState(value?.files?.length ?? 0);
  const health = value?.healthcheck;
  return (
    <>
      {!fixedName && <TextField name="name" label="Nombre del componente" hint="p. ej. web, api, worker" defaultValue={port ? 'web' : undefined} required />}
      <SelectField name="source" label="De dónde sale la imagen" options={SOURCES} defaultValue={value?.source ?? 'release'} onChange={setSource} />
      <TextField name="image" label="Imagen (sin etiqueta)" defaultValue={value?.image ?? image}
        hint={source === 'fixed' ? 'p. ej. postgres' : 'ghcr.io/organizacion/app'} required />
      {source === 'fixed' && <TextField name="fixedTag" label="Etiqueta" hint="p. ej. 18-alpine" defaultValue={value?.fixedTag} required />}
      <TextField name="internalPort" label="Puerto interno" hint="Vacío si no recibe tráfico web" defaultValue={(value?.internalPort ?? port)?.toString()} />
      <More summary="Opciones avanzadas">
        {source === 'release' && <TextField name="tagTemplate" label="Formato de etiqueta" hint="{tag} o sha-{commit}" defaultValue={value?.tagTemplate ?? '{tag}'} />}
        {source === 'build' && <TextField name="dockerfile" label="Dockerfile" defaultValue={value?.dockerfile ?? 'Dockerfile'} />}
        {source === 'build' && <TextField name="context" label="Carpeta de contexto" defaultValue={value?.context ?? '.'} />}
        <TextField name="volumePath" label="Carpeta con datos persistentes" defaultValue={value?.volumePath}
          hint="p. ej. /var/lib/postgresql. El panel nunca borra esos datos." />
        <SelectField name="updateOrder" label="Al actualizar" defaultValue={value?.updateOrder ?? 'start-first'}
          options={[{ value: 'start-first', label: 'Arrancar la nueva antes de parar la anterior' }, { value: 'stop-first', label: 'Parar antes de arrancar' }]} />
        <TextField name="stopGraceSeconds" label="Segundos para apagarse" defaultValue={value?.stopGraceSeconds?.toString()} />
      </More>
      <More summary="Arranque y salud">
        <TextField name="command" label="Comando" defaultValue={value?.command} hint="Vacío: el de la imagen. p. ej. bun run dist/main.js" />
        <TextField name="healthCommand" label="Comprobación de salud" defaultValue={health?.command} hint="Comando que termina bien si el servicio responde" />
        <TextField name="healthInterval" label="Cada cuántos segundos" defaultValue={String(health?.intervalSeconds ?? 10)} />
        <TextField name="healthStart" label="Margen de arranque (segundos)" defaultValue={String(health?.startSeconds ?? 20)} />
        <CheckField name="sharedNetwork" label="Necesita hablar con Blobgate u otros servicios compartidos" defaultChecked={value?.sharedNetwork} />
      </More>
      <More summary="Archivos de configuración">
        {Array.from({ length: files }, (_, i) => (
          <div key={i}>
            <TextField name={`filePath${i}`} label="Ruta en el contenedor" hint="Deja la ruta vacía para quitarlo" defaultValue={value?.files?.[i]?.path} />
            <TextArea name={`fileContent${i}`} label="Contenido (no pongas secretos)" defaultValue={value?.files?.[i]?.content} />
          </div>
        ))}
        {files < 5 && <div><Button onClick={() => setFiles(files + 1)}>Añadir archivo</Button></div>}
      </More>
    </>
  );
}

/** Los campos vacíos se omiten para que el servidor ponga el valor por defecto. */
export const componentFrom = (values: Record<string, string>, name = values.name) => {
  const { image, internalPort, source, tagTemplate, fixedTag, dockerfile, context, updateOrder, volumePath } = values;
  const { command, stopGraceSeconds, healthCommand, healthInterval, healthStart } = values;
  const all = { name, image, internalPort, source, tagTemplate, fixedTag, dockerfile, context, updateOrder, volumePath, command, stopGraceSeconds };
  const files = [0, 1, 2, 3, 4].flatMap((i) => (values[`filePath${i}`] ? [{ path: values[`filePath${i}`]!, content: values[`fileContent${i}`] ?? '' }] : []));
  return {
    ...Object.fromEntries(Object.entries(all).filter(([, v]) => v)),
    sharedNetwork: values.sharedNetwork === 'on',
    files,
    healthcheck: healthCommand ? { command: healthCommand, intervalSeconds: healthInterval || undefined, startSeconds: healthStart || undefined } : undefined,
  } as unknown as ComponentInput;
};
