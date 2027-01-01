import type { EnvVariable } from '@deploy/contracts';
import { Button, CheckField, Form, Muted, Row, t, TextArea, TextField } from '@deploy/ui';
import { useState, type ClipboardEvent } from 'react';
import { parseDotenv } from './dotenv.ts';

export type Change = { key: string; value?: string; secret: boolean; build: boolean };
export type Pasted = ReturnType<typeof parseDotenv>;

/** Turns pasted KEY=value lines into rows that are reviewed one by one before saving. */
export function ImportVars({ initial = [], current, builds, onSave }: {
  initial?: Pasted; current: EnvVariable[]; builds: boolean; onSave: (set: Change[]) => void;
}) {
  const [rows, setRows] = useState<Pasted>(initial);
  const existing = new Map(current.map((v) => [v.key, v]));

  function paste(event: ClipboardEvent) {
    const found = parseDotenv(event.clipboardData.getData('text'));
    if (!found.length) return;
    event.preventDefault();
    setRows(found);
  }

  if (!rows.length) {
    return (
      <div onPaste={paste}>
        <Form onSubmit={(values) => setRows(parseDotenv(values.dotenv ?? ''))}>
          <TextArea name="dotenv" label={t('Content')} hint={t('Paste KEY=value lines: each one can be reviewed before saving.')} />
          <div><Button intent="primary" submit>{t('Review')}</Button></div>
        </Form>
      </div>
    );
  }

  const save = (values: Record<string, string>) => onSave(rows.map(({ key }, i) => ({
    key, value: values[`value:${i}`] ?? '', secret: values[`secret:${i}`] === 'on', build: values[`build:${i}`] === 'on',
  })));

  return (
    <Form onSubmit={save}>
      <Muted>{t('{count} variables. Uncheck "Secret" in those that may be shown again.', { count: rows.length })}</Muted>
      {rows.map((row, i) => {
        const before = existing.get(row.key);
        return (
          <div key={row.key}>
            <TextField name={`value:${i}`} label={row.key} defaultValue={row.value} hint={before && t('Replaces the saved value')} />
            <Row>
              <CheckField name={`secret:${i}`} label={t('Secret')} defaultChecked={before?.secret ?? true} />
              {builds && <CheckField name={`build:${i}`} label={t('Build')} defaultChecked={before?.build} />}
            </Row>
          </div>
        );
      })}
      <Row>
        <Button intent="primary" submit>{t('Save')}</Button>
        <Button onClick={() => setRows([])}>{t('Paste again')}</Button>
      </Row>
    </Form>
  );
}
