import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PLACES } from '../src/features/glossary.ts';

test('cada nombre de puerto está documentado junto a su término técnico', () => {
  const doc = readFileSync(new URL('../../../docs/glossary.md', import.meta.url), 'utf8');
  for (const { name, term = name } of Object.values(PLACES)) assert.ok(doc.includes(`| ${name} | ${term} |`), `${name} · ${term}`);
});
