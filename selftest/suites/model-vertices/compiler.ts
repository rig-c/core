import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { compileProbe } from '../../support/mesh-probe.ts';
import { attachmentAsFileText } from '../../support/model-record-helpers.ts';
import { compile } from '../../../src/compile.ts';
import { boneIndexOf, emitSkinAttachments } from '../../../src/emit_spine.ts';
import { isModelVertexAttachment } from '../../../src/model.ts';
import { type CompileResult, type SpineSkeletonJson } from '../../../src/types.ts';
import { ROOT } from '../../support/root.ts';
import { trackedFiles } from '../../support/tracked-paths.ts';
import { writeModelVerticesProbe, type VertexReporter } from './probe.ts';

/** Each entry is a problem `MV08` found in the compiler sources. */
function compileVertexSourceProblems(text: string): string[] {
  const code = codeOnly(text);
  const count = (re: RegExp): number => (code.match(re) ?? []).length;
  const problems: string[] = [];
  const spineTypes = count(/\bSpine(Mesh|Path|BoundingBox|Clipping)Attachment\b/g);
  if (spineTypes !== 0) problems.push(`a Spine vertex-attachment type is named ${spineTypes} time(s); compile builds model records`);
  const encoders = count(/\b(encodeWeightedVertices|encodeNamedWeights)\b/g);
  if (encoders !== 0) problems.push(`an index encoder is named ${encoders} time(s); the run's bone index is the emitter's`);
  // Since issue #919 the skins' attachments are emitted inside `emitSkins`, and
  // since issue #922 `emitSkins` is called inside `emitSkeleton` (`MD02`).
  const emits = count(/\bemitSkins\(/g);
  if (emits !== 0) problems.push(`emitSkins is called ${emits} time(s); the skins' attachments are emitted once, inside emitSkeleton`);
  const findIndex = count(/\.findIndex\(\(b\) => b\.name/g);
  if (findIndex !== 0) problems.push(`a bone's position is looked up ${findIndex} time(s); a binding names its bone`);
  const intake = count(/\bbindRawRun\(/g);
  if (intake !== 3) problems.push(`bindRawRun appears ${intake} time(s), not 3 (its definition and the two intakes — polygon and mesh)`);
  return problems;
}

export function checkCompiler(work: string, say: VertexReporter): void {
  // --- MV08: compiled rigs' attachments are their model through the emitter, and compile binds by name --
  {
    const probes: string[] = [];
    const files = ['src/compile.ts', ...trackedFiles(ROOT).filter((path) => path.startsWith('src/compile/') && path.endsWith('.ts'))];
    const source = files.map((path) => readFileSync(resolve(ROOT, path), 'utf8')).join('\n');
    probes.push(...compileVertexSourceProblems(source));
    const plants: Array<[string, string]> = [
      ['a Spine mesh type named', `${source}\ntype Back = SpineMeshAttachment;\n`],
      ['the index encoder named', `${source}\nconst old = encodeNamedWeights;\n`],
      ['a second emission', `${source}\nconst again = emitSkins(skins, indexOf, order);\n`],
      ['a bone looked up by position', `${source}\nconst at = bones.findIndex((b) => b.name === name);\n`],
      ['a third raw intake', `${source}\nconst more = bindRawRun(run, bones, where);\n`],
    ];
    for (const [label, text] of plants) {
      if (compileVertexSourceProblems(text).length !== 1) probes.push(`the plant "${label}" raised ${compileVertexSourceProblems(text).length} problem(s), not one`);
    }
    const galleryRoot = resolve(ROOT, 'gallery');
    const gallery = existsSync(galleryRoot)
      ? readdirSync(galleryRoot).sort().filter((name) => existsSync(join(galleryRoot, name, 'rig.json')) && existsSync(join(galleryRoot, name, 'motion.json')))
      : [];
    const probe = writeModelVerticesProbe();
    let records = 0;
    let passedThrough = 0;
    let rigs = 0;
    const entries: Array<{ label: string; build: () => CompileResult }> = [
      { label: 'the four-kind probe rig', build: () => compileProbe(probe) },
      ...gallery.map((name, i) => ({ label: `gallery/${name}`, build: () => compile({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: join(work, `emit${i}`) }) })),
    ];
    for (const { label, build } of entries) {
      let result: CompileResult;
      try {
        result = build();
      } catch (err) {
        probes.push(`${label} did not compile: ${(err as Error).message}`);
        continue;
      }
      rigs++;
      const file = JSON.parse(result.skeletonText) as SpineSkeletonJson;
      const indexOf = boneIndexOf(result.model.bones);
      let fileCount = 0;
      for (const skin of file.skins) for (const perSlot of Object.values(skin.attachments)) fileCount += Object.keys(perSlot).length;
      let modelCount = 0;
      for (const { name: skinName, attachments: table } of result.model.skins) {
        const fileSkin = file.skins.find((s) => s.name === skinName);
        const emitted = emitSkinAttachments(table, indexOf);
        for (const [slot, perSlot] of Object.entries(table)) {
          for (const [placeholder, entry] of Object.entries(perSlot)) {
            modelCount++;
            const want = fileSkin?.attachments[slot]?.[placeholder];
            if (want === undefined) {
              probes.push(`${label} ${skinName}/${slot}/${placeholder}: in the model and not in the file`);
              continue;
            }
            if (!isModelVertexAttachment(entry)) {
              // A region or linked mesh is a model record too since issue #919 (`MS02`, `MS03` hold its keys).
              passedThrough++;
              if (attachmentAsFileText(emitted[slot][placeholder]) !== JSON.stringify(want)) probes.push(`${label} ${skinName}/${slot}/${placeholder}: a region or linked-mesh record through the emitter and the two passes is not the file's attachment`);
              continue;
            }
            records++;
            const foreign = Object.keys(entry).filter((k) => k === 'type' || k === 'color');
            if (foreign.length > 0) probes.push(`${label} ${skinName}/${slot}/${placeholder}: the model record carries the Spine key(s) ${foreign.join(', ')}`);
            if (attachmentAsFileText(emitted[slot][placeholder]) !== JSON.stringify(want)) probes.push(`${label} ${skinName}/${slot}/${placeholder}: the model record through the emitter and the two passes is not the file's attachment`);
          }
        }
      }
      if (modelCount !== fileCount) probes.push(`${label}: the model holds ${modelCount} attachment(s) and the file ${fileCount}`);
      if (label === 'the four-kind probe rig') {
        const kinds = new Set<string>();
        for (const { attachments: table } of result.model.skins) for (const perSlot of Object.values(table)) for (const entry of Object.values(perSlot)) if (isModelVertexAttachment(entry)) kinds.add(entry.kind);
        if (kinds.size !== 4) probes.push(`the probe rig built ${[...kinds].join(', ')}; all four kinds are its point`);
      }
    }
    rmSync(probe.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'MV08_COMPILED_ATTACHMENTS_ARE_THE_MODEL_THROUGH_THE_EMITTER_AND_COMPILE_BINDS_BY_NAME',
      held,
      probeDetail(held, probes, `${rigs} rig(s) compiled in process — the four-kind probe and every gallery rig: ${records} model record(s), each carrying neither \`type\` nor \`color\`, through \`emitSkinAttachments\` and the two passes are the file's attachment text, and so are ${passedThrough} region or linked-mesh record(s); \`src/compile.ts\`, comments aside, names no Spine vertex-attachment type and no index encoder, calls no \`emitSkins\` (it runs inside \`emitSkeleton\`, issue #922), looks up no bone by position and decodes a raw run at exactly two intakes; each of ${plants.length} plants raises exactly its own problem`),
      'issue #917\'s shape: the model holds values and the emitter owns the bytes — the four vertex kinds are built as records, the skins\' attachments are turned into Spine\'s at one line of the assembly, and nothing in the compiler reads a bone index back',
    );
  }
}
