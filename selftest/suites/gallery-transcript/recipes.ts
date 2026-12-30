import { runCli } from '../../support/run-cli.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TRANSCRIPT_GUTTER, TRANSCRIPT_BLOCK_TAG } from '../../support/transcript-readers.ts';
import { literalPattern } from '../../support/doc-text.ts';

/**
 * The recipe sentence, as the pieces it is made of.
 *
 * 🔒 One list, two products: the shape a failure message SHOWS an author and the
 * pattern that PARSES an author's line are generated from it, so the sentence the
 * gate teaches and the sentence the gate accepts cannot be different sentences.
 * That is the same one-string rule the marker itself obeys, one level in — a
 * hand-written copy of the grammar in an error message is a second surface, and
 * the trap's message used to be exactly that.
 *
 * The fields are delimited by code spans, which is what makes the sentence
 * parseable AND readable at once: a reader sees the literal to replace set in
 * code, and the scanner takes everything between the backticks. ⚠️ The bound that
 * buys is that a field cannot itself contain a backtick — a recipe whose `from`
 * does is not a recipe, and faults by name rather than going quiet.
 */
export interface RecipeField {
  /** How the rest of this file addresses the field — never its position, so the sentence can be reordered. */
  name: 'from' | 'to' | 'example' | 'spec' | 'command';
  /** The placeholder a message shows in its place. */
  shown: string;
  /** What may stand there. Every field is delimited by code spans, so none may contain a backtick. */
  pattern: string;
}

const RECIPE_GRAMMAR: Array<string | RecipeField> = [
  'replace `',
  { name: 'from', shown: '<from>', pattern: '[^`]*' },
  '` with `',
  { name: 'to', shown: '<to>', pattern: '[^`]*' },
  '` in `gallery/',
  { name: 'example', shown: '<example>', pattern: '[^`/]*' },
  '/',
  { name: 'spec', shown: '<spec>', pattern: '[^`/.]*' },
  '.json`, then run `',
  { name: 'command', shown: 'build [--profile <name>]', pattern: '[^`]*' },
  '`.',
];
const RECIPE_FIELDS = RECIPE_GRAMMAR.filter((part): part is RecipeField => typeof part !== 'string');
/** The sentence, with its fields left as placeholders — what a message shows an author. */
export const RECIPE_SHAPE = RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? part : part.shown)).join('');
/** The same sentence as the pattern that reads its five fields out. */
const RECIPE_BODY = new RegExp(
  `^${RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? literalPattern(part) : `(${part.pattern})`)).join('')}$`,
);

/**
 * Write a recipe sentence out with its fields filled in — the only way one is
 * spelled anywhere in this file, GT05's nine probes included.
 *
 * ⛔ By NAME rather than by position, and that is the whole of why it exists. A
 * probe that filled the fields in order would keep agreeing with a grammar whose
 * order had changed — `from` and `to` swapped would produce a sentence the parser
 * read back swapped, and every clause would stay green while the sentence a
 * README carries meant the opposite thing.
 */
export function recipeSentence(values: Record<RecipeField['name'], string>): string {
  return RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? part : values[part.name])).join('');
}

/** How a refusal announces itself at column 0, so the head itself can be collected from a run. */
const REFUSAL_ERROR_HEAD = /^(rigc [a-z]+ error):/;

export interface RefusalRecipe {
  example: string;
  spec: 'rig' | 'motion';
  profile: string | null;
  from: string;
  to: string;
  /** The sentence after the marker's lead, for the cache key and for failure detail. */
  text: string;
}

/**
 * Parse a recipe, or say in one sentence why it is not one.
 *
 * Every rejection below is a FAULT at the call site rather than a reason to skip
 * the block: a marker that does not parse is an author who meant to gate
 * something, and treating it as absent is the one outcome that would be worse
 * than not having the marker at all.
 */
export function parseRefusalRecipe(text: string, examples: Set<string>): RefusalRecipe | string {
  const fields = RECIPE_BODY.exec(text);
  if (fields === null) {
    return `is not the sentence a recipe is: it reads "${text}", where a recipe reads — ${RECIPE_SHAPE}`;
  }
  // Read out by name, for the reason `recipeSentence` fills them in by name.
  const field = (name: RecipeField['name']): string => fields[RECIPE_FIELDS.findIndex((f) => f.name === name) + 1];
  const [from, to, example, spec] = [field('from'), field('to'), field('example'), field('spec')];
  const words = field('command').split(/\s+/).filter((word) => word !== '');
  const [verb, ...rest] = words;
  if (!examples.has(example ?? '')) {
    return `names example "${example ?? ''}", which is not one of the ${examples.size} this run found (${[...examples].sort().join(', ')})`;
  }
  if (spec !== 'rig' && spec !== 'motion') {
    return `patches "${spec ?? ''}"; a recipe patches a gallery example's own \`rig\` or \`motion\` and nothing else`;
  }
  if (verb !== 'build') {
    return (
      `runs \`${verb ?? ''}\`; \`build\` is the only verb, because every refusal this gallery quotes is a build ` +
      'refusal and a branch no data reaches is not a control'
    );
  }
  let profile: string | null = null;
  if (rest.length === 2 && rest[0] === '--profile') profile = rest[1];
  else if (rest.length !== 0) return `carries [${rest.join(' ')}] after the verb; the only thing that may follow is \`--profile <name>\``;
  if (from === '') return 'has an empty <from>, so it would patch nothing and the run would be the example itself';
  if (to === '') return 'has an empty <to>; a blank field cannot be told from a typo, so it is refused rather than read as a deletion';
  return { example, spec, profile, from, to, text };
}

