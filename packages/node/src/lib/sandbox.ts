import fs from 'node:fs/promises';
import path from 'node:path';
import { ToolExecutionError } from '../runtime/errors.js';

export async function resolveSandboxPath(
  fsRoot: string,
  relativePath = '.',
  forWrite = false,
): Promise<{ root: string; target: string; rel: string }> {
  if (!relativePath) relativePath = '.';
  if (relativePath.includes('\u0000')) {
    throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Null bytes are not permitted in sandbox paths.');
  }
  if (path.isAbsolute(relativePath)) {
    throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Absolute paths are not permitted inside sandbox.');
  }

  const rootCandidate = path.resolve(fsRoot || './workspace');
  await fs.mkdir(rootCandidate, { recursive: true });
  const realRoot = await fs.realpath(rootCandidate);
  const candidate = path.resolve(realRoot, relativePath);
  const initialRel = path.relative(realRoot, candidate);

  if (initialRel.startsWith('..') || path.isAbsolute(initialRel)) {
    throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Requested path escapes configured fsRoot.');
  }

  // Verify realpath of target (or nearest existing ancestor for writes) to block symlink escapes
  let checkPath = candidate;
  const missingSegments: string[] = [];
  while (true) {
    try {
      const realChecked = await fs.realpath(checkPath);
      const relReal = path.relative(realRoot, realChecked);
      if (relReal.startsWith('..') || path.isAbsolute(relReal)) {
        throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Symlink target escapes configured fsRoot.');
      }
      const reconstructed = missingSegments.length
        ? path.join(realChecked, ...missingSegments.reverse())
        : realChecked;
      return {
        root: realRoot,
        target: reconstructed,
        rel: initialRel === '' ? '.' : initialRel.replace(/\\/g, '/'),
      };
    } catch (err) {
      if (err instanceof ToolExecutionError) throw err;
      // realpath failed on an entry that exists: a dangling/looping symlink. Its target cannot be
      // verified and writing through it would create the file wherever it points, so deny it.
      if ((await fs.lstat(checkPath).catch(() => null))?.isSymbolicLink()) {
        throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Symlink target escapes configured fsRoot.');
      }
      if (!forWrite && missingSegments.length === 0) {
        // Non-existent path on read/list: still check parent dir for symlink escape
        const parent = path.dirname(checkPath);
        if (parent === checkPath) {
          throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Invalid sandbox path.');
        }
        missingSegments.push(path.basename(checkPath));
        checkPath = parent;
        continue;
      }
      const parent = path.dirname(checkPath);
      if (parent === checkPath) {
        throw new ToolExecutionError('SANDBOX_PATH_DENIED', 'Invalid sandbox path.');
      }
      missingSegments.push(path.basename(checkPath));
      checkPath = parent;
    }
  }
}
