// BF-001 / BF-702: read-only workspace preflight.
//
// Answers the question the owner asks before any agent work: which revision is
// this checkout, is it in step with origin, what is dirty, and did any private
// local-only tree leak into tracked files. It never stages, resets, cleans,
// checks out, fetches or writes: every command here is read-only.
//
// Usage: node qa/workspace-preflight.mjs [--json]
// Exit codes: 0 clean, 2 blocked (private/oversized tracked paths), 3 dirty,
// 1 tooling failure.
import { execFileSync } from 'node:child_process';

// Tracked audit evidence under docs/audits is deliberate in this repository;
// what must never be tracked is the agent/canon workspace and local QA trees.
const FORBIDDEN_TRACKED = [
  /^\.iskra\//, /^\.agents\//, /^\.codex\//, /^\.bodyforge-qa\//,
  /^AGENTS\.md$/, /^CODEX_ISKRA\.md$/, /^\.env(?:\.|$)/, /^\.vscode\//,
];
const MAX_REPORTED_BLOCKED = 20;
const LARGE_TRACKED_BYTES = 20 * 1024 * 1024;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

/** Porcelain v2 is a fixed record format; anything else fails closed. */
export function parseStatusV2(raw) {
  if (typeof raw !== 'string') throw fail('STATUS_FORMAT');
  const lines = raw.split(/\r?\n/).filter(line => line.length > 0);
  const summary = {
    branch: null, oid: null, upstream: null, ahead: 0, behind: 0,
    staged: 0, unstaged: 0, untracked: 0, conflicted: 0, detached: false,
  };
  for (const line of lines) {
    if (line.startsWith('# branch.oid ')) {
      const value = line.slice('# branch.oid '.length).trim();
      // An unborn branch reports "(initial)" instead of a commit id.
      summary.oid = /^[0-9a-f]{40,64}$/.test(value) ? value : null;
      continue;
    }
    if (line.startsWith('# branch.head ')) {
      const value = line.slice('# branch.head '.length).trim();
      summary.detached = value === '(detached)';
      summary.branch = summary.detached ? null : value;
      continue;
    }
    if (line.startsWith('# branch.upstream ')) {
      summary.upstream = line.slice('# branch.upstream '.length).trim() || null;
      continue;
    }
    if (line.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line);
      if (!match) throw fail('STATUS_FORMAT');
      summary.ahead = Number(match[1]);
      summary.behind = Number(match[2]);
      continue;
    }
    if (line.startsWith('# ')) continue;
    if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const [x, y] = line.split(' ')[1] ?? '';
      // '.' is an unmodified side; the rest are ordinary or unmerged codes.
      const codes = ' MADRCU?!.';
      if (!x || !y || !codes.includes(x) || !codes.includes(y)) throw fail('STATUS_FORMAT');
      if (x !== '.' && x !== '?') summary.staged++;
      if (y !== '.') summary.unstaged++;
      continue;
    }
    if (line.startsWith('u ')) { summary.conflicted++; continue; }
    if (line.startsWith('? ')) { summary.untracked++; continue; }
    if (line.startsWith('! ')) continue; // ignored paths are not workspace state
    throw fail('STATUS_FORMAT');
  }
  return summary;
}

