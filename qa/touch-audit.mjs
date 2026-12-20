/**
 * BF-403: project touch-target gate for the shipped stylesheets.
 *
 * The owner's acceptance target is a 44x44 CSS-pixel control on phones, which
 * is above WCAG 2.2 SC 2.5.8 (24x24, AA). This gate reads the stylesheets,
 * simulates the cascade at a narrow viewport, and checks every element that is
 * itself an interactive control.
 *
 * Honesty rules:
 *  - only declarations that exist in source are judged; a control that sizes
 *    from content is reported as "undeclared", not failed;
 *  - only the control element is judged. A descendant such as `button svg` is
 *    painted inside the target and never makes the target smaller;
 *  - containers, decorative dots and hidden inputs that a `<label>` wraps are
 *    not targets, and are reported as "not-a-target" with the selector;
 *  - an exception must be declared in `qa/touch-exceptions.json` with a reason,
 *    and a stale exception fails the gate.
 *
 * Read-only: the tool never edits stylesheets and has no "fix" flag.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CssError, effectiveDeclarations, mergeSelectors, parseAll, readStylesheets, resolveValue, collectTokens,
} from './css-cascade.mjs';

export const SCHEMA = 1;
export const EXCEPTIONS_PATH = 'qa/touch-exceptions.json';
/** Owner acceptance target for a touch control, in CSS pixels. */
export const TARGET_PX = 44;
/** Narrow-phone viewport used for a single-run simulated cascade. */
export const VIEWPORT = 390;
/** Widths the repository gate simulates: smallest phone, typical phone, the
 * project's phone/desktop breakpoint, and a desktop rail. */
export const VIEWPORTS = Object.freeze([320, 390, 740, 1440]);

