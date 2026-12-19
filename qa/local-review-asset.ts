import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import { resolve } from 'node:path';

export const REFERENCE_V31 = {
  path: '.bodyforge-qa/v31-game/reference-body-relief31.glb',
  bytes: 45065460, sha: 'f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8',
};
const MAX_REVIEW_BYTES = 16 * 1024 * 1024;
const unavailable = () => new Error('Review unavailable');
const identity = (stat: BigIntStats) =>
  [stat.dev, stat.ino, stat.mode, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');

/** Read one pinned development asset, not a user-selected file. Reject path
 * aliases, links, unexpected sizes and unstable identities before serving bytes. */
export function readPinnedReviewAsset(
  root: string, asset: string, expectedBytes: number, expectedSha256: string,
): Buffer {
  const limit = asset === REFERENCE_V31.path && expectedSha256 === REFERENCE_V31.sha &&
    expectedBytes === REFERENCE_V31.bytes ? REFERENCE_V31.bytes : MAX_REVIEW_BYTES;
  const segments = asset.split('/');
  if (segments.length < 2 || segments[0] !== '.bodyforge-qa' ||
      !segments.slice(1).every(part => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part) && !part.endsWith('.')) ||
      !Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || expectedBytes > limit ||
      !/^[a-f0-9]{64}$/.test(expectedSha256)) throw unavailable();

  const base = realpathSync.native(root);
  const filename = resolve(base, ...segments);
  const inspect = () => {
    // A parent directory may be a Windows junction even when the leaf is not
    // a symlink. Compare the complete resolved name before opening the file.
    if (realpathSync.native(filename) !== filename) throw unavailable();
    const stat = lstatSync(filename, { bigint: true });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1n ||
        stat.size !== BigInt(expectedBytes)) throw unavailable();
    return identity(stat);
  };
  const expectedIdentity = inspect();
  const fd = openSync(filename, constants.O_RDONLY |
    (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0)));
  try {
    if (identity(fstatSync(fd, { bigint: true })) !== expectedIdentity ||
        inspect() !== expectedIdentity) throw unavailable();
    const bytes = Buffer.alloc(expectedBytes);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) throw unavailable();
      offset += count;
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0 ||
        identity(fstatSync(fd, { bigint: true })) !== expectedIdentity ||
        inspect() !== expectedIdentity ||
        createHash('sha256').update(bytes).digest('hex') !== expectedSha256) throw unavailable();
    return bytes;
  } finally {
    closeSync(fd);
  }
}
