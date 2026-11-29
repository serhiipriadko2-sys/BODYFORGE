import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_LANGUAGE_KEY, isActivityLanguageStorageEvent,
  readActivityLanguage, saveActivityLanguage,
} from './activityLanguagePreference';

const reserved = [
  ['bodyforge:pilot:v1', '{"xp":320,"coins":43}'],
  ['bodyforge:pilot:v1:backup', '{"xp":200,"coins":12}'],
  ['bodyforge:manual-steps:v1', '{"count":4321}'],
  ['bodyforge:avatar-look:v1', '{"hair":"fixture"}'],
] as const;

function fixture(raw: string | null = null) {
  const values = new Map<string, string>(reserved);
  if (raw !== null) values.set(ACTIVITY_LANGUAGE_KEY, raw);
  const getItem = vi.fn((key: string) => values.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  const storage = { getItem, setItem };
  vi.stubGlobal('localStorage', storage);
  return { values, storage, getItem, setItem };
}
function unchanged(values: Map<string, string>) {
  for (const [key, value] of reserved) expect(values.get(key)).toBe(value);
}

afterEach(() => vi.unstubAllGlobals());

describe('device-local statistics language preference', () => {
  it.each([[null, 'ru'], ['ru', 'ru'], ['en', 'en']] as const)('reads %s with no implicit write', (raw, language) => {
    const { values, setItem, getItem } = fixture(raw);
    expect(readActivityLanguage()).toEqual({ language, status: 'ready' });
    expect(getItem.mock.calls).toEqual([[ACTIVITY_LANGUAGE_KEY]]);
    expect(setItem).not.toHaveBeenCalled();
    unchanged(values);
  });
  it.each(['', 'EN', 'en-US', 'fr', '"en"', '{"version":2}', '<script>'])('preserves invalid bytes %s until explicit choice', raw => {
    const { values, setItem } = fixture(raw);
    expect(readActivityLanguage()).toEqual({ language: 'ru', status: 'invalid' });
    expect(values.get(ACTIVITY_LANGUAGE_KEY)).toBe(raw);
    expect(setItem).not.toHaveBeenCalled();
    expect(saveActivityLanguage('en')).toEqual({ language: 'en', status: 'ready' });
    expect(values.get(ACTIVITY_LANGUAGE_KEY)).toBe('en');
    unchanged(values);
  });
  it.each(['ru', 'en'] as const)('writes only the dedicated preference and verifies read-back: %s', language => {
    const { values, setItem, getItem } = fixture();
    expect(saveActivityLanguage(language)).toEqual({ language, status: 'ready' });
    expect(setItem.mock.calls).toEqual([[ACTIVITY_LANGUAGE_KEY, language]]);
    expect(getItem.mock.calls).toEqual([[ACTIVITY_LANGUAGE_KEY]]);
    expect(readActivityLanguage().language).toBe(language);
    unchanged(values);
  });
  it.each([undefined, null, 2, 'fr', 'EN', {}, ['en']])('rejects invalid selection %s without touching storage', value => {
    const { values, getItem, setItem } = fixture('en');
    expect(saveActivityLanguage(value)).toBeNull();
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    unchanged(values);
  });
  it('handles inaccessible storage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readActivityLanguage()).toEqual({ language: 'ru', status: 'unavailable' });
    expect(saveActivityLanguage('en')).toEqual({ language: 'en', status: 'session-only' });
  });
  it('handles a read exception without resetting persisted data', () => {
    const { getItem, setItem, values } = fixture('en');
    getItem.mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    expect(readActivityLanguage()).toEqual({ language: 'ru', status: 'unavailable' });
    expect(setItem).not.toHaveBeenCalled();
    expect(values.get(ACTIVITY_LANGUAGE_KEY)).toBe('en');
  });
  it('retains the chosen language for this session after a quota failure', () => {
    const { values, setItem } = fixture('ru');
    setItem.mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(saveActivityLanguage('en')).toEqual({ language: 'en', status: 'session-only' });
    expect(values.get(ACTIVITY_LANGUAGE_KEY)).toBe('ru');
    unchanged(values);
  });
  it('does not claim persistence when a write silently fails', () => {
    const { values, setItem } = fixture('ru');
    setItem.mockImplementation(() => {});
    expect(saveActivityLanguage('en')).toEqual({ language: 'en', status: 'session-only' });
    unchanged(values);
  });
  it('filters other storage areas and keys, including unrelated clear events', () => {
    const { storage } = fixture();
    const area = storage as unknown as Storage;
    expect(isActivityLanguageStorageEvent({ key: ACTIVITY_LANGUAGE_KEY, storageArea: area })).toBe(true);
    expect(isActivityLanguageStorageEvent({ key: null, storageArea: area })).toBe(true);
    expect(isActivityLanguageStorageEvent({ key: reserved[0][0], storageArea: area })).toBe(false);
    expect(isActivityLanguageStorageEvent({ key: ACTIVITY_LANGUAGE_KEY, storageArea: {} as Storage })).toBe(false);
    expect(isActivityLanguageStorageEvent({ key: null, storageArea: null })).toBe(false);
  });
});