/** What one recipe printed. */
export interface RefusalRun {
  /** Every line, right-trimmed only: the gutter is load-bearing for the tag vocabulary. */
  lines: string[];
  status: number | null;
  /** The file the recipe wrote — the one path prefix a message is allowed to carry. */
  patched: string;
  /** How many times `from` occurred. Zero is a recipe that patched nothing. */
  occurrences: number;
}

/**
 * Materialise the example into a temp directory with one spec patched, and build it.
 *
 * ⚠️ Everything but the patched file is SYMLINKED rather than copied, and that is
 * not a saving: a rig resolves `images` against its own directory, so a patched
 * rig sitting anywhere else would stop finding the art and the refusal under
 * measurement would be replaced by a missing-PNG one. Linking the whole example
 * beside the patch is what keeps the run the example's own.
 */
export function runRefusalRecipe(galleryRoot: string, recipe: RefusalRecipe): RefusalRun {
  const src = join(galleryRoot, recipe.example);
  const dir = mkdtempSync(join(harnessTemp(), `rigc-refusal-${recipe.example}-`));
  for (const entry of readdirSync(src)) {
    if (entry === `${recipe.spec}.json`) continue;
    symlinkSync(join(src, entry), join(dir, entry));
  }
  const text = readFileSync(join(src, `${recipe.spec}.json`), 'utf8');
  const patched = join(dir, `${recipe.spec}.json`);
  const occurrences = text.split(recipe.from).length - 1;
  writeFileSync(patched, text.split(recipe.from).join(recipe.to));
  // A recipe whose `from` is not in the file describes the example itself, and
  // the caller faults on it — building it would be a green build nobody reads.
  if (occurrences === 0) return { lines: [], status: null, patched, occurrences };
  const argv = ['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build')];
  if (recipe.profile !== null) argv.push('--profile', recipe.profile);
  const result = runCli(argv);
  return {
    lines: `${result.stdout}${result.stderr}`.split('\n').map((line) => line.replace(/\s+$/, '')),
    status: result.status,
    patched,
    occurrences,
  };
}

/** The block as the one line the tool prints it on: every wrap taken back out. */
export function refusalText(body: string[]): string {
  return body
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');
}

/**
 * The printed line closest to what the block claims, and whether it IS it.
 *
 * Reporting the divergence point rather than a verdict is the same bar the green
 * half is held to — "line N of the message reads X and the tool prints Y" is
 * actionable and "this block is stale" is not.
 */
export function refusalMatch(body: string[], run: RefusalRun): { line: string; shared: number; equal: boolean } | null {
  const want = refusalText(body);
  const prefix = `${run.patched}: `;
  let best: { line: string; shared: number; equal: boolean } | null = null;
  for (const printed of run.lines) {
    const trimmed = printed.trim();
    if (trimmed === '') continue;
    const forms = trimmed.includes(prefix) ? [trimmed, trimmed.split(prefix).join('')] : [trimmed];
    for (const line of forms) {
      if (line === want) return { line, shared: want.length, equal: true };
      let shared = 0;
      while (shared < line.length && shared < want.length && line[shared] === want[shared]) shared++;
      if (best === null || shared > best.shared) best = { line, shared, equal: false };
    }
  }
  return best;
}

/**
 * How a refusal names itself, collected from the refusal runs and never listed.
 *
 * ⭐ The tag half is a DIFFERENCE, not a set: a failing build still prints
 * `MESH`, `PASS` and `SKIP` at the gutter, and anchoring on those would drag
 * every ordinary block into the refusal path. What names a refusal is a tag the
 * green runs never print, which on this tree comes out as exactly `FAIL` — and
 * comes out that way by subtraction rather than by anybody writing it down.
 */
export function refusalVocabulary(runs: RefusalRun[], green: Set<string>): { heads: Set<string>; tags: Set<string> } {
  const heads = new Set<string>();
  const tags = new Set<string>();
  for (const run of runs) {
    for (const line of run.lines) {
      const head = REFUSAL_ERROR_HEAD.exec(line.trim());
      if (head !== null) heads.add(head[1]);
      const tag = TRANSCRIPT_GUTTER.exec(line);
      if (tag !== null && !green.has(tag[1])) tags.add(tag[1]);
    }
  }
  return { heads, tags };
}

/** Does this block open on something only a refusal prints? */
export function refusalAnchored(body: string[], vocabulary: { heads: Set<string>; tags: Set<string> }): boolean {
  const first = body[0].trim();
  for (const head of vocabulary.heads) if (first.startsWith(`${head}:`)) return true;
  const tag = TRANSCRIPT_BLOCK_TAG.exec(first);
  return tag !== null && vocabulary.tags.has(tag[1]);
}
