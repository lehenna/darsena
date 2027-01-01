import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { secretBox } from '../src/index.ts';

test('encrypts and only decrypts with the same key and context', () => {
  const key = randomBytes(32);
  const box = secretBox(key);
  // A non-ASCII character checks that the encoding survives the round trip.
  const sealed = box.seal('secret €', 'table:column:1');
  assert.equal(box.open(sealed, 'table:column:1'), 'secret €');
  assert.ok(!Buffer.from(sealed).includes('secret'));
  assert.notDeepEqual(box.seal('secret €', 'table:column:1'), sealed);
  assert.throws(() => box.open(sealed, 'table:column:2'));
  assert.throws(() => secretBox(randomBytes(32)).open(sealed, 'table:column:1'));
  assert.throws(() => secretBox(randomBytes(16)), /32 bytes/);
});
