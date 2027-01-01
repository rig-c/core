/**
 * The model side of the validator (issue #1025): the same assertion bodies and
 * verdict harness as validate(), over the model document and rigc's core.
 * The model records supply the facts; only /1 and /2 need stage and page pma
 * from the caller. The document is always the source of the rig declarations.
 * Nothing here links spine-core (held by the verdict-supplier source check).
 */
import { ASSERTION_KIND, resolveProfile } from '../kinds.ts';
import { verdictHarness, type VerdictHarness } from '../harness.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES, MODEL_PARSE_KIND, modelRead, modelRegionsOnPages, SKIP_NO_MODEL_DOCUMENT, type ReadDocument } from './parse.ts';
import type { ModelReport, ModelSupply, ModelValidateInput } from './contracts.ts';
import { MOVED_ASSERTIONS } from './registry.ts';
import { MODEL_SUPPLY } from './supply.ts';
import { attachmentFigures, rigFigures } from './report_stats.ts';

export type { ModelReport, ModelSupply, ModelValidateInput, MovedAssertion } from './contracts.ts';
export { MODEL_SIDE_CODES, MOVED_ASSERTIONS } from './registry.ts';
export { MODEL_SUPPLY } from './supply.ts';

/**
 * The parse: the reader, then the region rule. Returns what the reader read
 * (`null` when it refused) and whether the region rule held too — a
 * `beforeTheParse` body needs only the first.
 */
function parse(h: VerdictHarness, modelText: string): { read: ReadDocument | null; held: boolean } {
  const read = h.check(A00_MODEL_READ, () => modelRead(h.verdicts, modelText)) ?? null;
  if (read === null) {
    h.check(A00_MODEL_REGIONS_ON_PAGES, () => h.skip(A00_MODEL_REGIONS_ON_PAGES, SKIP_NO_MODEL_DOCUMENT));
    return { read: null, held: false };
  }
  return { read, held: h.check(A00_MODEL_REGIONS_ON_PAGES, () => modelRegionsOnPages(h.verdicts, read)) === true };
}

/**
 * The row the rig's two figures are written before (issue #1114): `validate()`
 * sets `rig` and `profile` where its archetype assertions begin, after every
 * figure the bodies above them write and before A29's and A30's, so the figures
 * line lists them in that place on both entries. `RC39` in `selftest.ts`
 * compares the two lines key by key.
 */
const RIG_FIGURES_BEFORE = 'A24_AXIS_SPACE_STROKE';
if (!MOVED_ASSERTIONS.some((m) => m.code === RIG_FIGURES_BEFORE)) throw new Error(`internal: the model side writes the rig's figures before ${RIG_FIGURES_BEFORE}, which it no longer runs`);

/**
 * Run the model side: the parse, then every moved assertion — each over the
 * document, or skipped naming the parse when there is none — and return the
 * report in `validate()`'s shape, which `reportLines` in `src/validate.ts`
 * prints. `plant` replaces a family's supplier; only the selftest's plants
 * pass one.
 */
export function validateModel(given: ModelValidateInput, plant: Partial<ModelSupply> = {}): ModelReport {
  // Refuse unknown and removed profiles before choosing policy or writing a report (issue #1668).
  const input: ModelValidateInput = { ...given, profile: resolveProfile(given.profile, 'the model side') };
  const supply: ModelSupply = { ...MODEL_SUPPLY, ...plant };
  const h = verdictHarness(input.profile, { ...ASSERTION_KIND, ...MODEL_PARSE_KIND }, 'the model side');
  const { read, held } = parse(h, input.modelText);
  if (read !== null && held) attachmentFigures(h.stats, read);
  for (const moved of MOVED_ASSERTIONS) {
    if (moved.code === RIG_FIGURES_BEFORE) rigFigures(h.stats, read, input);
    const doc = read !== null && (held || moved.beforeTheParse === true) ? read : null;
    h.check(moved.code, () => (doc === null ? h.skip(moved.code, moved.unread) : moved.run(h.verdicts, doc, input, supply)));
  }
  const { failures, passed, skipped, profileSkipped, stats } = h;
  return { failures, passed, skipped, profileSkipped, stats, profile: input.profile };
}

