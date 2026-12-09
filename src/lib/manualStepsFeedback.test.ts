import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StepsBoard from '../components/StepsBoard';
import { manualStepsCopy } from './manualStepsCopy';

afterEach(() => vi.unstubAllGlobals());

describe('BF-405 manual-step feedback accessibility', () => {
  it.each(['ru-RU','en-US'])('mounts a persistent status region before any feedback in %s', language => {
    vi.stubGlobal('navigator', { language });
    const markup = renderToStaticMarkup(createElement(StepsBoard, { now: new Date(2026, 11, 8, 12) }));
    expect(markup).toMatch(/<p[^>]+id="bf-steps-feedback"[^>]+role="status"[^>]+aria-atomic="true"[^>]*><\/p>/);
    expect(markup).not.toContain('aria-invalid="true"');
  });
  it('distinguishes unsaved edits from confirmed saves in both supported languages', () => {
    for (const language of ['ru', 'en']) {
      const copy = manualStepsCopy(language);
      expect(copy.prompt('draftUnsaved')).toBeTruthy();
      expect(copy.prompt('draftUnsaved')).not.toBe(copy.prompt('saved'));
    }
  });
});
