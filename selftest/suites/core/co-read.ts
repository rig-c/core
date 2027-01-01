import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { runOracle } from '../../support/run-oracle.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { coreTreeProblems, srcPopulation } from '../../support/core-source-scan.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript-api';
import {
  AtlasAttachmentLoader,
  PathAttachment,
  PathConstraint,
  Physics,
  RegionAttachment,
  type Sequence,
  Skeleton,
  SkeletonJson,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import { f32, pathCurveLengths, sequenceFrameRegion } from '../../../src/compile.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { computeWorldTransforms, toBoneLocal, type BoneTransform } from '../../../src/transform.ts';
import { attachmentRegionLookups } from '../../../src/validate.ts';
import {
  asOracleDump,
  compareDumps,
  dumpSkeleton,
  loadOracleData,
  ORACLE_DEFAULT_SAMPLES,
  ORACLE_DEFAULT_TOL,
  type OracleDump,
  asOracleDocument,
  blockOf,
  coreDump,
  ORACLE_BLOCKS,
  OracleInputError,
  type OracleDocument,
} from '../../../tools/pose_oracle.ts';
import { activeBones, CORE_DUMPER, gridRound, NOT_ADMITTED, rawNumber, readModel, shownAttachment, underNoSkin, underSkin } from '../../../src/core/index.ts';
import { censusOf, gateBuild } from '../../../tools/core_gate.ts';
import { modeMatrix, worldTransforms, type WorldArithmetic } from '../../../src/core/world.ts';
import { frameRegionName } from '../../../src/core/uvs.ts';
import { curveLengthTable } from '../../../src/core/constraints_path.ts';
import * as SPINE_CORE_EXPORTS from '@esotericsoftware/spine-core';
import { type GalleryContext, dependencies } from './context.ts';

/** The name of the function, method or `const` a node sits in, innermost first; `(module)` at the top level. */
function enclosingName(node: ts.Node): string {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name !== undefined) return at.name.getText();
    if (ts.isVariableDeclaration(at) && at.initializer !== undefined && (ts.isArrowFunction(at.initializer) || ts.isFunctionExpression(at.initializer))) return at.name.getText();
    if (ts.isPropertyAssignment(at) && (ts.isArrowFunction(at.initializer) || ts.isFunctionExpression(at.initializer))) return at.name.getText();
  }
  return '(module)';
}

