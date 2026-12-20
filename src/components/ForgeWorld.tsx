import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Coins, Crown, Flame, Footprints,
  Gift, Globe2, Hammer, LockKeyhole, Medal, Shirt, ShieldCheck, SlidersHorizontal,
  Swords, Target, Timer, UserRound, Zap,
} from 'lucide-react';
import GameAvatar, { type AvatarFocus } from './GameAvatar';
import { V31Controls, V31Preview } from './V31Controls';
import { usesV31, v31PreviewEnabled, zonePurchasesEnabled } from '../lib/referenceV31';
import MuscleZonePanel from './MuscleZonePanel';
import { bodyBuildLabel, emptyZoneLevels, investmentSummary, zoneLevelsForDisplay, zoneViewEnabled, zonesReviewEnabled, zoneTotal, TOTAL_ZONE_POINTS, type ZoneLevels, type MuscleZone } from '../lib/muscleZones';
const AvatarLab = lazy(() => import('./AvatarLab'));
import type { AvatarLook } from '../lib/avatarLook';
import { canClaimLogin, exactDebit, hasClaimedDailyReward } from '../lib/game';
import { compatibleRewardBalance } from '../lib/economyRules';
import {
  LOGIN_COINS, MUSCLES, OUTFITS, QUEST_COINS, QUEST_XP, TOWER_COINS,
  TOWER_FLOORS, TOWER_XP, muscleCost, nextTowerFloor,
  type BodyBuild, type Muscle, type Outfit,
} from '../lib/game';
import { formatTime, getLevel, type Profile } from '../lib/progression';

interface SetupProps {
  onCreate: (build: BodyBuild, nickname: string) => void;
  legacyWorkouts: number;
}

export function FighterSetup({ onCreate, legacyWorkouts }: SetupProps) {
  const [name, setName] = useState('БОЕЦ 01');
  const regional = zonesReviewEnabled();
  const [build, setBuild] = useState<BodyBuild>(regional?'solid':'lean');
  const invalidName = name.trim().length < 2;
  return (
    <section className="forge-onboarding" id="onboarding" aria-label="Создание своего бойца">
      <div className="forge-heading"><span>ИСТОК КУЗНИ / 00</span><h2>СОЗДАЙ СВОЕГО <em>БОЙЦА</em></h2>
        <p>Начни с обычного человека. Его форму, мышцы и одежду изменят только твои тренировки.</p></div>
      {legacyWorkouts > 0 && <p className="legacy-note"><ShieldCheck size={16} /> Твои прежние тренировки и XP сохранены.</p>}
      <div className="forge-setup-layout">
        <div className="setup-avatar-preview"><GameAvatar workouts={0} build={build} muscles={{ arms: 0, core: 0, legs: 0, back: 0 }} outfit="base" zoneLevels={regional?emptyZoneLevels():undefined} studio={regional}/><span>БОЕЦ / СТАРТ</span></div>
        <form className="setup-controls" onSubmit={event => {
          event.preventDefault();
          if (!invalidName) onCreate(build, name);
        }}>
          <label className="forge-field">ИМЯ БОЙЦА
            <input value={name} required maxLength={20} onChange={(event) => setName(event.target.value)}
              autoComplete="off" placeholder="Как назовём героя?" aria-invalid={invalidName || undefined}
              aria-describedby={invalidName ? 'fighter-name-hint' : undefined} />
          </label>
          {invalidName && <span id="fighter-name-hint" className="forge-footnote">Введи не меньше 2 символов без учёта пробелов по краям.</span>}
          {usesV31() ? <p className="forge-footnote">V31 · Начальная форма 0 / 180</p> : <>
          <div className="forge-field">ТЕЛОСЛОЖЕНИЕ</div>
          <div className={'build-options'+(regional?' zone-build-options':'')} role="group" aria-label="Телосложение">
            <button className={build === 'lean' ? 'selected' : ''} aria-pressed={build === 'lean'}
              onClick={() => setBuild('lean')} type="button"><UserRound size={19} /><strong>{regional?'ХУДОЙ':'СТРОЙНЫЙ'}</strong><span>Нарастить форму с нуля</span></button>
            <button className={build === 'solid' ? 'selected' : ''} aria-pressed={build === 'solid'}
              onClick={() => setBuild('solid')} type="button"><ShieldCheck size={19} /><strong>{regional?'СРЕДНИЙ':'КРЕПКИЙ'}</strong><span>{regional?'Обычная стартовая форма':'Закалить исходную силу'}</span></button>
            {regional && <button className={build==='full'?'selected':''} aria-pressed={build==='full'} type="button" onClick={()=>setBuild('full')}><UserRound size={19}/><strong>ПОЛНЫЙ</strong><span>Более мягкие контуры</span></button>}
          </div></>}
          <button className="forge-solid-button" type="submit" disabled={invalidName}>
            СОЗДАТЬ БОЙЦА <ArrowRight size={19} />
          </button>
          <span className="forge-footnote">Внешность меняется в игре. Твоё реальное тело не оценивается.</span>
        </form>
      </div>
    </section>
  );
}

