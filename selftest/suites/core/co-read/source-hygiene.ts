import ts from 'typescript-api';
import * as SPINE_CORE_EXPORTS from '@esotericsoftware/spine-core';
import { probeDetail } from '../../../support/report.ts';
import { srcPopulation } from '../../../support/core-source-scan.ts';
import { type GalleryContext, dependencies } from '../context.ts';

/**
 * The comment blocks of a TypeScript source (issue #1015): runs of lines that
 * start a comment (`/*`, `*`, `//`), each with its first line (1-based) and its
 * text with the markers taken off and the lines joined — so a phrase wrapped
 * across two lines is still one phrase.
 */
function commentBlocks(text: string): Array<{ line: number; text: string }> {
  const lines = text.split('\n');
  const out: Array<{ line: number; text: string }> = [];
  let start = -1;
  const flush = (end: number): void => {
    if (start < 0) return;
    const joined = lines.slice(start, end).map((l) => l.trim().replace(/^(\/\*\*?|\*\/|\*|\/\/)\s?/, '')).join(' ');
    out.push({ line: start + 1, text: joined.replace(/\s+/g, ' ') });
    start = -1;
  };
  lines.forEach((l, i) => {
    const t = l.trim();
    if (t.startsWith('*') || t.startsWith('/*') || t.startsWith('//')) {
      if (start < 0) start = i;
    } else flush(i);
  });
  flush(lines.length);
  return out;
}

/** A runtime source file named in a text: a CamelCase stem that is one of spine-core's exports, then `.js` or `.ts`. */
function runtimeFileCitations(text: string, runtimeNames: ReadonlySet<string>): string[] {
  return [...text.matchAll(/\b([A-Z][A-Za-z0-9]*)\.(?:js|ts)\b/g)].filter((m) => runtimeNames.has(m[1])).map((m) => m[0]);
}


/**
 * Every string literal under `src/core/` and in `src/render_core.ts` that is,
 * or holds as a word, a name the runtime package exports at module level —
 * each by its file, line and the name (issue #1054, #1011's second ask). The
 * core speaks the document's words; a class name of the runtime's in one of
 * its strings is the runtime's vocabulary in the module that is to replace it.
 * Template literals' fixed parts are read the same way.
 */
function runtimeExportsInCoreStrings(population: ReadonlyMap<string, string>, runtimeNames: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const [path, text] of population) {
    if (!path.startsWith('src/core/') && path !== 'src/render_core.ts') continue;
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
        const named = [node.text, ...node.text.split(/[^A-Za-z0-9_$]+/)].find((word) => runtimeNames.has(word));
        if (named !== undefined) out.push(`${path}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}: the string ${JSON.stringify(node.text.slice(0, 80))} names the runtime's export ${named}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return out;
}

/**
 * What the string clause above does not hold, measured: the identifiers under
 * `src/core/` and in `src/render_core.ts` that spell a module-level export of
 * the runtime, and those that spell a member of an exported class's prototype —
 * the counts `CO23` prints beside the clause it does hold.
 */
function runtimeNamesAsCoreIdentifiers(population: ReadonlyMap<string, string>, exportsNamed: ReadonlySet<string>, members: ReadonlySet<string>): { exports: string[]; members: string[] } {
  const exportHits = new Set<string>();
  const memberHits = new Set<string>();
  for (const [path, text] of population) {
    if (!path.startsWith('src/core/') && path !== 'src/render_core.ts') continue;
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        if (exportsNamed.has(node.text)) exportHits.add(node.text);
        if (members.has(node.text)) memberHits.add(node.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return { exports: [...exportHits].sort(), members: [...memberHits].sort() };
}

/**
 * Every comment block under `src/` that cites a runtime source file and claims a
 * routine copies a runtime routine — one of `TRANSCRIPTION_CLAIMS`, or "is
 * `Name.member`" with `Name` a spine-core export — and every file under
 * `src/core/` that cites a runtime source file at all (issue #1015).
 */
function transcriptionClaims(population: ReadonlyMap<string, string>, runtimeNames: ReadonlySet<string>): string[] {
  const { TRANSCRIPTION_CLAIMS } = dependencies;
  const problems: string[] = [];
  for (const [rel, text] of [...population].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (rel.startsWith('src/core/')) {
      const cited = runtimeFileCitations(text, runtimeNames);
      if (cited.length > 0) problems.push(`${rel} cites the runtime's source file(s) ${[...new Set(cited)].join(', ')}, and the core was written from measurement`);
    }
    for (const block of commentBlocks(text)) {
      const cited = runtimeFileCitations(block.text, runtimeNames);
      if (cited.length === 0) continue;
      const phrase =
        TRANSCRIPTION_CLAIMS.map((re) => block.text.match(re)?.[0]).find((m) => m !== undefined) ??
        [...block.text.matchAll(/\bis `([A-Z][A-Za-z0-9]*)\.[A-Za-z_]\w*`/g)].find((m) => runtimeNames.has(m[1]))?.[0];
      if (phrase !== undefined) problems.push(`${rel}:${block.line}: "${phrase}", in a comment citing ${[...new Set(cited)].join(', ')}`);
    }
  }
  return problems;
}

