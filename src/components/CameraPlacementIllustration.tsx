import { useId, useState } from 'react';
import { exerciseCameraLayout, exerciseGuide, type ExerciseId } from '../lib/trainingCatalog';

type Point = readonly [x: number, y: number];
type Pose = { head: Point; body: string; arms: readonly string[]; legs: readonly string[]; joints: readonly Point[] };
const POSES = {
  squat: { head:[299,66], body:'M301 84 Q297 107 271 131',
    arms:['M297 91 L323 113 L346 99','M292 94 L315 119 L341 104'],
    legs:['M273 130 L320 142 L302 195 L322 195','M269 132 L309 147 L289 195 L307 195'],
    joints:[[300,88],[273,130],[320,142],[302,194]] },
  lunge: { head:[288,55], body:'M289 74 L284 124',
    arms:['M290 81 L305 103 L287 121','M285 81 L270 106 L284 122'],
    legs:['M287 123 L331 137 L344 194 L364 194','M281 124 L248 172 L225 190 L213 195'],
    joints:[[288,80],[284,123],[331,137],[248,172],[344,193],[225,191]] },
  pushup: { head:[356,115], body:'M343 126 L293 152',
    arms:['M340 128 L350 158 L355 195 L368 195','M334 130 L341 160 L346 194'],
    legs:['M295 151 L256 171 L217 190 L212 196','M291 154 L252 174 L210 191 L207 197'],
    joints:[[340,130],[350,158],[355,194],[293,152],[216,190]] },
  'jumping-jack': { head:[302,73], body:'M302 91 L302 136',
    arms:['M289 99 L265 77 L249 44','M314 99 L339 77 L356 44'],
    legs:['M296 133 L278 160 L255 194 L242 194','M308 133 L326 160 L349 194 L362 194'],
    joints:[[249,45],[356,45],[288,99],[314,99],[302,136],[255,193],[349,193]] },
  'high-knees': { head:[301,54], body:'M301 71 L301 123',
    arms:['M289 81 L272 101 L285 114','M313 81 L329 102 L317 124'],
    legs:['M294 119 L286 154 L290 194 L276 194','M308 121 L329 127 L317 161 L331 162'],
    joints:[[300,80],[302,120],[286,155],[329,127],[290,193],[317,161]] },
  crunch: { head:[352,135], body:'M339 148 Q322 166 294 183',
    arms:['M335 153 L352 160 L356 145','M331 155 L344 163 L350 145'],
    legs:['M294 183 L261 146 L233 194 L216 194','M288 185 L253 149 L228 193 L212 193'],
    joints:[[336,151],[294,184],[261,146],[233,193]] },
  'leg-raise': { head:[369,176], body:'M353 187 L308 188',
    arms:['M347 184 L330 195 L304 195','M346 186 L324 193 L300 193'],
    legs:['M309 188 L269 150 L227 111 L219 101','M305 190 L263 155 L220 114 L215 104'],
    joints:[[350,186],[308,188],[269,150],[227,111]] },
  plank: { head:[352,137], body:'M336 150 L291 165',
    arms:['M334 152 L334 194 L371 194','M328 153 L326 191 L359 191'],
    legs:['M293 164 L253 177 L216 189 L208 196','M288 167 L247 180 L212 190 L204 197'],
    joints:[[335,151],[334,193],[291,165],[215,189]] },
} satisfies Record<ExerciseId, Pose>;

