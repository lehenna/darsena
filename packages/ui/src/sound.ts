/** What the sound menu offers: off, or on at one of the volumes. */
export type SoundChoice = 'off' | 'low' | 'medium' | 'high';

/**
 * The preferences to save for a choice. The theme on screen goes with it: saving
 * without one would let the library fall back to the system theme.
 */
export function soundChange(value: SoundChoice, theme: 'light' | 'dark') {
  if (value === 'off') return { sound: 'off' as const, theme };
  return { sound: 'on' as const, volume: value, theme };
}
