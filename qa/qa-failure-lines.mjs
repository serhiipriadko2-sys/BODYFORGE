/**
 * BF-702: bounded, safe failure lines for CI annotations.
 *
 * A failing browser gate is otherwise invisible: `qa/release-gates.mjs` reads its
 * child's output to look for markers and never prints the log, so a red check
 * carries only "exit code 1". These helpers keep the *failure reason* (never the
 * log, never a URL or a credential) and format it as a GitHub annotation.
 */
export const MAX_LINE = 200;
const SECRET = /token=|secret|password|credential|authorization|https?:\/\//i;
const INTERESTING = /FAIL|AssertionError|Error:|TIMEOUT|refused|not found|MISMATCH|DRIFT|QA_EXIT\s+\S+\s+[1-9]/i;

/** Strip control characters, collapse whitespace and cap the length. */
export function sanitizeLine(raw, limit = MAX_LINE) {
  const text = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

/** Failure-reason lines from a captured stream, unique and bounded. */
export function failureLines(output, limit = 5) {
  const found = [];
  for (const raw of String(output ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || SECRET.test(line) || !INTERESTING.test(line)) continue;
    const clean = sanitizeLine(line);
    if (!found.includes(clean)) found.push(clean);
    if (found.length >= limit) break;
  }
  return found;
}

/**
 * One `::error::` line per reason. `title` names the failing gate so the
 * annotation list reads as a gate list, not a log excerpt.
 */
export function annotationLines(title, reasons, fallback) {
  const safeTitle = sanitizeLine(title, 60).replace(/[:%\n]/g, ' ');
  const list = reasons.length ? reasons : [fallback].filter(Boolean);
  return list.map(reason => '::error title=' + safeTitle + '::' + sanitizeLine(reason).replace(/%/g, '%25'));
}
