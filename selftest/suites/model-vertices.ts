import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateBase, runHashes, withoutAddedModelDocument } from '../support/emit-hash-helpers.ts';
import { BASE_COMMAND, BASE_FILE, compareHashes, comparisonLines, type HashesDocument, readHashes, recipesText } from '../../tools/emit_hashes.ts';
import { checkBinding } from './model-vertices/binding.ts';
import { checkGeometry } from './model-vertices/geometry.ts';
import { checkCompiler } from './model-vertices/compiler.ts';

/**
 * The compiled model's four vertex-attachment kinds and the Spine emitter
 * (issue #917): a weighted vertex names its bone in the model and the emitter
 * writes its index once, against the model's bone order; each kind's keys come
 * out in the order its builder wrote them; the decoders that read the emitted
 * run back read the model instead and say the same numbers to the bit; and,
 * against the base hash document (`gateBase`: the tracked gallery base, or a
 * fuller one `RIGC_EMIT_HASHES_BASE` names), every gallery rig lands byte-identical.
 */
function runModelVerticesSuite(): { failures: number; gateHole: boolean } {
  console.log('\n── model-vertices: vertex attachments as model records, bound by bone name (issue #917) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-model-vertices-'));

  checkBinding(say);
  checkGeometry(work, say);
  checkCompiler(work, say);

  // --- MV09: every gallery rig hashes identical to the base document's rows --
  let gateHole = false;
  {
    const gate = gateBase();
    if (gate === null) {
      gateHole = true;
      console.log(`  SKIP  MV09 did not run: RIGC_EMIT_HASHES_BASE names no base hash document and there is no ${BASE_FILE} (write it with \`${BASE_COMMAND}\`).`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — the vertex attachments\' byte identity against a base commit was not measured here.');
    } else {
      const basePath = gate.shown;
      const probes: string[] = [];
      let base: HashesDocument | null = null;
      try {
        base = readHashes(gate.path);
      } catch (err) {
        probes.push(`the base document ${basePath} could not be read: ${(err as Error).message}`);
      }
      const rows = (base?.recipes ?? []).filter((r) => r.name.startsWith('gallery/'));
      if (base !== null && rows.length === 0) probes.push('the base document has no gallery row');
      let verdict = '';
      if (base !== null && rows.length > 0) {
        const recipesPath = join(work, 'gate-recipes.json');
        writeFileSync(recipesPath, recipesText(rows.map((r) => ({ name: r.name, stage: r.stage, commands: r.commands }))));
        const out = join(work, 'gate.json');
        const run = runHashes(['run', '--recipes', recipesPath, '--out', out, '--work', join(work, 'gate')]);
        if (run.status !== 0) probes.push(`the run exited ${run.status}: ${run.stderr.trim().slice(0, 200)}`);
        let after: HashesDocument | null = null;
        try {
          after = readHashes(out);
        } catch (err) {
          probes.push(`the run wrote no readable document: ${(err as Error).message}`);
        }
        if (after !== null) {
          const baseRows: HashesDocument = { ...base, recipes: rows };
          const c = compareHashes(baseRows, withoutAddedModelDocument(baseRows, after, join(work, 'gate')));
          verdict = c.identical ? `IDENTICAL over ${c.recipes} recipe(s) and ${c.files} file(s)` : comparisonLines(c).join(' | ');
          if (!c.identical) probes.push(`against the base: ${verdict}`);
          // The plant: the last row's first hash flipped must read DIFF naming that row.
          const flipped: HashesDocument = JSON.parse(JSON.stringify(baseRows)) as HashesDocument;
          const last = flipped.recipes[flipped.recipes.length - 1];
          const file = last.files[0];
          if (file === undefined) probes.push(`${last.name} has no hashed file in the base`);
          else {
            file.sha256 = `${file.sha256[0] === '0' ? '1' : '0'}${file.sha256.slice(1)}`;
            const p = compareHashes(flipped, withoutAddedModelDocument(flipped, after, join(work, 'gate')));
            if (p.identical || p.differ.length !== 1 || p.differ[0].name !== last.name) probes.push(`one flipped base hash read ${p.identical ? 'IDENTICAL' : comparisonLines(p).join(' | ')}`);
          }
        }
      }
      const held = probes.length === 0;
      say(
        'MV09_EVERY_GALLERY_RIG_HASHES_IDENTICAL_TO_THE_BASE_DOCUMENTS_ROWS',
        held,
        probeDetail(held, probes, `${rows.map((r) => r.name).join(', ')} built through \`tools/emit_hashes.ts\` on this tree against ${basePath}: ${verdict}; the same rows with the last one's hash flipped read DIFF naming it alone`),
        'issue #917\'s gate as a control, the way `MB07` holds #915\'s: the gallery carries generated meshes of every generator kind the manifest and the rig spec reach and the tree\'s one measured path, so every gallery row is run rather than two; the bounding box and clipping polygon are the fetched corpus\'s and are held by the full nineteen-recipe run in the PR',
      );
    }
  }

  rmSync(work, { recursive: true, force: true });
  return { failures: bad, gateHole };
}

export { runModelVerticesSuite };
