import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDotenv } from '../src/features/dotenv.ts';

test('reads a .env', () => {
  assert.deepEqual(parseDotenv('# note\nexport A=1\nB="two words"\n\nC=x=y\nD=\nA=2'), [
    { key: 'A', value: '2' }, { key: 'B', value: 'two words' }, { key: 'C', value: 'x=y' }, { key: 'D', value: '' },
  ]);
});
