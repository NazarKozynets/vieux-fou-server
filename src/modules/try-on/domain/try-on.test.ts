import { describe, expect, it } from 'vitest';
import { nearestProfile } from './try-on';

describe('prepared avatar selection', () => {
  const profiles = [
    { id: 'a', height: 172, chest: 100, waist: 88 },
    { id: 'b', height: 178, chest: 112, waist: 104 },
    { id: 'c', height: 178, chest: 100, waist: 88 },
  ];
  it('chooses nearest height before body circumferences without mutating profiles', () => {
    expect(nearestProfile(profiles, { height: 177, chest: 100, waist: 88 })?.id).toBe('c');
    expect(profiles.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });
  it('uses chest and waist within the chosen height', () => {
    expect(nearestProfile(profiles, { height: 178, chest: 110, waist: 102 })?.id).toBe('b');
    expect(nearestProfile([], { height: 178, chest: 100, waist: 88 })).toBeUndefined();
  });
});
