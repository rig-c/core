import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeModelRecordsProbe } from '../../support/model-fixtures.ts';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE, modelDocument } from '../../../src/model.ts';
import { type SpineSkeletonJson } from '../../../src/types.ts';
import { CoreInputError, readModel } from '../../../src/core/index.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { ROOT } from '../../support/root.ts';
import type { Say } from './compilation.ts';

export function checkSpineBinding(say: Say, work: string): void {
  // --- MD10: the document carries referenceScale as the Spine file is read, and readModel refuses one without it (#958) --
  {
    const probes: string[] = [];
    const { dirs, motionPath } = writeModelRecordsProbe();
    const rig = JSON.parse(readFileSync(dirs.rigPath, 'utf8')) as { skeleton: Record<string, unknown> };
    // The rig stating none, the parser's own value, and another: the model holds what spine-core reads the written header as.
    const STATED: Array<number | undefined> = [undefined, UNSTATED_REFERENCE_SCALE, UNSTATED_REFERENCE_SCALE / 2];
    const lines: string[] = [];
    let text = '';
    STATED.forEach((stated, i) => {
      const rigPath = join(dirs.dir, `scale-${i}.rig.json`);
      writeFileSync(rigPath, `${JSON.stringify({ ...rig, skeleton: { ...rig.skeleton, ...(stated === undefined ? {} : { referenceScale: stated }) } }, null, 2)}\n`);
      const label = stated === undefined ? 'stating none' : `stating ${stated}`;
      try {
        const built = compile({ rigPath, motionPath, outDir: join(dirs.dir, `out-${i}`), imagesDir: dirs.dir });
        const header = (JSON.parse(built.skeletonText) as SpineSkeletonJson).skeleton as Record<string, unknown>;
        const read = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(built.atlasText))).readSkeletonData(built.skeletonText).referenceScale;
        const doc = modelDocument(built.model, built.skeletonText, built.atlasText);
        const core = readModel(doc).referenceScale;
        const want = stated ?? UNSTATED_REFERENCE_SCALE;
        if (built.model.referenceScale !== want) probes.push(`a rig ${label}: the model holds ${built.model.referenceScale}, not ${want}`);
        if (read !== built.model.referenceScale) probes.push(`a rig ${label}: spine-core reads the header as ${read}, the model holds ${built.model.referenceScale}`);
        if (core !== built.model.referenceScale) probes.push(`a rig ${label}: readModel reads ${core}, the model holds ${built.model.referenceScale}`);
        if (('referenceScale' in header) !== (want !== UNSTATED_REFERENCE_SCALE)) probes.push(`a rig ${label}: the header ${'referenceScale' in header ? 'states' : 'omits'} referenceScale — it is omitted exactly at the parser's ${UNSTATED_REFERENCE_SCALE}`);
        lines.push(`${label}: header ${'referenceScale' in header ? `states ${String(header.referenceScale)}` : 'omits it'}, spine-core reads ${read}, the document ${core}`);
        if (stated === undefined) text = doc;
      } catch (err) {
        probes.push(`a rig ${label} did not compile: ${(err as Error).message}`);
      }
    });
    const refusals: string[] = [];
    if (text !== '') {
      const base = JSON.parse(text) as Record<string, unknown>;
      const PLANTS: Array<[string, (d: Record<string, unknown>) => void, string]> = [
        ['referenceScale left out', (d) => delete d.referenceScale, 'section "referenceScale" is missing'],
        ['referenceScale spelled as a string', (d) => (d.referenceScale = String(UNSTATED_REFERENCE_SCALE)), `referenceScale is "${UNSTATED_REFERENCE_SCALE}", not a finite number`],
        ['referenceScale null', (d) => (d.referenceScale = null), 'referenceScale is null, not a finite number'],
      ];
      for (const [label, edit, expected] of PLANTS) {
        const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
        edit(copy);
        const why = coreRefusal(JSON.stringify(copy));
        if (!why.includes(expected)) probes.push(`${label}: refused with ${JSON.stringify(why.slice(0, 200))}, not naming ${JSON.stringify(expected)}`);
        else refusals.push(label);
      }
    }
    rmSync(dirs.dir, { recursive: true, force: true });
    const ok = probes.length === 0;
    say(
      'MD10_THE_DOCUMENT_CARRIES_REFERENCE_SCALE_AS_SPINE_CORE_READS_THE_HEADER_AND_READ_MODEL_REFUSES_IT_MISSING',
      ok,
      probeDetail(ok, probes, `three rigs — ${lines.join('; ')}; plants refused by name: ${refusals.join(', ')}`),
      'issue #958: a physics constraint\'s wind and gravity act over the skeleton\'s referenceScale, so the model states the number the Spine file is read as — the stated one, or the parser\'s value where the header omits it — and a document without it would leave the core to guess',
    );
  }

  // --- MD08–MD09: the document records the skeleton.json written beside it (issue #968) --
  //
  // `rigc render` poses a build through rigc's core from this document, so the
  // document has to say which Spine file it was written with: `spine.sha256`.
  // MD08 holds `build` writing the digest of the exact bytes it writes, the same
  // on two builds; MD09 holds `readModel` refusing the section missing, not hex,
  // or carrying a field it does not read, each by its path.
  let spineBuild: { out: string; text: string } | null = null;
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const outs = ['s1', 's2'].map((label) => join(work, 'spine-digest', label));
      const runs = outs.map((out) => runCli(['build', '--rig', join(galleryRoot, name, 'rig.json'), '--motion', join(galleryRoot, name, 'motion.json'), '--out', out]));
      const digests = outs.map((out, i) => {
        if (runs[i].status !== 0 || !existsSync(join(out, MODEL_DOCUMENT_FILE))) {
          probes.push(`build ${i + 1} of gallery/${name} exited ${runs[i].status} or wrote no ${MODEL_DOCUMENT_FILE}`);
          return null;
        }
        const text = readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
        const recorded = (JSON.parse(text) as { spine?: { sha256?: unknown } }).spine?.sha256;
        const actual = createHash('sha256').update(readFileSync(join(out, 'skeleton.json'))).digest('hex');
        if (recorded !== actual) probes.push(`build ${i + 1}: the document records ${JSON.stringify(recorded)} and skeleton.json beside it hashes to ${actual}`);
        if (Object.keys(JSON.parse(text) as object).at(-1) !== 'spine') probes.push(`build ${i + 1}: spine is not the document's last section`);
        if (i === 0) spineBuild = { out, text };
        return recorded;
      });
      if (digests[0] !== digests[1]) probes.push(`two builds recorded ${JSON.stringify(digests)}`);
      if (readModel(readFileSync(join(outs[0], MODEL_DOCUMENT_FILE), 'utf8')).spine.sha256 !== digests[0]) probes.push('readModel does not carry the recorded digest');
      detail = `gallery/${name}, built twice: both documents end in spine.sha256 ${String(digests[0]).slice(0, 12)}…, the SHA-256 of the skeleton.json each build wrote beside it, and readModel carries it`;
    }
    const ok = probes.length === 0;
    say(
      'MD08_THE_DOCUMENT_RECORDS_THE_SHA256_OF_THE_SKELETON_JSON_BUILD_WROTE_BESIDE_IT',
      ok,
      probeDetail(ok, probes, detail),
      'issue #968: the render poses a build from its document, and a skeleton.json edited after the build and left beside it was drawn from the document — the build\'s rig, not the file named. The digest is what lets the render tell',
    );
  }
  {
    const probes: string[] = [];
    const read: string[] = [];
    const built = spineBuild as { out: string; text: string } | null;
    if (built === null) probes.push('MD08 built no document to plant');
    else {
      const doc = JSON.parse(built.text) as Record<string, unknown>;
      const refusal = (label: string, edit: (d: Record<string, unknown>) => void, want: string): void => {
        const copy = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
        edit(copy);
        try {
          readModel(JSON.stringify(copy));
          probes.push(`${label}: read without a refusal`);
        } catch (err) {
          const msg = (err as Error).message;
          if (!(err instanceof CoreInputError) || !msg.includes(want)) probes.push(`${label}: refused as ${JSON.stringify(msg.slice(0, 200))}, not naming ${JSON.stringify(want)}`);
          else read.push(label);
        }
      };
      refusal('the section removed', (d) => delete d.spine, 'section "spine" is missing');
      refusal('the digest in capitals', (d) => (d.spine = { sha256: (doc.spine as { sha256: string }).sha256.toUpperCase() }), 'spine.sha256 is');
      refusal('the digest one digit short', (d) => (d.spine = { sha256: (doc.spine as { sha256: string }).sha256.slice(1) }), 'not 64 lowercase hex digits');
      refusal('the digest absent', (d) => (d.spine = {}), 'spine.sha256 is absent');
      refusal('a second field', (d) => (d.spine = { ...(doc.spine as object), file: 'skeleton.json' }), 'spine: field "file" is not one this reader knows');
      refusal('a string for the section', (d) => (d.spine = 'x'), 'spine is "x"');
      try {
        readModel(built.text);
      } catch (err) {
        probes.push(`the unplanted document was refused: ${(err as Error).message.slice(0, 200)}`);
      }
    }
    const ok = probes.length === 0 && read.length === 6;
    say(
      'MD09_READMODEL_REFUSES_A_SPINE_DIGEST_MISSING_MALFORMED_OR_WITH_A_FIELD_IT_DOES_NOT_READ_BY_PATH',
      ok,
      probeDetail(ok, probes, `the unplanted document read; refused by path: ${read.join(', ')}`),
      'a digest the reader accepted in any spelling would be a binding the render could not trust, and a missing one would have to be read as "any file" — the silence the digest exists to remove',
    );
  }
}
