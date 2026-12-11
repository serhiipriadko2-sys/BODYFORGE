import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestedAvatarFoundation, regionalFoundationVersion, zonesReviewEnabled, zoneViewEnabled, emptyZoneLevels, ZONE_IDS } from './muscleZones';
import { zoneWeights } from './zoneMorphRuntime';

function local(mode: string, search = '', hostname = '127.0.0.1', dev = true) {
  vi.stubEnv('DEV', dev);
  vi.stubEnv('MODE', mode);
  vi.stubGlobal('window', { location: { hostname, search } });
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('regional studio launch contract', () => {
  it('enables all regional controls on the plain local regional-mode URL', () => {
    local('regional');
    expect(requestedAvatarFoundation()).toBe(39);
    expect(regionalFoundationVersion()).toBe(39);
    expect(zonesReviewEnabled()).toBe(true);
    expect(zoneViewEnabled({})).toBe(true);
  });
  it('keeps ordinary dev and explicit legacy links compatible', () => {
    local('development'); expect(zonesReviewEnabled()).toBe(false);
    local('regional', '?avatarFoundation=legacy'); expect(zonesReviewEnabled()).toBe(false);
    local('regional', '?avatarFoundation=invalid'); expect(zonesReviewEnabled()).toBe(false);
    local('development', '?avatarFoundation=39'); expect(zonesReviewEnabled()).toBe(true);
    local('regional', '?avatarFoundation=3'); expect(zonesReviewEnabled()).toBe(false);
  });
  it('uses the same exact selection for the loader and regional controls', () => {
    for (const version of [4,5,6,7,8,9,10,11,12,13,14,15,20,23,24,26,27,28,29,30,31,32,33,34,35,36,37,38,39]) {
      local('development', '?avatarFoundation='+version, 'localhost');
      expect(requestedAvatarFoundation()).toBe(version);
      expect(regionalFoundationVersion()).toBe(version);
      expect(zonesReviewEnabled()).toBe(true);
    }
    for (const version of [1,3]) {
      local('regional', '?avatarFoundation='+version);
      expect(requestedAvatarFoundation()).toBe(version);
      expect(regionalFoundationVersion()).toBe(null);
      expect(zonesReviewEnabled()).toBe(false);
    }
    for (const value of ['', '039', '40', '2', '39&avatarFoundation=39', '39&avatarFoundation=legacy']) {
      local('regional', '?avatarFoundation='+value);
      expect(requestedAvatarFoundation()).toBe(null);
      expect(zonesReviewEnabled()).toBe(false);
    }
  });
  it('rejects a local-mode request without a browser or from a lookalike host', () => {
    local('regional', '', 'localhost.example.test');
    expect(requestedAvatarFoundation()).toBe(null);
    local('regional', '', '::1');
    expect(requestedAvatarFoundation()).toBe(null);
    vi.stubGlobal('window', undefined);
    expect(requestedAvatarFoundation()).toBe(null);
  });
  it('does not activate outside local development', () => {
    local('regional', '', '192.168.1.1'); expect(zonesReviewEnabled()).toBe(false);
    local('regional', '?avatarFoundation=39', 'localhost', false); expect(zonesReviewEnabled()).toBe(false);
    expect(requestedAvatarFoundation()).toBe(null);
    expect(zoneViewEnabled({ zoneProgress: { version: 1, levels: emptyZoneLevels() } })).toBe(true);
  });
  it('changes only the selected volume and relief channels for every zone and build', () => {
    for (const build of ['lean', 'solid', 'full'] as const) {
      for (const id of ZONE_IDS) {
        const zero = zoneWeights(build, emptyZoneLevels());
        let previous = zero;
        for (let point = 1; point <= 12; point++) {
          const weights = zoneWeights(build, { ...emptyZoneLevels(), [id]: point });
          const keys = Object.keys(weights).filter(key => weights[key] !== zero[key]);
          expect(keys).toEqual([id.toUpperCase() + '_VOLUME', id.toUpperCase() + '_RELIEF']);
          for (const key of keys) expect(weights[key]).toBeGreaterThan(previous[key]);
          previous = weights;
        }
      }
    }
  });
});
