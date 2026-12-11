// BF-702: a clean status is not sufficient if Git is told to skip files.
// Read-only preflight for pinned local/CI checkouts. No index repair or reset.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';

const redirect = /^(?:GIT_DIR|GIT_WORK_TREE|GIT_COMMON_DIR|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE|GIT_REPLACE_REF_BASE|GIT_CONFIG|GIT_CONFIG_COUNT|GIT_CONFIG_PARAMETERS|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+)$/i;
export class PinnedCheckoutError extends Error {
  constructor(code) {
    super(code); this.name = 'PinnedCheckoutError'; this.code = code;
  }
}
const fail = code => { throw new PinnedCheckoutError(code); };
const samePath = (a,b) => process.platform === 'win32'
  ? a.toLowerCase() === b.toLowerCase() : a === b;

export function assertPinnedCheckout(root, expected, inputPaths, env = process.env) {
  if (typeof expected !== 'string' || !/^[a-f0-9]{40}$/.test(expected)) fail('PINNED_COMMIT_INVALID');
  if (!Array.isArray(inputPaths) || inputPaths.length === 0 || !inputPaths.every(name =>
    typeof name === 'string' && /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(name) &&
    name.split('/').every(part => part !== '.' && part !== '..' && !part.endsWith('.')))) fail('PINNED_INPUT_SCOPE_INVALID');
  if (Object.keys(env).some(key => redirect.test(key))) fail('PINNED_GIT_ENV_OVERRIDE');
  const git = (...args) => {
    try {
      return execFileSync('git', [
        '--no-optional-locks', '--no-replace-objects', '--literal-pathspecs',
        '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false',
        '-c', 'core.ignoreStat=false', '-c', 'core.trustctime=true',
        '-c', 'core.checkStat=default', ...args,
      ], { cwd: root, env, encoding: 'utf8', stdio: ['ignore','pipe','pipe'],
        maxBuffer: 32 * 1024 * 1024, timeout: 30000 });
    } catch { fail('PINNED_GIT_READ_FAILED'); }
  };
  let top, actual;
  try {
    top = realpathSync.native(git('rev-parse','--show-toplevel').trim());
    actual = realpathSync.native(path.resolve(root));
  } catch { fail('PINNED_CHECKOUT_ROOT_INVALID'); }
  if (!samePath(top, actual)) fail('PINNED_CHECKOUT_ROOT_INVALID');
  if (git('rev-parse','HEAD').trim() !== expected) fail('PINNED_COMMIT_MISMATCH');

  // -v uses a lowercase tag for assume-unchanged; S means skip-worktree.
  // Reject all non-H entries, including unmerged paths, without logging names.
  const entries = git('ls-files','-v','-z').split('\0');
  if (entries.pop() !== '' || entries.length === 0 || entries.some(entry => !entry.startsWith('H '))) {
    fail('PINNED_INDEX_FLAGS_UNSUPPORTED');
  }
  if (git('status','--porcelain=v1','-z','--untracked-files=all','--ignore-submodules=none') !== '') {
    fail('PINNED_CHECKOUT_DIRTY');
  }
  // An ignored file may still be read by TypeScript, Vite, or a QA glob.
  // Scope this to the existing release inputs, not dist/node_modules/QA scratch.
  if (git('ls-files','--others','--ignored','--exclude-standard','-z','--',...inputPaths) !== '') {
    fail('PINNED_IGNORED_INPUT');
  }
}
