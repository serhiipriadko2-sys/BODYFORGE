import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SettingsFaq, { CameraGuideDetails } from '../components/SettingsFaq';
import { EXERCISE_GUIDES, exerciseCameraLayout, exerciseTargetLabel } from './trainingCatalog';
import { EMPTY_PROFILE } from './progression';

function renderFaq(created: boolean, disabled = false) {
  return renderToStaticMarkup(createElement(SettingsFaq, {
    profile: { ...EMPTY_PROFILE, game: { ...EMPTY_PROFILE.game, created } },
    pendingResult: null,
    disabled,
  }));
}

describe('settings backup help (BF-407)', () => {
  it('distinguishes preview, explicit replacement, rollback and unsupported transfer', () => {
    const html = renderFaq(true);
    expect(html).toContain('Просмотр файла не изменяет прогресс');
    expect(html).toContain('Подтвердить замену');
    expect(html).toContain('вернуть прежние сохранения');
    expect(html).toContain('Перенос на чистый телефон пока не поддерживается');
    expect(html).toContain('Не удаляй данные исходного браузера');
    expect(html).toContain('aria-controls="progress-backup-file-checker"');
  });

  it('offers the inspector shortcut only after fighter creation', () => {
    expect(renderFaq(true)).toMatch(/<button[^>]*data-action="open-backup-inspector"/);
    expect(renderFaq(false)).not.toContain('data-action="open-backup-inspector"');
  });

  it('disables the shortcut while the profile is busy', () => {
    const button = renderFaq(true, true).match(/<button[^>]*data-action="open-backup-inspector"[^>]*>/)?.[0];
    expect(button).toBeDefined();
    expect(button).toMatch(/\bdisabled(?:=""|="disabled")?(?:\s|>)/);
  });
});

it('renders a local user-initiated license viewer',()=>{const html=renderFaq(false);expect(html).toContain('data-help-topic="third-party-notices"');expect(html).toContain('data-notice-state="idle"');expect(html).not.toContain('class="bf-third-party-notices"');});

describe('exercise-specific camera help', () => {
  it('offers the eight catalog choices with a visible associated label', () => {
    const html = renderFaq(false);
    expect(html).toContain('for="bf-help-exercise"');
    expect(html).toContain('id="bf-help-exercise"');
    for (const id of ['squat','lunge','pushup','jumping-jack','high-knees','crunch','leg-raise','plank']) {
      expect(html).toContain('value="' + id + '"');
    }
    expect(html).toContain('data-help-exercise="squat"');
    expect(html).toContain('data-help-layout="portrait"');
    expect(html).toContain('data-help-recognition="camera-tested"');
    expect(html).toContain('Независимая полевая проверка');
    expect(html).not.toContain('На двадцатом система остановится сама');
  });
});

describe('camera guide matches the catalog without mutating it', () => {
  it.each(EXERCISE_GUIDES)('renders all placement steps and the correct target for $id', guide => {
    const before = JSON.stringify(EXERCISE_GUIDES);
    const html = renderToStaticMarkup(createElement(CameraGuideDetails, { id: guide.id }));
    expect(html).toContain('data-help-exercise="' + guide.id + '"');
    expect(html).toContain('data-help-layout="' + exerciseCameraLayout(guide.id) + '"');
    expect(html).toContain('data-help-recognition="' + guide.recognition + '"');
    expect(html).toContain('data-help-target="' + guide.target + '"');
    expect(html).toContain('data-help-unit="' + guide.unit + '"');
    expect(html).toContain(guide.target + ' ' + exerciseTargetLabel(guide.id).toLocaleLowerCase('ru-RU'));
    expect(html).toContain(guide.camera);
    for (const step of guide.placement) expect(html).toContain(step);
    expect(html).toContain(guide.coaching);
    expect(html.match(/class="tip-row"/g)).toHaveLength(3);
    expect(html).toContain('Независимая полевая проверка точности ещё не завершена');
    expect(html).not.toContain('<button');
    expect(JSON.stringify(EXERCISE_GUIDES)).toBe(before);
  });
});
