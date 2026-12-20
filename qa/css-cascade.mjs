/**
 * Shared, dependency-free CSS cascade reading for BF-403 design-system gates.
 *
 * This is not a browser and does not pretend to be one: it reads the shipped
 * stylesheets, merges declarations in cascade order and answers questions that
 * can be answered from source alone. Anything that needs layout, inheritance
 * from an unknown ancestor or a real used value must stay "unverifiable" in the
 * callers instead of being guessed here.
 */
import fs from 'node:fs';
import path from 'node:path';

export const STYLESHEET_DIR = 'src';

export class CssError extends Error {
  constructor(code, detail = '') {
    super(detail ? code + ': ' + detail : code);
    this.code = code;
  }
}

const norm = selector => selector.replace(/\s+/g, ' ').trim();

export function splitSelectors(prelude) {
  return prelude.split(',').map(norm).filter(Boolean);
}

/**
 * Split a stylesheet into rules. Nested at-rules (@media, @supports) keep their
 * condition text so callers can decide whether the block applies.
 */
export function parseCss(text, file = '<memory>') {
  const source = String(text ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const walk = (chunk, condition, depth) => {
    if (depth > 8) throw new CssError('CSS_DEPTH', file);
    let index = 0;
    while (index < chunk.length) {
      const open = chunk.indexOf('{', index);
      if (open === -1) break;
      const prelude = chunk.slice(index, open).trim();
      let level = 0;
      let close = -1;
      for (let i = open; i < chunk.length; i++) {
        const ch = chunk[i];
        if (ch === '{') level++;
        else if (ch === '}' && --level === 0) { close = i; break; }
      }
      if (close === -1) throw new CssError('CSS_UNBALANCED', file + ' @ ' + prelude.slice(0, 40));
      const body = chunk.slice(open + 1, close);
      if (prelude.startsWith('@')) {
        walk(body, condition ? condition + ' ' + norm(prelude) : norm(prelude), depth + 1);
      } else {
        rules.push({ file, condition, selectors: splitSelectors(prelude), body });
      }
      index = close + 1;
    }
  };
  walk(source, '', 0);
  return rules;
}

/** Declarations of a rule body, last-one-wins per property (CSS cascade). */
export function declarations(body) {
  const out = new Map();
  for (const raw of String(body ?? '').split(';')) {
    const cut = raw.indexOf(':');
    if (cut <= 0) continue;
    const property = raw.slice(0, cut).trim().toLowerCase();
    const value = raw.slice(cut + 1).trim();
    if (!property || !value) continue;
    out.set(property, value);
  }
  return out;
}

/** Every `src/*.css` file as `[relativePath, text]`, sorted for stable output. */
export function readStylesheets(root) {
  const dir = path.join(root, STYLESHEET_DIR);
  const files = fs.readdirSync(dir).filter(name => name.endsWith('.css')).sort();
  return files.map(name => [STYLESHEET_DIR + '/' + name, fs.readFileSync(path.join(dir, name), 'utf8')]);
}

/** `[file, text]` pairs parsed into one flat rule list. */
export function parseAll(sources) {
  const rules = [];
  for (const [file, text] of sources) rules.push(...parseCss(text, file));
  return rules;
}

/**
 * Collect custom properties from every rule, remembering which selectors scope
 * them. A token declared with different values in different scopes is a theme
 * variant: callers must treat any value that depends on it as unverifiable
 * instead of picking one theme and guessing about the other.
 */
export function collectTokens(rules) {
  const values = new Map();
  const scopes = new Map();
  const conflicts = new Map();
  for (const rule of rules) {
    for (const [property, value] of declarations(rule.body)) {
      if (!property.startsWith('--')) continue;
      const scope = rule.selectors.join(', ');
      if (!scopes.has(property)) scopes.set(property, new Map());
      scopes.get(property).set(scope, value);
      const previous = values.get(property);
      if (previous !== undefined && previous !== value) {
        const key = property + '=' + previous + ' vs ' + value;
        conflicts.set(key, (conflicts.get(key) ?? 0) + 1);
      }
      values.set(property, value);
    }
  }
  const themes = new Set();
  for (const [property, byScope] of scopes) {
    if (new Set(byScope.values()).size > 1) themes.add(property);
  }
  return { tokens: values, themes, conflicts: [...conflicts.keys()] };
}

/** The custom properties referenced by a value, or an empty list. */
export function referencedTokens(value) {
  const names = [];
  for (const match of String(value ?? '').matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) names.push(match[1]);
  return names;
}

/** Resolve `var(--x, fallback)` chains; unknown tokens resolve to null. */
export function resolveValue(value, tokens, depth = 0) {
  if (value === null || value === undefined) return null;
  if (depth > 8) throw new CssError('VAR_DEPTH', String(value));
  const text = String(value);
  if (!text.includes('var(')) return text.trim();
  let failed = false;
  const replaced = text.replace(/var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([^()]*))?\)/gi, (_, name, fallback) => {
    const resolved = tokens.get(name) ?? (fallback !== undefined ? fallback.trim() : null);
    if (resolved === null) { failed = true; return ''; }
    return resolved;
  });
  if (failed) return null;
  return resolveValue(replaced, tokens, depth + 1);
}

