/**
 * The argument every `bun -e <source>` call here that hands its program
 * arguments passes first, before them (issue #1482). Bun 1.2.0 (then the declared
 * minimum) puts `[eval]` in `process.argv[1]` and so loses the first argument
 * after the source (measured: `bun -e … a b` reads `[bun, …/[eval], b]` there and
 * `[bun, a, b]` on the current Bun). With this one first, the arguments the
 * program reads sit from `process.argv[2]` on both, so every such program reads
 * `process.argv.slice(2)` or the last element, never `process.argv[1]`.
 */
const EVAL_ARGV_SLOT = '[eval]';

export { EVAL_ARGV_SLOT };
