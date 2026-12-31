import { type MotionSpec } from '../../motion.ts';
import { type CompileResult } from '../../types.ts';
import { SCALE_PRODUCT_NOTE, asParsed, keyTimeOf, memberReportLines, scaleProduct } from '../explain_report.ts';

export function printExplainTimelines(result: CompileResult, motion: MotionSpec): void {
  console.log('\nanimations');
  for (const [animName, anim] of Object.entries(result.skeleton.animations)) {
    const spec = motion.animations[animName];
    console.log(`  ${animName}  declared=${spec.duration}s loop=${spec.loop}`);
    for (const [boneName, timelines] of Object.entries(anim.bones ?? {})) {
      // "(mesh tier)" is a claim about what the bone DRIVES, and it was printed
      // on every bone track regardless — which reads, on a rig with no mesh in
      // it at all, as though the track were deforming one.
      const drives = result.meshBones.includes(boneName) ? '  <- drives a mesh' : '';
      for (const [timelineName, keys] of Object.entries(timelines)) {
        console.log(`    ${boneName}.${timelineName}  ${keys.length} key(s)${drives}`);
        if (timelineName === 'scale') console.log(`      ${SCALE_PRODUCT_NOTE}`);
        for (const emitted of keys) {
          // Every channel, as the parser reads it: a channel at its parser
          // default is not in the file (issue #716), and this list shows the
          // value a reader has to reason about rather than the bytes.
          const key = asParsed(`bone ${timelineName} key`, emitted);
          const fields = Object.entries(key)
            .filter(([k]) => k !== 'time' && k !== 'curve')
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(' ');
          const curve = Array.isArray(key.curve)
            ? `bezier[${key.curve.length}]`
            : key.curve === 'stepped'
              ? 'stepped'
              : 'linear';
          console.log(`      t=${String(key.time).padEnd(7)} ${fields.padEnd(30)} ${curve}${scaleProduct(timelineName, key)}`);
        }
      }
    }
    for (const [slotName, timelines] of Object.entries(anim.slots ?? {})) {
      for (const [timelineName, keys] of Object.entries(timelines)) {
        console.log(`    ${slotName}.${timelineName}  ${keys.length} key(s)`);
        for (const emitted of keys) {
          const key = asParsed(`slot ${timelineName} key`, emitted);
          const curve = key.curve;
          const shape = Array.isArray(curve)
            ? `bezier[${curve.length}] ${curve.slice(12).join(', ')}  <- alpha channel, absolute (t,v)`
            : curve === 'stepped'
              ? 'stepped'
              : timelineName === 'attachment'
                ? 'stepped (attachment timelines always are)'
                : 'linear';
          const value = 'color' in key ? `#${String(key.color)}` : `attachment=${String(key.name)}`;
          console.log(`      t=${String(key.time).padEnd(7)} ${value.padEnd(30)} ${shape}`);
        }
      }
    }
    // The two constraint groups: one unnamed timeline per constraint, so the
    // name printed is the constraint's and there is no timeline name to print
    // beside it. Every field a key carries is shown, because each one is
    // optional in the file and the ABSENT ones are what a reader has to see —
    // an omitted `softness` is 0, not "unchanged".
    for (const group of ['ik', 'transform'] as const) {
      for (const [name, keys] of Object.entries(anim[group] ?? {})) {
        console.log(`    ${group}.${name}  ${keys.length} key(s)  <- one timeline per constraint`);
        for (const key of keys) {
          const fields = Object.entries(key)
            .filter(([k]) => k !== 'time' && k !== 'curve')
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(' ');
          const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
          console.log(`      t=${String(keyTimeOf(`${group} key`, key)).padEnd(7)} ${(fields || '(all defaults)').padEnd(46)} ${curve}`);
        }
      }
    }
    // The other two constraint groups. These DO carry a timeline name under the
    // constraint (`path.<name>.position`), which is the physics shape rather
    // than the ik/transform one, so the name printed is both.
    for (const group of ['path', 'slider'] as const) {
      for (const [name, timelines] of Object.entries(anim[group] ?? {})) {
        for (const [timelineName, keys] of Object.entries(timelines)) {
          console.log(`    ${group}.${name}.${timelineName}  ${keys.length} key(s)`);
          for (const key of keys) {
            const fields = Object.entries(key)
              .filter(([k]) => k !== 'time' && k !== 'curve')
              .map(([k, v]) => `${k}=${String(v)}`)
              .join(' ');
            const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
            console.log(`      t=${String(keyTimeOf(`${group} ${timelineName} key`, key)).padEnd(7)} ${(fields || '(all defaults)').padEnd(46)} ${curve}`);
          }
        }
      }
    }
    // Deform timelines are keyed on a skin/slot/attachment triple, and the run
    // is printed as its span rather than its numbers: `offset` plus a length is
    // what tells a reader whether the key lands where they meant, and a hundred
    // vertex offsets on one line tells them nothing.
    for (const [skinName, slotMap] of Object.entries(anim.attachments ?? {})) {
      for (const [slotName, attMap] of Object.entries(slotMap)) {
        for (const [attName, timelines] of Object.entries(attMap)) {
          for (const [timelineName, keys] of Object.entries(timelines)) {
            console.log(`    ${skinName}/${slotName}/${attName}.${timelineName}  ${keys.length} key(s)`);
            for (const emitted of keys) {
              const key = asParsed(`attachment ${timelineName} key`, emitted);
              const run = Array.isArray(key.vertices) ? (key.vertices as number[]) : null;
              const offset = typeof key.offset === 'number' ? key.offset : 0;
              const span = run
                ? `deform[${offset}..${offset + run.length}]  ${run.length / 2} pair(s)`
                : 'back to the setup pose';
              const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
              console.log(`      t=${String(key.time).padEnd(7)} ${span.padEnd(46)} ${curve}`);
              // A generated key prints its MODEL and then every offset the model
              // produced (issue #294). Both halves are the point: the model is
              // what a reviewer checks a claim against, and the offsets are what
              // reaches the file — printing only the first would ask a reader to
              // trust an evaluation they cannot see, which is the gap FACE §9.3
              // records. The numbers are the emitted ones, not a second
              // evaluation, so this block and the artifact cannot disagree.
              const gen = result.deformTransforms.find(
                (g) => g.animation === animName && g.skin === skinName && g.slot === slotName && g.attachment === attName && g.time === key.time,
              );
              if (gen === undefined) continue;
              console.log(`               transform ${gen.kind}  ${gen.stated}`);
              console.log(`               ${gen.formula}`);
              for (const line of gen.derived) console.log(`                 ${line}`);
              // The envelope's weights, one per vertex, because they are half
              // of every number below (issue #1413): each offset is
              // round(w × the un-enveloped offset), and a reader holding these
              // and the model reproduces the run without a second evaluation.
              if (gen.envelope !== undefined) {
                const env = gen.envelope;
                console.log(`               envelope  ${env.stated}`);
                console.log(`               ${env.formula}`);
                console.log(
                  `                 each offset below is round(w × the un-enveloped offset): ${env.zero} vertex(es) at w 0, ` +
                    `${env.full} at 1, ${gen.vertexCount - env.zero - env.full} between`,
                );
                for (let v = 0; v < env.weights.length; v += 8) {
                  const ws: string[] = [];
                  for (let k = v; k < Math.min(v + 8, env.weights.length); k++) ws.push(`v${String(k).padStart(3)} ${env.weights[k]}`);
                  console.log(`                 w  ${ws.join('  ')}`);
                }
              }
              console.log(
                `               ${gen.vertexCount} vertices, largest offset ${gen.maxOffset}px at vertex ${gen.maxOffsetVertex}`,
              );
              for (let v = 0; v < gen.vertexCount; v += 4) {
                const pairs: string[] = [];
                for (let k = v; k < Math.min(v + 4, gen.vertexCount); k++) {
                  pairs.push(`v${String(k).padStart(3)} (${gen.offsets[2 * k]}, ${gen.offsets[2 * k + 1]})`);
                }
                console.log(`                 ${pairs.join('  ')}`);
              }
              // On a multi-influence attachment those pairs are the model's
              // WORLD displacements, and the file holds one `Mᵢ⁻¹·D` pair per
              // influence instead (issue #389). Printing the first without the
              // second would put numbers on the screen that are nowhere in the
              // artifact — the exact gap this block exists to close.
              if (gen.expanded !== undefined) {
                console.log(
                  `               written as ${gen.expanded.length / 2} per-influence pair(s), each vertex's D through ` +
                    'its own bone inverse',
                );
                for (let i = 0; i < gen.expanded.length / 2; i += 4) {
                  const pairs: string[] = [];
                  for (let k = i; k < Math.min(i + 4, gen.expanded.length / 2); k++) {
                    pairs.push(`i${String(k).padStart(3)} (${gen.expanded[2 * k]}, ${gen.expanded[2 * k + 1]})`);
                  }
                  console.log(`                 ${pairs.join('  ')}`);
                }
              }
            }
          }
        }
      }
    }
    // The draw-order timeline names no target, so it hangs off the animation
    // rather than off a slot — and a timeline `explain` did not print would be a
    // timeline nobody could check without reading the emitted JSON.
    if (anim.drawOrder) {
      console.log(`    drawOrder  ${anim.drawOrder.length} key(s)  <- whole animation, offsets against the SETUP order`);
      for (const key of anim.drawOrder) {
        const offsets = Array.isArray(key.offsets)
          ? (key.offsets as Array<{ slot: string; offset: number }>)
              .map((o) => `${o.slot}${o.offset >= 0 ? '+' : ''}${o.offset}`)
              .join(' ')
          : 'back to the setup order';
        console.log(`      t=${String(keyTimeOf('drawOrder key', key)).padEnd(7)} ${offsets}`);
      }
    }
  }

  // The `MEMBER` block sits beside the `DEFORM` one and for the same reason:
  // both re-print timelines the reader has just read, in the arrangement the
  // question needs rather than the one the format has.
  for (const line of memberReportLines(result)) console.log(line);
}