interface DailyProps {
  profile: Profile;
  now: Date;
  onLogin: () => void;
  onClaimQuest: () => void;
  onTraining: () => void;
  busy?: boolean;
  /** App supplies eligibility from the verified full-history read. */
  questReady?: boolean;
}
export function DailyBoard({ profile, now, onLogin, onClaimQuest, onTraining, busy = false, questReady: verifiedQuestReady }: DailyProps) {
  const loginClaimed = hasClaimedDailyReward(profile.game, 'login', now);
  const questClaimed = hasClaimedDailyReward(profile.game, 'quest', now);
  const loginReady = canClaimLogin(profile, now);
  const questReady = verifiedQuestReady === true;
  const loginBlocked = loginReady && compatibleRewardBalance(profile.coins, LOGIN_COINS) === null;
  const questBlocked = questReady && (compatibleRewardBalance(profile.xp, QUEST_XP) === null ||
    compatibleRewardBalance(profile.coins, QUEST_COINS) === null);
  return (
    <section className="forge-section" id="quests" aria-label="Ежедневные задания" tabIndex={-1}>
      <div className="forge-heading"><span>МИССИИ / 01</span><h2>ЖАР <em>КАЖДЫЙ ДЕНЬ</em></h2><p>Короткий вход. Реальная тренировка. Настоящие награды для твоего персонажа.</p></div>
      {busy && <p role="status">Сохраняем прогресс. Награды и новая тренировка станут доступны после завершения записи.</p>}
      <div className="quest-grid">
        <div className="quest-card">
          <div className="quest-icon"><Gift size={26}/></div>
          <div><strong id="login-mission-title">БОНУС ЗА ВХОД</strong><p>Вернулся в кузницу — получи монеты.</p>
            <span className="quest-reward"><Coins size={15}/> +{LOGIN_COINS} монет</span>
            <span id="login-credit-status" role="status" className={loginBlocked ? 'forge-footnote' : 'sr-only'}
              data-economy-blocked={loginBlocked ? 'login' : undefined}>
              {loginBlocked ? 'При текущем балансе нельзя безопасно начислить монеты. Бонус не получен.' : loginClaimed ? 'Бонус за вход получен.' : ''}
            </span></div>
          <button type="button" disabled={busy || !loginReady || loginBlocked} onClick={onLogin}
            aria-labelledby="login-mission-action login-mission-title"
            aria-describedby={loginBlocked ? 'login-credit-status' : undefined}
            className="quest-button">
            {loginClaimed && <CheckCircle2 size={16} aria-hidden="true"/>}
            <span id="login-mission-action">{loginClaimed ? 'ПОЛУЧЕНО' : loginBlocked ? 'НЕДОСТУПНО' : 'ЗАБРАТЬ'}</span>
          </button>
        </div>
        <div className="quest-card">
          <div className="quest-icon"><Target size={26}/></div>
          <div><strong id="daily-mission-title">КВЕСТ ДНЯ: 20 ПРИСЕДАНИЙ</strong><p>Сделай один честный заход с камерой.</p>
            <span className="quest-reward"><Zap size={15}/> +{QUEST_XP} XP <Coins size={14}/> +{QUEST_COINS}</span>
            <span id="quest-credit-status" role="status" className={questBlocked ? 'forge-footnote' : 'sr-only'}
              data-economy-blocked={questBlocked ? 'quest' : undefined}>
              {questBlocked ? 'При текущем балансе нельзя безопасно начислить опыт и монеты. Награда за квест не получена.' : questClaimed ? 'Награда за квест дня получена.' : ''}
            </span></div>
          <button type="button" disabled={busy || questClaimed || !profile.game.created || questBlocked}
            aria-labelledby="daily-mission-action daily-mission-title"
            aria-describedby={questBlocked ? 'quest-credit-status' : undefined}
            onClick={questReady ? onClaimQuest : onTraining} className="quest-button">
            {questClaimed && <CheckCircle2 size={16} aria-hidden="true"/>}
            <span id="daily-mission-action">{questClaimed ? 'ГОТОВО' : questBlocked ? 'НЕДОСТУПНО' : questReady ? 'ЗАБРАТЬ' : 'ВЫПОЛНИТЬ'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

interface StudioProps {
  profile: Profile;
  onUpgrade: (muscle: Muscle) => void;
  onZoneUpgrade: (zone: MuscleZone) => void;
  onOutfit: (outfit: Outfit) => void;
  look: AvatarLook;
  onLookChange: (look: AvatarLook) => void;
  lookStatus: 'ready' | 'invalid' | 'unavailable';
  lookMessage: string;
  active?: boolean;
  paused?: boolean;
  busy?: boolean;
}
export function ForgeStudio({ profile, onUpgrade, onZoneUpgrade, onOutfit, look, onLookChange, lookStatus, lookMessage,
  paused = false, busy = false, active = false }: StudioProps) {
  const [focus, setFocus] = useState<AvatarFocus>('full');
  const [yaw, setYaw] = useState(-.21);
  const [animate, setAnimate] = useState(true);
  const [outfitDraft, setOutfitDraft] = useState<Outfit | null>(null);
  const wardrobeToggle = useRef<HTMLElement>(null);
  const outfitTrigger = useRef<HTMLButtonElement>(null);
  const cancelPreview = useRef<HTMLButtonElement>(null);
  const studioPreview = useRef<HTMLDivElement>(null);
  const game = profile.game;
  const v31 = usesV31();
  const review = v31PreviewEnabled();
  const [draft, setDraft] = useState<ZoneLevels | null>(null);
  const preview = review && active ? draft : null;
  const levels = useMemo(() => zoneLevelsForDisplay(game, v31), [game, v31]);
  const displayedLevels = preview ?? levels;
  const previewOutfit = active ? OUTFITS.find(outfit => outfit.id === outfitDraft) : undefined;
  const displayedFocus = previewOutfit ? 'full' : focus;
  const previewOwned = !!previewOutfit && game.ownedOutfits.includes(previewOutfit.id);
  const previewPaymentBlocked = !!previewOutfit && !previewOwned && profile.coins >= previewOutfit.price &&
    exactDebit(profile.coins, previewOutfit.price) === null;
  const canConfirmOutfit = !!previewOutfit && game.created && !busy && !previewPaymentBlocked &&
    previewOutfit.id !== game.outfit && (previewOwned || profile.coins >= previewOutfit.price);

  useEffect(() => {
    if (!active) { setOutfitDraft(null); setDraft(null); }
    else if (previewOutfit) {
      cancelPreview.current?.focus({ preventScroll: true });
      studioPreview.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
      cancelPreview.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  }, [active, previewOutfit]);

  function cancelOutfitPreview() {
    setOutfitDraft(null);
    const trigger = outfitTrigger.current;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else wardrobeToggle.current?.focus();
  }

  function equipOutfit(outfit: Outfit) {
    setOutfitDraft(null);
    wardrobeToggle.current?.focus();
    onOutfit(outfit);
  }

  function confirmOutfit() {
    if (previewOutfit && canConfirmOutfit) equipOutfit(previewOutfit.id);
  }
  const regional = zoneViewEnabled(game, v31);
  const zoneShopAvailable = zonePurchasesEnabled(game);
  const [zoneReady,setZoneReady]=useState(false);
  const progress = useMemo(() => investmentSummary(game, v31), [game, v31]);
  const viewZone=(group:Muscle,zone?:MuscleZone)=>{
    setFocus(group==='legs'?'legs':'torso');
    setYaw(group==='back'||zone==='triceps'||zone==='hamstrings'||zone==='glutes'||zone==='calves'?Math.PI-.21:-.21);
  };
  return (
    <section className="forge-section" id="forge" data-v31={v31 || undefined} aria-label="Прокачка персонажа">
      <div className="forge-heading">
        <span>ПЕРСОНАЖ / 02</span><h2>ВЫКУЙ <em>СВОЮ ФОРМУ</em></h2>
        {v31 ? <p>{review ? 'Режим проверки формы V31' : 'Выбери мышцу и вложи очко развития за заработанные монеты.'}</p>
          : regional && !zoneShopAvailable ? <p>Здесь видны сохранённые уровни мышц. Раздел внешности и гардероб доступны отдельно.</p>
          : <p>Потрать заработанные монеты на мышцы и одежду. Внешность меняется прямо на персонаже.</p>}
      </div>
      {busy && <p role="status">Сохраняем прогресс. Дождись завершения записи, прежде чем улучшать мышцы или менять одежду.</p>}
      <div className="studio-layout">
        <div className="studio-hero-column">
          <div ref={studioPreview} className="studio-preview" data-studio-focus={displayedFocus} data-studio-trim={look.trim}>
          <GameAvatar workouts={profile.workouts.length} build={game.build} muscles={game.muscles} outfit={previewOutfit?.id ?? game.outfit}
            paused={paused} look={look} focus={displayedFocus} yaw={yaw} onYawChange={setYaw} animate={active && animate && !busy} studio={active} zoneLevels={displayedLevels ?? undefined} onZoneReady={setZoneReady}/>
          <span className="armory-studio-badge">{{ full: 'ПОЛНЫЙ РОСТ', portrait: 'ПОРТРЕТ', torso: 'ТОРС', legs: 'НОГИ' }[displayedFocus]}</span>
          <strong>{game.nickname}</strong>
          <span className="preview-spec" data-development-points={progress.points} data-development-max={progress.max}>
            {v31 && displayedLevels
            ? <>{preview ? 'ПРИМЕРКА' : 'МОЯ ФОРМА'} · {zoneTotal(displayedLevels)} / {TOTAL_ZONE_POINTS}</>
            : <>LVL {getLevel(profile.xp)} · ЗАКАЛКА {progress.points}/{progress.max} · {bodyBuildLabel(game.build,regional)}</>}</span>
          <div className="studio-wallet"><Coins size={17}/> {profile.coins} МОНЕТ</div>
          {previewOutfit && <section className="outfit-preview" data-outfit-preview={previewOutfit.id}
            aria-labelledby="outfit-preview-title" onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                cancelOutfitPreview();
              }
            }}>
            <h3 id="outfit-preview-title">Примерка · {previewOutfit.label}</h3>
            <p>{previewOwned ? 'Форма уже в гардеробе.' : `Стоимость · ${previewOutfit.price} монет`}</p>
            {!previewOwned && profile.coins < previewOutfit.price && <p>Не хватает монет для покупки.</p>}
            <span id="outfit-payment-status" role="status" className="forge-footnote" data-economy-blocked={previewPaymentBlocked ? 'outfit' : undefined}>
              {previewPaymentBlocked ? 'Нельзя безопасно списать стоимость при текущем балансе. Примерка доступна, покупка заблокирована.' : ''}
            </span>
            <div className="outfit-preview-actions">
              <button ref={cancelPreview} type="button" className="secondary-button" data-outfit-cancel
                onClick={cancelOutfitPreview}>Отмена</button>
              <button type="button" className="forge-solid-button" data-outfit-confirm disabled={!canConfirmOutfit}
                aria-describedby={previewPaymentBlocked ? 'outfit-payment-status' : undefined}
                onClick={confirmOutfit}>{previewOwned ? 'Надеть' : 'Купить и надеть'}</button>
            </div>
          </section>}
          </div>
          {!review && <>
          {regional ? <MuscleZonePanel levels={levels} coins={profile.coins} created={game.created} busy={busy} ready={active && !paused && zoneReady} readOnly={!zoneShopAvailable} legacy={game.zoneProgress===undefined} pointShop={v31} onUpgrade={onZoneUpgrade} onView={viewZone}/> : <section className="studio-muscle-panel" aria-label="Прокачка мышц">
            <div className="forge-subheading"><Hammer size={18}/> ПРОКАЧКА МЫШЦ <span>МАКСИМУМ 5</span></div>
          <div className="muscle-grid">
            {MUSCLES.map((muscle) => {
              const level = game.muscles[muscle.id], cost = muscleCost(level);
              const capped = level >= 5, enough = profile.coins >= cost;
              const paymentBlocked = !capped && enough && exactDebit(profile.coins, cost) === null;
              const paymentStatus = 'muscle-payment-' + muscle.id;
              return <div key={muscle.id} className="muscle-card">
                <div><strong id={'muscle-name-'+muscle.id}>{muscle.label}</strong><span>{muscle.description}</span>
                  <span id={paymentStatus} role="status" data-economy-blocked={paymentBlocked ? muscle.id : undefined}>
                    {paymentBlocked ? 'Нельзя безопасно списать монеты при текущем балансе. Улучшение заблокировано.' : ''}
                  </span></div>
                <div className="muscle-level">
                  <div className="muscle-pips" role="progressbar" aria-labelledby={'muscle-name-'+muscle.id}
                    aria-label={`Уровень ${level} из 5`} aria-valuemin={0} aria-valuemax={5} aria-valuenow={level}>
                    {Array.from({ length: 5 }, (_, index) => <i key={index} aria-hidden="true" className={index < level ? 'filled' : ''}/>)}
                  </div>
                  <span className="muscle-level-value" aria-hidden="true">{level} / 5</span>
                </div>
                <button type="button" data-muscle-upgrade={muscle.id} disabled={busy || (v31 && !zoneReady) || !game.created || capped || !enough || paymentBlocked}
                  aria-label={capped ? `МАКС. — ${muscle.label}` : `${cost} · УЛУЧШИТЬ — ${muscle.label}, стоимость в монетах`}
                  aria-describedby={paymentBlocked ? paymentStatus : undefined} onClick={() => onUpgrade(muscle.id)}>
                  {capped ? 'МАКС.' : <><Coins size={14} aria-hidden="true"/> {cost} · УЛУЧШИТЬ</>}</button>
              </div>;
            })}
            </div>
          </section>}
          </>}
          {!v31 && <>
          <button type="button" className="armory-visor studio-motion-toggle" data-shirt={look.shirt === true ? 'on' : 'off'}
            aria-label="Футболка" aria-pressed={look.shirt === true}
            onClick={() => onLookChange({ ...look, shirt: look.shirt !== true })}>
            <span className="armory-visor-icon"><Shirt size={19}/></span>
            <span><strong>{look.shirt === true ? 'СНЯТЬ ФУТБОЛКУ' : 'НАДЕТЬ ФУТБОЛКУ'}</strong><small>Открытый торс показывает развитие мышц · бесплатно</small></span>
            <span className="armory-toggle" aria-hidden="true"><i/></span>
          </button>
          <button type="button" className="armory-visor studio-motion-toggle" data-avatar-motion
            aria-pressed={animate} onClick={() => setAnimate(value => !value)}>
            <span className="armory-visor-icon"><UserRound size={19}/></span>
            <span><strong>ЖИВОЙ ПЕРСОНАЖ</strong><small>Дыхание, взгляд и моргание. В экономичном режиме движение отключено.</small></span>
            <span className="armory-toggle" aria-hidden="true"><i/></span>
          </button>
          </>}
        </div>
        <div className="studio-content">
          {v31 ? active && <>
            {review && displayedLevels && <V31Preview levels={displayedLevels} preview={!!preview} onChange={setDraft}/>}
            <V31Controls preview={review && displayedLevels ? { levels: displayedLevels, onChange: setDraft } : undefined}
              focus={focus} onFocus={setFocus} onYaw={setYaw}/>
          </> : <>
          <details className="studio-accordion" data-studio-panel="appearance">
            <summary className="studio-accordion-trigger">
              <SlidersHorizontal size={20} aria-hidden="true"/>
              <span className="studio-accordion-copy">
                <small>BODYFORGE / AVATAR LAB</small>
                <strong>СОБЕРИ <em>СВОЙ ОБЛИК</em></strong>
              </span>
              <ChevronDown className="studio-accordion-chevron" size={21} aria-hidden="true"/>
            </summary>
            {active && <Suspense fallback={<div className="armory-lab-wait" role="status">Загружаем редактор внешности…</div>}>
              <AvatarLab look={look} onChange={onLookChange} focus={focus} onFocus={setFocus}
                yaw={yaw} onYaw={setYaw} message={lookMessage} readStatus={lookStatus}/>
            </Suspense>}
          </details>
          <details className="studio-accordion" data-studio-panel="wardrobe"
            onToggle={event => { if (!event.currentTarget.open) setOutfitDraft(null); }}>
            <summary ref={wardrobeToggle} className="studio-accordion-trigger">
              <Shirt size={20} aria-hidden="true"/>
              <span className="studio-accordion-copy">
                <small>ВЫБЕРИ ФОРМУ</small>
                <strong>ГАРДЕРОБ</strong>
              </span>
              <ChevronDown className="studio-accordion-chevron" size={21} aria-hidden="true"/>
            </summary>
            <div className="outfit-grid">
            {OUTFITS.map((outfit) => {
              const owned = game.ownedOutfits.includes(outfit.id);
              const selected = game.outfit === outfit.id;
              return <button key={outfit.id} type="button"
                className={`outfit-item ${selected ? 'active' : ''}`}
                disabled={busy || !game.created || selected}
                onClick={event => {
                  if (owned) {
                    equipOutfit(outfit.id);
                  } else {
                    outfitTrigger.current = event.currentTarget;
                    setOutfitDraft(outfit.id);
                  }
                }}>
                <span className={`outfit-swatch outfit-${outfit.id}`}><Shirt size={23}/></span>
                <strong>{outfit.label}</strong><small>{outfit.detail}</small>
                <span className="outfit-price">{selected ? 'НАДЕТО' : owned ? 'НАДЕТЬ' : <><Coins size={13}/> {outfit.price} · ПРИМЕРИТЬ</>}</span>
              </button>;
            })}
            </div>
          </details>
          </>}
        </div>
      </div>
    </section>
  );
}

interface TowerProps {
  profile: Profile;
  onTower: () => void;
  onGhost: () => void;
  busy: boolean;
}
export function TowerBoard({ profile, onTower, onGhost, busy }: TowerProps) {
  const next = nextTowerFloor(profile.game);
  const complete = profile.game.highestClearedFloor >= TOWER_FLOORS.length;
  const ghost = profile.game.bestGhost;
  return (
    <section className="forge-section" id="tower" aria-label="Башня испытаний">
      <div className="forge-heading"><span>ОДИНОЧНЫЕ БИТВЫ / 03</span><h2>БАШНЯ <em>ИСПЫТАНИЙ</em></h2>
        <p>Пять этажей. Пять виртуальных соперников. Побеждай на реальной тренировке — поднимайся выше.</p></div>
      <p className="tower-save-status" role="status">{busy
        ? 'Сохраняем прогресс. Испытания снова станут доступны после записи.'
        : ''}</p>
      <div className="tower-layout">
        <div className="tower-floors" role="list" aria-label="Этажи башни">
          {TOWER_FLOORS.map((floor) => {
            const won = floor.floor <= profile.game.highestClearedFloor;
            const active = !complete && floor.floor === next.floor;
            return <div className={`tower-floor ${won ? 'won' : active ? 'active' : 'locked'}`} key={floor.floor}
              role="listitem" aria-current={active ? 'step' : undefined}>
              <span className="floor-index">{String(floor.floor).padStart(2, '0')}</span>
              <div><strong>{floor.name.toUpperCase()}</strong><small className="floor-status">{won ? 'ПРОЙДЕН' : active ? 'ТЕКУЩИЙ' : 'ЗАКРЫТ'}</small><small>{floor.bot} · 20 ПРИСЕДАНИЙ</small></div>
              <span className="floor-time">{won ? <CheckCircle2 size={20} aria-hidden="true"/> : !active ? <LockKeyhole size={18} aria-hidden="true"/> : <Timer size={18} aria-hidden="true"/>}<span className="sr-only">Лимит: </span>{formatTime(floor.targetMs)}</span>
            </div>;
          })}
        </div>
        <div className="tower-challenge">
          <div className="tower-crown"><Crown size={32}/></div>
          <span className="tower-kicker">{complete ? 'БАШНЯ ПРОЙДЕНА' : `ЭТАЖ ${String(next.floor).padStart(2, '0')} · БОТ ${next.bot}`}</span>
          <h3>{complete ? 'ТВОЯ КУЗНИЦА ПОКОРЕНА' : `ПОБЕДИ ${next.name.toUpperCase()}`}</h3>
          <p>{complete ? 'Все этажи пройдены. Можно улучшать личный рекорд и вызывать собственную тень.'
            : `Засчитай 20 приседаний камерой не дольше ${formatTime(next.targetMs)}. Бот — заданный темп, а не живой игрок.`}</p>
          {!complete && <div className="tower-prizes"><Zap size={16}/> +{TOWER_XP} XP <Coins size={16}/> +{TOWER_COINS} монет за первый проход</div>}
          <button type="button" disabled={busy || !profile.game.created || complete} onClick={onTower} className="forge-solid-button">
            <Swords size={19}/> {complete ? 'БАШНЯ ЗАВЕРШЕНА' : 'НАЧАТЬ БОЙ'} <ChevronRight size={17}/>
          </button>
        </div>
      </div>
      <div className="ghost-panel">
        <div className="ghost-symbol"><Footprints size={26}/></div>
        <div><strong>БОЙ СО СВОЕЙ ТЕНЬЮ</strong><p>{ghost
          ? `Рекорд: ${formatTime(ghost.durationMs)}. Сравнивай каждый повтор с записанным темпом своего лучшего захода.`
          : 'Сначала выполни 20 приседаний с камерой — приложение запомнит время каждого повтора.'}</p></div>
        <button type="button" disabled={busy || !ghost || !profile.game.created} onClick={onGhost}>
          <Flame size={16}/> {ghost ? 'ДОГНАТЬ ТЕНЬ' : 'НЕТ ЗАПИСИ'}
        </button>
      </div>
    </section>
  );
}

export function OnlineBoard() {
  return (
    <section className="forge-section online-section" id="online" aria-label="Будущий онлайн">
      <div className="forge-heading"><span>СЕТЕВАЯ АРЕНА / 04</span><h2>МИРОВАЯ <em>КУЗНИЦА</em></h2>
        <p>Будущие аккаунты, PvP с равными соперниками, лиги и мировой рейтинг.</p></div>
      <div className="online-caution"><Globe2 size={28}/><div>
        <strong>ОНЛАЙН ЕЩЁ НЕ ПОДКЛЮЧЁН</strong>
        <p>Сейчас прогресс хранится только в этом браузере. Ни серверных аккаунтов, ни реальных соперников, ни опубликованных таблиц пока нет.</p>
      </div></div>
      <div className="online-feature-grid">
        <div><UserRound size={24}/><strong>АККАУНТЫ</strong><span>Синхронизация между устройствами</span><small>ПЛАНИРУЕТСЯ</small></div>
        <div><Swords size={24}/><strong>PvP</strong><span>Равные соперники и честные результаты</span><small>ПЛАНИРУЕТСЯ</small></div>
        <div><Medal size={24}/><strong>ЛИГИ</strong><span>Подбор по реальным достижениям</span><small>ПЛАНИРУЕТСЯ</small></div>
        <div><Globe2 size={24}/><strong>МИРОВОЙ РЕЙТИНГ</strong><span>Только результаты после проверки на сервере</span><small>ПЛАНИРУЕТСЯ</small></div>
      </div>
      <p className="online-privacy"><ShieldCheck size={16}/> Видеопоток не публикуется. Для публичных соревнований нужна отдельная система доверия к результатам.</p>
    </section>
  );
}