export function runCoReadSourceHygiene({ parent, say, root }: GalleryContext): void {
  // --- CO23: no comment claims a routine copies a named runtime routine -----------------
  //
  // Issue #1015 replaced, measured or reclassified the sixteen comments that said
  // a routine here IS, TRANSCRIBES or WAS WRITTEN OFF a routine of spine-core's,
  // citing its source file. This holds the class: a comment block under `src/`
  // that cites a runtime source file (`Name.js` / `Name.ts`, `Name` one of
  // spine-core's exports) and claims copying in one of the phrasings the sixteen
  // used. It does NOT count or forbid the citations that say how the format's
  // reader reads the format, which is the vocabulary a reader of this code needs.
  // ⚠️ "is the parser's own" is not in the class although two of the sixteen used
  // it: the same words state a format fact elsewhere ("The join is the parser's
  // own", validate.ts), so a scan for them cannot tell the two apart. Nor is a
  // claim that names a runtime routine (a backticked export, `Name` or
  // `Name.member`) without a file: measured once every such claim had been
  // restated, those verbs plus "is the runtime's own" beside such a name still
  // matched 11 blocks under src/, none of them a copying claim — nine "is the
  // runtime's own" stating what the runtime does, "the file they were
  // transcribed from" (a spec file) and "never to transcribe" — and "Transcribed
  // from the loader" was one of the sixteen, so no rule separates them without
  // an exception table. And no file under `src/core/` cites a runtime source
  // file at all — the core was written from measurement, and a file name there
  // would say otherwise.
  //
  // Issue #1054 (#1011's second ask): no STRING under `src/core/` or in
  // `src/render_core.ts` is, or holds as a word, a name the runtime's module
  // exports — read off the running package (`Object.keys` of the imported
  // module), never off its source. Measured before the clause: 36 such strings,
  // one timeline class name per row of `src/core/additive.ts`'s table, which
  // moved to the validator's side (`RUNTIME_TIMELINE`). ⚠️ It holds strings and
  // not identifiers, and says so with the measurement: identifiers spelling a
  // module-level export stay (rigc's own seam type `Posed`, imported from
  // `src/render.ts`, and two type aliases that share a runtime spelling), and
  // identifiers spelling a member of an exported class's prototype are the
  // language's and the format's words (`get`, `set`, `length`, `bone`, `slot`,
  // `mix`) — neither holds without an exception table.
  if (parent) {
    const probes: string[] = [];
    const runtimeNames = new Set(Object.keys(SPINE_CORE_EXPORTS));
    const population = srcPopulation(root);
    const live = transcriptionClaims(population, runtimeNames);
    probes.push(...live);
    // The string clause (issue #1054), and the identifiers it does not hold, counted.
    const liveStrings = runtimeExportsInCoreStrings(population, runtimeNames);
    probes.push(...liveStrings);
    const members = new Set<string>();
    for (const value of Object.values(SPINE_CORE_EXPORTS)) {
      const proto: unknown = typeof value === 'function' ? (value as { prototype?: unknown }).prototype : undefined;
      if (typeof proto === 'object' && proto !== null) for (const name of Object.getOwnPropertyNames(proto)) if (name !== 'constructor') members.add(name);
    }
    const identifiers = runtimeNamesAsCoreIdentifiers(population, runtimeNames, members);
    const additiveText = population.get('src/core/additive.ts') ?? '';
    const pathText0 = (): string => population.get('src/core/constraints_path.ts') ?? '';
    const stringPlants: Array<[string, string, string, boolean]> = [
      ['a timeline class name back in the core\'s table', 'src/core/additive.ts', `${additiveText}\nexport const planted = { 'bone rotate': 'RotateTimeline' };\n`, true],
      ['a runtime class named inside a sentence', 'src/core/constraints_path.ts', `${pathText0()}\nexport const planted = \`the PathConstraint would refuse it\`;\n`, true],
      ['the format\'s word for the same timeline', 'src/core/additive.ts', `${additiveText}\nexport const planted = 'bone rotate';\n`, false],
      ['a runtime class name as an identifier, which the clause does not hold', 'src/core/additive.ts', `${additiveText}\ntype RotateTimeline = number;\nexport const planted: RotateTimeline = 0;\n`, false],
    ];
    for (const [label, file, text, fires] of stringPlants) {
      const planted = new Map(population);
      planted.set(file, text);
      const raised = runtimeExportsInCoreStrings(planted, runtimeNames).length - liveStrings.length;
      if (fires ? raised < 1 : raised !== 0) probes.push(`the plant "${label}" raised ${raised} problem(s)${fires ? ', and it is the class' : ', and it is not the class'}`);
    }
    const blocks = [...population.values()].reduce((n, text) => n + commentBlocks(text).length, 0);
    const citing = [...population].reduce((n, [, text]) => n + commentBlocks(text).filter((b) => runtimeFileCitations(b.text, runtimeNames).length > 0).length, 0);
    const transformText = population.get('src/transform.ts') ?? '';
    const pathText = population.get('src/core/constraints_path.ts') ?? '';
    const plants: Array<[string, string, string, boolean]> = [
      ['the old header of src/transform.ts', 'src/transform.ts', `${transformText}\n/**\n * \`computeWorldTransforms\` below is \`BonePose.updateWorldTransform\`\n * (spine-core 4.3.13, \`BonePose.js:110-216\`) at setup.\n */\nexport const planted = 0;\n`, true],
      ['a routine transcribed, with its file', 'src/transform.ts', `${transformText}\n// \`Sequence.getPath\` (\`Sequence.js:124-132\`) transcribed: the stem, then the frame.\nexport const planted = 0;\n`, true],
      ['a reader written off a field table', 'src/transform.ts', `${transformText}\n/** The reader below is written straight\n * off \`TextureAtlas\`'s own field table (\`dist/TextureAtlas.js\`). */\nexport const planted = 0;\n`, true],
      ['a runtime source file cited under src/core/', 'src/core/constraints_path.ts', `${pathText}\n// as measured — compare PathConstraint.js:301-320\n`, true],
      ['how the format\'s reader reads a field, with its file', 'src/transform.ts', `${transformText}\n// The reader defaults \`name\` to the placeholder (\`SkeletonJson.js:526\`).\nexport const planted = 0;\n`, false],
      ['a transcribed name, with a file', 'src/transform.ts', `${transformText}\n// a transcribed name had no field to live in (\`SkeletonJson.js:526\`)\nexport const planted = 0;\n`, false],
      ['a transcription with no runtime file', 'src/transform.ts', `${transformText}\n// rung 3's mechanical transcription, measured against \`PathConstraint.curves\`\nexport const planted = 0;\n`, false],
      ['the runtime named in src/core/ without a file', 'src/core/constraints_path.ts', `${pathText}\n// what PathConstraint.curves holds\n`, false],
    ];
    for (const [label, file, text, fires] of plants) {
      const planted = new Map(population);
      planted.set(file, text);
      const raised = transcriptionClaims(planted, runtimeNames).length - live.length;
      if (fires ? raised < 1 : raised !== 0) probes.push(`the plant "${label}" raised ${raised} problem(s)${fires ? ', and it is the class' : ', and it is not the class'}`);
    }
    if (citing === 0) probes.push('no comment block under src/ cites a runtime source file, so the citation half of this scan is untested');
    const ok = probes.length === 0;
    say(
      'CO23_NO_COMMENT_UNDER_SRC_CLAIMS_A_ROUTINE_COPIES_A_RUNTIME_ROUTINE_THE_CORE_CITES_NO_RUNTIME_FILE_AND_NO_CORE_STRING_NAMES_A_RUNTIME_EXPORT',
      ok,
      probeDetail(
        ok,
        probes,
        `${population.size} file(s) under src/, read off the disk, ${blocks} comment block(s), ${citing} of them citing a runtime source file by name (of ${runtimeNames.size} spine-core exports): none claims a routine here is, transcribes or was written off a runtime routine, and no file under src/core/ names a runtime source file; ${plants.filter((p) => p[3]).length} plants raise a problem each and the ${plants.filter((p) => !p[3]).length} format-reading or file-less ones raise none; ` +
          `no string under src/core/ or in src/render_core.ts is or holds a name of the ${runtimeNames.size} the running package exports, and ${stringPlants.filter((p) => p[3]).length} plants raise one each while the format's word and an identifier raise none — ` +
          `not held, and counted: ${identifiers.exports.length} identifier(s) spell a module-level export [${identifiers.exports.join(', ')}] and ${identifiers.members.length} a member of an exported class's prototype`,
      ),
      'issue #1015, and #1011 for the core\'s clauses: the format\'s reader is the model this compiler was written against and citations of how it reads the format stay, but a routine that says it copies one is a claim nothing measured — the sixteen that said so were replaced by the core\'s measured forms, measured beside them, or restated, and this keeps the class from coming back. Issue #1054: the core\'s strings speak the document\'s words; the runtime\'s class names for a timeline are the validator\'s (RUNTIME_TIMELINE), so a string naming a runtime export under the core is the vocabulary coming back',
    );
  }
}
