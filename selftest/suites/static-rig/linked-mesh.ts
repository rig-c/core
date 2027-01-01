import { LINK_GEOMETRY_IS_ENCODING } from '../../support/build-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { validate, ModelTwin } from '../../support/supplier-journal.ts';
import { SKIP_NO_LINKED_MESH } from '../../../src/validate.ts';
import type { StaticRigCaseReporter } from './static-pose.ts';
import { resolveLinkedMeshes } from '../../../src/compile/texture-attachments.ts';
import { type PendingLink } from '../../../src/compile/attachment-context.ts';
import { CompileError } from '../../../src/errors.ts';
import { type ModelMeshAttachment, type SkinTable } from '../../../src/model.ts';

export function checkLinkedMeshSourceKeys(say: StaticRigCaseReporter): void {
  // The resolver reads only the attachment kind. Use the same kind-bearing
  // sentinel for the own and inherited entries.
  const mesh = { kind: 'mesh' } as ModelMeshAttachment;
  const link: PendingLink = {
    where: 'probe link', skin: 'default', slot: 'probe', source: 'marker', skinStated: false, slotStated: false,
  };
  function lookup(table: SkinTable, keys: Partial<PendingLink> = {}): string {
    try {
      resolveLinkedMeshes([{ ...link, ...keys }], new Map([['default', table]]));
      return 'resolved';
    } catch (err) {
      return err instanceof CompileError ? `${err.code}: ${err.message}` : String(err);
    }
  }
  const inheritedSlot: SkinTable = Object.setPrototypeOf({}, { probe: { marker: mesh } });
  const inheritedSource: SkinTable[string] = Object.setPrototypeOf({}, { marker: mesh });
  const rows = [
    ['inherited slot', lookup(inheritedSlot), 'slot "probe"'],
    ['inherited source', lookup({ probe: inheritedSource }), '"source" is "marker"'],
    ...['constructor', '__proto__'].map((key) => [`missing ${key}`, lookup({ probe: {} }, { source: key }), `"source" is "${key}"`]),
  ];
  const own = lookup({ ['__proto__']: { constructor: mesh } }, { slot: '__proto__', source: 'constructor' });
  const refused = rows.every(([, result, subject]) =>
    result.startsWith('CE_COMPILE_LINKED_MESH_SOURCE_UNKNOWN:') &&
    result.includes(subject) && result.includes('holds no attachment at all'),
  );
  say(
    'S115_LINKED_MESH_RESOLUTION_REQUIRES_AN_OWN_SLOT_AND_AN_OWN_SOURCE',
    refused && own === 'resolved',
    `${rows.map(([label, result]) => `${label}: ${result.split(':')[0]}`).join('; ')}; own names: ${own}`,
    'prototype entries can look like a real slot or mesh, but only an own key declares either in the skin table',
  );
}

