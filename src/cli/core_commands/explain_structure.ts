import { droppedStateReason, type CompileOptions } from '../../compile.ts';
import { type CompileResult } from '../../types.ts';
import { MESH_KIND_NOTES } from '../explain_report.ts';
import { meshBudget, meshDepthNote, meshFit, meshInfluenceNote, printAlphaClips } from '../shared.ts';

export function printExplainSetup(result: CompileResult, opts: CompileOptions): void {
  // A rig may state that it has no stage at all (issue #578), and the two must
  // not print alike: `undefined x undefined` is what a template does with an
  // absence, and it reads like a defect in the tool rather than a claim in the
  // spec. The stage is the model's (issue #907): the header's box is the
  // setup-pose bounding box, which is not the stage and is not printed as it.
  const stage = result.model.stage === null ? 'none declared' : `${result.model.stage.width} x ${result.model.stage.height}`;
  console.log(`\nstage  ${stage}  (spine ${result.skeleton.skeleton.spine})`);

  // The crop note describes where the numbers CAME from, and without a manifest
  // they came from the rig spec's own literals — there is no crop to be relative
  // to. Printing it anyway told a rung-3 author their bone positions were in a
  // coordinate system that did not exist in their rig.
  const frame = opts.manifestPath ? '  (crop y-down -> spine y-up, origin at the bottom-left of the crop)' : '  (spine world: y up)';
  console.log(`\nbones${frame}`);
  for (const b of result.skeleton.bones) {
    // `rotation` is the axis keystone and the grips' radial facing, so it earns
    // a column even though it is absent on most bones.
    const rot = b.rotation === undefined ? '' : `  rotation=${b.rotation}`;
    console.log(`  ${b.name.padEnd(12)} parent=${(b.parent ?? '-').padEnd(10)} x=${b.x ?? 0} y=${b.y ?? 0}${rot}`);
  }

  console.log('\nslots  (array order IS the draw order)');
  // The DEFAULT skin's placeholders, resolved by name. It was `skins[0]` until
  // issue #541, which is the same thing only because rigc pins `default` at
  // index 0 — a property of the emitter that this report should not be quietly
  // relying on. Reading it by name means a change to the skins ORDER cannot turn
  // this line into a report about some other skin.
  const defaultSkin = result.skeleton.skins.find((skin) => skin.name === 'default');
  // ...and a skeleton may declare none (issue #801), in which case every
  // `attachments=[]` below is true and says nothing — so the line above the
  // column says where the placeholders are instead of letting it read as
  // "this rig has no art".
  if (defaultSkin === undefined) {
    const names = result.skeleton.skins.map((skin) => JSON.stringify(skin.name));
    console.log(
      `  (this skeleton declares no default skin, so the attachments column lists none; its placeholders are in ` +
        `${names.length === 0 ? 'no skin at all' : `the named skin(s) ${names.join(', ')}`})`,
    );
  }
  for (const s of result.skeleton.slots) {
    const atts = Object.keys(defaultSkin?.attachments[s.name] ?? {});
    console.log(
      `  ${s.name.padEnd(12)} bone=${s.bone.padEnd(12)} setup=${(s.attachment ?? 'null').padEnd(22)} color=${s.color ?? 'ffffffff'}  attachments=[${atts.join(', ')}]`,
    );
  }
}

