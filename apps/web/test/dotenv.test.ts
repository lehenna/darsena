import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDotenv } from '../src/features/dotenv.ts';

test('lee un .env', () => {
  assert.deepEqual(parseDotenv('# nota\nexport A=1\nB="dos palabras"\n\nC=x=y\nD=\nA=2'), [
    { key: 'A', value: '2' }, { key: 'B', value: 'dos palabras' }, { key: 'C', value: 'x=y' }, { key: 'D', value: '' },
  ]);
});