function PlacementDiagram({ exercise }: { exercise: ExerciseId }) {
  const shape = POSES[exercise];
  const guide = exerciseGuide(exercise);
  const orientation = exerciseCameraLayout(exercise);
  const low = orientation === 'landscape';
  const phoneY = low ? 158 : 97;
  const shade = useId();
  return <svg className="bf-guide-art" viewBox="0 0 480 224" role="img"
    aria-label={guide.name + ': ' + guide.camera}
    data-placement-art={exercise} data-phone-orientation={orientation} data-placement-fallback="">
    <defs>
      <linearGradient id={shade} x2="1" y2="1">
        <stop stopColor="#344555"/><stop offset="1" stopColor="#121e2c"/>
      </linearGradient>
    </defs>
    <rect width="480" height="224" fill={'url(#' + shade + ')'} rx="14"/>
    <path d="M22 204 H458" stroke="#718494" strokeOpacity=".52" strokeWidth="2"/>
    <rect x="17" y="24" width="116" height="180" rx="12" fill="#121d28" fillOpacity=".42"/>
    <path d={'M75 '+(phoneY+20)+' V196 M75 180 L58 201 M75 180 L92 201'}
      stroke="#91a2ae" strokeWidth="4" strokeLinecap="round" fill="none"/>
    <ellipse cx="75" cy="202" rx="36" ry="4" fill="#0b1621" fillOpacity=".65"/>
    <g transform={'translate(75 '+phoneY+')'+(low?' rotate(90)':'')}>
      <rect x="-19" y="-35" width="38" height="70" rx="7" fill="#101a22" stroke="#83e9dd" strokeWidth="2.5"/>
      <rect x="-14" y="-27" width="28" height="51" rx="4" fill="#354a58"/>
      <circle cx="0" cy="-31" r="2" fill="#83e9dd"/>
      <path d="M-5 29 H5" stroke="#a8bdc9" strokeWidth="2" strokeLinecap="round"/>
    </g>
    <path d={'M114 '+phoneY+' H149'} stroke="#83e9dd" strokeDasharray="3 5" strokeWidth="2" aria-hidden="true"/>
    <rect x="157" y="24" width="286" height="180" rx="9" fill="#172736" fillOpacity=".34"/>
    <path d="M158 47 V25 H180 M421 25 H442 V47 M158 181 V203 H180 M421 203 H442 V181"
      fill="none" stroke="#83e9dd" strokeOpacity=".9" strokeWidth="2.5" strokeLinecap="round"/>
    <ellipse cx="303" cy="200" rx={low?105:65} ry="6" fill="#101a23" fillOpacity=".7"/>
    {low && <path d="M187 198 H413" stroke="#5d778a" strokeWidth="4" strokeLinecap="round"/>}
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {shape.legs.map((d,i)=><path key={d} d={d} stroke={i?'#899da9':'#c3d2dc'} strokeWidth={i?11:13}/>)}
      <path data-placement-pose="" d={shape.body} stroke="#c3d2dc" strokeWidth="24"/>
      {shape.arms.map((d,i)=><path key={d} d={d} stroke={i?'#aabfc9':'#d7e3eb'} strokeWidth={i?8:9}/>)}
    </g>
    <circle cx={shape.head[0]} cy={shape.head[1]} r="13" fill="#d7e3eb"/>
    {shape.joints.map(([x,y])=><circle key={x+':'+y} cx={x} cy={y} r="3" fill="#91ebdc" stroke="#2d5264" strokeWidth="1"/>)}
  </svg>;
}

function PlacementPhoto({ exercise }: { exercise: ExerciseId }) {
  const [unavailable, setUnavailable] = useState(false);
  if (unavailable) return <PlacementDiagram exercise={exercise}/>;
  const guide = exerciseGuide(exercise);
  return <img className="bf-guide-art bf-guide-photo"
    src={`/assets/camera-placement-${exercise}.jpg`}
    width={924} height={616} decoding="async"
    alt={guide.name + ': ' + guide.camera}
    data-placement-art={exercise} data-phone-orientation={exerciseCameraLayout(exercise)}
    onError={() => setUnavailable(true)}/>;
}

export default function CameraPlacementIllustration({ exercise }: { exercise: ExerciseId }) {
  // A failure belongs only to the current exercise, not the next selection.
  return <PlacementPhoto key={exercise} exercise={exercise}/>;
}