function runLinkedMeshCases(say: StaticRigCaseReporter): void {
  // --- S71–S75: a linked mesh forged into the artifact (issue #691) ----------
  //
  // 🔗 These are the states the COMPILER now refuses by name, measured from the
  // other side: what the gate does when such a skeleton reaches it anyway —
  // which is what a foreign file does. Three of them are thrown `Error`s inside
  // `readSkeletonData`, so they arrive as `A00_ROUNDTRIP_PARSE` reporting the
  // runtime's own sentence, naming neither the attachment that asked nor where
  // it looked. The fourth is the one the runtime is silent about.
  const meshDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
    skins: {
      default: {
        block: {
          block: {
            type: 'mesh',
            image: 'block.png',
            uvs: [0, 0, 1, 0, 1, 1, 0, 1],
            triangles: [0, 1, 2, 0, 2, 3],
            vertices: [0, 0, 12, 0, 12, 8, 0, 8],
            hull: 4,
          },
        },
        marker: { marker: { image: 'marker.png' } },
      },
    },
  });
  /** Replace slot "marker"'s only attachment with the forged map. */
  const forge = (link: Record<string, unknown>, twin?: ModelTwin): ReturnType<typeof validate> =>
    gateProbeArtifacts(meshDirs, STATIC_MOTION, (skeleton) => {
      const skins = skeleton.skins as Array<{ name: string; attachments: Record<string, Record<string, unknown>> }>;
      const table = skins.find((s) => s.name === 'default')!.attachments;
      table.marker = { marker: link };
    }, 'spine', twin);
  const parseDetail = (report: ReturnType<typeof validate>): string =>
    report.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE')?.detail ?? '(A00 did not fail)';
  const base = { type: 'linkedmesh', path: 'marker', source: 'block', slot: 'block', width: 6, height: 6 };

  const sourceGone = forge({ ...base, source: 'nowhere' });
  say(
    'S71_A_FORGED_LINK_WHOSE_SOURCE_IS_ABSENT_IS_THE_RUNTIMES_OWN_SENTENCE_AND_NOTHING_MORE',
    parseDetail(sourceGone).includes('Source mesh not found: nowhere'),
    `${parseDetail(sourceGone)} — and the sentence names no attachment, no skin and no slot, which is the whole ` +
      'reason `buildRigLinkedMesh` resolves the name before the gate sees it',
    'a thrown Error inside `readSkeletonData` is reported by A00 verbatim (`SkeletonJson.ts:434`), so the gate ' +
      'is red and an author is told which string was not found and nothing about where it was looked for',
  );

  const slotGone = forge({ ...base, slot: 'nowhere' });
  say(
    'S72_A_FORGED_LINK_WHOSE_SLOT_NAMES_NO_SLOT_IS_A_DIFFERENT_SENTENCE',
    parseDetail(slotGone).includes('Source mesh slot not found: nowhere'),
    parseDetail(slotGone),
    'the two misses are two throws at two sites (`:578` and `:434`), so a compiler that refused them under one ' +
      'message would be telling an author to look in the wrong place half the time',
  );

  const skinGone = forge({ ...base, skin: 'nowhere' });
  say(
    'S73_A_FORGED_LINK_WHOSE_SKIN_NAMES_NO_SKIN_IS_THE_THIRD',
    parseDetail(skinGone).includes('Skin not found: nowhere'),
    parseDetail(skinGone),
    'the third throw (`:431`), and the one whose default is the trap: an omitted `skin` is the DEFAULT skin ' +
      'rather than the skin the link is written in, so this is the sentence a rig with no default skin gets',
  );

  const withGeometry = forge({
    ...base,
    uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
    triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4],
    vertices: [0, 0, 6, 0, 6, 6, 0, 6, 3, 3],
    hull: 5,
    edges: [0, 2],
  }, LINK_GEOMETRY_IS_ENCODING);
  const geometryFailures = withGeometry.failures.map((f) => f.assertion);
  const linkRule = 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN';
  say(
    'S74_A_FORGED_LINK_CARRYING_ITS_OWN_GEOMETRY_IS_REFUSED_AND_A04_STILL_MEASURES_THE_SOURCES',
    geometryFailures.length === 1 &&
      geometryFailures[0] === linkRule &&
      withGeometry.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING'),
    `${geometryFailures.length} failure(s) [${geometryFailures.join(', ')}]; A04 ` +
      `${withGeometry.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING') ? 'PASSED' : 'did not pass'} on the same ` +
      'report, on the 4 vertices and 2 triangles the loaded attachment took from its source',
    'this case recorded the gate NOT catching it until issue #710, and the half that did not change is the ' +
      'load-bearing one. A04 reads the LOADED attachment, which after `setSourceMesh` holds the SOURCE\'s arrays, ' +
      'so it passes here on numbers the file never states — measured on the branch point at 8 and 2 against a ' +
      'link declaring 5 uvs and 3 triangles. That is why the new rule is its own assertion and not a clause on ' +
      'A04: those keys are not in the data A04 holds, and A04\'s subject is present on a rig with no link at ' +
      'all, so a clause there could never report the SKIP an absent subject is owed',
  );

  const wellFormed = forge(base);
  const clean = gateProbe(meshDirs, STATIC_MOTION);
  const meshRules = ['A04_MESH_TRIANGLES_AND_ENCODING', 'A22_MESH_UVS_IN_UNIT_RANGE'];
  say(
    'S75_A_WELL_FORMED_FORGED_LINK_IS_GREEN_AND_THE_MESH_RULES_MEASURED_IT',
    wellFormed.failures.length === 0 &&
      meshRules.every((rule) => wellFormed.passed.includes(rule) && clean.passed.includes(rule)) &&
      clean.failures.length === 0,
    wellFormed.failures.length === 0
      ? `the forged link gated green with ${wellFormed.passed.length} assertion(s), including ` +
          `${meshRules.filter((r) => wellFormed.passed.includes(r)).join(' and ')}; the same probe with no link ` +
          `runs ${meshRules.filter((r) => clean.passed.includes(r)).join(' and ')} and has ${clean.failures.length} failure(s)`
      : `a correct link was refused: ${wellFormed.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`,
    'the positive control for the four above, and the half that keeps them from being a rule against links at ' +
      'all — the plants differ from this one by a single key each. Both sides are read, because a mesh rule ' +
      'that skipped on the probe would make the green above green over nothing',
  );

  // --- S76–S79: what the new rule says, and what it leaves alone (issue #710) -
  const geometryDetail = withGeometry.failures.find((f) => f.assertion === linkRule)?.detail ?? '(A44 did not fail)';
  const namedProbes = [
    ...(geometryDetail.includes('skin "default" slot "marker" placeholder "marker"')
      ? []
      : ['the detail does not name the attachment by skin, slot and placeholder']),
    ...(['uvs', 'triangles', 'vertices', 'hull', 'edges'].every((key) => geometryDetail.includes(`"${key}"`))
      ? []
      : ['the detail does not name every geometry key the forged link states']),
    ...(geometryDetail.includes('read by nothing at all') && geometryDetail.includes('`SkeletonJson.ts:582-586`')
      ? []
      : ['the detail does not say that the parser reads none of them, with the site that returns first']),
    ...(geometryDetail.includes('the geometry of "block"') && geometryDetail.includes('slot "block"')
      ? []
      : ['the detail does not say whose geometry is drawn instead, or where the parser looks for it']),
    ...(geometryDetail.includes('(5 vertices and 3 triangles)') && geometryDetail.includes('loaded 4 vertices and 2 triangles')
      ? []
      : ['the detail does not put the shape the file states beside the shape the attachment loaded']),
  ];
  const namedHeld = namedProbes.length === 0;
  say(
    'S76_THE_REFUSAL_NAMES_THE_ATTACHMENT_THE_KEYS_THE_SOURCE_AND_BOTH_SHAPES',
    namedHeld,
    probeDetail(
      namedHeld,
      namedProbes,
      geometryDetail,
      (count) => `${count} thing(s) the sentence an author reads does not carry:`,
    ),
    'the verdict is the UI, and this is the one construct where an author cannot see the defect any other way: ' +
      'the file they wrote and the mesh the runtime draws differ in every field and nothing throws. Five clauses ' +
      'because each answers a different question — which attachment, which keys, why they are dead, whose ' +
      'geometry replaces them, and by how much the two disagree — and a message missing any one of them sends ' +
      'the author looking in the wrong file',
  );

  const meshSpelling = forge({
    ...base,
    type: 'mesh',
    uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
    triangles: [0, 1, 2, 0, 2, 3, 0, 3, 4],
    vertices: [0, 0, 6, 0, 6, 6, 0, 6, 3, 3],
    hull: 5,
    edges: [0, 2],
  }, LINK_GEOMETRY_IS_ENCODING);
  const meshDetail = meshSpelling.failures.find((f) => f.assertion === linkRule)?.detail ?? '(A44 did not fail)';
  say(
    'S77_THE_SAME_LINK_SPELLED_TYPE_MESH_WITH_A_SOURCE_IS_REFUSED_WORD_FOR_WORD',
    meshSpelling.failures.length === 1 && meshDetail === geometryDetail,
    meshDetail === geometryDetail
      ? `both spellings print the same sentence, and the report carries ${meshSpelling.failures.length} failure(s)`
      : `the two spellings print different sentences:\n          ${meshDetail}`,
    'the parser has ONE branch for `mesh` and `linkedmesh` and decides between them on a truthy `source` ' +
      '(`:568-569`, `:582`), so a rule keyed on `type` would read half the links in the world as ordinary ' +
      'meshes — and this is the spelling an editor is least likely to write and a hand-edit most. The two ' +
      'details are compared as STRINGS rather than each being tested for a substring: a sentence that named the ' +
      'type anywhere in it would satisfy a substring test on both and still be telling an author two things',
  );

  const sizeOnly = forge(base);
  const sizePassed = sizeOnly.passed.includes(linkRule);
  say(
    'S78_A_LINK_STATING_ONLY_WIDTH_AND_HEIGHT_IS_MEASURED_AND_HELD',
    sizePassed && sizeOnly.failures.length === 0,
    sizePassed
      ? 'the rule RAN and held on a link stating width 6 and height 6 beside a 12x8 source; the report carries ' +
        `${sizeOnly.failures.length} failure(s)`
      : `the rule did not run: ${sizeOnly.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') || 'it reported no verdict at all'}`,
    'the boundary this rule is NOT allowed to cross, and it is the one a reader would expect it to. ' +
      '`setSourceMesh` overwrites `width` and `height` with the source\'s (`MeshAttachment.js:102-103`), so the ' +
      'two are as dead at runtime as the geometry keys — but the parser READS them (`:569-570`), the format ' +
      'carries them on a link and rigc emits them (#691), so refusing them would refuse every link rigc itself ' +
      'writes. PASS rather than absent: the subject was there and the rule measured it',
  );

  const noLink = gateProbe(meshDirs, STATIC_MOTION);
  const noLinkSkip = noLink.skipped.find((entry) => entry.assertion === linkRule);
  say(
    'S79_THE_RULE_SKIPS_BY_NAME_ON_A_RIG_WHOSE_MESHES_LINK_TO_NOTHING',
    noLinkSkip !== undefined && noLinkSkip.reason === SKIP_NO_LINKED_MESH && !noLink.passed.includes(linkRule),
    `${noLinkSkip ? `skipped: ${noLinkSkip.reason}` : 'the rule reported no skip on a rig that declares no link'}` +
      `; it ${noLink.passed.includes(linkRule) ? 'is ALSO in `passed`' : 'is in no pass list'}, and on the same ` +
      `report A04 ${noLink.passed.includes('A04_MESH_TRIANGLES_AND_ENCODING') ? 'PASSED' : 'did not pass'}`,
    'the half that keeps the registry honest, and the same argument S74 makes from the other side: the probe ' +
      'carries a mesh, so A04\'s subject is PRESENT and A04 passes on this report — there is no verdict left ' +
      'over for "this rig has no link". Almost every skeleton in the world is this rig, so a rule that passed ' +
      'here would print a green line about a construct it never saw, on every build in this repository. The ' +
      'reason is compared against the exported constant rather than quoted',
  );
  checkLinkedMeshSourceKeys(say);
}

export { runLinkedMeshCases };
