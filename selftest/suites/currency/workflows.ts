import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type CurrencyContext } from './context.ts';
import { checkReleaseGraph } from './workflows/release-graph.ts';
import { checkShardGate } from './workflows/shard-gate.ts';
import { checkReleaseDispatch } from './workflows/release-dispatch.ts';
import { checkReleaseConcurrency } from './workflows/release-concurrency.ts';
import { checkReleaseProvenance } from './workflows/release-provenance.ts';
import { checkSquashText } from './workflows/squash-text.ts';
import { checkShips } from './workflows/ships.ts';
import { checkRemovals } from './workflows/removals.ts';

export function checkWorkflows({ say, root, packageName }: CurrencyContext): void {
  // --- CUR119/CUR120: the release run's graph, and the one gate both workflows call (issue #1249)
  //
  // The release calls the same shards and merge as CI over the resolved tag.
  // The named reader accepts complete tree proof or exact tally coverage before
  // its original chain. Run 42069082954's six selftest steps total 2203 s;
  // typecheck 22 s + lint 21 s give a 2246 s fallback work budget. The publish
  // cap adds 900 s registry wait + 454 s margin = 3600 s. This sums observed
  // shard work rather than measuring a one-process fallback. That trade is
  // only sound in one order, and
  // CUR119 holds it: `plan` first, the gate on the tag `plan` resolved
  // under the one condition `plan` resolved, the publish after the gate with
  // the corpus fetched and the tally downloaded first, `RIGC_PREPUBLISH_TALLY`
  // set on the publish step and nowhere else, the OIDC token on the publish job
  // alone, and a dispatch reaching the confirmation or — through `plan`'s
  // resolve step — the same gate and publish, never a job of its own (issue
  // #1504; CUR131 holds the dispatch's refusals). CUR120 holds the other half of the premise:
  // the gate release.yml reads is the gate ci.yml reads — one reusable workflow,
  // called by both, and no second definition of the shards anywhere in the tree.
  const SHARDS_FILE = 'selftest-shards.yml';
  const SHARDS_USES = `./.github/workflows/${SHARDS_FILE}`;
  const TALLY_ARTIFACT = 'selftest-merged-tally';
  const workflowsDir = join(root, '.github', 'workflows');
  const texts: Record<string, string> = Object.fromEntries(
    readdirSync(workflowsDir)
      .filter((file) => /\.ya?ml$/.test(file))
      .sort()
      .map((file) => [file, readFileSync(join(workflowsDir, file), 'utf8')] as const),
  );
  const releaseText = texts['release.yml'] ?? '';

  const gate = { SHARDS_FILE, SHARDS_USES, TALLY_ARTIFACT };
  checkReleaseGraph(say, texts, releaseText, gate);
  checkShardGate(say, texts, releaseText, gate);
  checkReleaseDispatch(say, root, packageName, releaseText, gate);
  checkReleaseConcurrency(say, releaseText);
  checkReleaseProvenance(say, releaseText, packageName);
  checkSquashText(say, root, texts);
  checkShips(say, texts);
  checkRemovals(say, texts);
}
