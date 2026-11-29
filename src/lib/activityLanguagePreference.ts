import type { PulseCopyLanguage } from './progressPulseCopy';

/** A device-local presentation preference. Never part of a game save or reward. */
export const ACTIVITY_LANGUAGE_KEY = 'bodyforge:activity-language:v1';
export type ActivityLanguageStatus = 'ready' | 'invalid' | 'unavailable' | 'session-only';
export type ActivityLanguagePreference = {
  language: PulseCopyLanguage;
  status: ActivityLanguageStatus;
};

export function isActivityLanguage(value: unknown): value is PulseCopyLanguage {
  return value === 'ru' || value === 'en';
}

export function readActivityLanguage(): ActivityLanguagePreference {
  try {
    const raw = localStorage.getItem(ACTIVITY_LANGUAGE_KEY);
    if (raw === null) return { language: 'ru', status: 'ready' };
    if (isActivityLanguage(raw)) return { language: raw, status: 'ready' };
    // Preserve malformed bytes until an explicit valid user selection.
    return { language: 'ru', status: 'invalid' };
  } catch {
    return { language: 'ru', status: 'unavailable' };
  }
}

export function saveActivityLanguage(language: unknown): ActivityLanguagePreference | null {
  if (!isActivityLanguage(language)) return null;
  try {
    localStorage.setItem(ACTIVITY_LANGUAGE_KEY, language);
    if (localStorage.getItem(ACTIVITY_LANGUAGE_KEY) === language) return { language, status: 'ready' };
  } catch {
    // UI remains usable even with disabled storage or a full quota.
  }
  return { language, status: 'session-only' };
}

/** Only another document's local-storage change to this key (or clear) is relevant. */
export function isActivityLanguageStorageEvent(event: Pick<StorageEvent, 'key' | 'storageArea'>): boolean {
  if (event.key !== ACTIVITY_LANGUAGE_KEY && event.key !== null) return false;
  try { return event.storageArea === localStorage; }
  catch { return false; }
}
