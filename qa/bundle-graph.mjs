// BF-306: measure emitted JS dependency closures, not a single named chunk.
// This is a build-artifact gate for BODYFORGE's flat, same-origin Vite output;
// it is not a general HTML parser, a network trace, or an egress audit.
import ts from 'typescript';
import { gzipSync } from 'node:zlib';

const filename = /^[A-Za-z0-9_-]+\.js$/;
const htmlTag = /<(script|link)\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi;
const htmlAttr = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/gy;

function attributes(text) {
  const values = new Map();
  let at = 0;
  while (at < text.length) {
    if (/^\s*\/?\s*$/.test(text.slice(at))) break;
    htmlAttr.lastIndex = at;
    const match = htmlAttr.exec(text);
    if (!match) throw Error('Unsupported generated HTML attributes');
    const key = match[1].toLowerCase();
    if (values.has(key)) throw Error('Duplicate generated HTML attribute: ' + key);
    values.set(key, match[2] ?? match[3] ?? match[4] ?? '');
    at = htmlAttr.lastIndex;
  }
  return values;
}

function localChunk(specifier, html = false) {
  const prefix = specifier.startsWith('/assets/') ? '/assets/' :
    !html && specifier.startsWith('./') ? './' : '';
  const name = specifier.slice(prefix.length);
  if (!prefix || !filename.test(name)) throw Error('Unexpected JS chunk reference: ' + specifier);
  return name;
}

function htmlRoots(html, entryName) {
  const roots = new Set([entryName]);
  let scripts = 0;
  for (const match of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(htmlTag)) {
    const attrs = attributes(match[2]);
    if (match[1].toLowerCase() === 'script') {
      scripts++;
      if (attrs.get('type')?.toLowerCase() !== 'module' ||
          localChunk(attrs.get('src') ?? '', true) !== entryName) {
        throw Error('Unexpected initial script');
      }
    } else {
      const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/);
      if (rel.includes('modulepreload') ||
          (rel.includes('preload') && attrs.get('as')?.toLowerCase() === 'script')) {
        roots.add(localChunk(attrs.get('href') ?? '', true));
      }
    }
  }
  if (scripts !== 1) throw Error('Expected exactly one initial module script');
  return roots;
}

function inspectChunk(name, bytes) {
  const source = ts.createSourceFile(name, bytes.toString('utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw Error('Cannot parse emitted JavaScript: ' + name);
  const staticImports = new Set(), dynamicImports = new Set();
  for (const statement of source.statements) {
    if ((ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier) {
      if (!ts.isStringLiteral(statement.moduleSpecifier)) throw Error('Nonliteral static import: ' + name);
      staticImports.add(localChunk(statement.moduleSpecifier.text));
    }
  }
  const pending = [source];
  while (pending.length) {
    const node = pending.pop();
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0];
      // Only literal local chunks prove an on-demand edge. Arbitrary computed
      // imports do not count as evidence that a specific lazy feature is wired.
      if (specifier && ts.isStringLiteralLike(specifier) &&
          (specifier.text.startsWith('./') || specifier.text.startsWith('/assets/'))) {
        dynamicImports.add(localChunk(specifier.text));
      }
    }
    ts.forEachChild(node, child => { pending.push(child); });
  }
  return { staticImports, dynamicImports };
}

export function inspectBundleGraph({ html, chunks, entryName, avatarName, lazyNames }) {
  const parsed = new Map();
  const get = name => {
    const bytes = chunks.get(name);
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw Error('Missing emitted JS chunk: ' + name);
    if (!parsed.has(name)) parsed.set(name, inspectChunk(name, bytes));
    return parsed.get(name);
  };
  const closure = roots => {
    const seen = new Set(), pending = [...roots];
    while (pending.length) {
      const name = pending.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      pending.push(...get(name).staticImports);
    }
    return seen;
  };
  const initial = closure(htmlRoots(html, entryName));
  const dynamic = new Set([...initial].flatMap(name => [...get(name).dynamicImports]));
  for (const name of new Set([avatarName, ...lazyNames])) {
    if (initial.has(name)) throw Error('Lazy feature in initial static/preload closure: ' + name);
    if (!dynamic.has(name)) throw Error('Missing literal on-demand import: ' + name);
    get(name);
  }
  const avatar = closure([avatarName]);
  const additional = new Set([...avatar].filter(name => !initial.has(name)));
  const measure = names => {
    const files = [...names].sort();
    return {
      files,
      bytes: files.reduce((total, name) => total + chunks.get(name).length, 0),
      gzipBytes: files.reduce((total, name) => total + gzipSync(chunks.get(name)).length, 0),
    };
  };
  return { initial: measure(initial), avatarAdditional: measure(additional) };
}

// Provisional ceilings based on the 2026-12-09 emitted dependency graph
// (508922/161367 initial, 804078/229778 additional avatar bytes/raw gzip).
// Not mobile FPS or a claim that every resource has been loaded.
export const BUNDLE_GRAPH_BUDGET = Object.freeze({
  initialBytes: 530000,
  initialGzipBytes: 170000,
  avatarAdditionalBytes: 840000,
  avatarAdditionalGzipBytes: 245000,
});

export function verifyBundleGraphBudget(graph, budget = BUNDLE_GRAPH_BUDGET) {
  const values = {
    initialBytes: graph.initial.bytes,
    initialGzipBytes: graph.initial.gzipBytes,
    avatarAdditionalBytes: graph.avatarAdditional.bytes,
    avatarAdditionalGzipBytes: graph.avatarAdditional.gzipBytes,
  };
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isSafeInteger(value) || value <= 0 ||
        !Number.isSafeInteger(budget[name]) || budget[name] <= 0 ||
        value > budget[name]) {
      throw Error('JavaScript dependency budget exceeded: ' + name + ' ' + value + '/' + budget[name]);
    }
  }
  return values;
}
