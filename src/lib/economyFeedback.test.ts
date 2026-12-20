import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DailyBoard, ForgeStudio } from '../components/ForgeWorld';
import MuscleZonePanel from '../components/MuscleZonePanel';
import { DEFAULT_AVATAR_LOOK } from './avatarLook';
import { canClaimQuest, claimDailyQuest, claimLogin, freshGame, upgradeMuscle } from './game';
import { emptyZoneLevels } from './muscleZones';
import type { Profile } from './progression';

vi.mock('../components/GameAvatar', () => ({ default: () => null }));
const now = new Date(2026, 11, 2, 12);
const noop = () => undefined;
const player = (coins = 100, xp = 0, trained = true): Profile => ({
  profileId: 'synthetic-economy-feedback', coins, xp,
  creditedWorkoutIds: trained ? ['synthetic-training'] : [],
  workouts: trained ? [{ id: 'synthetic-training', durationMs: 60000,
    finishedAt: now.toISOString(), repetitions: 20, xp: 120 }] : [],
  game: { ...freshGame(), created: true },
});
const daily = (profile: Profile, busy = false) => renderToStaticMarkup(createElement(DailyBoard, {
  profile, now, busy, questReady: canClaimQuest(profile, now), onLogin: noop, onClaimQuest: noop, onTraining: noop,
}));
const studio = (profile: Profile) => renderToStaticMarkup(createElement(ForgeStudio, {
  profile, onUpgrade: noop, onZoneUpgrade: noop, onOutfit: noop,
  look: DEFAULT_AVATAR_LOOK, onLookChange: noop, lookStatus: 'ready', lookMessage: '',
}));
const zones = (coins: number, ready = true, busy = false) => renderToStaticMarkup(createElement(MuscleZonePanel, {
  levels: emptyZoneLevels(), coins, created: true, ready, busy, legacy: false, onUpgrade: noop, onView: noop,
}));
function tag(html: string, marker: string): string {
  const opening = html.match(/<button\b[^>]*>/g)?.find(t => t.includes(marker));
  expect(opening, marker).toBeDefined();
  return opening ?? '';
}
function dailyButtons(html: string) {
  const buttons = html.match(/<button\b[^>]*class="quest-button"[^>]*>/g) ?? [];
  expect(buttons).toHaveLength(2);
  return buttons;
}

