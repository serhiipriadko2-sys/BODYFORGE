/** Presentation only. Preserve the shortest round-trip decimal of the
 * confirmed track setting instead of rounding it to a different zoom. */
export type CameraCopyLanguage = 'ru' | 'en';
const ruPlurals = new Intl.PluralRules('ru-RU');

export function cameraZoomCopy(value: number, language: CameraCopyLanguage = 'ru') {
  if (!Number.isFinite(value) || value <= 0) {
    return { text: '—', spoken: language === 'ru' ? 'Масштаб не подтверждён' : 'Zoom unavailable' };
  }
  const exact = String(value);
  if (language === 'en') {
    return { text: exact + '×', spoken: exact + (value === 1 ? ' time' : ' times') };
  }
  const decimal = exact.replace('.', ',');
  // CLDR treats fractions as "other"; avoid rounding a tiny fractional
  // difference to an integer before selecting the Russian word form.
  const category = Number.isInteger(value) ? ruPlurals.select(value) : 'other';
  const unit = category === 'one' || category === 'many' ? 'раз' : 'раза';
  return { text: decimal + '×', spoken: 'в ' + decimal + ' ' + unit };
}