export function preflightFindings(input) {
  const { status, trackedFiles, trackedSizes, lockfileDirty, head, originMain } = input;
  if (typeof head !== 'string' || !/^[0-9a-f]{40,64}$/.test(head)) throw fail('HEAD_INVALID');
  if (!Array.isArray(trackedFiles) || trackedFiles.some(name => typeof name !== 'string')) {
    throw fail('TRACKED_LIST_INVALID');
  }
  const findings = [];
  const blocked = [];

  for (const name of trackedFiles) {
    if (FORBIDDEN_TRACKED.some(pattern => pattern.test(name))) {
      blocked.push({ code: 'PRIVATE_PATH_TRACKED', path: name });
    }
  }
  if (trackedSizes && typeof trackedSizes === 'object') {
    for (const [name, bytes] of Object.entries(trackedSizes)) {
      if (Number.isSafeInteger(bytes) && bytes > LARGE_TRACKED_BYTES) {
        findings.push({ code: 'LARGE_TRACKED_FILE', path: name, bytes });
      }
    }
  }
  if (lockfileDirty) findings.push({ code: 'LOCKFILE_DIRTY' });
  if (status.detached) findings.push({ code: 'DETACHED_HEAD' });
  if (status.upstream === null) findings.push({ code: 'NO_UPSTREAM' });
  if (status.behind > 0) findings.push({ code: 'BEHIND_UPSTREAM', commits: status.behind });
  if (status.ahead > 0) findings.push({ code: 'AHEAD_OF_UPSTREAM', commits: status.ahead });
  if (status.conflicted > 0) blocked.push({ code: 'UNRESOLVED_CONFLICT', files: status.conflicted });
  const dirty = status.staged + status.unstaged + status.untracked;
  if (dirty > 0) findings.push({ code: 'WORKTREE_DIRTY', staged: status.staged,
    unstaged: status.unstaged, untracked: status.untracked });
  // Only the default branch must equal origin/main; working on a topic branch
  // is normal and is reported as data, not as a finding.
  // A shallow CI checkout or a detached worktree may have no origin/main ref;
  // that is missing information, not a repository defect.
  if (originMain === null || originMain === undefined) findings.push({ code: 'NO_ORIGIN_MAIN_REF' });
  else if (status.branch === 'main' && originMain !== head) {
    findings.push({ code: 'NOT_AT_ORIGIN_MAIN', head, originMain });
  }
  return {
    verdict: blocked.length ? 'blocked' : dirty > 0 ? 'dirty' : 'clean',
    head, branch: status.branch, upstream: status.upstream,
    ahead: status.ahead, behind: status.behind,
    blockedCount: blocked.length,
    blocked: blocked.slice(0, MAX_REPORTED_BLOCKED),
    blockedTruncated: blocked.length > MAX_REPORTED_BLOCKED,
    findings,
  };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
}

/** A missing ref is information, not a tool failure. */
function optionalGit(args) {
  try {
    const value = git(args).trim();
    if (!/^[0-9a-f]{40,64}$/.test(value)) throw fail('REF_FORMAT');
    return value;
  } catch (error) {
    // rev-parse --verify --quiet uses status 1 for an absent ref. Other
    // failures (including missing git or an invalid repository) are errors.
    if (error.status === 1 && !error.signal) return null;
    throw error;
  }
}

export function readWorkspace() {
  const status = parseStatusV2(git(['status', '--porcelain=v2', '--branch', '--untracked-files=normal']));
  const head = git(['rev-parse', 'HEAD']).trim();
  if (status.oid && status.oid !== head) throw fail('HEAD_MISMATCH');
  const trackedFiles = git(['ls-files', '-z']).split('\0').filter(Boolean);
  const originMain = optionalGit(['rev-parse', '--verify', '--quiet', 'origin/main']);
  const lockfileDirty = git(['status', '--porcelain=v1', '--', 'package-lock.json']).trim().length > 0;
  // Query blob sizes by object ID, not the index mode or working-tree size.
  // NUL-delimited index records preserve paths containing whitespace/newlines.
  const index = git(['ls-files', '-s', '-z']).split('\0').filter(Boolean).map(record => {
    const match = /^(\d{6}) ([0-9a-f]{40,64}) [0-3]\t([\s\S]+)$/.exec(record);
    if (!match) throw fail('INDEX_FORMAT');
    return { mode: match[1], oid: match[2], path: match[3] };
  }).filter(entry => entry.mode !== '160000'); // submodules are commits, not blobs
  const trackedSizes = Object.create(null);
  if (index.length) {
    const output = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], {
      input: index.map(entry => entry.oid).join('\n') + '\n', encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    }).trimEnd().split('\n');
    if (output.length !== index.length) throw fail('INDEX_OBJECT_FORMAT');
    for (let i = 0; i < index.length; i++) {
      const match = /^([0-9a-f]{40,64}) blob (\d+)$/.exec(output[i]);
      if (!match || match[1] !== index[i].oid || !Number.isSafeInteger(Number(match[2]))) throw fail('INDEX_OBJECT_FORMAT');
      const bytes = Number(match[2]);
      if (bytes > LARGE_TRACKED_BYTES) trackedSizes[index[i].path] = bytes;
    }
  }
  return preflightFindings({ status, head, trackedFiles, trackedSizes, lockfileDirty, originMain });
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('workspace-preflight.mjs');
if (invokedDirectly) {
  try {
    const report = readWorkspace();
    console.log(JSON.stringify({ schema: 1, ...report }, null, 2));
    process.exitCode = report.verdict === 'blocked' ? 2 : report.verdict === 'dirty' ? 3 : 0;
  } catch (error) {
    console.error('WORKSPACE_PREFLIGHT_FAIL ' + (error?.code ?? 'UNEXPECTED'));
    process.exitCode = 1;
  }
}
