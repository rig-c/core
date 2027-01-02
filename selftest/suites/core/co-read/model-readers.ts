import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { probeDetail } from '../../../support/report.ts';
import { coreRefusal } from '../../../support/model-probes.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { gridRound, rawNumber, readModel, shownAttachment, underNoSkin, underSkin } from '../../../../src/core/index.ts';
import { type GalleryContext } from '../context.ts';

export function runCoReadModelReaders({ parent, buildProblems, free, say, NOTHING_HELD }: GalleryContext): void {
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
}
