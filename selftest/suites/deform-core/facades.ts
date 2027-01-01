import { CoreInputError, readModel } from '../../../src/core/index.ts';
import { deformReportBlock } from '../../../src/deformreport.ts';
import { modelStructure } from '../../../src/deformstructure.ts';
import { surveyOfModel } from '../../../src/deformsurvey/model.ts';
import type { ModelKey } from '../../../src/model.ts';
import type { CompileResult } from '../../../src/types.ts';
import { probeDetail } from '../../support/report.ts';

const MESH = {
  kind: 'mesh',
  uvs: [0, 0, 1, 0, 0, 1],
  triangles: [0, 1, 2],
  vertices: { weighted: false, xy: [0, 0, 2, 0, 0, 3] },
};

type Target = readonly [slot: string, placeholder: string];

function animation(name: string, targets: readonly Target[], deform: readonly ModelKey[] = [{ time: 0, vertices: [0.25] }]) {
  return {
    name, duration: 2, bones: [], slots: [], drawOrder: [], events: [],
    constraints: { ik: [], transform: [], path: [], physics: [], slider: [] },
    attachments: [{
      name: 'default',
      slots: targets.map(([slot, placeholder]) => ({ name: slot, attachments: [{ name: placeholder, deform }] })),
    }],
  };
}

function model(targets: readonly Target[], animations: readonly ReturnType<typeof animation>[], constraints: readonly object[] = []) {
  return readModel(JSON.stringify({
    spec: 'rigc-compiled/2', referenceScale: 100, bones: [{ name: 'root' }],
    slots: targets.map(([name, setup]) => ({ name, bone: 'root', setup })),
    skins: [{
      name: 'default', bones: [], constraints: {},
      attachments: Object.fromEntries(targets.map(([slot, placeholder]) => [slot, { [placeholder]: MESH }])),
    }],
    constraints, animations, events: [], images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: [],
    meshes: [], physics: [], deformTransforms: [], trackDerivations: [], rig: {}, pages: [], spine: { sha256: '0'.repeat(64) },
  }));
}

function refusal(read: () => unknown): string {
  try {
    read();
    return 'accepted';
  } catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    return err.message;
  }
}

