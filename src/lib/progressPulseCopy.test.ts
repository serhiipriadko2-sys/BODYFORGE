import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ProgressPulseBoard from '../components/ProgressPulseBoard';
import { pulseCount } from './progressPulseCopy';
import { EMPTY_PROFILE, type Workout } from './progression';

const now = new Date(2026, 10, 25, 12);
const workout = (index: number, daysAgo = 0): Workout => ({
  id: 'copy-fixture-' + index,
  finishedAt: new Date(2026, 10, 25 - daysAgo, 10).toISOString(),
  durationMs: 35000, repetitions: 20, xp: 120,
});

function render(count: number, missing = 0, prior = 0, plankOnly = false) {
  const workouts = [
    ...Array.from({ length: count }, (_, i) => plankOnly
      ? { ...workout(i), exerciseId: 'plank' as const, repetitions: 0, holdSeconds: 30 }
      : workout(i)),
    ...Array.from({ length: prior }, (_, i) => workout(count + i, 7)),
  ];
  const profile = { ...EMPTY_PROFILE, workouts,
    totals: { workouts: workouts.length + missing, repetitions: workouts.length * 20,
      bestDurationMs: 35000 },
  };
  const initial = JSON.stringify(profile);
  const html = renderToStaticMarkup(createElement(ProgressPulseBoard, {
    profile, now, activityVisible: true, actionsDisabled: false,
    onTraining: () => {}, onAvatar: () => {},
  }));
  expect(JSON.stringify(profile)).toBe(initial);
  return html.split('class="pulse-trend-card"')[1] ?? '';
}

describe('activity copy: actual rendered Russian screen', () => {
  it('hydrates a previously selected statistics language without writing to storage', () => {
    const getItem = vi.fn((key: string) => key === 'bodyforge:activity-language:v1' ? 'en' : null);
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem, setItem });
    try {
      const html = render(1);
      expect(html).toContain('lang="en" aria-label="Workout activity"');
      expect(html).toContain('aria-label="Statistics language"');
      expect(html).toContain('value="en" selected=""');
      expect(html).toContain('1 full set. 20 repetitions');
      expect(setItem).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it('offers an explicit scoped language choice without changing the Russian default', () => {
    const html = render(1);
    expect(html).toContain('lang="ru"');
    expect(html).toContain('id="pulse-activity-language"');
    expect(html).toContain('aria-label="Язык статистики"');
    expect(html).toContain('value="ru" selected=""');
    expect(html).toContain('lang="en" value="en"');
  });
  it.each([
    [0, 'полных подходов', 'завершённых подходов', 'подходов'],
    [1, 'полный подход', 'завершённый подход', 'подход'],
    [2, 'полных подхода', 'завершённых подхода', 'подхода'],
    [4, 'полных подхода', 'завершённых подхода', 'подхода'],
    [5, 'полных подходов', 'завершённых подходов', 'подходов'],
    [11, 'полных подходов', 'завершённых подходов', 'подходов'],
    [14, 'полных подходов', 'завершённых подходов', 'подходов'],
    [21, 'полный подход', 'завершённый подход', 'подход'],
    [22, 'полных подхода', 'завершённых подхода', 'подхода'],
  ] as const)('uses the right noun and adjective forms for %i saved sets', (count, full, completed, plain) => {
    const html = render(count);
    expect(html).toContain(count + ' ' + full);
    expect(html).toContain('среда, 25 ноября 2026 г.: ' + count + ' ' + completed);
    expect(html).toContain('Всего ' + count + ' ' + completed);
    expect(html).toContain('>' + count + ' ' + plain + '</strong>');
    expect(html).toContain('<time dateTime="2026-11-25">25.11.2026</time>');
    expect(html).toContain('data-period-sessions="' + count + '"');
    expect(html).toContain('data-period-reps="' + count * 20 + '"');
  });

  it('uses the correct forms for positive and negative comparison', () => {
    expect(render(2)).toContain('+2 подхода к прошлому периоду');
    expect(render(0, 0, 21)).toContain('-21 подход к прошлому периоду');
  });

  it('makes a lower bound explicit in accessible labels and does not invent a zero', () => {
    const html = render(1, 2);
    expect(html).toContain('среда, 25 ноября 2026 г.: Завершённые подходы: не менее 1');
    expect(html).toContain('вторник, 24 ноября 2026 г.: нет доступных данных');
    expect(html).toContain('Полные подходы: не менее 1');
    expect(html).toContain('Повторы: не менее 20');
    expect(html).toContain('data-pulse-delta="unavailable"');
    expect(html).toContain('≥20');
    const unknown = render(0, 2);
    expect(unknown).toContain('Полные подходы: нет доступных данных');
    expect(unknown).toContain('Повторы: нет доступных данных');
    expect(unknown).toContain('Нет данных за день');
    expect(unknown).not.toContain('график показывает ноль');
  });

  it('keeps completed plank seconds separate from repetitions', () => {
    const html = render(1, 0, 0, true);
    expect(html).toContain('data-period-reps="0"');
    expect(html).toContain('data-period-plank-seconds="30"');
    expect(html).toContain('0 повторений');
    expect(html).toContain('30 секунд планки');
  });
});

describe('localized numeric resource contract (no language switch)', () => {
  it.each([
    [0, '0 подходов', '0 sets'],
    [1, '1 подход', '1 set'],
    [2, '2 подхода', '2 sets'],
    [5, '5 подходов', '5 sets'],
    [11, '11 подходов', '11 sets'],
    [14, '14 подходов', '14 sets'],
    [21, '21 подход', '21 sets'],
    [22, '22 подхода', '22 sets'],
    [101, '101 подход', '101 sets'],
    [111, '111 подходов', '111 sets'],
  ])('formats %i without changing the input', (n, ru, en) => {
    expect(pulseCount(n, 'sets').text).toBe(ru);
    expect(pulseCount(n, 'sets', false, 'en').text).toBe(en);
  });

  it.each(['sets', 'fullSets', 'completedSets', 'reps', 'plankSeconds', 'activeDays'] as const)(
    'distinguishes known zero, unknown, and lower bounds for %s in both languages', kind => {
      for (const language of ['ru', 'en'] as const) {
        expect(pulseCount(0, kind, false, language)).toMatchObject({ value: '0', known: true });
        expect(pulseCount(0, kind, true, language)).toMatchObject({ value: '—', known: false });
        expect(pulseCount(2, kind, true, language)).toMatchObject({ value: '≥2', known: true });
        expect(pulseCount(2, kind, true, language).spoken).toContain(language === 'ru' ? 'не менее 2' : 'at least 2');
        expect(pulseCount(0, kind, true, language).spoken).toContain(language === 'ru' ? 'нет доступных данных' : 'no available data');
      }
    },
  );

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('fails closed on invalid count %s', count => {
    expect(pulseCount(count, 'sets')).toMatchObject({ value: '—', known: false });
  });
});
