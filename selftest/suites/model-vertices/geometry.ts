import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { compileProbe } from '../../support/mesh-probe.ts';
import { tableOfSkin } from '../../support/model-record-helpers.ts';
import { compile, deformGeometryOf, pathChain, pathCurveLengths } from '../../../src/compile.ts';
import { isModelVertexAttachment } from '../../../src/model.ts';
import { type CompileResult, type SpineSkeletonJson } from '../../../src/types.ts';
import { ROOT } from '../../support/root.ts';
import { priorDeformGeometry, priorSetupWorldVertices, firstNumberDifference, deformGeometryDifference } from './prior-geometry.ts';
import { writeModelVerticesProbe, type VertexReporter } from './probe.ts';

export function checkGeometry(work: string, say: VertexReporter): void {
  // --- MV06: deformGeometryOf on the model record says what the old decoder said of the file --
  {
    const probes: string[] = [];
    const galleryRoot = resolve(ROOT, 'gallery');
    const gallery = existsSync(galleryRoot)
      ? readdirSync(galleryRoot).sort().filter((name) => existsSync(join(galleryRoot, name, 'rig.json')) && existsSync(join(galleryRoot, name, 'motion.json')))
      : [];
    const probe = writeModelVerticesProbe();
    const results: Array<{ label: string; result: CompileResult }> = [];
    try {
      results.push({ label: 'the four-kind probe rig', result: compileProbe(probe) });
    } catch (err) {
      probes.push(`the four-kind probe did not compile: ${(err as Error).message}`);
    }
    for (const [i, name] of gallery.entries()) {
      try {
        results.push({ label: `gallery/${name}`, result: compile({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: join(work, `deform${i}`) }) });
      } catch (err) {
        probes.push(`gallery/${name} did not compile: ${(err as Error).message}`);
      }
    }
    let measured = 0;
    let multi = 0;
    let plantCaught = false;
    for (const { label, result } of results) {
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      for (const { name: skinName, attachments: table } of result.model.skins) {
        const fileSkin = file.skins.find((s) => s.name === skinName);
        for (const [slot, perSlot] of Object.entries(table)) {
          for (const [placeholder, entry] of Object.entries(perSlot)) {
            const at = `${label} ${skinName}/${slot}/${placeholder}`;
            if (!isModelVertexAttachment(entry)) {
              let refused = '';
              try {
                deformGeometryOf(entry, at, result.model.setupWorld);
              } catch (err) {
                refused = (err as Error).message;
              }
              if (!refused.includes('has no vertex array to deform')) probes.push(`${at}: a non-vertex attachment was ${refused ? `refused as "${refused}"` : 'measured'}`);
              continue;
            }
            const emitted = fileSkin?.attachments[slot]?.[placeholder] as Record<string, unknown> | undefined;
            if (emitted === undefined) {
              probes.push(`${at}: in the model and not in the file`);
              continue;
            }
            const now = deformGeometryOf(entry, at, result.model.setupWorld);
            const prior = priorDeformGeometry(emitted, file.bones, result.model.setupWorld);
            const d = deformGeometryDifference(now, prior);
            if (d !== null) probes.push(`${at}: ${d}`);
            measured++;
            if (now.influenceBones !== null) {
              multi++;
              // The plant: the old decoder reading the same file against the bone list reversed must disagree.
              const reversed = priorDeformGeometry(emitted, [...file.bones].reverse(), result.model.setupWorld);
              if (deformGeometryDifference(now, reversed) !== null) plantCaught = true;
            }
          }
        }
      }
    }
    rmSync(probe.dir, { recursive: true, force: true });
    if (multi === 0) probes.push('no multi-influence attachment was measured, so the by-name influence lookup went unread');
    else if (!plantCaught) probes.push('the file decoded against a reversed bone list agreed with the model everywhere, so the comparison cannot see a bone');
    const held = probes.length === 0;
    say(
      'MV06_DEFORM_GEOMETRY_FROM_THE_MODEL_RECORD_IS_THE_OLD_DECODE_OF_THE_FILE_TO_THE_BIT',
      held,
      probeDetail(held, probes, `${measured} vertex attachment(s) over ${results.length} rig(s) — a probe carrying a two-bone weighted mesh and path, a one-bone weighted box and an unweighted clip, and every gallery rig — read by \`deformGeometryOf\` off the model record and by the removed index decoder off the file: \`weighted\`, lengths, counts, \`setup\` and each influence's transform \`Object.is\`-equal; ${multi} of them multi-influence, where the file read against a reversed bone list disagrees; every region and linked mesh refused by type`),
      'issue #917, census row 8: the deform compiler decoded the emitted run back into bones by index; it now reads the bindings by name, and the numbers it hands `compileDeformTrack` must not move by a bit',
    );
  }

  // --- MV07: a path's measured lengths from the model equal the old measurement --
  {
    const probes: string[] = [];
    const probe = writeModelVerticesProbe();
    let detail = '';
    try {
      const result = compileProbe(probe);
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      const record = tableOfSkin(result.model, 'default')?.marker?.track;
      const emitted = file.skins.find((s) => s.name === 'default')?.attachments.marker?.track as { vertices?: number[]; vertexCount?: number; lengths?: number[] } | undefined;
      const anchor = result.model.setupWorld.get('block');
      if (record === undefined || !isModelVertexAttachment(record) || record.kind !== 'path' || !record.vertices.weighted) probes.push('the probe\'s path is not a weighted model path');
      else if (emitted?.vertices === undefined || emitted.vertexCount === undefined || emitted.lengths === undefined || anchor === undefined) probes.push('the file carries no path, or the slot bone has no transform');
      else {
        const old = pathCurveLengths(pathChain(priorSetupWorldVertices(emitted.vertices, emitted.vertexCount, anchor, file.bones, result.model.setupWorld), true));
        if (old.length !== record.lengths.length) probes.push(`the old measurement has ${old.length} entries and the model ${record.lengths.length}`);
        for (let i = 0; i < old.length; i++) {
          if (Math.fround(old[i]) !== Math.fround(record.lengths[i])) probes.push(`lengths[${i}]: the model holds ${record.lengths[i]} and the old measurement is ${old[i]}`);
        }
        const d = firstNumberDifference(emitted.lengths, record.lengths);
        if (d !== null) probes.push(`the file's lengths are not the model's: ${d}`);
        const shifted = pathCurveLengths(pathChain(priorSetupWorldVertices(emitted.vertices, emitted.vertexCount, anchor, [...file.bones].reverse(), result.model.setupWorld), true));
        if (shifted.every((n, i) => Math.fround(n) === Math.fround(record.lengths[i]))) probes.push('the path measured against a reversed bone list gives the same lengths, so the comparison cannot see a bone');
        detail = `[${record.lengths.join(', ')}]`;
      }
    } catch (err) {
      probes.push(`the probe did not compile: ${(err as Error).message}`);
    } finally {
      rmSync(probe.dir, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(
      'MV07_A_PATHS_MEASURED_LENGTHS_FROM_THE_MODEL_ARE_THE_OLD_MEASUREMENT',
      held,
      probeDetail(held, probes, `a six-vertex open path bound 50/50 to a rotated, scaled bone and a sheared one, lengths omitted: the model's ${detail} equals, float32 for float32, \`pathCurveLengths\` over the removed index decode of the file's run, and the file carries the model's numbers; decoded against a reversed bone list it measures otherwise`),
      'issue #917, census row 14: `setupWorldVertices` decoded the emitted run to measure an omitted `lengths`; it now reads the bindings by name, and no corpus rig carries a weighted path with measured lengths, so this probe is where the reading is held',
    );
  }
}