export function runFacadeControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  {
    const faults: string[] = [];
    for (const name of ['__proto__', 'constructor']) {
      const targets = [[name, name]] as const;
      const doc = model(targets, [animation('move', targets)]);
      const skin = doc.skins[0];
      const table = { ...skin.attachments[name] };
      const own = { ...doc, skins: [{ ...skin, attachments: { [name]: table } }] };
      const record = modelStructure(own).animations[0].deforms[0].mesh?.record;
      if (record?.slot !== name || record.placeholder !== name) faults.push(`${name}: own keys did not resolve at both levels`);
      const inheritedSlot = Object.setPrototypeOf({}, { [name]: table });
      const inheritedPlaceholder = { [name]: Object.setPrototypeOf({}, table) };
      for (const [level, attachments] of [['slot', inheritedSlot], ['attachment', inheritedPlaceholder]] as const) {
        const result = refusal(() => modelStructure({ ...doc, skins: [{ ...skin, attachments }] }));
        if (result !== `the deform timeline default/${name}/${name} names no record of the model document`) {
          faults.push(`${name}, inherited ${level}: ${result}`);
        }
      }
    }
    say('DM23_DEFORM_RECORD_LOOKUP_REQUIRES_OWN_SLOT_AND_PLACEHOLDER_KEYS',
      faults.length === 0, probeDetail(faults.length === 0, faults, 'two own-key lookups held and four inherited lookups refused by record'),
      'a timeline must read the document’s own tables, including ordinary data named __proto__ or constructor');
  }

  {
    const targets = [['hinge', 'cap/tip'], ['hinge/cap', 'tip']] as const;
    const faults: string[] = [];
    const expected = 'the deform timeline at skin "default", slot "hinge", attachment "cap/tip" shares the core\'s deform identity "default/hinge/cap/tip" with skin "default", slot "hinge/cap", attachment "tip" — rename one record so the poser can distinguish them';
    for (const keyed of [targets, targets.slice(0, 1)]) {
      const result = refusal(() => modelStructure(model(targets, [animation('move', keyed)])));
      if (result !== expected) faults.push(`${keyed.length} keyed record(s): ${result}`);
    }
    const unique = targets.slice(0, 1);
    const [first, second] = modelStructure(model(unique, [animation('move', [...unique, ...unique])])).animations[0].deforms;
    if (first?.mesh == null || first.mesh.record?.placeholder !== 'cap/tip' || first.mesh !== second?.mesh) {
      faults.push('one slash-bearing address and its repeated target did not retain one mesh handle');
    }
    say('DM24_DEFORM_SURVEY_REFUSES_DISTINCT_RECORDS_SHARING_THE_POSER_IDENTITY',
      faults.length === 0, probeDetail(faults.length === 0, faults, 'both collisions refused by name, with one and two keyed records, and the repeated unambiguous target resolved'),
      'joining distinct addresses with slashes could cache the wrong mesh and pose the same deform on both');
  }

  {
    const targets = [['hinge', 'tip']] as const;
    const doc = model(targets, [animation('move', targets, [
      { time: 0.62, vertices: [0.25] },
      { time: 1, vertices: [0.25] },
      { time: 1.0000001, vertices: [0.5] },
    ])]);
    const survey = surveyOfModel(doc, new Set());
    const report: CompileResult['deformTransforms'][number] = {
      animation: 'move', skin: 'default', slot: 'hinge', attachment: 'tip', time: 0.62,
      kind: 'yaw', stated: 'sample transform', derived: [], formula: '', vertexCount: 3, maxOffset: 0.25, maxOffsetVertex: 0,
      offsets: [0.25, 0, 0, 0, 0, 0],
    };
    const rows = deformReportBlock(survey, [report, { ...report, time: 1 }], new Set()).filter((line) => line.startsWith('  DEFORM'));
    const ok = rows.length === 3 && rows.slice(0, 2).every((line) => line.endsWith('transform yaw  sample transform')) &&
      rows[2].endsWith('authored table');
    say('DM25_DEFORM_REPORT_MATCHES_THE_STORED_KEY_TIME_EXACTLY',
      ok, probeDetail(ok, rows, 'both transform keys quote their reports and the adjacent Float32 key reports an authored table'),
      'adjacent key times can have the same six-place readout, and a one-step tolerance can assign one key’s transform to the next');
  }

  {
    const targets = [['hinge', 'tip']] as const;
    const keys = [{ time: 0, vertices: [0.25] }, { time: 1, vertices: [0.5] }];
    const track = 'move\u0000upper';
    const slider = 'upper\u0000';
    const doc = model(targets, [animation(track, targets, keys), animation('move', targets, keys)],
      [{ kind: 'slider', name: slider, declaredIn: 'rig', animation: 'move' }]);
    const lines = deformReportBlock(surveyOfModel(doc, new Set()), [], new Set());
    const rollups = lines.filter((line) => line.startsWith('  WORST'));
    const scans = lines.filter((line) => line.includes('span(s) between consecutive keys scanned'));
    const ok = rollups.length === 2 && rollups.some((line) => line.startsWith(`  WORST   ${track}  area`)) &&
      rollups.some((line) => line.startsWith(`  WORST   move via ${slider}  area`)) &&
      scans.length === 2 && scans.every((line) => line.includes('  1 span(s)'));
    say('DM26_DEFORM_REPORT_KEEPS_ROLLUPS_AND_SPANS_DISTINCT_WITH_NUL_NAMES',
      ok, probeDetail(ok, [...rollups, ...scans].map((line) => JSON.stringify(line)), 'track and slider have independent rollups and one scanned span each'),
      'a separator in either name must not merge the geometry measured in two distinct frames');
  }
}
