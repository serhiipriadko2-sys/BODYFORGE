import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TowerBoard } from '../components/ForgeWorld';
import { beatTowerFloor, freshGame, TOWER_FLOORS, TOWER_COINS, TOWER_XP } from './game';
import { formatTime, type Profile } from './progression';

vi.mock('../components/GameAvatar', () => ({ default: () => null }));

function player(cleared: number): Profile {
  return { profileId: 'synthetic-tower-board', xp: 0, coins: 0, workouts: [], creditedWorkoutIds: [],
    game: { ...freshGame(), created: true, highestClearedFloor: cleared } };
}
const noop = () => undefined;
function board(profile: Profile) {
  return renderToStaticMarkup(createElement(TowerBoard, { profile, onTower: noop, onGhost: noop, busy: false }));
}

describe('Tower floor status and exact time limit', () => {
  it.each([0, 1, 2, 3, 4, 5])('exposes all floor states after %i clears without changing progress', cleared => {
    const p = player(cleared), before = JSON.stringify(p), html = board(p);
    const rows = [...html.matchAll(/<div class="tower-floor [^"]+"[^>]*>.*?<\/small><\/div>/g)].map(match => match[0]);
    expect(rows).toHaveLength(TOWER_FLOORS.length);
    for (const [index, row] of rows.entries()) {
      const expected = index < cleared ? 'ПРОЙДЕН' : index === cleared ? 'ТЕКУЩИЙ' : 'ЗАКРЫТ';
      expect(row).toContain(expected);
      if (index === cleared) expect(row).toContain('aria-current="step"');
      else expect(row).not.toContain('aria-current');
    }
    expect(html.match(/aria-current="step"/g) ?? []).toHaveLength(cleared < TOWER_FLOORS.length ? 1 : 0);
    if (cleared < TOWER_FLOORS.length)
      expect(html).toContain('не дольше ' + formatTime(TOWER_FLOORS[cleared].targetMs));
    else expect(html).not.toContain('tower-prizes');
    expect(JSON.stringify(p)).toBe(before);
  });

  it.each(TOWER_FLOORS)('matches the exact reward boundary for floor $floor', floor => {
    const p = player(floor.floor - 1), before = JSON.stringify(p);
    for (const time of [floor.targetMs - 1, floor.targetMs]) {
      const next = beatTowerFloor(p, time);
      expect(next.game.highestClearedFloor).toBe(floor.floor);
      expect(next.xp).toBe(TOWER_XP);
      expect(next.coins).toBe(TOWER_COINS);
    }
    expect(beatTowerFloor(p, floor.targetMs + 1)).toBe(p);
    expect(JSON.stringify(p)).toBe(before);
  });
});
