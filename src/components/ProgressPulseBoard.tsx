import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowUpRight, ChartNoAxesCombined, ChevronDown, Dumbbell, Footprints,
  Gauge, Shield, Target, TrendingUp, Zap,
} from 'lucide-react';
import type { Profile } from '../lib/progression';
import { fighterSkillMeters, fighterUpgradeFraction, fighterZoneMeters, weeklySessionLine } from '../lib/dashboardDisplay';
import { zoneLevelsForDisplay, zoneTotal, TOTAL_ZONE_POINTS } from '../lib/muscleZones';
import { usesV31 } from '../lib/referenceV31';
import { comparePulsePeriods, type PulseRange } from '../lib/progressPulse';
import { isActivityLanguageStorageEvent, readActivityLanguage, saveActivityLanguage } from '../lib/activityLanguagePreference';
import { activityPanelCopy } from '../lib/activityPanelCopy';
import { readActivityHistory, visibleActivityHistory, type ActivityHistoryIndex } from '../lib/activityHistory';
import { useProfileSurface } from '../hooks/profileSurface';

const RING_OUTER_RADIUS = 99;
const RING_SPACING = 14;
const RING_STROKE = 10;
const icons = { core: Target, back: Shield, arms: Dumbbell, legs: Footprints } as const;

export default function ProgressPulseBoard({ profile, now, activityVisible, actionsDisabled, onTraining, onAvatar }: {
  profile: Profile; now: Date; activityVisible: boolean; actionsDisabled: boolean;
  onTraining: () => void; onAvatar: () => void;
}) {
  const surface=useProfileSurface();
  const [range, setRange] = useState<PulseRange>(7);
  const [languagePreference, setLanguagePreference] = useState(readActivityLanguage);
  const { language, status: languageStatus } = languagePreference;
  const copy = activityPanelCopy(language);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (isActivityLanguageStorageEvent(event)) setLanguagePreference(readActivityLanguage());
    };
    window.addEventListener('storage', changed);
    setLanguagePreference(readActivityLanguage());
    return () => window.removeEventListener('storage', changed);
  }, []);
  const [selectedDate, setSelectedDate] = useState('');
  const dateStrip = useRef<HTMLDivElement>(null);
  const [history, setHistory] = useState<{ profile: Profile; value: ActivityHistoryIndex } | null>(null);
  useEffect(() => {
    if (!activityVisible || actionsDisabled) { setHistory(null); return; }
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort(); setHistory(null);
      const request = new AbortController();
      controller = request;
      void (surface ? surface.readActivity(profile, request.signal) : readActivityHistory(profile, request.signal)).then(value => {
        if (!request.signal.aborted) setHistory({ profile, value });
      }, () => {
        if (!request.signal.aborted) setHistory({ profile, value: visibleActivityHistory(profile, true) });
      });
    };
    const visible = () => { if (!document.hidden) refresh(); };
    refresh();
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [profile, activityVisible, actionsDisabled, surface]);
  const indexed = activityVisible && !actionsDisabled && history?.profile === profile ? history.value : null;
  const coverage = indexed ?? visibleActivityHistory(profile);
  const { current: trend, previous, deltaSessions, historyLimited } =
    comparePulsePeriods(coverage.records, now, range, coverage.expectedCount, coverage.complete ? 'complete' : 'partial');
  const selected = trend.days.find(day => day.date === selectedDate) ?? trend.days.at(-1);
  const firstDate = trend.days[0]?.date;
  const activeDate = selected?.date;
  useEffect(() => {
    // A hidden card has no measurable width. Only adjust the date strip itself.
    const strip = dateStrip.current;
    if (!activityVisible || !strip || !activeDate) return;
    const active = strip.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!active) return;
    const revealSelection = () => {
      if (active === strip.lastElementChild) {
        strip.scrollLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
      } else {
        const rail = strip.getBoundingClientRect();
        const day = active.getBoundingClientRect();
        if (day.left < rail.left || day.right > rail.right) {
          strip.scrollLeft += day.left - rail.left - (strip.clientWidth - day.width) / 2;
        }
      }
    };
    revealSelection();
    if (typeof ResizeObserver !== 'function') return;
    let width = strip.clientWidth;
    const resize = new ResizeObserver(() => {
      const nextWidth = strip.clientWidth;
      if (width === nextWidth) return;
      width = nextWidth;
      if (width > 0) revealSelection();
    });
    resize.observe(strip);
    return () => resize.disconnect();
  }, [activityVisible, range, firstDate, activeDate]);
  const chart = weeklySessionLine(trend.days);
  const observedPoints = historyLimited ? chart.points.filter(point => point.sessions > 0) : chart.points;
  const fullSets = copy.count(trend.sessions, 'fullSets', historyLimited);
  const reps = copy.count(trend.reps, 'reps', historyLimited);
  const seconds = copy.count(trend.holdSeconds, 'plankSeconds', historyLimited);
  const activeDays = copy.count(trend.activeDays, 'activeDays', historyLimited);
  const selectedSets = copy.count(selected?.sessions ?? 0, 'sets', historyLimited);
  const selectedReps = copy.count(selected?.reps ?? 0, 'reps', historyLimited);
  const selectedSeconds = copy.count(selected?.holdSeconds ?? 0, 'plankSeconds', historyLimited);
  const summary = [fullSets.spoken, reps.spoken, ...(trend.holdSeconds ? [seconds.spoken] : [])].join('. ');
  const periodReps = copy.repsPeriod(range) + ' ' + reps.spoken;
  const periodDays = copy.daysPeriod(range) + ' ' + activeDays.spoken;
  const selectedSummary = !selected ? copy.noSelection : copy.date(selected.date) + ': ' +
    (historyLimited && !selected.sessions ? copy.unknownDay
      : [selectedSets.spoken, selectedReps.spoken, ...(selected.holdSeconds ? [selectedSeconds.spoken] : [])].join('. '));
  const changeLabel = historyLimited
    ? copy.comparePartial
    : trend.sessions === 0 && previous.sessions === 0
      ? copy.compareEmpty
      : deltaSessions === 0
        ? copy.compareEqual
        : copy.compareDelta((deltaSessions > 0 ? '+' : '-') + copy.count(Math.abs(deltaSessions), 'sets').text);
  const localV31 = usesV31();
  const zones = zoneLevelsForDisplay(profile.game, localV31);
  const muscles = zones ? fighterZoneMeters(zones) : fighterSkillMeters(profile.game.muscles);
  const maxPoints = zones ? TOTAL_ZONE_POINTS : 20;
  const points = zones ? zoneTotal(zones) : muscles.reduce((sum, meter) => sum + meter.level, 0);
  const overall = zones ? points / maxPoints : fighterUpgradeFraction(profile.game.muscles);
  const upgradePercent = Math.round(overall * 100);

  return (
    <section id="pulse-progress" className="pulse-dashboard" aria-label={activityVisible ? 'Активность тренировок' : 'Достоверный прогресс BODYFORGE'}>
      <header className="pulse-head">
        <div>
          <span className="pulse-eyebrow"><i aria-hidden="true"/> ТВОЙ ПУЛЬС · BODYFORGE</span>
          <h2>ПРОГРЕСС <em>БОЙЦА</em></h2>
          <p>Развитие героя по игровым улучшениям и подтверждённым тренировкам.</p>
        </div>
        <span className="pulse-head-mark"><TrendingUp size={16}/> LIVE DATA</span>
      </header>

      <article className="pulse-ring-card" aria-label="Игровые улучшения тела">
        <div className="pulse-card-heading"><Gauge size={19}/> ОБЩИЙ ПРОГРЕСС <span className="pulse-heading-side">{zones ? 'ОЧКИ' : 'УЛУЧШЕНИЯ'} / {maxPoints}</span></div>
        <div className="pulse-ring-layout">
          <div className="pulse-gauge" role="img" data-pulse-percent={upgradePercent} data-development-points={points} data-development-max={maxPoints}
            aria-label={`Приобретено ${points} из ${maxPoints} ${zones ? 'очков развития' : 'улучшений'}. ${muscles.map(m=>m.label+' '+m.level+' из '+(m.max??5)).join(', ')}`}>
            <svg viewBox="0 0 220 220" aria-hidden="true">
              <defs>
                <filter id="pulse-halo" x="-80%" y="-80%" width="260%" height="260%">
                  <feGaussianBlur stdDeviation="2.5" result="blur"/>
                  <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
                </filter>
              </defs>
              {muscles.map((meter, index) => {
                const radius = RING_OUTER_RADIUS - index * RING_SPACING;
                return <g key={meter.id} data-pulse-ring={meter.id}>
                  <circle data-pulse-ring-track="" cx="110" cy="110" r={radius} fill="none"
                    stroke="#253449" strokeWidth={RING_STROKE} opacity=".9"/>
                  {meter.progress > 0 && <circle data-pulse-ring-arc="" cx="110" cy="110" r={radius}
                    fill="none" stroke={meter.color} strokeWidth={RING_STROKE} pathLength={100}
                    strokeDasharray={100} strokeDashoffset={100 * (1 - meter.progress)}
                    transform="rotate(-90 110 110)" strokeLinecap="round" filter="url(#pulse-halo)"/>}
                </g>;
              })}
            </svg>
            <div className="pulse-gauge-label">
              <strong>{upgradePercent}<span>%</span></strong>
              <small>{zones ? 'РАЗВИТИЕ' : 'УСИЛЕНИЯ'}</small>
              <span>{points} / {maxPoints}</span>
            </div>
          </div>
          <div className="pulse-muscle-list" aria-label="Развитие мышц">
            {muscles.map(meter=>{
              const Icon=icons[meter.id];
              return <div className="pulse-muscle" key={meter.id} data-muscle={meter.id}
                data-muscle-level={meter.level}>
                <span className="pulse-muscle-icon" style={{'--muscle-color':meter.color} as React.CSSProperties}><Icon size={19}/></span>
                <div className="pulse-muscle-detail">
                  <div className="pulse-muscle-top">
                    <strong>{meter.label}</strong>
                    <span>{Math.round(meter.progress*100)}%</span>
                  </div>
                  <div className="pulse-muscle-bottom"><small>{zones?'Очки':'Ур.'} {meter.level} из {meter.max??5}</small></div>
                  <div className="pulse-muscle-rail" role="progressbar"
                    aria-label={`Усиление: ${meter.label}`} aria-valuenow={meter.level}
                    aria-valuemin={0} aria-valuemax={meter.max??5}>
                    <span style={{width:`${meter.progress*100}%`,backgroundColor:meter.color}}/>
                  </div>
                </div>
              </div>;
            })}
          </div>
        </div>
        {localV31 && !activityVisible && profile.game.created &&
          <button type="button" className="secondary-button pulse-upgrade-link" disabled={actionsDisabled} onClick={onAvatar}>
            Прокачать мышцы <ArrowUpRight size={16} aria-hidden="true"/>
          </button>}
        <p className="pulse-disclaimer">Индикаторы отражают игровые улучшения, а не медицинскую оценку мышц.</p>
      </article>

      <article className="pulse-trend-card" lang={language} aria-label={copy.title} hidden={!activityVisible}
        data-language-storage={languageStatus}
        data-history-limited={historyLimited} data-history-index={indexed ? "ready" : "visible"}
        data-history-known={coverage.records.length} data-history-expected={coverage.expectedCount} data-history-restored={coverage.restoredCount}>
        <div className="pulse-card-heading pulse-trend-heading">
          <ChartNoAxesCombined size={20} aria-hidden="true"/> {copy.heading}
          <label className="pulse-range-control pulse-language-control">
            <span className="sr-only">{copy.language}</span>
            <select id="pulse-activity-language" aria-label={copy.language} value={language}
              onChange={event => {
                const next = saveActivityLanguage(event.target.value);
                if (next) setLanguagePreference(next);
              }}>
              <option lang="ru" value="ru">Русский</option>
              <option lang="en" value="en">English</option>
            </select>
            <ChevronDown size={16} aria-hidden="true"/>
          </label>
          <label className="pulse-range-control">
            <span className="sr-only">{copy.range}</span>
            <select id="pulse-activity-range" aria-label={copy.range}
              data-pulse-range={range} value={range}
              onChange={event => {
                setRange(event.target.value === '30' ? 30 : 7);
                setSelectedDate('');
              }}>
              <option value="7">{copy.period(7)}</option>
              <option value="30">{copy.period(30)}</option>
            </select>
            <ChevronDown size={16} aria-hidden="true"/>
          </label>
        </div>
        {languageStatus !== 'ready' && <p className="pulse-data-note" role="status" data-language-storage-note>
          {languageStatus === 'invalid' ? copy.languageInvalid
            : languageStatus === 'session-only' ? copy.languageSessionOnly : copy.languageUnavailable}
        </p>}
        <div className="pulse-chart-summary" role="group" aria-label={summary} data-period-sessions={trend.sessions}
          data-weekly-sessions={range === 7 ? trend.sessions : undefined}>
          <strong aria-hidden="true">{fullSets.value}</strong>
          <span aria-hidden="true">{fullSets.unit} · {reps.text}{trend.holdSeconds ? ` · ${seconds.value} ${copy.plankShort}` : ''}</span>
        </div>
        <div className="pulse-metric-grid" role="group"
          aria-label={copy.confirmed(range)} data-activity-period={range}>
          <div className="pulse-metric" role="group" aria-label={periodReps + (trend.holdSeconds ? '. ' + seconds.spoken : '')}>
            <Dumbbell size={18} aria-hidden="true"/><span aria-hidden="true">{copy.repsLabel(range)}</span>
            <strong aria-hidden="true" data-period-reps={trend.reps} data-weekly-reps={range === 7 ? trend.reps : undefined}>
              {reps.value}
            </strong>
            {trend.holdSeconds > 0 && <small aria-hidden="true" data-period-plank-seconds={trend.holdSeconds}>{seconds.value} {copy.plankShort}</small>}
          </div>
          <div className="pulse-metric" role="group" aria-label={periodDays}>
            <Activity size={18} aria-hidden="true"/><span aria-hidden="true">{copy.activeDays}</span>
            <strong aria-hidden="true" data-active-days={trend.activeDays} data-period-active-days={trend.activeDays}>
              {activeDays.value}<small>/{range}</small>
            </strong>
          </div>
          <div className="pulse-metric pulse-metric-action">
            <Zap size={18} aria-hidden="true"/><span>{copy.next}</span>
            <button type="button" disabled={actionsDisabled} onClick={onTraining}>{copy.training} <ArrowUpRight size={15} aria-hidden="true"/></button>
            <button type="button" disabled={actionsDisabled} onClick={onAvatar}>{copy.avatar} <ArrowUpRight size={15} aria-hidden="true"/></button>
          </div>
        </div>
        <div className="pulse-comparison" data-pulse-delta={historyLimited ? 'unavailable' : deltaSessions}
          data-prior-sessions={historyLimited ? undefined : previous.sessions} aria-label={changeLabel}>
          <TrendingUp size={14} aria-hidden="true"/>
          <span>{changeLabel}</span>
        </div>
        <div className="pulse-linechart" role="img" data-chart-points={chart.points.length}
          aria-label={historyLimited
            ? copy.chartPartial(range)
            : copy.chartComplete(range, copy.count(trend.sessions, 'completedSets').text)}>
          <svg viewBox="0 0 800 215" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="pulse-chart-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#adff33" stopOpacity=".27"/>
                <stop offset="95%" stopColor="#adff33" stopOpacity="0"/>
              </linearGradient>
            </defs>
            {chart.ticks.map((tick,i)=>{
              const y=26+(i*149/2);
              return <g key={tick}>
                <line x1="42" x2="760" y1={y} y2={y} stroke="#395169"
                  strokeDasharray="3 7" strokeOpacity=".55"/>
                <text x="5" y={y+5} fill="#9bafc4" fontSize="16">{tick}</text>
              </g>;
            })}
            {chart.points.filter(p => p.tick).map(p=><line key={p.date} x1={p.x} x2={p.x} y1="26" y2="175"
              stroke="#436077" strokeDasharray="3 8" opacity=".42"/>)}
            {!historyLimited && chart.area && <path d={chart.area} fill="url(#pulse-chart-fill)" />}
            {!historyLimited && chart.path && <path d={chart.path} fill="none" stroke="#b7ff3f"
              strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
              filter="drop-shadow(0px 0px 5px #aaff3755)" />}
            {observedPoints.map(p=><circle key={p.date} cx={p.x} cy={p.y}
              r={selected?.date === p.date ? 7 : range === 30 ? 3.6 : 5.5}
              stroke={selected?.date === p.date ? '#ffffff' : '#e2ff9c'}
              strokeWidth={selected?.date === p.date ? 3 : 1.8} fill="#beff43"/>)}
            {chart.points.filter(p => p.tick).map(p=><text key={p.date} x={p.x} y="205" fill="#b6c5d8"
              fontSize="16" textAnchor="middle">{range === 7 ? copy.weekday(p.date) : p.date.slice(8, 10) + copy.monthSuffix(p.date)}</text>)}
          </svg>
        </div>
        <p className="pulse-date-swipe-hint">{copy.swipe}</p>
        <div className="pulse-date-strip" role="region" tabIndex={0}
          aria-label={copy.dateStrip}
          data-period={range} ref={dateStrip}>
          {trend.days.map(day => (
            <button type="button" key={day.date} data-pulse-date={day.date}
              className={`pulse-date-button${selected?.date === day.date ? ' is-selected' : ''}`}
              aria-pressed={selected?.date === day.date}
              aria-label={`${copy.date(day.date)}: ${historyLimited && day.sessions === 0
                ? copy.unknown : copy.count(day.sessions, 'completedSets', historyLimited).spoken}`}
              onFocus={event => {
                // A keyboard focus move is not a date selection. Reveal only
                // the focused button within its own scrollable strip.
                const strip = dateStrip.current;
                const button = event.currentTarget;
                if (!strip) return;
                // Native focus scrolling and scroll-snap update after the
                // focus event. Correct the final position without moving focus.
                requestAnimationFrame(() => {
                  if (document.activeElement !== button || !button.matches(':focus-visible') || !strip.clientWidth) return;
                  const rail = strip.getBoundingClientRect();
                  const dayRect = button.getBoundingClientRect();
                  const left = rail.left + strip.clientLeft;
                  const right = left + strip.clientWidth;
                  if (dayRect.left < left || dayRect.right > right) {
                    strip.scrollTo({
                      left: strip.scrollLeft + dayRect.left - left - (strip.clientWidth - dayRect.width) / 2,
                      behavior: 'instant',
                    });
                  }
                });
              }}
              onClick={() => setSelectedDate(day.date)}>
              <span>{copy.weekday(day.date)}</span>
              <small>{day.date.slice(8, 10)}<span>{copy.monthSuffix(day.date)}</span></small>
            </button>
          ))}
        </div>
        <div className="pulse-day-detail" role="status" aria-live="polite" aria-atomic="true"
          data-selected-day={selected?.date ?? ''}>
          <span className="sr-only">{selectedSummary}</span>
          <div aria-hidden="true"><span>{copy.selected}</span>
            <strong>{selected ? <time dateTime={selected.date}>{copy.numericDate(selected.date)}</time> : '—'}</strong>
          </div>
          <div className="pulse-day-values" aria-hidden="true">
            {historyLimited && !selected?.sessions ? <strong>{copy.unknownDay}</strong> : <>
              <strong data-selected-sessions={selected?.sessions ?? 0}>{selectedSets.text}</strong>
              <span>{selectedReps.text}{selected?.holdSeconds ? ` · ${selectedSeconds.value} ${copy.plankShort}` : ''}</span>
            </>}
          </div>
        </div>
        {indexed && <p className="pulse-data-note" data-history-coverage>
          {historyLimited ? copy.coveragePartial(coverage.records.length, coverage.expectedCount)
            : copy.coverageComplete(coverage.records.length)}
          {coverage.restoredCount > 0 && copy.restored(coverage.restoredCount)}
        </p>}
        <p className="pulse-data-note">{historyLimited
          ? copy.partial
          : trend.sessions === 0 ? copy.empty : copy.complete}
        </p>
      </article>
    </section>
  );
}
