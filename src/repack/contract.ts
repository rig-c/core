/**
 * A repack refused: an input it cannot lift exactly, a repack that lost
 * something, or an invocation that contradicts itself. `status` is the exit
 * code: 1 when a file was not what a repack needs (the invocation was fine),
 * 2 when the invocation has to change.
 */
export class RepackError extends Error {
  constructor(
    message: string,
    readonly status: 1 | 2 = 1,
  ) {
    super(message);
    this.name = 'RepackError';
  }
}

/** The `mkdtemp` prefix of a repack's work directory under `tmpdir()`. */
export const REPACK_WORK_PREFIX = 'rigc-repack-';
