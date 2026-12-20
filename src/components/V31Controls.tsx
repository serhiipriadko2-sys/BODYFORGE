import type { AvatarFocus } from './GameAvatar';
import { ZONE_GROUPS, TOTAL_ZONE_POINTS, ZONE_POINT_MAX, zoneTotal, type ZoneLevels } from '../lib/muscleZones';
import { previewLevels } from '../lib/referenceV31';
import './v31.css';

interface Props {
  levels: ZoneLevels;
  preview: boolean;
  onChange: (levels: ZoneLevels | null) => void;
}

export function V31Preview({ levels, preview, onChange }: Props) {
  const total = zoneTotal(levels);
  return <section className="v31-panel" aria-label="Примерка развития V31">
    <div className="v31-caption"><strong>{preview ? 'ПРИМЕРКА' : 'МОЯ ФОРМА'}</strong>
      <output>{total} / {TOTAL_ZONE_POINTS}</output></div>
    <input type="range" min={0} max={TOTAL_ZONE_POINTS} value={total} aria-label="Общая форма V31"
      onChange={event => onChange(previewLevels(event.currentTarget.valueAsNumber))}/>
    <div className="v31-row">
      {[0, 90, 180].map(n => <button key={n} type="button" data-v31-stage={n}
        onClick={() => onChange(previewLevels(n))}>{n}</button>)}
      <button type="button" data-v31-reset disabled={!preview} onClick={() => onChange(null)}>Моя форма</button>
    </div>
    <p>Примерка распределяет очки по 15 зонам. Монеты и прогресс сохраняются.</p>
  </section>;
}

export function V31Controls({ preview, focus, onFocus, onYaw }: {
  preview?: Pick<Props, 'levels' | 'onChange'>;
  focus: AvatarFocus; onFocus: (value: AvatarFocus) => void; onYaw: (value: number) => void;
}) {
  return <section className="v31-panel" aria-label="Обзор V31">
    <div className="v31-caption"><strong>ОБЗОР</strong><span>V31</span></div>
    <div className="v31-row">
      {([['full','Весь рост'],['portrait','Лицо'],['torso','Торс'],['legs','Ноги']] as const).map(([id,label]) =>
        <button type="button" key={id} aria-pressed={focus === id} onClick={() => onFocus(id)}>{label}</button>)}
    </div>
    <div className="v31-row">
      {(['Спереди','Сбоку','Сзади'] as const).map((label,i) =>
        <button type="button" key={label} onClick={() => onYaw(i * Math.PI / 2)}>{label}</button>)}
    </div>
    <p>Поверни бойца мышью или пальцем. Для V31 доступен один образ. Твой гардероб сохранён.</p>
    {preview && <>
    <div className="v31-caption"><strong>ПРИМЕРКА ПО ЗОНАМ</strong></div>
    {ZONE_GROUPS.map(group => <fieldset key={group.id}>
      <legend>{group.label}</legend>
      {group.zones.map(({ id, label }) => <label key={id}>
        <span>{label}</span><b>{preview.levels[id]}</b>
        <input type="range" min={0} max={ZONE_POINT_MAX} value={preview.levels[id]} aria-label={label} data-v31-zone={id}
          onChange={event => preview.onChange({ ...preview.levels, [id]: event.currentTarget.valueAsNumber })}/>
      </label>)}
    </fieldset>)}
    </>}
  </section>;
}