/** Each bare-identifier call in a source, with the function it sits in and its line. */
function bareCallsIn(path: string, text: string): Array<{ caller: string; callee: string; line: number }> {
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const out: Array<{ caller: string; callee: string; line: number }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) out.push({ caller: enclosingName(node), callee: node.expression.text, line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

/**
 * Where a walk forms the oracle's bone rows (`CO62`), by the chain of calls
 * that reaches them. A walk's modules (`WALK_MODULES`) must call none of
 * `ROW_FORMING`, and no function of the bone poser's module they call may
 * reach one through that module's own calls — the call graph is read off the
 * tree, so the walk's entries are not named here. `formed` lists every other
 * call of `ROW_FORMING`: the sites where the rows are the reason — the
 * sample's, and the readers outside a walk.
 */
export function rowFormingCalls(population: ReadonlyMap<string, string>): { faults: string[]; formed: string[]; entries: string[] } {
  const { ROW_FORMING, WALK_MODULES, BONE_POSER_MODULE } = dependencies;
  const faults: string[] = [];
  const formed: string[] = [];
  const poser = [...population].filter(([path]) => path === BONE_POSER_MODULE || path.startsWith('src/core/animation/'))
    .flatMap(([path, text]) => bareCallsIn(path, text).map((call) => ({ ...call, path })));
  const callees = new Map<string, Array<{ callee: string; line: number; path: string }>>();
  for (const c of poser) callees.set(c.caller, [...(callees.get(c.caller) ?? []), c]);
  const defined = new Set(callees.keys());
  const entries = new Set<string>();
  const walks = new Set(WALK_MODULES);
  for (const path of population.keys()) if (path.startsWith('src/core/tracks/') || path.startsWith('src/core/raw/')) walks.add(path);
  for (const path of walks) {
    for (const c of bareCallsIn(path, population.get(path) ?? '')) {
      if (ROW_FORMING.has(c.callee)) faults.push(`${path}:${c.line}: ${c.caller} calls ${c.callee}`);
      else if (defined.has(c.callee)) entries.add(c.callee);
    }
  }
  // Breadth first from each entry, through the poser module's own functions; a row-forming call on the way is a fault, named by its chain.
  const reached = new Map<string, string[]>([...entries].map((e) => [e, [e]]));
  const queue = [...entries];
  while (queue.length > 0) {
    const fn = queue.shift() as string;
    const chain = reached.get(fn) as string[];
    for (const { callee, line, path } of callees.get(fn) ?? []) {
      if (ROW_FORMING.has(callee)) faults.push(`${path}:${line}: a walk reaches ${callee} through ${[...chain, callee].join(' → ')}`);
      else if (defined.has(callee) && !reached.has(callee)) {
        reached.set(callee, [...chain, callee]);
        queue.push(callee);
      }
    }
  }
  for (const [path, text] of population) {
    if (!path.startsWith('src/core/') || walks.has(path)) continue;
    for (const c of bareCallsIn(path, text)) if (ROW_FORMING.has(c.callee) && !((path === BONE_POSER_MODULE || path.startsWith('src/core/animation/')) && reached.has(c.caller))) formed.push(`${path}:${c.line}: ${c.caller} calls ${c.callee}`);
  }
  return { faults, formed, entries: [...entries].sort() };
}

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
 * Every comment block under `src/` that cites a runtime source file and claims a
 * routine copies a runtime routine — one of `TRANSCRIPTION_CLAIMS`, or "is
 * `Name.member`" with `Name` a spine-core export — and every file under
 * `src/core/` that cites a runtime source file at all (issue #1015).
 */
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

export function runCoRead(
  { parent, buildProblems, free, say, NOTHING_HELD, work, held, root }: GalleryContext,
): void {

  // --- CO01: readModel reads a built document and refuses each plant by name --
  if (parent) {
    const probes: string[] = [...buildProblems];
    let count = 0;
    if (free !== null) {
      const base = JSON.parse(free.text) as Record<string, unknown> & { bones: Array<Record<string, unknown>> };
      if (free.model.bones.length !== base.bones.length) probes.push(`read ${free.model.bones.length} bone(s) of ${base.bones.length}`);
      const plant = (edit: (doc: typeof base) => void): string => {
        const copy = JSON.parse(free.text) as typeof base;
        edit(copy);
        return JSON.stringify(copy);
      };
      const last = String(base.bones[base.bones.length - 1].name);
      const plants: Array<[string, string, string[]]> = [
        ['not JSON', `${free.text}}`, ['not JSON']],
        ['a wrong spec', plant((d) => (d.spec = 'rigc-compiled/9')), ['spec is "rigc-compiled/9"']],
        ['a missing section', plant((d) => delete d.skins), ['section "skins" is missing']],
        ['a section the document does not have', plant((d) => (d.poses = [])), ['section "poses" is not one']],
        ['a bone field the writer does not write', plant((d) => (d.bones[1].drawOrder = 1)), ['field "drawOrder" is not one this reader knows']],
        ['a parent declared after its child', plant((d) => (d.bones[1].parent = last)), [`parent "${last}" is not declared before it`]],
        ['a mode no fold resolves', plant((d) => (d.bones[1].inheritMode = 'sideways')), ['inheritMode is "sideways", which folds to none of']],
        ['a number spelled as a string', plant((d) => (d.bones[1].x = '1')), ['x is "1", not a finite number']],
        ['two plants at once', plant((d) => {
          d.bones[1].drawOrder = 1;
          d.bones[1].inheritMode = 'sideways';
        }), ['2 problem(s)', 'field "drawOrder"', 'inheritMode is "sideways"']],
      ];
      for (const [label, text, expected] of plants) {
        count++;
        const refusal = coreRefusal(text);
        if (!expected.every((e) => refusal.includes(e))) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal}"`}, not naming ${expected.map((e) => JSON.stringify(e)).join(' and ')}`);
      }
      const folded = coreRefusal(plant((d) => (d.bones[1].inheritMode = 'NoScale')));
      if (folded !== '') probes.push(`a mode in the rig spec's first-letter fold (NoScale) was refused: ${folded}`);
    }
    const ok = probes.length === 0;
    say(
      'CO01_READ_MODEL_READS_A_BUILT_DOCUMENT_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `${free?.name}'s ${MODEL_DOCUMENT_FILE}, as \`rigc build\` wrote it, read with its ${free?.model.bones.length} bone(s); ${count} plants — not JSON, a wrong spec, a missing section, an unknown section, an unknown bone field, a parent after its child, an unresolvable mode, a string number, two at once — each refused naming its path, the two together in one refusal; \`NoScale\` read, as the rig spec folds it${NOTHING_HELD}`),
      'issue #925: the core reads what `build` writes and nothing else — the writer refuses a field it has no place for (`ordered` in src/model.ts), so the reader mirrors it; a field read past in silence would be a value the core does not pose',
    );
  }

  // The /3 order mentions each name once even when a second record answers
  // to it. Exercise the declarations themselves, also in the older formats.
  if (parent) {
    const slot = { name: 'panel', bone: 'arm', setup: 'cloth' };
    const mesh = { kind: 'mesh', vertices: { weighted: false, xy: [0, 0, 4, 0, 0, 3] }, triangles: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1] };
    const skin = { name: 'default', bones: [], constraints: {}, attachments: { panel: { cloth: mesh } } };
    const animation = {
      name: 'turn', duration: 0, bones: [], slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
      attachments: [], drawOrder: [], events: [],
    };
    const ik = { kind: 'ik', name: 'reach', declaredIn: 'rig', bones: ['arm'], target: 'goal' };
    const physics = { kind: 'physics', name: 'reach', declaredIn: 'rig', bone: 'arm', rotate: 1 };
    const base = {
      referenceScale: UNSTATED_REFERENCE_SCALE, bones: [{ name: 'root' }, { name: 'arm', parent: 'root' }, { name: 'goal', parent: 'root', y: 4 }],
      slots: [slot], skins: [skin], constraints: [ik, physics], animations: [animation], events: [], images: [], pageGrids: [],
      droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
    };
    const versions = [
      { spec: 'rigc-compiled/1' },
      { spec: 'rigc-compiled/2', pages: [] },
      { spec: 'rigc-compiled/3', pages: [], stage: null, editorOrder: { skins: [{ name: skin.name, slots: [slot.name] }], animations: [animation.name] } },
    ];
    const refusal = (version: object, change: object) => coreRefusal(JSON.stringify({ ...base, ...version, ...change }));
    const positive: string[] = [];
    for (const version of versions) {
      const why = refusal(version, {});
      if (why !== '') positive.push(`${version.spec} refused the unique rosters with same-name ik and physics constraints: ${why}`);
    }
    const expectRefusal = (change: object, expected: string): string[] => {
      const faults = [...positive];
      for (const version of versions) {
        const got = refusal(version, change);
        if (got !== `the model document: 1 problem(s): ${expected}`) faults.push(`${version.spec} expected "${expected}", got ${got || 'no refusal'}`);
      }
      return faults;
    };
    const slots = expectRefusal({ slots: [slot, { ...slot, bone: 'goal' }] }, 'slots[1] "panel": the name is declared twice (first at slots[0])');
    say('CO66_DUPLICATE_SLOT_NAMES_CANNOT_ALIAS_TWO_BONES', slots.length === 0,
      probeDetail(slots.length === 0, slots, 'one panel read, two panels bound to different bones refused at slots[1] in /1, /2 and /3'),
      'issue #1944: draw order and attachment lookup use the slot name, so a second declaration would address the same slot');
    const skins = expectRefusal({ skins: [skin, { ...skin, attachments: {} }] }, 'skins[1] "default": the name is declared twice (first at skins[0])');
    say('CO67_DUPLICATE_SKINS_CANNOT_HIDE_BEHIND_ONE_ORDER_ENTRY', skins.length === 0,
      probeDetail(skins.length === 0, skins, 'default read once, a second empty default refused at skins[1] in /1, /2 and /3'),
      'issue #1944: looking up a named skin takes the first match while activation sees every match');
    const animations = expectRefusal({ animations: [animation, { ...animation, duration: 1 }] }, 'animations[1] "turn": the name is declared twice (first at animations[0])');
    say('CO68_DUPLICATE_ANIMATIONS_CANNOT_SHARE_A_TRACK_TARGET', animations.length === 0,
      probeDetail(animations.length === 0, animations, 'one turn read, the second turn with a different duration refused in /1, /2 and /3'),
      'issue #1944: a slider or a track must resolve its animation to exactly one record');
    const constraints = expectRefusal({ constraints: [ik, physics, { ...physics, declaredIn: 'motion', bone: 'goal' }] },
      'constraints[2] "reach": the physics constraint name is declared twice (first at constraints[1])');
    say('CO69_CONSTRAINT_NAMES_ARE_UNIQUE_PER_KIND_ACROSS_DECLARATION_SOURCES', constraints.length === 0,
      probeDetail(constraints.length === 0, constraints, 'ik and physics called reach read together, a second physics reach from motion refused in /1, /2 and /3'),
      'issues #692 and #1944: constraint timelines and skin lists address a kind and a name, independently of the declaration source');

    const series = (sequence: unknown) => ({ skins: [{ ...skin, attachments: { panel: { cloth: { ...mesh, sequence } } } }] });
    const sequenceFaults: string[] = [];
    for (const [sequence, detail] of [[false, ' is false, not an object'], [{ count: 2, setup: null }, ': setup is null, not a frame of the 2']] as const) {
      sequenceFaults.push(...expectRefusal(series(sequence), `skins[0] "default".attachments["panel"]["cloth"].sequence${detail}`));
    }
    const omitted = readModel(JSON.stringify({ ...base, ...versions[0], ...series({ count: 2 }) }));
    if (omitted.skins[0].attachments.panel.cloth.sequenceSetup !== 0) sequenceFaults.push('an omitted setup did not select frame zero');
    say('CO70_AN_INVALID_MESH_SEQUENCE_OR_FRAME_IS_NOT_AN_OMISSION', sequenceFaults.length === 0,
      probeDetail(sequenceFaults.length === 0, sequenceFaults, 'omitted setup reads frame zero, a boolean series and explicit null frame refused by path in /1, /2 and /3'),
      'issue #1944: the raw pose uses the declared sequence frame even when no UV lookup runs');

    const malformed = expectRefusal({ constraints: [{ ...physics, name: { toString: null } }] },
      'constraints[0]: name is {"toString":null}, not a non-empty string');
    say('CO71_MALFORMED_CONSTRAINT_NAME_KEEPS_THE_READER_REFUSAL', malformed.length === 0,
      probeDetail(malformed.length === 0, malformed, 'a name object with no callable toString refused as CoreInputError by field in /1, /2 and /3'),
      'issue #1944: building a label by coercing a malformed name can throw before the collected reader problems are reported');

    const own: string[] = [];
    for (const name of ['__proto__', 'constructor', 'panel']) {
      for (const setup of ['__proto__', 'constructor', 'cloth']) {
        const doc = readModel(JSON.stringify({
          ...base, ...versions[0], slots: [{ ...slot, name, setup }],
          skins: [{ ...skin, attachments: { [name]: { [setup]: mesh } } }],
        }));
        const tables = doc.skins[0].attachments;
        if (!Object.hasOwn(tables, name) || !Object.hasOwn(tables[name], setup)) own.push(`${name}/${setup} lost an own key`);
        for (const view of [doc, underSkin(doc, 'default'), underNoSkin(doc)]) {
          const shown = shownAttachment(view, doc.slots[0]);
          if (!shown || !('record' in shown) || shown.record.kind !== 'mesh') own.push(`${view.skin} missed ${name}/${setup}`);
          for (const absent of ['__proto__', 'constructor', 'toString']) {
            if (absent !== setup && shownAttachment(view, doc.slots[0], absent) !== null) own.push(`${view.skin} invented ${name}/${absent}`);
          }
        }
      }
    }
    say('CO76_SKIN_TABLES_RESOLVE_ONLY_DECLARED_SLOT_AND_PLACEHOLDER_KEYS', own.length === 0,
      probeDetail(own.length === 0, own, 'nine slot and placeholder pairs retained as own keys across merged, default and unset skin views'),
      'a prototype setter can hide a declared mesh from enumeration and an inherited member can appear to fill a missing placeholder');

    const links: string[] = [];
    for (const source of ['__proto__', 'constructor']) {
      const link = { kind: 'linkedmesh', skin: skin.name, slot: slot.name, source, timelines: true };
      const linked = (table: object) => ({ skins: [{ ...skin, attachments: { panel: { cloth: link, ...table } } }] });
      links.push(...expectRefusal(linked({}),
        `skins[0] "default".attachments["panel"]["cloth"]: the linked mesh's source "${source}" is not in skin "default" slot "panel"`));
      for (const version of versions) {
        const why = refusal(version, linked({ [source]: mesh }));
        if (why !== '') links.push(`${version.spec} refused declared source "${source}": ${why}`);
      }
    }
    say('CO77_LINKED_MESH_SOURCES_MUST_BE_OWN_ATTACHMENTS', links.length === 0,
      probeDetail(links.length === 0, links, 'declared sources resolve and missing sources are refused by name in /1, /2 and /3'),
      'a prototype member is neither a mesh nor a declaration of another attachment kind');

    const target = (keys: unknown[]) => ({ name: 'arm', timelines: [{ name: 'translatex', keys }] });
    const key = { time: 0, value: 2 };
    const keysAt = 'animations[0] "turn".bones[0] "arm".timelines[0] "translatex".keys';
    const times = expectRefusal({ animations: [{ ...animation, bones: [target([key, key])] }] },
      `${keysAt}[1]: time 0 is not after the key before it — the writer refuses key times that do not strictly increase`);
    times.push(...expectRefusal({ animations: [{ ...animation, bones: [target(Array(1))] }] }, `${keysAt}[0] is not an object`));
    const near = (time: number) => ({ ...animation, bones: [target([{ ...key, time: 1 }, { ...key, time }])] });
    const collapsed = 1 + 2 ** -26;
    times.push(...expectRefusal({ animations: [near(collapsed)] },
      `${keysAt}[1]: time ${collapsed} stores as 1, expected a float32 time after the previous key's 1`));
    const adjacent = 1 + 2 ** -23;
    for (const version of versions) {
      const why = refusal(version, { animations: [near(adjacent)] });
      if (why !== '') times.push(`${version.spec} refused adjacent float32 times: ${why}`);
    }
    const keyedSlot = { name: slot.name, timelines: [] };
    const repeated = { ...animation, bones: [target([key]), target([{ ...key, value: 4 }])], slots: [keyedSlot, keyedSlot] };
    const timelines = readModel(JSON.stringify({ ...base, ...versions[0], animations: [repeated] })).animations[0].timelines;
    if (timelines.bones.map((b) => b.timelines[0].keys[0].values[0]).join() !== '2,4' || timelines.slots.length !== 2) {
      times.push('a repeated target was dropped or reordered');
    }
    say('CO78_REPEATED_TARGETS_SURVIVE_WHILE_REPEATED_TIMES_ARE_REFUSED', times.length === 0,
      probeDetail(times.length === 0, times, 'repeated bone and slot targets retained, adjacent float32 times retained, equal and collapsed times and a hole serialized as null refused by index'),
      'the reader must preserve both entries for the different slider and track rules exercised by RP29 and RP69');

    const numbers: string[] = [];
    for (const value of [NaN, Infinity, -Infinity, Number.MAX_VALUE, -Number.MAX_VALUE, -0, 1.1234567]) {
      const expected = Number.isFinite(value) ? value || 0 : null;
      if (!Object.is(rawNumber(value), expected) || !Object.is(gridRound(value), value === 1.1234567 ? 1.123457 : expected)) {
        numbers.push(`${value} read as raw ${rawNumber(value)}, grid ${gridRound(value)}`);
      }
    }
    say('CO79_GRID_ROUNDING_KEEPS_FINITE_EXTREMES_FINITE', numbers.length === 0,
      probeDetail(numbers.length === 0, numbers, 'both finite extremes retained, non-finite inputs read as null, signed zero normalized and an ordinary fraction rounded'),
      'multiplication by a million can overflow on a value already integral, turning a finite coordinate into null in the serialized dump');

    const diagnostics: string[] = [];
    for (const [index, field, kind] of [
      [0, 'attachments[0]', 'skin'],
      [1, 'attachments[0].slots[0]', 'slot'],
      [2, 'attachments[0].slots[0].attachments[0]', 'attachment'],
    ] as const) {
      const names: unknown[] = [skin.name, slot.name, slot.setup];
      names[index] = { toString: null };
      const attachments = [{ name: names[0], slots: [{ name: names[1], attachments: [{ name: names[2], deform: [] }] }] }];
      diagnostics.push(...expectRefusal({ animations: [{ ...animation, attachments }] }, `animations[0] "turn".${field} names no ${kind}`));
    }
    const later = { ...animation, constraints: { ...animation.constraints, ik: [{ name: 'missing', keys: [{ time: 0 }] }] } };
    const diagnostic = refusal(versions[0], { animations: [null, later] });
    if (diagnostic !== 'the model document: 2 problem(s): animations[0] is not an object; animations[1] "turn".constraints.ik[0]: "missing" is not a ik constraint of this document') {
      diagnostics.push(`later constraint diagnostic: ${diagnostic}`);
    }
    say('CO80_MALFORMED_ANIMATIONS_KEEP_THEIR_ORIGINAL_DIAGNOSTIC_PATHS', diagnostics.length === 0,
      probeDetail(diagnostics.length === 0, diagnostics, 'three malformed deform names and a missing constraint after a null row retain their field paths'),
      'coercion can throw before a name is checked, and skipping a bad row can hide the next animation’s constraint errors');
  }

  // --- CO02: the core dump poses the setup bones and names every block it leaves out --
  if (parent) {
    const probes: string[] = [...buildProblems];
    let detail = '';
    if (free !== null) {
      const modelPath = join(free.out, MODEL_DOCUMENT_FILE);
      const outs = ['a', 'b'].map((x) => join(work, `core-${x}.json`));
      for (const out of outs) {
        // With the build's atlas (issue #967): the page UVs read the layout the model does not carry.
        const run = runOracle(['dump', '--core', modelPath, '--atlas', join(free.out, 'skeleton.atlas'), '--out', out]);
        if (run.status !== 0) probes.push(`dump --core exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
      }
      const same = outs.every((o) => existsSync(o)) && readFileSync(outs[0]).equals(readFileSync(outs[1]));
      if (!same) probes.push('two core dumps of one document differ in their bytes, or one was not written');
      let doc: OracleDocument | null = null;
      try {
        doc = existsSync(outs[0]) ? asOracleDocument(JSON.parse(readFileSync(outs[0], 'utf8')), outs[0]) : null;
      } catch (err) {
        probes.push(`the core dump is not a readable document: ${(err as Error).message}`);
      }
      if (doc !== null) {
        if (doc.dumper !== CORE_DUMPER) probes.push(`dumper is ${JSON.stringify(doc.dumper)}`);
        const rows = doc.setup.bones ?? [];
        if (JSON.stringify(rows.map((r) => r[0])) !== JSON.stringify(free.model.bones.map((b) => b.name))) probes.push('setup.bones is not every bone in the document\'s order');
        if (JSON.stringify(rows.map((r) => r[8])) !== JSON.stringify(free.model.bones.map((b) => b.parent ?? null))) probes.push('a setup row\'s parent is not the document\'s');
        if (rows.some((r) => r[7] !== 1)) probes.push('a bone of a rig with no skin-required bone reads inactive');
        if (JSON.stringify((doc.setup.slots ?? []).map((r) => r[0])) !== JSON.stringify(free.model.slots.map((x) => x.name))) probes.push('setup.slots is not every slot in the document\'s order');
        const nulls = ORACLE_BLOCKS.filter((b) => blockOf(doc as OracleDocument, b) === null);
        const named = (doc.absent ?? []).map((x) => x[0]);
        if (JSON.stringify(nulls) !== JSON.stringify(NOT_ADMITTED.map((x) => x[0])) || JSON.stringify(named) !== JSON.stringify(nulls)) {
          probes.push(`absent blocks [${nulls.join(', ')}], named [${named.join(', ')}], not the ${NOT_ADMITTED.length} the core has not admitted`);
        }
        if (JSON.stringify(doc.bones) !== JSON.stringify(free.model.bones.map((b) => b.name)) || JSON.stringify(doc.slots) !== JSON.stringify(free.model.slots.map((s) => [s.name, s.bone]))) probes.push('the rosters are not the document\'s');
        detail = `${free.name}: ${statSync(outs[0]).size}-byte dump twice to the byte, ${rows.length} setup bone(s) and ${(doc.setup.slots ?? []).length} setup slot(s) in order, ${nulls.length} block(s) null and each named in \`absent\``;
      }
      let heldDetail = NOTHING_HELD;
      if (held !== null) {
        const constrained = coreDump(held.model, { phase: 'grid', samples: ORACLE_DEFAULT_SAMPLES, skin: 'all', physics: 'none', dt: null });
        const why = constrained.absent?.find((x) => x[0] === 'setup.bones')?.[1] ?? '';
        const kinds = [...new Set(held.model.constraints.map((c) => c.kind))];
        if (constrained.setup.bones !== null || !kinds.every((k) => why.includes(`${k} ×`))) probes.push(`${held.name} (${kinds.join(', ')}) was posed, or left out without naming its kinds: ${JSON.stringify(why)}`);
        heldDetail = `; ${held.name}'s bones left out naming ${kinds.join(', ')}`;
      }
      const refusals: Array<[string, string[], string]> = [
        // Since issue #932 the core poses one skin by name; a skin the model does not declare is refused as spine-core's dump refuses it.
        ['a skin the document does not declare', ['--skin', 'nosuch'], '--skin "nosuch": no such skin; this document declares ['],
        ['a second path', [free.out], 'takes the model document and no other path'],
        ['a missing document', [], 'no such file'],
      ];
      for (const [label, extra, expected] of refusals) {
        const out = join(work, `refused-${label.replace(/\W+/g, '-')}.json`);
        const run = runOracle(['dump', '--core', label === 'a missing document' ? join(work, 'none.json') : modelPath, '--out', out, ...extra]);
        if (run.status !== 2 || !run.stderr.includes(expected) || existsSync(out)) probes.push(`${label}: exit ${run.status}, ${existsSync(out) ? 'a file written' : 'nothing written'}, stderr ${JSON.stringify(run.stderr.trim().slice(0, 160))}`);
      }
      detail += `${heldDetail}; ${refusals.length} bad inputs exit 2 by name with nothing written`;
    }
    const ok = probes.length === 0;
    say(
      'CO02_THE_CORE_DUMP_POSES_THE_SETUP_BONES_AND_NAMES_EVERY_BLOCK_IT_LEAVES_OUT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #925: the second dumper writes the oracle\'s document and says what it does not pose — a block the core has not admitted is `null` and named with its construct, never a value, and a rig whose setup the runtime poses with constraints applied has no setup bones from a core that has not admitted them',
    );
  }

  // --- CO03: compare SKIPs a block one side leaves out and refuses one neither carries --
  if (parent) {
    const probes: string[] = [];
    let detail = '';
    if (free !== null) {
      const spine = dumpSkeleton(loadOracleData(readFileSync(join(free.out, 'skeleton.json'), 'utf8'), readFileSync(join(free.out, 'skeleton.atlas'), 'utf8'), free.out), { phase: 'grid', samples: 2, skin: 'all', physics: 'none', dt: null });
      const tol = { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
      const partial = (from: OracleDump): OracleDocument => ({
        ...from,
        dumper: 'a partial twin',
        absent: [['setup.slots', 'planted'], ['animations', 'planted']],
        setup: { ...from.setup, slots: null },
        animations: null,
      });
      const twin = partial(spine);
      const c = compareDumps(spine, twin, tol);
      const skipped = c.skipped.map((s) => s.slice(0, s.indexOf(':')));
      if (!c.identical || JSON.stringify(skipped) !== JSON.stringify(['setup.slots', 'animations']) || !c.skipped.every((s) => s.includes('not produced by a partial twin — planted'))) probes.push(`a twin with two blocks left out read ${c.identical ? 'IDENTICAL' : `DIFF (${c.first})`}, skipping [${c.skipped.join(' | ')}]`);
      if (c.rows.length !== 1 || c.boneSamples !== spine.setup.bones.length) probes.push(`the skipped animations were counted: ${c.rows.length} row(s), ${c.boneSamples} bone-sample(s)`);
      // A difference inside a block the other side left out is not compared; one inside a carried block still is.
      const hidden = JSON.parse(JSON.stringify(spine)) as OracleDump;
      hidden.setup.slots.forEach((s) => (s[2] = 0.123));
      if (!compareDumps(hidden, twin, tol).identical) probes.push('a colour planted in setup.slots, which the twin leaves out, was compared');
      const moved = JSON.parse(JSON.stringify(twin)) as OracleDocument;
      const rows = moved.setup.bones ?? [];
      const target = rows[rows.length - 1];
      target[1] = (target[1] ?? 0) + 0.001;
      const m = compareDumps(spine, moved, tol);
      if (m.identical || !(m.first ?? '').includes(`bone "${target[0]}"`)) probes.push(`a bone moved 0.001 in a carried block read ${m.identical ? 'IDENTICAL' : m.first}`);
      let both = '';
      try {
        compareDumps(twin, twin, tol);
      } catch (err) {
        both = err instanceof OracleInputError ? err.message : `not an OracleInputError: ${(err as Error).message}`;
      }
      if (!both.includes('setup.slots is absent from both documents')) probes.push(`a block absent from both read ${both === '' ? 'a comparison' : JSON.stringify(both)}`);
      const readErr = (v: unknown): string => {
        try {
          asOracleDocument(v, 'plant');
          return '';
        } catch (err) {
          return (err as Error).message;
        }
      };
      if (!readErr({ ...twin, absent: [['animations', 'planted']] }).includes('setup.slots is null and the absent list does not say why')) probes.push('a null block the absent list does not name was read');
      if (!readErr({ ...twin, absent: [...(twin.absent ?? []), ['bones', 'planted']] }).includes('names bones, which is present')) probes.push('an absent list naming a present block was read');
      if (readErr(spine) !== '') probes.push(`a spine-core dump with no absent key was refused: ${readErr(spine)}`);
      let strict = '';
      try {
        asOracleDump(JSON.parse(JSON.stringify(twin)), 'plant');
      } catch (err) {
        strict = (err as Error).message;
      }
      if (!strict.includes('animations is not a list')) probes.push('asOracleDump, the full-document reader, took a document with a null block');
      // Through the command: exit 0 with the SKIP lines, and exit 2 on a block neither carries.
      const pa = join(work, 'spine.json');
      const pb = join(work, 'twin.json');
      writeFileSync(pa, `${JSON.stringify(spine)}\n`);
      writeFileSync(pb, `${JSON.stringify(twin)}\n`);
      const run = runOracle(['compare', pa, pb]);
      const lines = run.stdout.trim().split('\n');
      const last = lines[lines.length - 1] ?? '';
      if (run.status !== 0 || !lines.includes('  SKIP  setup.slots: not produced by a partial twin — planted') || !last.startsWith('IDENTICAL') || !last.includes('2 block(s) SKIPPED, not compared: setup.slots, animations')) probes.push(`compare exited ${run.status}, last line ${JSON.stringify(last)}`);
      const twice = runOracle(['compare', pb, pb]);
      if (twice.status !== 2 || !twice.stderr.includes('absent from both documents')) probes.push(`compare of the twin with itself exited ${twice.status}: ${JSON.stringify(twice.stderr.trim())}`);
      detail = `${free.name}'s spine-core dump against a twin leaving setup.slots and animations out: IDENTICAL over ${c.boneSamples} bone-sample(s) with both SKIPped by name and uncounted; a colour planted in the skipped block not compared, a bone moved 0.001 in the carried one named; a block neither carries refused, in-process and exit 2; a null block the absent list does not name, and a name that is not null, refused; \`compare\` prints \`${last}\``;
    } else probes.push(...buildProblems);
    const ok = probes.length === 0;
    say(
      'CO03_COMPARE_SKIPS_A_BLOCK_ONE_SIDE_LEAVES_OUT_AND_REFUSES_ONE_NEITHER_CARRIES',
      ok,
      probeDetail(ok, probes, detail),
      'issue #380 §4: a row is judged only on constructs admitted, and a construct one side does not produce prints SKIP by name and counts as not run — never a pass. Absent on both sides there is nothing to hold it to, which is an error and not a vacuous IDENTICAL',
    );
  }

  // --- CO04: the core imports nothing from spine-core and nothing impure --
  if (parent) {
    const probes: string[] = [];
    const population = srcPopulation(root);
    const live = coreTreeProblems(population);
    probes.push(...live);
    const coreFiles = [...population.keys()].filter((p) => p.startsWith('src/core/'));
    const base = population.get('src/core/index.ts') ?? '';
    const plants: Array<[string, string, boolean]> = [
      ['a value import of the runtime', `${base}\nimport { Skeleton } from '@esotericsoftware/spine-core';\n`, true],
      ['a type import of the runtime', `${base}\nimport type { Skeleton } from '@esotericsoftware/spine-core';\n`, true],
      ['a dynamic import of the runtime', `${base}\nconst late = import('@esotericsoftware/spine-core');\n`, true],
      ['a child process', `${base}\nimport { spawnSync } from 'node:child_process';\n`, true],
      ['a clock', `${base}\nconst at = Date.now();\n`, true],
      ['a module outside src/', `${base}\nimport { r } from '../../tools/pose_oracle.ts';\n`, true],
      ['the compiler\'s evaluator', `${base}\nimport { computeWorldTransforms } from '../transform.ts';\n`, true],
      ['a src module that links the runtime', `${base}\nimport { validate } from '../validate.ts';\n`, true],
      ['the runtime named in a comment', `${base}\n// not '@esotericsoftware/spine-core', and not Date.now()\n`, false],
    ];
    for (const [label, text, fires] of plants) {
      const planted = new Map(population);
      planted.set('src/core/index.ts', text);
      const raised = coreTreeProblems(planted).length - live.length;
      if (fires ? raised < 1 : raised !== 0) probes.push(`${label}: ${raised} problem(s) raised`);
    }
    const reached = [...population.keys()].filter((p) => !p.startsWith('src/core/') && coreTreeProblems(new Map([...population].filter(([k]) => k !== p))).some((x) => x.includes(`${p} is imported by the core`)));
    const ok = probes.length === 0;
    say(
      'CO04_THE_CORE_IMPORTS_NOTHING_FROM_SPINE_CORE_AND_NOTHING_IMPURE',
      ok,
      probeDetail(ok, probes, `${coreFiles.length} file(s) under src/core/, read off the disk, and the src/ module(s) they reach by value [${reached.join(', ')}]: no import of the runtime package as a value or a type, nor of src/transform.ts, no child process, network, file system or clock module, no clock, randomness or process call, nothing outside src/; ${plants.length - 1} plants each raise a problem and the runtime named in a comment raises none`),
      'issue #925 and the design\'s §3: the core is the second dumper only while it does not link the first, and `src/` is pure. CUR07 reads the files directly in src/ through git and so sees neither this directory nor an uncommitted file; this reads the directory off the disk, follows the core\'s value imports into src/, and holds the three link points CUR07 names apart from it',
    );
  }

  // --- CO21: the compiler's path lengths are the core's table, and it is the runtime's -----
  //
  // Issue #1015: `pathCurveLengths` in `src/compile.ts` used to be a second copy of the
  // core's curve table, and now calls it (`curveLengthTable`). What holds the one
  // computation is the runtime's own `PathConstraint.curves`: one loaded skeleton
  // whose path attachment is given each chain of a seeded population in turn, open
  // and closed, one to six curves, and posed. Both the core's table on the
  // constraint's own world chain and the compiler's entry on the same points must
  // read every entry exactly (`Object.is`). The plants are the two readings the
  // spelling guards against: a running total restarted per curve, and one entry a
  // single ulp away, which only a comparison at tolerance 0 can see.
  if (parent) {
    const probes: string[] = [];
    const json = {
      skeleton: {},
      bones: [{ name: 'root' }, { name: 'rider', parent: 'root' }],
      slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
      skins: [{ name: 'default', attachments: { track: { track: { type: 'path', vertexCount: 6, vertices: [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5], lengths: [1, 2] } } } }],
      constraints: [{ name: 'ride', type: 'path', bones: ['rider'], slot: 'track' }],
    };
    const posed = new Skeleton(new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData(json));
    posed.setupPose();
    const constraint = posed.findConstraint('ride', PathConstraint);
    const attachment = constraint?.slot.appliedPose.attachment;
    type Table = (chain: readonly number[], curveCount: number) => number[];
    const restarted: Table = (chain, count) => curveLengthTable(chain, count).map((v, i, all) => (i === 0 ? v : v - all[i - 1]));
    const ulpOff: Table = (chain, count) => curveLengthTable(chain, count).map((v, i) => (i === count - 1 ? v + Math.abs(v) * Number.EPSILON : v));
    const CHAINS = 100000;
    const PLANT_CHAINS = 1000;
    let chains = 0;
    let curves = 0;
    let open = 0;
    const off = { core: 0, compiler: 0, restarted: 0, ulpOff: 0 };
    const firstOff: string[] = [];
    if (constraint === null || !(attachment instanceof PathAttachment)) probes.push('the hand-written path skeleton did not load a path constraint over a path attachment');
    else {
      attachment.constantSpeed = true;
      const rnd = seededRandom(1015);
      for (let n = 0; n < CHAINS; n++) {
        const closed = rnd() < 0.5;
        const count = 1 + Math.floor(rnd() * 6);
        const vertexCount = closed ? 3 * count : 3 * (count + 1);
        const vertices = new Float32Array(2 * vertexCount);
        for (let i = 0; i < vertices.length; i++) vertices[i] = rnd() * 1000 - 500;
        attachment.closed = closed;
        attachment.vertices = vertices;
        attachment.worldVerticesLength = 2 * vertexCount;
        attachment.lengths = new Array<number>(vertexCount / 3).fill(0);
        posed.updateWorldTransform(Physics.none);
        // The chain the constraint measured: knot, handle, handle, knot …, `3 · count + 1` points.
        const world = Array.from(constraint.world.slice(0, 6 * count + 2));
        const runtime = Array.from(constraint.curves.slice(0, count));
        const pairs: Array<[number, number]> = [];
        for (let i = 0; i + 1 < world.length; i += 2) pairs.push([world[i], world[i + 1]]);
        const readings: Array<[keyof typeof off, number[]]> = [
          ['core', curveLengthTable(world, count)],
          ['compiler', pathCurveLengths(pairs)],
          ...(n < PLANT_CHAINS ? ([['restarted', restarted(world, count)], ['ulpOff', ulpOff(world, count)]] as Array<[keyof typeof off, number[]]>) : []),
        ];
        for (const [which, got] of readings) {
          if (got.length === count && got.every((v, i) => Object.is(v, runtime[i]))) continue;
          off[which]++;
          if ((which === 'core' || which === 'compiler') && firstOff.length < 3) {
            firstOff.push(`${which}, chain ${n} (${closed ? 'closed' : 'open'}, ${count} curve(s)): [${got.join(', ')}] where PathConstraint.curves holds [${runtime.join(', ')}]`);
          }
        }
        chains++;
        curves += count;
        if (!closed) open++;
      }
    }
    probes.push(...firstOff);
    if (off.core > 0) probes.push(`the core's table read ${off.core} of ${chains} chain(s) differently from the runtime's`);
    if (off.compiler > 0) probes.push(`the compiler's pathCurveLengths read ${off.compiler} of ${chains} chain(s) differently from the runtime's`);
    if (off.restarted === 0) probes.push(`a running total restarted per curve read every one of ${PLANT_CHAINS} chain(s) as the runtime does, so the comparison cannot see it`);
    if (off.ulpOff === 0) probes.push(`a last entry one ulp off read every one of ${PLANT_CHAINS} chain(s) as the runtime does, so the comparison is not at tolerance 0`);
    probes.push(...floorProbes([[chains, CHAINS, `${chains} chain(s) were posed`], [open, 1, `${open} of them open`], [chains - open, 1, `${chains - open} of them closed`]], 'a population that posed fewer chains than it states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO21_THE_COMPILERS_PATH_LENGTHS_ARE_THE_CORES_TABLE_AND_READ_AS_PATHCONSTRAINT_CURVES_ON_A_SEEDED_POPULATION',
      ok,
      probeDetail(ok, probes, `${chains} seeded chain(s) (${open} open, ${chains - open} closed, ${curves} curve(s)) posed through spine-core's PathConstraint at constant speed: the core's curveLengthTable on the constraint's own world chain and the compiler's pathCurveLengths on the same points read every entry of PathConstraint.curves exactly; on the first ${PLANT_CHAINS}, a total restarted per curve read ${off.restarted} chain(s) off and a last entry one ulp away ${off.ulpOff}`),
      'issue #1015: the compiler measured an omitted `lengths` with its own copy of the table the core walks. It now calls the core\'s, and the runtime is what both are held to — over a population rather than the two fixtures PS67/PS68 read, at tolerance 0, the compiler\'s entry included',
    );
  }

  // --- CO22: a sequence's frame names, against the loader's own Sequence ----------------
  //
  // Issue #1015: `sequenceFrameRegion` in `src/compile.ts` and A08's walk
  // (`attachmentRegionLookups` in `src/validate.ts`) each spelled the frame name
  // out, and both now call the core's `frameRegionName`. None of the recipes calls
  // the compiler's (no gallery rig or corpus export declares a sequence), so the
  // cases are direct: per `start` × `digits` (each also left unstated), a skeleton
  // whose region declares a 64-frame series is LOADED by spine-core — its atlas
  // holding every frame the loader asks for — and the series the loader built
  // answers `getPath` for every frame. The defaults are read off that series, not
  // stated here. Plants: the padding one digit wide, and an unstated `start` read
  // as 0.
  if (parent) {
    const probes: string[] = [];
    const STARTS: ReadonlyArray<number | undefined> = [undefined, -10, -3, -1, 0, 1, 2, 5, 9, 10, 99, 100, 999, 1000, 12345];
    const DIGITS: ReadonlyArray<number | undefined> = [undefined, 0, 1, 2, 3, 4, 6, 10];
    const FRAMES = 64;
    const stem = 'art';
    let cases = 0;
    let loads = 0;
    const off = { compiler: 0, core: 0, a08: 0, widePadding: 0, startZero: 0 };
    const firstOff: string[] = [];
    const defaults = new Set<string>();
    for (const start of STARTS) {
      for (const digits of DIGITS) {
        const sequence: { count: number; start?: number; digits?: number } = { count: FRAMES };
        if (start !== undefined) sequence.start = start;
        if (digits !== undefined) sequence.digits = digits;
        const named: string[] = [];
        for (let i = 0; i < FRAMES; i++) {
          const frame = String((start ?? 1) + i);
          named.push(`${stem}${frame.padStart(digits ?? 0, '0')}`);
        }
        const atlasText = `page.png\nsize: 1024,1024\n${named.map((name, i) => `${name}\nbounds: ${(i % 32) * 8},${Math.floor(i / 32) * 8},8,8\n`).join('')}`;
        const json = {
          skeleton: {},
          bones: [{ name: 'root' }],
          slots: [{ name: 's', bone: 'root', attachment: stem }],
          skins: [{ name: 'default', attachments: { s: { [stem]: { width: 8, height: 8, sequence } } } }],
        };
        let series: Sequence | null = null;
        try {
          const loaded = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(json).defaultSkin?.getAttachment(0, stem);
          series = loaded instanceof RegionAttachment ? loaded.sequence : null;
        } catch (err) {
          probes.push(`start ${String(start)}, digits ${String(digits)}: spine-core refused the skeleton — ${(err as Error).message}`);
          continue;
        }
        if (series === null) {
          probes.push(`start ${String(start)}, digits ${String(digits)}: the loaded region carries no sequence`);
          continue;
        }
        loads++;
        if (start === undefined && digits === undefined) defaults.add(`start ${series.start}, digits ${series.digits}`);
        const rigSeq = { count: FRAMES, ...(start !== undefined ? { start } : {}), ...(digits !== undefined ? { digits } : {}) };
        const coreSeries = { count: FRAMES, start: series.start, digits: series.digits, setup: 0 };
        const a08 = attachmentRegionLookups(sequence, stem);
        for (let i = 0; i < FRAMES; i++) {
          const want = series.getPath(stem, i);
          cases++;
          const readings: Array<[keyof typeof off, string | undefined]> = [
            ['compiler', sequenceFrameRegion(stem, rigSeq, i)],
            ['core', frameRegionName(stem, coreSeries, i)],
            ['a08', a08?.[i]],
            ['widePadding', frameRegionName(stem, { ...coreSeries, digits: coreSeries.digits + 1 }, i)],
            ['startZero', sequenceFrameRegion(stem, { ...rigSeq, start: rigSeq.start ?? 0 }, i)],
          ];
          for (const [which, got] of readings) {
            if (got === want) continue;
            off[which]++;
            if ((which === 'compiler' || which === 'core' || which === 'a08') && firstOff.length < 3) firstOff.push(`${which}, start ${String(start)}, digits ${String(digits)}, frame ${i}: ${JSON.stringify(got)} where Sequence.getPath gives ${JSON.stringify(want)}`);
          }
        }
        if (a08 === null || a08.length !== FRAMES) probes.push(`start ${String(start)}, digits ${String(digits)}: A08's walk predicts ${a08 === null ? 'nothing' : `${a08.length} lookup(s)`} for a ${FRAMES}-frame series`);
      }
    }
    probes.push(...firstOff);
    for (const which of ['compiler', 'core', 'a08'] as const) if (off[which] > 0) probes.push(`${which} named ${off[which]} of ${cases} frame(s) otherwise than Sequence.getPath`);
    if (off.widePadding === 0) probes.push('a padding one digit wider named every frame as the loader does, so the comparison cannot see the padding');
    if (off.startZero === 0) probes.push('an unstated start read as 0 named every frame as the loader does, so the comparison cannot see the default');
    probes.push(...floorProbes([[cases, STARTS.length * DIGITS.length * FRAMES, `${cases} frame(s) were compared`]], 'a run that compared fewer cases than the grid states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO22_A_SEQUENCES_FRAME_NAMES_ARE_THE_LOADERS_IN_THE_COMPILER_THE_CORE_AND_A08',
      ok,
      probeDetail(ok, probes, `${loads} skeleton(s) loaded by spine-core, ${STARTS.length} start(s) × ${DIGITS.length} digit count(s) × ${FRAMES} frame(s) = ${cases} case(s) (the loader's defaults read off its own series: ${[...defaults].join('; ')}): the compiler's sequenceFrameRegion, the core's frameRegionName and A08's walk name every frame as Sequence.getPath does; padding one digit wider read ${off.widePadding} off and an unstated start read as 0 ${off.startZero}`),
      'issue #1015: three spellings of one name — the compiler\'s, A08\'s and the core\'s — became one function, and no recipe reaches the compiler\'s, so the loader is asked directly; the defaults are measured off the series it builds rather than stated beside it',
    );
  }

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

  // --- CO24: the compiler binds through the runtime's matrices, so a bound point poses where it was authored ---
  //
  // Issue #1021: every point the compiler binds from a world position — a bone's
  // origin under its parent, a region's centre, a mesh vertex in each influence —
  // is `toBoneLocal` of `computeWorldTransforms`, spelled in float32, and the
  // runtime poses it back through its own setup matrix. The two arithmetics
  // differed in the last bits (Math.PI against 3.1415927, the rotation-only frame,
  // radians to degrees by division), and an unrotated root alone shows it: the
  // runtime reads its `b` as −2.3e-8, so a point 256 units up was bound 5.9e-6
  // off before the spelling. Measured from inside `compile` on the 19 recipes, the
  // old arithmetic left gallery/look's bound points up to 8.6e-5 off, the runtime's
  // put every one at the float32 floor. This holds the claim on a seeded
  // population: per rig, the compiler's setup transforms read bit for bit as
  // spine-core's setup pose of the same bones (all five modes, roots at 0 and
  // turned, scaled, sheared and reflecting), and every point bound through them,
  // spelled as the file holds it (a double-held decimal for bones and regions, a
  // float32 for mesh vertices), poses no farther from where it was authored than
  // the spelling of the exact runtime inverse does — the float32 floor. Plants:
  // the old arithmetic, and the middle row of the card (the runtime's constant and
  // degree turn with the rotation-only frame kept), each through a copy of the
  // evaluator.
  if (parent) {
    const probes: string[] = [];
    const RIGS = 2000;
    const POINTS = 4;
    const draw = seededRandom(1021);
    const MODES = ['normal', 'normal', 'normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'] as const;
    type ProbeBone = { name: string; parent?: string; x?: number; y?: number; rotation?: number; scaleX?: number; scaleY?: number; shearX?: number; shearY?: number; inherit?: string };
    type Evaluated = ReadonlyMap<string, { a: number; b: number; c: number; d: number; worldX: number; worldY: number }>;
    const OLD_ARITHMETIC: WorldArithmetic = { radiansPerDegree: Math.PI / 180, degreesOf: (radians) => radians / (Math.PI / 180), rotationOnlyFrame: true };
    const MIDDLE_ARITHMETIC: WorldArithmetic = { radiansPerDegree: 3.1415927 / 180, degreesOf: (radians) => radians * (180 / 3.1415927), rotationOnlyFrame: true };
    const through = (arithmetic: WorldArithmetic) => (bones: readonly ProbeBone[]): Evaluated =>
      worldTransforms(bones.map((b) => ({ name: b.name, parent: b.parent, x: b.x, y: b.y, rotation: b.rotation, scaleX: b.scaleX, scaleY: b.scaleY, shearX: b.shearX, shearY: b.shearY, inheritMode: b.inherit })), null, modeMatrix, arithmetic);
    const evaluators: Array<[string, (bones: readonly ProbeBone[]) => Evaluated]> = [
      ['the compiler', (bones) => computeWorldTransforms(bones)],
      ['the old arithmetic, planted', through(OLD_ARITHMETIC)],
      ['the middle row, planted', through(MIDDLE_ARITHMETIC)],
    ];
    const tally = evaluators.map(() => ({ bonesOff: 0, pointsFarther: 0, worst: 0 }));
    let bones = 0;
    let points = 0;
    let floorWorst = 0;
    let plainRoots = 0;
    const firstOff: string[] = [];
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)];
    for (let rig = 0; rig < RIGS; rig++) {
      const count = 1 + Math.floor(draw() * 6);
      const spec: ProbeBone[] = [];
      for (let i = 0; i < count; i++) {
        const bone: ProbeBone = { name: `b${i}` };
        if (i > 0) {
          bone.parent = `b${Math.floor(draw() * i)}`;
          const mode = pick(MODES);
          if (mode !== 'normal') bone.inherit = mode;
          bone.x = f32((draw() - 0.5) * 600);
          bone.y = f32((draw() - 0.5) * 600);
        }
        // A quarter of the bones unrotated, a quarter at a right angle: the frames the old arithmetic held exactly.
        const turn = draw();
        bone.rotation = turn < 0.25 ? 0 : turn < 0.5 ? pick([90, 180, -90, 270]) : f32((draw() - 0.5) * 360);
        if (draw() < 0.4) {
          bone.scaleX = f32((draw() < 0.2 ? -1 : 1) * (0.25 + draw() * 2.5));
          bone.scaleY = f32((draw() < 0.2 ? -1 : 1) * (0.25 + draw() * 2.5));
          if (draw() < 0.5) bone.shearX = f32((draw() - 0.5) * 40);
          if (draw() < 0.5) bone.shearY = f32((draw() - 0.5) * 40);
        }
        if (i === 0 && bone.scaleX === undefined) plainRoots++;
        spec.push(bone);
      }
      const data = loadOracleData(JSON.stringify({ skeleton: {}, bones: spec }), '', `the CO24 probe rig ${rig}`);
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      skeleton.updateWorldTransform(Physics.none);
      const worldPoints = spec.map(() => Array.from({ length: POINTS }, (): [number, number] => [(draw() - 0.5) * 2048, (draw() - 0.5) * 2048]));
      const evaluated = evaluators.map(([, evaluate]) => evaluate(spec));
      spec.forEach((bone, i) => {
        const runtime = skeleton.bones[i].appliedPose;
        const matrix: BoneTransform = { a: runtime.a, b: runtime.b, c: runtime.c, d: runtime.d, worldX: runtime.worldX, worldY: runtime.worldY, worldRotation: 0 };
        const det = runtime.a * runtime.d - runtime.b * runtime.c;
        bones++;
        for (const [k, worlds] of evaluated.entries()) {
          const m = worlds.get(bone.name);
          if (m === undefined) throw new Error(`CO24: ${evaluators[k][0]} gave no transform for ${bone.name}`);
          const same = m.a === runtime.a && m.b === runtime.b && m.c === runtime.c && m.d === runtime.d && m.worldX === runtime.worldX && m.worldY === runtime.worldY;
          if (!same) {
            tally[k].bonesOff++;
            if (k === 0 && firstOff.length < 3) firstOff.push(`rig ${rig} bone "${bone.name}" (${bone.inherit ?? 'normal'}, rotation ${bone.rotation}): the compiler reads [${m.a}, ${m.b}, ${m.c}, ${m.d}, ${m.worldX}, ${m.worldY}] where spine-core poses [${runtime.a}, ${runtime.b}, ${runtime.c}, ${runtime.d}, ${runtime.worldX}, ${runtime.worldY}]`);
          }
        }
        if (Math.abs(det) < 1e-9) return;
        for (const w of worldPoints[i]) {
          for (const held of [(v: number) => f32(v), (v: number) => Math.fround(f32(v))]) {
            const posedAt = (local: readonly [number, number]): number =>
              Math.hypot(held(local[0]) * runtime.a + held(local[1]) * runtime.b + runtime.worldX - w[0], held(local[0]) * runtime.c + held(local[1]) * runtime.d + runtime.worldY - w[1]);
            const floor = posedAt(toBoneLocal(matrix, w[0], w[1]));
            if (floor > floorWorst) floorWorst = floor;
            points++;
            for (const [k, worlds] of evaluated.entries()) {
              const m = worlds.get(bone.name)!;
              const distance = posedAt(toBoneLocal({ ...m, worldRotation: 0 }, w[0], w[1]));
              if (distance > tally[k].worst) tally[k].worst = distance;
              if (distance > floor) {
                tally[k].pointsFarther++;
                if (k === 0 && firstOff.length < 3) firstOff.push(`rig ${rig} bone "${bone.name}": a point authored at (${w[0]}, ${w[1]}) poses ${distance} from it, where the spelling of the runtime's own inverse poses ${floor}`);
              }
            }
          }
        }
      });
    }
    probes.push(...firstOff);
    if (tally[0].bonesOff > 0) probes.push(`the compiler's setup transforms read ${tally[0].bonesOff} of ${bones} bone(s) otherwise than spine-core's setup pose`);
    if (tally[0].pointsFarther > 0) probes.push(`${tally[0].pointsFarther} of ${points} bound point(s) pose farther from where they were authored than the float32 floor`);
    for (const k of [1, 2]) {
      if (tally[k].bonesOff === 0 || tally[k].pointsFarther === 0) probes.push(`${evaluators[k][0]} read ${tally[k].bonesOff} bone(s) off and ${tally[k].pointsFarther} point(s) past the floor, so the comparison cannot see it`);
    }
    probes.push(...floorProbes([[bones, RIGS, `${bones} bone(s) were posed`], [plainRoots, 1, `${plainRoots} root(s) with the default scale and no shear`]], 'a population that posed fewer than it states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO24_THE_COMPILER_BINDS_THROUGH_SPINE_CORES_SETUP_MATRICES_AND_A_BOUND_POINT_POSES_AT_THE_FLOAT32_FLOOR',
      ok,
      probeDetail(ok, probes, `${RIGS} seeded rig(s), ${bones} bone(s) in all five modes (${plainRoots} plain root(s)), posed at setup by spine-core: the compiler's setup transforms read every bone bit for bit, and ${points} bound point(s) — ${POINTS} per bone, each spelled as a double-held decimal and as a float32 — pose no farther from where they were authored than the float32 floor (worst ${tally[0].worst.toExponential(2)}, floor worst ${floorWorst.toExponential(2)}); the old arithmetic, planted, read ${tally[1].bonesOff} bone(s) off and ${tally[1].pointsFarther} point(s) past the floor (worst ${tally[1].worst.toExponential(2)}), the middle row ${tally[2].bonesOff} and ${tally[2].pointsFarther}`),
      'issue #1021: a binding is right when the runtime, posing the emitted rig at setup, puts each bound point where it was authored — the compiler bound through Math.PI and a rotation-only frame the runtime does not pose with, and left gallery/look\'s points up to 8.6e-5 off where the runtime\'s arithmetic leaves them at the float32 floor',
    );
  }

  // --- CO05: the gate names a skipped or refused row, and the census counts by hand --
  if (parent) {
    const probes: string[] = [...buildProblems];
    if (held !== null) {
      const row = gateBuild(held.name, held.out);
      if (row.verdict !== 'SKIP' || !(row.why ?? '').includes('constraints are not admitted')) probes.push(`${held.name} read ${row.verdict}: ${row.why}`);
    }
    const empty = join(work, 'empty-out');
    mkdirSync(empty, { recursive: true });
    const refused = gateBuild('planted', empty);
    if (refused.verdict !== 'REFUSED' || !(refused.why ?? '').includes(MODEL_DOCUMENT_FILE)) probes.push(`a build with nothing in it read ${refused.verdict}: ${refused.why}`);
    // A hand-made document: five bones, one per stated mode but the fifth, each field once.
    const bones = [
      { name: 'root', scaleX: -1 },
      { name: 'a', parent: 'root', length: 3, rotation: 360, inheritMode: 'onlyTranslation' },
      { name: 'b', parent: 'a', shearX: 1, shearY: 2, inheritMode: 'NoScale' },
      { name: 'c', parent: 'b', scaleY: 2, skinRequired: true, inheritMode: 'noRotationOrReflection' },
      { name: 'd', parent: 'root', inheritMode: 'normal' },
    ];
    const text = JSON.stringify({ spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [], skins: [{ name: 'default', bones: ['c'], constraints: {}, attachments: {} }], constraints: [], events: [], animations: [], images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 } });
    const census = censusOf(text, new Set(['root']));
    const want = { bones: 5, modes: { normal: 2, onlyTranslation: 1, noRotationOrReflection: 1, noScale: 1, noScaleOrReflection: 0 }, fields: { length: 1, scaleX: 1, scaleY: 1, shearX: 1, shearY: 1, skinRequired: 1, negativeScale: 1, rotation360: 1, reflectingParent: 2 } };
    if (JSON.stringify(census) !== JSON.stringify(want)) probes.push(`the census of the hand-made document is ${JSON.stringify(census)}, not ${JSON.stringify(want)}`);
    const active = [...activeBones(readModel(text))].sort();
    if (JSON.stringify(active) !== JSON.stringify(['a', 'b', 'c', 'd', 'root'])) probes.push(`active bones are [${active.join(', ')}]`);
    const noSkin = [...activeBones(readModel(text.replace('"bones":["c"]', '"bones":[]')))].sort();
    if (noSkin.includes('c') || noSkin.length !== 4) probes.push(`with no skin naming it, the skin-required bone reads active: [${noSkin.join(', ')}]`);
    const ok = probes.length === 0;
    say(
      'CO05_THE_GATE_NAMES_A_SKIPPED_OR_REFUSED_ROW_AND_THE_CENSUS_COUNTS_BY_HAND',
      ok,
      probeDetail(ok, probes, `${held === null ? NOTHING_HELD.slice(2) || 'no rig held back' : `${held.name} gated SKIP with its construct named`}, an empty build REFUSED naming ${MODEL_DOCUMENT_FILE}; a five-bone document made by hand counted as computed by hand — two normal, one each of three stated modes, none of the fifth, every field once, two bones under a reflecting parent; its skin-required bone active when a skin names it and inactive when none does`),
      'issue #925\'s census is what the next construct\'s probes are aimed by, so its counts are held to a document whose answer is known, and the gate\'s two non-verdicts are held to name why',
    );
  }
}