/**
 * Merge declarations per selector in cascade order (later files and rules win).
 * The condition is part of the key so a media-scoped override never hides the
 * unconditional declaration.
 */
export function mergeSelectors(rules) {
  const merged = new Map();
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const key = rule.condition ? rule.condition + ' || ' + selector : selector;
      const target = merged.get(key) ?? { file: rule.file, condition: rule.condition, selector, declared: new Map() };
      for (const [property, value] of declarations(rule.body)) target.declared.set(property, value);
      target.file = rule.file;
      merged.set(key, target);
    }
  }
  return [...merged.values()];
}

/**
 * Does a media condition apply at `viewport` CSS pixels wide?
 * Only plain min/max-width (and their combinations) are understood; any other
 * feature is treated as "unknown" so callers can fail closed.
 */
export function mediaAppliesAt(condition, viewport) {
  const text = String(condition ?? '');
  if (!text) return true;
  const media = /^@media\s*(.*)$/i.exec(text);
  if (!media) return null;
  const query = media[1].trim();
  if (/^(all|screen)$/i.test(query)) return true;
  const clauses = query.split(/\s*,\s*/);
  let unknown = false;
  for (const clause of clauses) {
    const parts = clause.replace(/^\(|\)$/g, '').split(/\s+and\s+/);
    let verdict = true;
    for (const part of parts) {
      const feature = part.trim().replace(/^\(|\)$/g, '');
      const max = /^max-width\s*:\s*([\d.]+)px$/i.exec(feature);
      const min = /^min-width\s*:\s*([\d.]+)px$/i.exec(feature);
      if (max) verdict &&= viewport <= Number(max[1]);
      else if (min) verdict &&= viewport >= Number(min[1]);
      else if (/^(prefers-reduced-motion|prefers-contrast|hover|pointer|orientation|max-height|min-height|any-hover|any-pointer|forced-colors|prefers-color-scheme|scripting)\b/i.test(feature)) verdict = null;
      else verdict = null;
      if (verdict === null) break;
    }
    // A query with an uncompilable feature is "unknown", never "false": the
    // caller decides whether to fail closed instead of assuming no match.
    if (verdict === null) unknown = true;
    if (verdict === true) return true;
  }
  return unknown ? null : false;
}

/** Effective declarations for one selector at a simulated viewport width. */
export function effectiveDeclarations(entries, viewport) {
  const out = new Map();
  const unknown = [];
  for (const entry of entries) {
    const applies = mediaAppliesAt(entry.condition, viewport);
    if (applies === null) { unknown.push(entry.condition); continue; }
    if (!applies) continue;
    for (const [property, value] of entry.declared) out.set(property, value);
  }
  return { declared: out, unknownConditions: [...new Set(unknown)] };
}
