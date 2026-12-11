// BF-306: measure emitted JS dependency closures, not a single named chunk.
// This is a build-artifact gate for BODYFORGE's flat, same-origin Vite output;
// it is not a general HTML parser, a network trace, or an egress audit.
import ts from 'typescript';
import { gzipSync } from 'node:zlib';

const filename = /^[A-Za-z0-9_-]+\.js$/;
const htmlTag = /<(\/?)([a-z][a-z0-9-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/iy;
const htmlDoctype = /<!doctype\s+html\s*>/iy;
const generatedTags = new Set(['html', 'head', 'body', 'meta', 'title', 'link', 'div', 'script']);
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

// Walk the original generated shell, not a string with comments removed.
// Removing bytes can join tag fragments and conceal active markup after an
// abnormal comment terminator. Accept only the shell subset we measure;
// unsupported or ambiguous markup must fail the artifact gate.
function* rootTags(html) {
  let at = 0;
  while ((at = html.indexOf('<', at)) !== -1) {
    if (html.startsWith('<!--', at)) {
      const end = html.indexOf('-->', at + 4);
      if (end < 0) throw Error('Unclosed generated HTML comment');
      const body = html.slice(at + 4, end);
      if (body.startsWith('>') || body.startsWith('->') || body.includes('<!--') ||
          body.includes('--!>') || body.endsWith('<!-')) {
        throw Error('Ambiguous generated HTML comment');
      }
      at = end + 3;
      continue;
    }
    htmlDoctype.lastIndex = at;
    if (htmlDoctype.exec(html)) { at = htmlDoctype.lastIndex; continue; }
    htmlTag.lastIndex = at;
    const match = htmlTag.exec(html);
    if (!match) throw Error('Unsupported generated HTML tag');
    at = htmlTag.lastIndex;
    const name = match[2].toLowerCase();
    if (!generatedTags.has(name)) throw Error('Unsupported generated HTML element: ' + name);
    if (match[1]) {
      if (match[3].trim() || ['meta', 'link', 'title', 'script'].includes(name)) {
        throw Error('Unexpected generated HTML closing tag: ' + name);
      }
      continue;
    }
    const attrs = attributes(match[3]);
    if (name === 'title' || name === 'script') {
      // Title text and external module scripts are the only raw-text-like
      // contexts in this shell. Neither may hide markup from this gate.
      const closeAt = html.indexOf('<', at);
      if (closeAt < 0 || (name === 'script' && html.slice(at, closeAt).trim())) {
        throw Error('Unexpected generated HTML content: ' + name);
      }
      htmlTag.lastIndex = closeAt;
      const close = htmlTag.exec(html);
      if (!close || close[1] !== '/' || close[2].toLowerCase() !== name || close[3].trim()) {
        throw Error('Unexpected generated HTML closing tag: ' + name);
      }
      at = htmlTag.lastIndex;
    }
    if (name === 'script' || name === 'link') yield { name, attrs };
  }
}

function htmlRoots(html, entryName) {
  const roots = new Set([entryName]);
  let scripts = 0;
  for (const { name, attrs } of rootTags(html)) {
    // The browser decodes HTML character references in attribute values.
    // Our generated shell uses literal resource attributes; refuse ambiguity
    // rather than undercount a resource that the browser will preload.
    const resourceKeys = name === 'link' ? ['rel', 'as', 'href'] : ['type', 'src'];
    if (resourceKeys.some(key => attrs.get(key)?.includes('&'))) {
      throw Error('Unsupported generated resource attribute');
    }
    if (name === 'script') {
      scripts++;
      if (attrs.get('type')?.toLowerCase() !== 'module' ||
          localChunk(attrs.get('src') ?? '', true) !== entryName) {
        throw Error('Unexpected initial script');
      }
    } else {
      const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/);
      // This generated-shell graph models script preloads, not arbitrary
      // fetch destinations. A fetch/image/etc. preload can request JS bytes
      // before a lazy import, so an unmodeled destination cannot pass silently.
      if (rel.includes('preload') && attrs.get('as')?.toLowerCase() !== 'script') {
        throw Error('Unsupported generated preload destination');
      }
      if (rel.includes('modulepreload') || rel.includes('preload')) {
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
