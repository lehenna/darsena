import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soundChange } from '../src/sound.ts';

test('a sound choice keeps the theme on screen', () => {
  assert.deepEqual(soundChange('high', 'dark'), { sound: 'on', volume: 'high', theme: 'dark' });
  assert.deepEqual(soundChange('off', 'light'), { sound: 'off', theme: 'light' });
});
