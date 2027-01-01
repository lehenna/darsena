import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ISSUES } from '@deploy/contracts';
import { es } from '../src/locales/es.ts';

const root = new URL('../../../', import.meta.url);
const literal = `('(?:\\\\.|[^'\\\\\\n])*'|"(?:\\\\.|[^"\\\\\\n])*")`;
/* Every translatable text is written where it is marked: t(), msg() or a DomainError. */
const MARKS = [new RegExp(`\\b(?:t|msg)\\(\\s*${literal}`, 'g'), new RegExp(`new DomainError\\(\\s*'\\w+',\\s*${literal}`, 'g')];

const unquote = (quoted: string) => quoted.slice(1, -1).replace(/\\(['"\\])/g, '$1');

function sourceTexts() {
  const files = globSync(['apps/{web,demo,server}/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'], { cwd: root });
  const found = files.flatMap((file) => {
    const code = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    return MARKS.flatMap((mark) => [...code.matchAll(mark)].map((match) => unquote(match[1]!)));
  });
  return new Set([...found, ...Object.values(ISSUES)]);
}

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();

test('every text has a Spanish translation and none is left over', () => {
  const texts = sourceTexts();
  assert.deepEqual([...texts].filter((text) => !(text in es)), [], 'missing in locales/es.ts');
  assert.deepEqual(Object.keys(es).filter((key) => !texts.has(key)), [], 'unused in locales/es.ts');
});

test('translations keep the placeholders of the English text', () => {
  for (const [english, spanish] of Object.entries(es)) assert.equal(placeholders(spanish), placeholders(english), english);
});
