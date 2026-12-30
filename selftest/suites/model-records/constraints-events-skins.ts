import { probeDetail } from '../../support/report.ts';
import { withKeyMoved } from '../../support/model-record-helpers.ts';
import { editorSkinOrder, editorSlotKeyOrder } from '../../../src/compile.ts';
import { emitConstraint, emitEvents, emitSkins } from '../../../src/emit_spine.ts';
import { type ModelConstraint, type ModelEvent, type ModelSkin } from '../../../src/model.ts';
import { type SpineSkeletonJson } from '../../../src/types.ts';
import { sectionAsFileText, compileModelRecordsProbe } from './probe.ts';

export function checkConstraintsEventsAndSkins(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- MS04: every constraint kind in its builder's order --
  {
    const probes: string[] = [];
    const reversed = (fields: Record<string, unknown>): ModelConstraint => {
      const entries = Object.entries(fields).reverse();
      return Object.fromEntries(entries) as ModelConstraint;
    };
    const cases: Array<[string, ModelConstraint, string]> = [
      [
        'ik',
        reversed({ kind: 'ik', name: 'k', declaredIn: 'rig', bones: ['a'], target: 'c', scaleY: 'uniform', mix: 0.5, softness: 2, bendPositive: false, compress: true, stretch: true, skin: true }),
        '{"name":"k","type":"ik","bones":["a"],"target":"c","scaleY":"uniform","mix":0.5,"softness":2,"bendPositive":false,"compress":true,"stretch":true,"skin":true}',
      ],
      [
        'transform',
        reversed({
          kind: 'transform', name: 't', declaredIn: 'rig', bones: ['b'], source: 'd', properties: { rotate: { to: { rotate: { max: 10 } } } }, localSource: true,
          localTarget: true, additive: true, clamp: true, rotation: 10, x: 1, y: 2, scaleX: 0.1, scaleY: 0.2, shearY: 3, mixRotate: 0.5, mixX: 0.5, mixY: 0.4,
          mixScaleX: 0.3, mixScaleY: 0.2, mixShearY: 0.1, skin: true,
        }),
        '{"name":"t","type":"transform","bones":["b"],"source":"d","properties":{"rotate":{"to":{"rotate":{"max":10}}}},"localSource":true,"localTarget":true,' +
          '"additive":true,"clamp":true,"rotation":10,"x":1,"y":2,"scaleX":0.1,"scaleY":0.2,"shearY":3,"mixRotate":0.5,"mixX":0.5,"mixY":0.4,"mixScaleX":0.3,' +
          '"mixScaleY":0.2,"mixShearY":0.1,"skin":true}',
      ],
      [
        'path',
        reversed({
          kind: 'path', name: 'p', declaredIn: 'rig', bones: ['b'], slot: 's', positionMode: 'fixed', spacingMode: 'fixed', rotateMode: 'chain', rotation: 5, position: 3,
          spacing: 2, mixRotate: 0.5, mixX: 0.5, mixY: 0.5, skin: true,
        }),
        '{"name":"p","type":"path","bones":["b"],"slot":"s","positionMode":"fixed","spacingMode":"fixed","rotateMode":"chain","rotation":5,"position":3,' +
          '"spacing":2,"mixRotate":0.5,"mixX":0.5,"mixY":0.5,"skin":true}',
      ],
      [
        'slider driven by a bone',
        reversed({
          kind: 'slider', name: 'sl', declaredIn: 'rig', animation: 'idle', additive: true, loop: true, mix: 0.5, bone: 'd', property: 'x', from: 1, to: 0.5, scale: 2, max: 10,
          local: true, skin: true,
        }),
        '{"name":"sl","type":"slider","animation":"idle","additive":true,"loop":true,"mix":0.5,"bone":"d","property":"x","from":1,"to":0.5,"scale":2,"max":10,' +
          '"local":true,"skin":true}',
      ],
      [
        'slider at a time',
        reversed({ kind: 'slider', name: 's2', declaredIn: 'rig', animation: 'idle', mix: 0.25, time: 0.25, skin: true }),
        '{"name":"s2","type":"slider","animation":"idle","mix":0.25,"time":0.25,"skin":true}',
      ],
      [
        'physics declared in the rig',
        reversed({
          kind: 'physics', name: 'ph', declaredIn: 'rig', bone: 'c', scaleY: 'volume', x: 0.5, y: 0.25, rotate: 0.3, scaleX: 0.2, shearX: 0.1, limit: 1000, fps: 30,
          inertia: 0.4, strength: 90, damping: 0.8, mass: 2, wind: 1, gravity: 2, mix: 0.7, inertiaGlobal: true, strengthGlobal: true, dampingGlobal: true,
          massGlobal: true, windGlobal: true, gravityGlobal: true, mixGlobal: true, skin: true,
        }),
        '{"name":"ph","type":"physics","bone":"c","scaleY":"volume","x":0.5,"y":0.25,"rotate":0.3,"scaleX":0.2,"shearX":0.1,"limit":1000,"fps":30,' +
          '"inertia":0.4,"strength":90,"damping":0.8,"mass":2,"wind":1,"gravity":2,"mix":0.7,"inertiaGlobal":true,"strengthGlobal":true,"dampingGlobal":true,' +
          '"massGlobal":true,"windGlobal":true,"gravityGlobal":true,"mixGlobal":true,"skin":true}',
      ],
      [
        'physics from the motion table',
        reversed({
          kind: 'physics', name: 'tp', declaredIn: 'motion', bone: 'a', x: 0.5, y: 0.25, rotate: 1, scaleX: 0.2, shearX: 0.1, inertia: 0.4, strength: 80, damping: 0.8,
          mass: 2, wind: 1, gravity: 1, mix: 0.7, fps: 30, limit: 900,
        }),
        '{"name":"tp","type":"physics","bone":"a","x":0.5,"y":0.25,"rotate":1,"scaleX":0.2,"shearX":0.1,"inertia":0.4,"strength":80,"damping":0.8,"mass":2,' +
          '"wind":1,"gravity":1,"mix":0.7,"fps":30,"limit":900}',
      ],
    ];
    for (const [label, model, expected] of cases) {
      const emitted = emitConstraint(model);
      const text = JSON.stringify(emitted);
      if (text !== expected) probes.push(`${label}: emitted ${text}`);
      // The mutant: the last key moved to right after `type`. Every kind's last key is one its row does not list.
      const keys = Object.keys(emitted);
      const moved = withKeyMoved(emitted, keys[keys.length - 1], 'type');
      if (sectionAsFileText('constraints', [moved]) === sectionAsFileText('constraints', [emitted])) probes.push(`${label}: its last key moved after \`type\` wrote the same file text`);
    }
    let stray = '';
    try {
      emitConstraint({ kind: 'ik', name: 'k', declaredIn: 'rig', bones: ['a'], target: 'c', bogus: 1 });
    } catch (err) {
      stray = (err as Error).message;
    }
    if (!stray.includes('ik constraint "k" carries bogus, which the emitter has no place for')) probes.push(`a field the emitter has no place for was ${stray === '' ? 'dropped in silence' : `refused as "${stray}"`}`);
    const held = probes.length === 0;
    say(
      'MS04_EACH_CONSTRAINT_KIND_EMITS_ITS_BUILDERS_ORDER',
      held,
      probeDetail(held, probes, `${cases.length} model constraints — ik, transform, path, a slider of each form, a physics constraint from the rig and one from the motion table — each carrying every field, built in reverse, emit exactly the text their builders wrote (\`name, type\`, then \`buildRigConstraint\`'s branch or the table loop, in insertion order); each with its last key moved after \`type\` still differs after both passes; a field with no place is refused by name`),
      'issue #919: the rows list only a few constraint fields and path and slider have no row, so the builders\' insertion order is the byte contract; over the nineteen recipes no constraint carries `softness`, `compress`, `stretch`, `clamp`, `additive` on a transform, a path\'s `position` or `rotation`, a slider\'s `loop`, `to` or `time`, or a physics `fps` or `limit`, so only this text holds those positions',
    );
  }

  // --- MS05: the two physics builders write two orders; the table's omissions are the emitter's --
  {
    const probes: string[] = [];
    const values = { bone: 'c', x: 0.5, rotate: 0, inertia: 0.4, limit: 1000, fps: 60, mass: 1 };
    const fromRig: ModelConstraint = { kind: 'physics', name: 'p', declaredIn: 'rig', ...values };
    const fromTable: ModelConstraint = { kind: 'physics', name: 'p', declaredIn: 'motion', ...values };
    const rigText = JSON.stringify(emitConstraint(fromRig));
    const tableText = JSON.stringify(emitConstraint(fromTable));
    const rigWant = '{"name":"p","type":"physics","bone":"c","x":0.5,"limit":1000,"inertia":0.4}';
    const tableWant = '{"name":"p","type":"physics","bone":"c","x":0.5,"inertia":0.4,"limit":1000}';
    if (rigText !== rigWant) probes.push(`the rig's route emitted ${rigText}`);
    if (tableText !== tableWant) probes.push(`the table's route emitted ${tableText}`);
    const rigFile = sectionAsFileText('constraints', [emitConstraint(fromRig)]);
    const tableFile = sectionAsFileText('constraints', [emitConstraint(fromTable)]);
    if (rigFile === tableFile) probes.push('the two routes wrote one file text, so `declaredIn` is not a byte');
    if (fromTable.rotate !== 0 || fromTable.fps !== 60 || fromTable.mass !== 1) probes.push('a component at 0 or a parameter at its default left the model');
    // Through the compiler: the probe's table constraint `tq` and the rig's `ph`, each in its own order in the file.
    const { result, refusal } = compileModelRecordsProbe();
    if (result === null) probes.push(`the records probe did not compile: ${refusal}`);
    else {
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      const keysOf = (name: string): string[] => Object.keys(file.constraints?.find((c) => c.name === name) ?? {});
      const tq = keysOf('tq');
      const ph = keysOf('ph');
      if (!(tq.indexOf('inertia') < tq.indexOf('fps') && tq.indexOf('fps') < tq.indexOf('limit'))) probes.push(`the table's "tq" was written ${tq.join(', ')}`);
      if (!(ph.indexOf('limit') < ph.indexOf('fps') && ph.indexOf('fps') < ph.indexOf('inertia'))) probes.push(`the rig's "ph" was written ${ph.join(', ')}`);
      const tp = result.model.constraints.find((c) => c.name === 'tp');
      const tpFile = file.constraints?.find((c) => c.name === 'tp') ?? {};
      const held = ['y', 'scaleX', 'inertia', 'fps', 'damping', 'mass', 'wind', 'mix'];
      if (tp?.declaredIn !== 'motion') probes.push('the table constraint "tp" is not marked as the motion spec\'s');
      for (const field of held) {
        if (tp?.[field] === undefined) probes.push(`"tp" states ${field} and the model does not hold it`);
        if (field in tpFile) probes.push(`"tp"'s ${field} is at 0 or its default and the file writes it`);
      }
    }
    const held = probes.length === 0;
    say(
      'MS05_THE_PHYSICS_TABLE_AND_THE_RIG_WRITE_TWO_ORDERS_AND_THE_TABLES_OMISSIONS_ARE_THE_EMITTERS',
      held,
      probeDetail(held, probes, `one physics constraint's values emit ${rigWant} from the rig and ${tableWant} from the motion table, and the two differ after both passes; \`rotate: 0\`, \`fps: 60\` and \`mass: 1\` stay in the model and out of the text; compiled, the table's "tq" writes \`inertia, fps, limit\`, the rig's "ph" \`limit, fps, inertia\`, and the table's "tp" holds eight fields at 0 or their default that the file leaves out`),
      'issue #919: the brief fixed `ModelConstraint` as a kind, a name and the builders\' fields; the model also says which builder, because `buildRigConstraint` writes `limit, fps` ahead of the parameters and the table loop writes them last, neither key is in the physics row, and the bytes differ. No recipe of the nineteen carries a physics `fps` or `limit`, so only this probe reaches it',
    );
  }

  // --- MS06: events in the rig's order, each payload in the assembly's order --
  {
    const probes: string[] = [];
    const events = new Map<string, ModelEvent>([
      ['zed', { float: 0.1 }],
      ['hit', { balance: -0.5, volume: 0.5, audio: 'a.ogg', string: 's', float: 1.5, int: 3 }],
      ['bare', {}],
    ]);
    const expected = '{"zed":{"float":0.1},"hit":{"int":3,"float":1.5,"string":"s","audio":"a.ogg","volume":0.5,"balance":-0.5},"bare":{}}';
    const text = JSON.stringify(emitEvents(events));
    if (text !== expected) probes.push(`emitted ${text}`);
    const swapped = new Map([...events].reverse());
    if (sectionAsFileText('events', emitEvents(swapped)) === sectionAsFileText('events', emitEvents(events))) probes.push('the events in another order wrote the same file text');
    const held = probes.length === 0;
    say(
      'MS06_EVENTS_EMIT_IN_THE_RIGS_ORDER_WITH_EACH_PAYLOAD_IN_THE_ASSEMBLYS_ORDER',
      held,
      probeDetail(held, probes, `three events — one float, one carrying every payload key built in reverse, one empty — emit exactly ${expected}; reversed, the map writes another text after both passes`),
      'issue #919: the key order has no row for an event, so the assembly\'s `int, float, string, audio, volume, balance` is the byte contract; over the nineteen recipes both events carry no payload at all, so only this text holds it',
    );
  }

  // --- MS07: `default` first, then the editor's order; a skin entry's members only when non-empty --
  {
    const probes: string[] = [];
    const none = { ik: [], transform: [], path: [], physics: [], slider: [] };
    const skins: ModelSkin[] = [
      { name: 'zeta', bones: ['c'], constraints: none, attachments: {} },
      { name: 'default', bones: [], constraints: none, attachments: {} },
      { name: 'alpha', bones: [], constraints: { ...none, ik: ['k'] }, attachments: {} },
      { name: 'mid', bones: ['c'], constraints: { ik: ['k'], transform: ['t'], path: ['p'], physics: ['ph'], slider: ['sl'] }, attachments: {} },
    ];
    const order = { skins: editorSkinOrder, slotKeys: editorSlotKeyOrder };
    const expected =
      '[{"name":"default","attachments":{}},{"name":"alpha","ik":["k"],"attachments":{}},' +
      '{"name":"mid","bones":["c"],"ik":["k"],"transform":["t"],"path":["p"],"physics":["ph"],"slider":["sl"],"attachments":{}},' +
      '{"name":"zeta","bones":["c"],"attachments":{}}]';
    const text = JSON.stringify(emitSkins(skins, () => 0, order));
    if (text !== expected) probes.push(`emitted ${text}`);
    if (skins.map((s) => s.name).join(',') !== 'zeta,default,alpha,mid') probes.push('emitting reordered the model\'s skins');
    const unsorted = JSON.stringify(emitSkins(skins, () => 0, { skins: (s) => [...s], slotKeys: (a) => a }));
    if (unsorted === text) probes.push('with the order functions replaced by the identity the text did not change, so the emitter did not apply them');
    // Through the compiler: the records probe declares default, zeta, alpha, mid.
    const { result, refusal } = compileModelRecordsProbe();
    if (result === null) probes.push(`the records probe did not compile: ${refusal}`);
    else {
      const model = result.model.skins.map((s) => s.name).join(',');
      const file = (JSON.parse(result.skeletonText) as SpineSkeletonJson).skins.map((s) => s.name).join(',');
      if (model !== 'default,zeta,alpha,mid') probes.push(`the model holds the skins as ${model}, not in the spec's order`);
      if (file !== 'default,alpha,mid,zeta') probes.push(`the file writes the skins as ${file}`);
    }
    const held = probes.length === 0;
    say(
      'MS07_THE_SKINS_ARE_WRITTEN_DEFAULT_FIRST_THEN_IN_THE_EDITORS_ORDER',
      held,
      probeDetail(held, probes, `four model skins held as zeta, default, alpha, mid emit exactly ${expected}, and the model keeps its order; with identity order functions the text differs; compiled, a rig declaring default, zeta, alpha, mid holds that order in the model and writes default, alpha, mid, zeta`),
      'issue #919: the order is the emitter\'s (census §3, *Layout and order*) and the model holds the spec\'s; every recipe of the nineteen has one skin with no member list, so the sort and the member lists are held here',
    );
  }
}
