import { describe, expect, it } from 'vitest';
import { localNote } from '@/lib/notes';

describe('localNote', () => {
  it('shows a standard phrase in the visitor’s language, whichever language it was typed in', () => {
    expect(localNote('Re-slotting', 'uk')).toBe('Переміщення між комірками');
    expect(localNote('Інвентаризація: нестача', 'en')).toBe('Stocktake: short');
    expect(localNote('stocktake: found ', 'uk')).toBe('Інвентаризація: надлишок');
  });

  it('leaves anything else as typed', () => {
    expect(localNote('SO-10234', 'uk')).toBe('SO-10234');
    expect(localNote('Re-slotting', 'en')).toBe('Re-slotting');
    expect(localNote(null, 'uk')).toBeNull();
  });
});
