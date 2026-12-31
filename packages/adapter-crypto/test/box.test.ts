import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { secretBox } from '../src/index.ts';

test('cifra y solo descifra con la misma clave y contexto', () => {
  const key = randomBytes(32);
  const box = secretBox(key);
  const sealed = box.seal('secreto ñ', 'tabla:columna:1');
  assert.equal(box.open(sealed, 'tabla:columna:1'), 'secreto ñ');
  assert.ok(!Buffer.from(sealed).includes('secreto'));
  assert.notDeepEqual(box.seal('secreto ñ', 'tabla:columna:1'), sealed);
  assert.throws(() => box.open(sealed, 'tabla:columna:2'));
  assert.throws(() => secretBox(randomBytes(32)).open(sealed, 'tabla:columna:1'));
  assert.throws(() => secretBox(randomBytes(16)), /32 bytes/);
});