describe('Economy refusal feedback uses the existing wallet contract', () => {
  it('does not infer quest eligibility without the verified App read', () => {
    const html = renderToStaticMarkup(createElement(DailyBoard, {
      profile: player(), now, onLogin: noop, onClaimQuest: noop, onTraining: noop,
    }));
    expect(html).toContain('id="daily-mission-action">ВЫПОЛНИТЬ</span>');
    expect(html).not.toContain('id="daily-mission-action">ЗАБРАТЬ</span>');
  });

  it.each([1e20, Number.MIN_VALUE, 2 ** 51 - 0.25])('explains and prevents both unavailable rewards at balance %s', coins => {
    const p = player(coins);
    const before = JSON.stringify(p), html = daily(p);
    const [login, quest] = dailyButtons(html);
    expect(claimLogin(p, now)).toBe(p);
    expect(claimDailyQuest(p, now)).toBe(p);
    expect(login).toContain('disabled=""');
    expect(quest).toContain('disabled=""');
    expect(login).toContain('aria-describedby="login-credit-status"');
    expect(quest).toContain('aria-describedby="quest-credit-status"');
    expect(html).toMatch(/id="login-credit-status"[^>]*role="status"[^>]*>[^<]+/);
    expect(html).toMatch(/id="quest-credit-status"[^>]*role="status"[^>]*>[^<]+/);
    expect(JSON.stringify(p)).toBe(before);
  });

  it('distinguishes XP-only refusal from a valid login', () => {
    const p = player(100, 2 ** 53), [login, quest] = dailyButtons(daily(p));
    expect(claimLogin(p, now)).not.toBe(p);
    expect(claimDailyQuest(p, now)).toBe(p);
    expect(login).not.toContain('disabled');
    expect(quest).toContain('disabled=""');
    expect(quest).toContain('aria-describedby="quest-credit-status"');
  });

  it.each([100, 0.1 + 0.2, 0.5])('retains usable reward controls on balance %s', coins => {
    const p = player(coins, 12.37), html = daily(p), [login, quest] = dailyButtons(html);
    expect(claimLogin(p, now)).not.toBe(p);
    expect(claimDailyQuest(p, now)).not.toBe(p);
    expect(login).not.toContain('disabled');
    expect(quest).not.toContain('disabled');
    expect(login).not.toContain('aria-describedby');
    expect(quest).not.toContain('aria-describedby');
    expect(html).not.toContain('data-economy-blocked');
  });

  it('does not replace claimed, training-required, or saving states with an arithmetic error', () => {
    const paid = claimDailyQuest(claimLogin(player(), now), now);
    const claimed = daily({ ...paid, coins: 1e20 });
    expect(claimed).not.toContain('data-economy-blocked');
    for (const button of dailyButtons(claimed)) expect(button).toContain('disabled=""');
    const training = daily(player(1e20, 0, false));
    expect(dailyButtons(training)[1]).not.toContain('disabled');
    expect(dailyButtons(training)[1]).not.toContain('aria-describedby');
    expect(training).toContain('ВЫПОЛНИТЬ');
    const saving = daily(player(), true);
    for (const button of dailyButtons(saving)) expect(button).toContain('disabled=""');
    expect(saving).toContain('Сохраняем прогресс');
  });

  it('distinguishes every paid muscle action and its price, including the updated and capped states', () => {
    const p = player(100);
    const before = JSON.stringify(p);
    const html = studio(p);
    const groups = [['arms', 'Руки'], ['core', 'Корпус'], ['legs', 'Ноги'], ['back', 'Спина']];
    for (const [id, label] of groups) {
      expect(tag(html, 'data-muscle-upgrade="' + id + '"')).toContain(
        'aria-label="25 · УЛУЧШИТЬ — ' + label + ', стоимость в монетах"');
    }
    const upgraded = upgradeMuscle(p, 'arms');
    expect(upgraded.coins).toBe(75);
    expect(upgraded.game.muscles).toEqual({ arms: 1, core: 0, legs: 0, back: 0 });
    expect(tag(studio(upgraded), 'data-muscle-upgrade="arms"')).toContain(
      'aria-label="50 · УЛУЧШИТЬ — Руки, стоимость в монетах"');
    expect(tag(studio(upgraded), 'data-muscle-upgrade="core"')).toContain(
      'aria-label="25 · УЛУЧШИТЬ — Корпус, стоимость в монетах"');
    const capped: Profile = { ...p, game: { ...p.game, muscles: { ...p.game.muscles, arms: 5 } } };
    const cappedAction = tag(studio(capped), 'data-muscle-upgrade="arms"');
    expect(cappedAction).toContain('aria-label="МАКС. — Руки"');
    expect(cappedAction).toContain('disabled=""');
    expect(upgradeMuscle(capped, 'arms')).toBe(capped);
    expect(JSON.stringify(p)).toBe(before);
  });

  it('prevents broad muscle upgrades when exact payment is impossible, not just when funds are low', () => {
    const blocked = player(1e20), html = studio(blocked);
    expect(upgradeMuscle(blocked, 'arms')).toBe(blocked);
    const arms = tag(html, 'data-muscle-upgrade="arms"');
    expect(arms).toContain('disabled=""');
    expect(arms).toContain('aria-describedby="muscle-payment-arms"');
    expect(html).toMatch(/id="muscle-payment-arms"[^>]*role="status"[^>]*>[^<]+/);
    const normal = tag(studio(player(100)), 'data-muscle-upgrade="arms"');
    expect(normal).not.toContain('disabled');
    expect(normal).not.toContain('aria-describedby');
    const insufficient = tag(studio(player(24)), 'data-muscle-upgrade="arms"');
    expect(insufficient).toContain('disabled=""');
    expect(insufficient).not.toContain('aria-describedby');
  });

  it('shows saved zone progress without promising purchases in a build that cannot sell them', () => {
    const p = player();
    const levels = { ...emptyZoneLevels(), biceps: 4 };
    p.game = { ...p.game, zoneProgress: { version: 1, levels } };
    const before = JSON.stringify(p);
    const html = studio(p);
    expect(html).toContain('4 / 180');
    expect(html).toContain('В этой версии можно посмотреть сохранённую прокачку');
    expect(html).not.toContain('когда 3D-модель отобразится');
    expect(html).not.toContain('data-zone-upgrade=');
    expect(tag(html, 'data-zone-view="biceps"')).not.toContain('disabled');
    expect(JSON.stringify(p)).toBe(before);
  });

  it('keeps viewing regional muscles available while disabling unsafe purchases', () => {
    const blocked = zones(1e20);
    const buttons = (blocked.match(/<button\b[^>]*data-zone-upgrade=[^>]*>/g) ?? []);
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button).toContain('disabled=""');
      expect(button).toContain('aria-describedby="zone-payment-status"');
    }
    expect(blocked).toMatch(/id="zone-payment-status"[^>]*role="status"[^>]*>[^<]+/);
    expect(tag(blocked, 'data-zone-view=')).not.toContain('disabled');
    const normal = zones(100);
    expect(tag(normal, 'data-zone-upgrade=')).not.toContain('disabled');
    expect(tag(normal, 'data-zone-upgrade=')).not.toContain('aria-describedby');
    expect(tag(zones(24), 'data-zone-upgrade=')).toContain('disabled=""');
    expect(tag(zones(24), 'data-zone-upgrade=')).not.toContain('aria-describedby');
    expect(tag(zones(100, false), 'data-zone-upgrade=')).toContain('disabled=""');
    expect(tag(zones(100, true, true), 'data-zone-upgrade=')).toContain('disabled=""');
  });
});
