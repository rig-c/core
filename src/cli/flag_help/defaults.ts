// ---------------------------------------------------------------------------
// choosing between results — vote
// ---------------------------------------------------------------------------
//
// ⭐ `preview` shows candidates and asks nothing; this shows two to four of them
// side by side, hides where each came from, and takes an answer back. The rest of this toolchain is instruments, and it
// should be — the vote opens only where the instruments have already run out.
// See `src/ballot.ts` for why the ballot is ordered compile-first-vote-last,
// why the labels are A and B, and why the record is hashes.
//
// Two modes on one command, because they share exactly one thing and it is the
// contract between them: the ballot manifest. Splitting them would document
// that format twice and let the halves drift.
//
//   rigc vote --candidate <a> --candidate <b> [--animation <n>] [--out ballot.html]
//   rigc vote --record <result.json> [--ballot ballot.html] [--ledger votes.jsonl] [--again]

export const DEFAULT_BALLOT = 'ballot.html';
export const DEFAULT_LEDGER = 'votes.jsonl';

// ---------------------------------------------------------------------------
// skills install — put the shipped skills where an agent host looks (issues #831, #1672)
// ---------------------------------------------------------------------------
//
// After `bun add -d @rig-c/core` (and sibling packages such as `@rig-c/parts` or
// `@rig-c/play`) the skills sit at `node_modules/@rig-c/*/skills/`, which no
// host reads. Codex, Gemini CLI and Antigravity all read
// `<workspace>/.agents/skills/<name>/`, so this links every `skills/<name>/` this
// package and every installed `@rig-c/*` or rig-c alias package ship into one
// directory — `.agents/skills` under the working directory unless `--dir` says
// otherwise.
//
// ⭐ The skills are found from `PACKAGE_ROOT/skills` and every `node_modules/@rig-c/*`
// and rig-c alias package reachable from the working directory's and `PACKAGE_ROOT`'s
// `node_modules` — never a loose `skills/` in the working directory itself. Two
// paths that resolve (`realpathSync`) to the same skill folder are deduplicated;
// two copies of the same product (`rig-c` ↔ `@rig-c/core`, `rig-<name>` ↔ `@rig-c/<name>`)
// choose the project's `node_modules` copy over the running package and the scoped
// package over the unscoped alias, printing which copy was chosen; two different
// products shipping the same skill name refuse the call naming both sources and
// write nothing.
//
// A RELATIVE symlink by default, so the directory survives the project being
// moved or cloned elsewhere and an upgrade of the package is seen with no second
// run. `--copy` writes the folder instead, for a host that does not follow a
// linked skill folder.
//
// 🔒 **An entry that is already there and is not what this command would write is
// refused by name, and then nothing at all is written.** The check runs over
// every skill before the first write, so a refusal never leaves half an install
// behind. The one entry that is NOT refused is the one this command would have
// made — a link that already resolves to the same skill folder, however it is
// spelled, or with `--copy` a folder whose files are byte for byte the package's
// — and a run over only those says it had nothing to do. No lifecycle script
// does this on install: a postinstall writing into a consumer's project root is
// refused as design, and Bun does not run a dependency's lifecycle scripts
// outside `trustedDependencies`, so half the installs would silently skip it.
// ---------------------------------------------------------------------------

/** The default `--dir`, resolved against the caller's working directory. */
export const DEFAULT_SKILLS_DIR = '.agents/skills';
