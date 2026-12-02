/**
 * Whether a `node:child_process` spawn really failed, rather than ran and exited
 * non-zero (issue #1482). Bun 1.2.0 (then the declared minimum) sets `error` on
 * every child that exits non-zero: an error with an empty message whose `code`
 * is the exit status (measured: `sh -c 'exit 1'` → `code` 1, `errno` -1). Read
 * as a failed spawn, that turns every control that accepts a non-zero exit as
 * an answer red on that Bun alone. Exactly that shape is set aside; any other
 * `error` (ENOENT, ENOBUFS, a timeout) is a failure, as on the current Bun,
 * where an exit with a status carries no `error` at all.
 */
function spawnFailed(run: { error?: Error; status: number | null }): boolean {
  if (run.error === undefined) return false;
  const code: unknown = Reflect.get(run.error, 'code');
  return !(typeof run.status === 'number' && code === run.status);
}

export { spawnFailed };
