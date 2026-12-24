import { TRADE_STATES } from '@arcedia/contracts';
import { canMove, FINAL_STATES, MOVES, type MoveName } from './trade-moves.js';

const names = Object.keys(MOVES) as MoveName[];

describe('trade moves', () => {
  it('has no way out of a finished trade', () => {
    for (const state of FINAL_STATES)
      expect(names.filter((m) => MOVES[m].from.includes(state))).toEqual([]);
  });

  it('can always finish a trade that is not finished', () => {
    const reaches = (state: string, seen = new Set<string>()): boolean => {
      if (FINAL_STATES.includes(state as 'completed')) return true;
      if (seen.has(state)) return false;
      seen.add(state);
      return names.some(
        (m) => MOVES[m].from.includes(state as 'reviewing') && reaches(MOVES[m].to, seen),
      );
    };
    for (const state of TRADE_STATES) expect(reaches(state)).toBe(true);
  });

  it('never lets a creator approve their own work or a buyer deliver it', () => {
    expect(canMove('approve', 'reviewing', 'seller')).toBe(false);
    expect(canMove('deliver', 'in_progress', 'buyer')).toBe(false);
    expect(canMove('approve', 'in_progress', 'buyer')).toBe(false);
  });

  it('stops timers and approval while a problem is open', () => {
    for (const move of ['approve', 'review_ended', 'deadline_missed'] as const)
      expect(MOVES[move].from).not.toContain('disputed');
  });
});
