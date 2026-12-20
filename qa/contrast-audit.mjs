/**
 * BF-403: static WCAG 2.2 contrast gate for the shipped stylesheets.
 *
 * The design system is CSS-first: colours are mostly literal hex values with a
 * small custom-property layer. This gate parses every `src/*.css` file, merges
 * the declarations of each selector in cascade order, resolves `var(--token)`
 * values, composites translucent text over its surface and checks WCAG 2.2
 * SC 1.4.3 (AA) contrast for every pair that can be computed without a layout
 * engine.
 *
 * Honesty rules, in order of importance:
 *  - only pairs whose foreground AND surface are both resolvable are "checked";
 *  - gradients, images, `currentColor`, themed tokens and translucent surfaces
 *    are reported as "unverifiable" instead of being silently skipped;
 *  - inactive controls (`:disabled`, `[disabled]`, `[aria-disabled=true]`) are
 *    exempt by WCAG 2.2 SC 1.4.3 itself, and are still counted;
 *  - nothing else is exempted without an entry in `qa/contrast-exceptions.json`
 *    carrying a reason, and a stale entry fails the gate.
 *
 * Read-only: the tool never writes stylesheets and has no "fix" flag.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CssError, collectTokens, mergeSelectors, parseAll, readStylesheets, referencedTokens, resolveValue,
} from './css-cascade.mjs';

export const SCHEMA = 1;
export const EXCEPTIONS_PATH = 'qa/contrast-exceptions.json';

/** WCAG 2.2 SC 1.4.3: 3:1 for large text, 4.5:1 otherwise. */
export const NORMAL_TEXT = 4.5;
export const LARGE_TEXT = 3;
/** "Large" is >=24px, or >=18.66px when bold. */
const LARGE_PX = 24;
const LARGE_BOLD_PX = 18.66;

