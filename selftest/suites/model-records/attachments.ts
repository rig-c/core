import { probeDetail } from '../../support/report.ts';
import { attachmentAsFileText, withKeyMoved } from '../../support/model-record-helpers.ts';
import { OVERLAY, ARTICULATED, CONTAINED, optsForFixture } from '../../support/legacy-fixtures.ts';
import { compile } from '../../../src/compile.ts';
import { emitLinkedMesh, emitRegion, emitSlots } from '../../../src/emit_spine.ts';
import { type ModelLinkedMeshAttachment, type ModelRegionAttachment, type ModelSlot } from '../../../src/model.ts';
import { type CompileResult, type SpineSkeletonJson } from '../../../src/types.ts';
import { sectionAsFileText } from './probe.ts';

export function checkAttachments(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- MS01: a slot's keys in the constructor's order; a null setup left out --
  {
    const probes: string[] = [];
    const full: ModelSlot = { blend: 'additive', dark: '102030', color: 'ff8800ff', setup: 'art', bone: 'b', name: 'full' };
    const empty: ModelSlot = { setup: null, bone: 'b', name: 'empty' };
    const expected = '[{"name":"full","bone":"b","attachment":"art","color":"ff8800ff","dark":"102030","blend":"additive"},{"name":"empty","bone":"b"}]';
    const emitted = emitSlots([full, empty]);
    const text = JSON.stringify(emitted);
    if (text !== expected) probes.push(`emitted ${text}`);
    if (empty.setup !== null) probes.push('the model slot lost its null setup');
    // The mutant: `dark` inserted before `attachment`. The slot row does not list `dark`, so the pass cannot put it back.
    const mutant = withKeyMoved(emitted[0], 'dark', 'bone');
    if (sectionAsFileText('slots', [mutant]) === sectionAsFileText('slots', [emitted[0]])) probes.push('a slot with `dark` moved before `attachment` wrote the same file text, so this order is not the emitter\'s to hold');
    const held = probes.length === 0;
    say(
      'MS01_A_SLOT_EMITS_ITS_KEYS_IN_THE_CONSTRUCTORS_ORDER_AND_A_NULL_SETUP_IS_LEFT_OUT',
      held,
      probeDetail(held, probes, `a model slot carrying every field, built in reverse, and one whose setup is null emit exactly ${expected}; the null stays in the model; the mutant with \`dark\` before \`attachment\` still differs after both passes`),
      'issue #919: the slot constructor wrote `name, bone, attachment, color, dark, blend`, and `dark` is a key the slot row does not list, so its position is the emitter\'s byte; a null setup is the value "shows nothing", which Spine spells by leaving `attachment` out (the parser\'s null default) — census §3, *Omission*',
    );
  }

  // --- MS02: a region's keys in the builders' order; a zero placement left out --
  {
    const probes: string[] = [];
    const full: ModelRegionAttachment = {
      // The frames' rectangles (issue #935) are the model's and never the file's: `expected` carries none.
      sequence: { atlas: [1, 2, 3].map((n) => ({ width: n, height: n, offsetX: 0, offsetY: 0, originalWidth: n, originalHeight: n })), setup: 0, digits: 4, start: 1, count: 3 }, color: 'ff00ffff', scaleY: 0.5, scaleX: 1.5, rotation: 15, y: 2, x: 3,
      height: 6, width: 8, path: 'p', name: 'nm', kind: 'region',
    };
    const expected = '{"name":"nm","width":8,"height":6,"path":"p","x":3,"y":2,"rotation":15,"scaleX":1.5,"scaleY":0.5,"color":"ff00ffff","sequence":{"count":3,"start":1,"digits":4,"setup":0}}';
    const emitted = emitRegion(full);
    if (JSON.stringify(emitted) !== expected) probes.push(`emitted ${JSON.stringify(emitted)}`);
    const zero: ModelRegionAttachment = { kind: 'region', width: 4, height: 4, x: 0, y: 0, rotation: 0 };
    const zeroText = JSON.stringify(emitRegion(zero));
    if (zeroText !== '{"width":4,"height":4}') probes.push(`a region placed at 0 emitted ${zeroText}`);
    if (zero.x !== 0 || zero.y !== 0 || zero.rotation !== 0) probes.push('the zero placement left the model');
    // The pass removes `start: 1` and `setup: 0` in place; the model's block must keep them.
    attachmentAsFileText(emitted);
    if (full.sequence?.start !== 1 || full.sequence.setup !== 0) probes.push('the parser-default pass reached the model\'s sequence block');
    if (attachmentAsFileText(withKeyMoved(emitted, 'name', 'width')) === attachmentAsFileText(emitted)) probes.push('a region with `name` after `width` wrote the same file text');
    // The manifest's regions: every one placed by `placeRegion` holds x, y and rotation; each 0 is absent from the file.
    let zeros = 0;
    for (const [label, fixture] of [['overlay', OVERLAY], ['articulated', ARTICULATED], ['contained', CONTAINED]] as const) {
      let result: CompileResult;
      try {
        result = compile(optsForFixture(fixture));
      } catch (err) {
        probes.push(`the ${label} fixture did not compile: ${(err as Error).message}`);
        continue;
      }
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      for (const skin of result.model.skins) {
        for (const [slot, perSlot] of Object.entries(skin.attachments)) {
          for (const [placeholder, record] of Object.entries(perSlot)) {
            if (record.kind !== 'region') continue;
            const written = file.skins.find((s) => s.name === skin.name)?.attachments[slot]?.[placeholder] as Record<string, unknown> | undefined;
            for (const field of ['x', 'y', 'rotation'] as const) {
              if (record[field] === 0) {
                zeros++;
                if (written === undefined || field in written) probes.push(`${label} ${slot}/${placeholder}: ${field} is 0 in the model and ${written === undefined ? 'the region is not in the file' : 'written in the file'}`);
              }
            }
          }
        }
      }
    }
    if (zeros === 0) probes.push('no manifest region was placed at 0 on any axis, so the omission went unread');
    const held = probes.length === 0;
    say(
      'MS02_A_REGION_EMITS_ITS_KEYS_IN_THE_BUILDERS_ORDER_AND_A_ZERO_PLACEMENT_IS_LEFT_OUT',
      held,
      probeDetail(held, probes, `a model region carrying every field, built in reverse, emits exactly ${expected}; one placed at 0, 0, 0 emits its size alone and keeps the three zeros; the model's sequence block survives the pass; \`name\` after \`width\` differs after both passes; over the three manifest fixtures, ${zeros} placement field(s) held at 0 in the model are each absent from the file`),
      'issue #919: `buildRigRegion` and `placeRegion` wrote one order, and `name`, `path`, `color`, `sequence` are keys the region row does not list; `placeRegion` left an `x`, `y` or `rotation` of 0 out inline, which is the emitter\'s now — the model holds the placement it computed. No recipe of the nineteen reaches a region with `name`, `path`, `color` or `sequence`, and none places a manifest region, so this control is where both are held',
    );
  }

  // --- MS03: a linked mesh's keys in the builder's order; the link's defaults left out --
  {
    const probes: string[] = [];
    const full: ModelLinkedMeshAttachment = {
      sequence: { count: 2 }, color: '112233ff', timelines: false, slot: 'other', skin: 'alpha', height: 6, width: 8, source: 'm', path: 'p', name: 'ln', kind: 'linkedmesh',
    };
    const expected = '{"name":"ln","type":"linkedmesh","source":"m","width":8,"height":6,"path":"p","slot":"other","skin":"alpha","timelines":false,"color":"112233ff","sequence":{"count":2}}';
    const emitted = emitLinkedMesh(full, 'mine');
    if (JSON.stringify(emitted) !== expected) probes.push(`emitted ${JSON.stringify(emitted)}`);
    const own: ModelLinkedMeshAttachment = { kind: 'linkedmesh', source: 'm', skin: 'default', slot: 'mine', timelines: true, width: 8, height: 6 };
    const ownText = JSON.stringify(emitLinkedMesh(own, 'mine'));
    if (ownText !== '{"type":"linkedmesh","source":"m","width":8,"height":6}') probes.push(`a link at the parser's defaults emitted ${ownText}`);
    if (own.slot !== 'mine' || own.skin !== 'default' || own.timelines !== true) probes.push('the link\'s defaults left the model');
    if (attachmentAsFileText(withKeyMoved(emitted, 'slot', 'skin')) === attachmentAsFileText(emitted)) probes.push('a link with `slot` after `skin` wrote the same file text');
    const held = probes.length === 0;
    say(
      'MS03_A_LINKED_MESH_EMITS_ITS_KEYS_IN_THE_BUILDERS_ORDER_AND_THE_LINKS_DEFAULTS_ARE_LEFT_OUT',
      held,
      probeDetail(held, probes, `a model link carrying every field, built in reverse, emits exactly ${expected}; one in its own slot, from the \`default\` skin, playing its source's timelines emits neither \`slot\`, \`skin\` nor \`timelines\` and the model keeps all three; \`slot\` after \`skin\` differs after both passes`),
      'issue #919: the key order has no row for a linked mesh, so `buildRigLinkedMesh`\'s insertion order is the byte contract; the model holds the link in full (`PendingLink`\'s skin and slot, and `timelines`) and the emitter writes each only where it is not the parser\'s fallback. No recipe of the nineteen carries a linked mesh',
    );
  }
}