export function printExplainStructure(result: CompileResult): void {
  // Path constraints, with the curve each one follows MEASURED — its length and
  // its curve count are the two numbers an author cannot get from the spec, and
  // `position` means nothing without the first of them under `positionMode:
  // "percent"`. Read off the emitted attachment rather than recomputed here.
  const constraintsOf = (type: string) => (result.skeleton.constraints ?? []).filter((c) => c.type === type);
  const pathConstraints = constraintsOf('path');
  if (pathConstraints.length) {
    console.log('\npath constraints  (position is a fraction of the measured length under positionMode "percent")');
    for (const c of pathConstraints) {
      const slot = String(c.slot);
      const attachments = result.skeleton.skins.flatMap((skin) => Object.values(skin.attachments[slot] ?? {}));
      const curve = attachments.find((att) => (att as { type?: string }).type === 'path') as
        | { lengths?: number[]; closed?: boolean; constantSpeed?: boolean }
        | undefined;
      // `vertexCount / 3` entries on both shapes since issue #804, so an open
      // path's curves are one fewer than its entries and its length is the last
      // CURVE's entry — the trailing one is the wrap-around curve nothing reads.
      const lengths = (curve?.lengths ?? []).slice(0, curve?.closed ? undefined : -1);
      console.log(
        `  ${c.name.padEnd(12)} slot=${slot.padEnd(12)} bones=[${(c.bones as string[]).join(', ')}] ` +
          `position=${c.position ?? 0} ${String(c.positionMode ?? 'percent')}/${String(c.spacingMode ?? 'length')}/${String(c.rotateMode ?? 'tangent')}`,
      );
      console.log(
        `  ${''.padEnd(12)} curve: ${lengths.length} curve(s), ${lengths[lengths.length - 1] ?? 0} long, ` +
          `${curve?.closed ? 'closed' : 'open'}, constantSpeed=${curve?.constantSpeed ?? true}`,
      );
    }
  }

  const sliders = constraintsOf('slider');
  if (sliders.length) {
    console.log('\nsliders  (each applies one animation at a time it chooses)');
    for (const c of sliders) {
      const driver = c.bone === undefined ? `time=${c.time ?? 0} (keyed by slider.${c.name}.time)` : `bone=${String(c.bone)}.${String(c.property)}`;
      console.log(
        `  ${c.name.padEnd(12)} applies=${String(c.animation).padEnd(14)} ${driver}  ` +
          `mix=${c.mix ?? 1} loop=${c.loop ?? false} additive=${c.additive ?? false}`,
      );
    }
  }

  // Which bones and constraints a skin switches on. Printed because the pairing
  // with `skin: true` is invisible in the emitted file: a member list and a
  // skinRequired flag are two keys in two places, and only together do they mean
  // "this bone belongs to this skin".
  const skinMembers = result.skeleton.skins.filter((skin) => skin.bones?.length || skin.ik?.length || skin.transform?.length || skin.path?.length || skin.physics?.length || skin.slider?.length);
  if (skinMembers.length) {
    console.log('\nskin members  (skinRequired bones and constraints, active only under their own skin)');
    for (const skin of skinMembers) {
      const lists = (['bones', 'ik', 'transform', 'path', 'physics', 'slider'] as const)
        .filter((key) => skin[key]?.length)
        .map((key) => `${key}=[${skin[key]!.join(', ')}]`)
        .join(' ');
      console.log(`  ${skin.name.padEnd(12)} ${lists}`);
    }
  }

  printAlphaClips(result);
  if (result.meshes.length) {
    console.log('\nmeshes');
    for (const kind of new Set(result.meshes.map((m) => m.kind))) console.log(`  ${MESH_KIND_NOTES[kind]}`);
    for (const m of result.meshes) {
      // The depth block belongs here more than it belongs in `build`: `explain`
      // is the command that says what a spec MEANS, and the turn ceiling is the
      // number an author needs before writing a key rather than after a refusal.
      // It was absent, while `docs/AUTHORING.md` said both commands printed it.
      console.log(
        `  ${m.slot.padEnd(12)} ${m.kind.padEnd(8)} ${m.vertices} vertices / ${m.triangles} triangles  ` +
          `${meshBudget(result.rig)}  bones=[${m.bones.join(', ')}]${meshFit(m)}` +
          meshDepthNote(m) +
          meshInfluenceNote(m),
      );
    }
  }

  if (result.droppedStates.length) {
    // The heading said "no PNG on disk" and the line printed the path, on a
    // command that takes `--atlas-in` like `build` does — so an explain of a
    // pack build named a file it never opened. Same renderer as the other two
    // printers now, for the same reason they share one (issue #671).
    console.log('\ndropped states (listed in the manifest, no art behind them)');
    for (const d of result.droppedStates) console.log(`  ${d.slot}/${d.state}  ${droppedStateReason(d)}`);
  }
}