const COLOR_TOKEN = /(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]*\))/;
const UNVERIFIABLE_SURFACE = /gradient|url\(|currentColor|inherit/i;
const INACTIVE = /:disabled|\[disabled(?:\s*[~|^$*]?=[^\]]*)?\]|\[aria-disabled\s*=\s*["']?true["']?\]/i;

export class ContrastError extends CssError {}

/** Parse one CSS colour token. Returns null when the value holds no colour. */
export function parseColor(value) {
  const match = COLOR_TOKEN.exec(String(value ?? ''));
  if (!match) return null;
  const text = match[0];
  if (text.startsWith('#')) {
    let hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map(ch => ch + ch).join('');
    if (hex.length === 6) hex += 'ff';
    if (hex.length !== 8) return null;
    const byte = offset => parseInt(hex.slice(offset, offset + 2), 16);
    const parsed = { r: byte(0), g: byte(2), b: byte(4), a: byte(6) / 255 };
    return [parsed.r, parsed.g, parsed.b, parsed.a].every(Number.isFinite) ? parsed : null;
  }
  if (/^hsla?\(/i.test(text)) throw new ContrastError('HSL_UNSUPPORTED', text);
  const parts = text.replace(/^rgba?\(/i, '').replace(/\)$/, '').split(/[,\s/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some(part => !Number.isFinite(part))) return null;
  const alpha = parts.length > 3 ? parts[3] : 1;
  if (!Number.isFinite(alpha)) return null;
  const clamp = n => Math.min(255, Math.max(0, n));
  return { r: clamp(parts[0]), g: clamp(parts[1]), b: clamp(parts[2]), a: Math.min(1, Math.max(0, alpha)) };
}

/** Source-over compositing of a translucent foreground onto an opaque surface. */
export function composite(foreground, background) {
  const alpha = foreground.a;
  const mix = channel => foreground[channel] * alpha + background[channel] * (1 - alpha);
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
}

export function relativeLuminance({ r, g, b }) {
  const linear = channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(a, b) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** WCAG threshold for one rule's declared text size and weight. */
export function requiredRatio(declared) {
  const raw = declared.get('font-size');
  const px = raw && /^([\d.]+)px$/i.test(raw.trim()) ? Number(/^([\d.]+)px$/i.exec(raw.trim())[1]) : null;
  if (px === null) return { required: NORMAL_TEXT, large: false, known: false };
  const weight = declared.get('font-weight') ?? '';
  const bold = /bold|[6-9]00/i.test(weight);
  const large = px >= LARGE_PX || (px >= LARGE_BOLD_PX && bold);
  return { required: large ? LARGE_TEXT : NORMAL_TEXT, large, known: true };
}

/**
 * Classify the declared surface of a rule. `var()` is resolved first, so a token
 * that expands to a flat colour is judged and a token that expands to a gradient
 * stays unverifiable.
 */
function surfaceOf(declared, tokens) {
  const shorthand = declared.get('background');
  const raw = shorthand !== undefined ? shorthand : declared.get('background-color');
  if (raw === undefined) return { kind: 'absent' };
  if (UNVERIFIABLE_SURFACE.test(raw)) return { kind: 'unverifiable', value: raw };
  const resolved = resolveValue(raw, tokens);
  if (resolved === null) return { kind: 'unverifiable', value: raw };
  if (UNVERIFIABLE_SURFACE.test(resolved) || parseColor(resolved) === null) {
    return { kind: 'unverifiable', value: resolved };
  }
  return { kind: 'color', value: resolved };
}

/**
 * Audit one stylesheet set. Pure: no filesystem access, so tests can drive it
 * with fixtures and the CLI only adds the read/exit layer.
 */
export function auditStylesheets(sources, { exceptions = {} } = {}) {
  const rules = parseAll(sources);
  const { tokens, themes, conflicts } = collectTokens(rules);
  const checked = [];
  const unverifiable = [];
  const exempt = [];
  const violating = [];
  const usedExceptions = new Set();

  for (const entry of mergeSelectors(rules)) {
    if (!entry.declared.has('color')) continue;
    // `color` on a pseudo-element that only paints a border or shadow is not
    // text; those rules never set a foreground this gate can evaluate.
    if (/^(::?before|::?after)$/i.test(entry.selector)) continue;
    const colorValue = entry.declared.get('color');
    const surface = surfaceOf(entry.declared, tokens);
    const surfaceValue = surface.kind === 'color' ? surface.value : null;
    const themed = [...referencedTokens(colorValue), ...referencedTokens(surfaceValue ?? '')].filter(name => themes.has(name));
    if (themed.length) {
      unverifiable.push({ file: entry.file, selector: entry.selector, reason: 'THEMED_TOKEN', tokens: themed.sort() });
      continue;
    }
    const foregroundRaw = resolveValue(colorValue, tokens);
    const foreground = foregroundRaw === null ? null : parseColor(foregroundRaw);
    if (foreground === null) {
      unverifiable.push({ file: entry.file, selector: entry.selector, reason: 'FOREGROUND_UNRESOLVED' });
      continue;
    }
    if (surface.kind === 'absent') {
      // No surface on the same selector: the effective background comes from an
      // ancestor this static pass cannot know. Reported, never assumed.
      unverifiable.push({ file: entry.file, selector: entry.selector, reason: 'SURFACE_NOT_DECLARED' });
      continue;
    }
    if (surface.kind === 'unverifiable') {
      unverifiable.push({ file: entry.file, selector: entry.selector, reason: 'SURFACE_NOT_A_FLAT_COLOR', value: surface.value });
      continue;
    }
    const surfaceColor = parseColor(surfaceValue);
    if (surfaceColor === null || surfaceColor.a < 1) {
      unverifiable.push({ file: entry.file, selector: entry.selector, reason: 'SURFACE_TRANSLUCENT_OR_UNRESOLVED', value: String(surfaceValue) });
      continue;
    }
    const composed = foreground.a < 1 ? composite(foreground, surfaceColor) : foreground;
    const { required, large, known } = requiredRatio(entry.declared);
    const ratio = contrastRatio(composed, surfaceColor);
    const record = {
      file: entry.file, selector: entry.selector, ratio: Math.round(ratio * 100) / 100,
      required, large, fontKnown: known, condition: entry.condition || null,
    };
    if (INACTIVE.test(entry.selector)) { exempt.push({ ...record, exemption: 'inactive-control' }); continue; }
    checked.push(record);
    if (ratio + 1e-9 < required) {
      const id = entry.file + '::' + entry.selector;
      if (Object.hasOwn(exceptions, id)) { usedExceptions.add(id); exempt.push({ ...record, exemption: 'declared-exception' }); }
      else violating.push(record);
    }
  }

  for (const id of Object.keys(exceptions)) if (!usedExceptions.has(id)) violating.push({
    file: id.split('::')[0], selector: id.split('::').slice(1).join('::'), ratio: null, required: null,
    large: false, fontKnown: false, condition: null, staleException: true,
  });

  return {
    schema: SCHEMA,
    status: violating.length === 0 ? 'BF403_CONTRAST_AA_LOCAL_PASS' : 'BF403_CONTRAST_AA_LOCAL_FAIL',
    standard: 'WCAG 2.2 SC 1.4.3 (AA)',
    checked: checked.length,
    unverifiable: unverifiable.length,
    exempt: exempt.length,
    violations: violating,
    tokenConflicts: conflicts.map(key => ({ token: key.split('=')[0], detail: key })),
    details: { checked, exempt, unverifiable },
  };
}

function readExceptions(root) {
  const file = path.join(root, EXCEPTIONS_PATH);
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entries = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.entries : null;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new ContrastError('EXCEPTIONS_FORMAT', EXCEPTIONS_PATH);
  const out = {};
  for (const [id, value] of Object.entries(entries)) {
    if (!value || typeof value !== 'object' || typeof value.reason !== 'string' || !value.reason.trim()) {
      throw new ContrastError('EXCEPTION_WITHOUT_REASON', id);
    }
    out[id] = value;
  }
  return out;
}

export function auditRepository(root) {
  return auditStylesheets(readStylesheets(root), { exceptions: readExceptions(root) });
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const report = auditRepository(process.cwd());
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({ ...report, details: undefined }, null, 2));
    } else {
      console.log('BODYFORGE_CONTRAST ' + report.status);
      console.log('checked=' + report.checked + ' exempt=' + report.exempt + ' unverifiable=' + report.unverifiable);
      for (const row of report.violations.slice(0, 40)) {
        console.log((row.staleException ? 'STALE ' : 'FAIL ') + row.file + ' ' + row.selector +
          (row.staleException ? '' : ' ' + row.ratio + ':1 < ' + row.required + ':1'));
      }
      if (report.violations.length > 40) console.log('... ' + (report.violations.length - 40) + ' more');
    }
    if (report.violations.length) process.exitCode = 1;
  } catch (error) {
    console.error('BODYFORGE_CONTRAST_FAIL ' + (error instanceof CssError ? error.code : 'IO_OR_PARSE_ERROR'));
    process.exitCode = 1;
  }
}