const INTERACTIVE_ELEMENT = /(?:^|[\s>+~(])(button|a|input|select|textarea|summary)\b/i;
const INTERACTIVE_ATTR = /\[(?:role\s*=\s*["']?button|type\s*=\s*["']?(?:button|submit|reset))["']?\]/i;
/** Descendants painted inside a control: `svg`, `i`, `span`, `strong`, `em`. */
const PAINTED_DESCENDANT = /[\s>+~](?:svg|i|span|strong|em|b|small|img|picture|canvas)\b[\s.:#[a-z-]*$/i;
/** Inputs a `<label>` wraps or that a form row owns, not standalone targets. */
const WRAPPED_INPUT = /input\[type\s*=\s*["']?(?:radio|checkbox|range|hidden|file|color)["']?\]/i;
/** A bare `input` selector hides its type: judge it only when CSS names it. */
const BARE_INPUT = /(?:^|[\s>+~])input(?![\w-])(?!\[)/i;
/** Decorative ornament inside a control or a static marker. */
const DECORATIVE = /(?:^|[\s>+~])(?:dot|dot-|divider|hairline|glow|badge-dot)/i;

export class TouchError extends CssError {}

const dims = value => {
  if (value === undefined) return null;
  const px = /^([\d.]+)px$/i.exec(String(value).trim());
  return px ? Number(px[1]) : null;
};

/**
 * Classify one selector: is its subject an interactive control we must judge?
 * Returns `{ kind, reason }` where kind is 'target' | 'inner' | 'not-a-target'.
 */
export function classifySelector(selector) {
  const text = selector.trim();
  if (!text) return { kind: 'not-a-target', reason: 'EMPTY' };
  const last = lastCompound(text);
  if (PAINTED_DESCENDANT.test(text) && !INTERACTIVE_ELEMENT.test(last)) return { kind: 'inner', reason: 'PAINTED_DESCENDANT' };
  if (INTERACTIVE_ELEMENT.test(last) || INTERACTIVE_ATTR.test(last) || /\bbutton\b/i.test(last)) {
    if (WRAPPED_INPUT.test(last)) return { kind: 'not-a-target', reason: 'WRAPPED_INPUT' };
    if (BARE_INPUT.test(last)) return { kind: 'not-a-target', reason: 'INPUT_TYPE_UNKNOWN' };
    if (DECORATIVE.test(last)) return { kind: 'not-a-target', reason: 'DECORATIVE' };
    return { kind: 'target', reason: 'CONTROL' };
  }
  // A class-only selector cannot be proven interactive from CSS alone.
  return { kind: 'not-a-target', reason: 'NOT_AN_ELEMENT' };
}

/** The final compound selector: the element the rule actually styles. */
function lastCompound(selector) {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) cut = i + 1;
  }
  return selector.slice(cut).trim();
}

/**
 * Audit a stylesheet set at `viewport` width. Pure: tests drive fixtures.
 */
export function auditStylesheets(sources, { exceptions = {}, viewport = VIEWPORT } = {}) {
  const rules = parseAll(sources);
  const { tokens } = collectTokens(rules);
  const entries = mergeSelectors(rules);
  const violating = [];
  const checked = [];
  const undeclared = [];
  const skipped = [];
  const usedExceptions = new Set();

  const selectors = [...new Set(entries.map(entry => entry.selector))].sort();
  for (const selector of selectors) {
    const scoped = entries.filter(other => other.selector === selector);
    const entry = scoped[scoped.length - 1];
    const verdict = classifySelector(selector);
    if (verdict.kind !== 'target') { skipped.push({ file: entry.file, selector, reason: verdict.reason }); continue; }
    const { declared, unknownConditions } = effectiveDeclarations(scoped, viewport);
    const raw = declared.get('min-height') ?? declared.get('min-block-size') ?? declared.get('height');
    if (raw === undefined) { undeclared.push({ file: entry.file, selector: entry.selector }); continue; }
    const value = dims(resolveValue(raw, tokens) ?? raw);
    if (value === null) { undeclared.push({ file: entry.file, selector: entry.selector, raw }); continue; }
    const record = { file: entry.file, selector: entry.selector, px: value, required: TARGET_PX };
    if (unknownConditions.length) { undeclared.push({ ...record, raw, reason: 'CONDITIONAL_ONLY' }); continue; }
    if (value + 1e-9 >= TARGET_PX) { checked.push(record); continue; }
    const id = entry.file + '::' + entry.selector;
    if (Object.hasOwn(exceptions, id)) { usedExceptions.add(id); continue; }
    violating.push(record);
  }

  for (const id of Object.keys(exceptions)) {
    if (usedExceptions.has(id)) continue;
    violating.push({ file: id.split('::')[0], selector: id.split('::').slice(1).join('::'), px: null, required: TARGET_PX, staleException: true });
  }

  return {
    schema: SCHEMA,
    status: violating.length === 0 ? 'BF403_TOUCH_TARGET_LOCAL_PASS' : 'BF403_TOUCH_TARGET_LOCAL_FAIL',
    standard: 'project 44px target (>= WCAG 2.2 SC 2.5.8 AA 24px)',
    viewport,
    checked: checked.length,
    undeclared: undeclared.length,
    skipped: skipped.length,
    violations: violating,
    details: { checked, undeclared, skipped },
  };
}

function readExceptions(root) {
  const file = path.join(root, EXCEPTIONS_PATH);
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entries = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.entries : null;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new TouchError('EXCEPTIONS_FORMAT', EXCEPTIONS_PATH);
  const out = {};
  for (const [id, value] of Object.entries(entries)) {
    if (!value || typeof value !== 'object' || typeof value.reason !== 'string' || !value.reason.trim()) {
      throw new TouchError('EXCEPTION_WITHOUT_REASON', id);
    }
    out[id] = value;
  }
  return out;
}

/**
 * Repository gate: audit the stylesheets at every width in `viewports` and
 * union the violations, so a control that is only comfortable on a phone cannot
 * hide a desktop regression and vice versa.
 */
export function auditRepository(root, { viewports = VIEWPORTS, exceptions = readExceptions(root) } = {}) {
  const sources = readStylesheets(root);
  const perViewport = viewports.map(viewport => ({ viewport, report: auditStylesheets(sources, { exceptions, viewport }) }));
  const violations = new Map();
  for (const { viewport, report } of perViewport) {
    for (const row of report.violations) {
      const key = row.file + '::' + row.selector;
      const existing = violations.get(key);
      if (existing) existing.viewports.push(viewport);
      else violations.set(key, { ...row, viewports: [viewport] });
    }
  }
  const merged = [...violations.values()];
  return {
    schema: SCHEMA,
    status: merged.length === 0 ? 'BF403_TOUCH_TARGET_LOCAL_PASS' : 'BF403_TOUCH_TARGET_LOCAL_FAIL',
    standard: perViewport[0].report.standard,
    viewports: [...viewports],
    viewport: viewports.includes(VIEWPORT) ? VIEWPORT : viewports[0],
    checked: perViewport.reduce((sum, entry) => sum + entry.report.checked, 0),
    undeclared: perViewport[perViewport.length - 1].report.undeclared,
    skipped: perViewport[perViewport.length - 1].report.skipped,
    violations: merged,
    details: perViewport.map(entry => ({ viewport: entry.viewport, checked: entry.report.checked })),
  };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const report = auditRepository(process.cwd());
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify({ ...report, details: undefined }, null, 2));
    } else {
      console.log('BODYFORGE_TOUCH ' + report.status);
      console.log('viewports=' + report.viewports.join(',') + ' checked=' + report.checked +
        ' undeclared=' + report.undeclared + ' skipped=' + report.skipped);
      for (const row of report.violations.slice(0, 40)) {
        console.log((row.staleException ? 'STALE ' : 'FAIL ') + row.file + ' ' + row.selector +
          (row.staleException ? '' : ' ' + row.px + 'px < ' + row.required + 'px at ' + (row.viewports ?? []).join('/')));
      }
      if (report.violations.length > 40) console.log('... ' + (report.violations.length - 40) + ' more');
    }
    if (report.violations.length) process.exitCode = 1;
  } catch (error) {
    console.error('BODYFORGE_TOUCH_FAIL ' + (error instanceof CssError ? error.code : 'IO_OR_PARSE_ERROR'));
    process.exitCode = 1;
  }
}
