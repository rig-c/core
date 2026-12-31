import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateBase, runHashes, withoutAddedModelDocument } from '../support/emit-hash-helpers.ts';
import { BASE_COMMAND, BASE_FILE, compareHashes, comparisonLines, type HashesDocument, readHashes, recipesText } from '../../tools/emit_hashes.ts';
import { ROOT } from '../support/root.ts';
import { buildAnimationProbe } from './model-animations/probe.ts';
import { checkGroups } from './model-animations/groups.ts';
import { checkKeys } from './model-animations/keys.ts';
import { checkGallery } from './model-animations/gallery.ts';
import { checkOrdering } from './model-animations/ordering.ts';

// ---------------------------------------------------------------------------
// the animations as model records, the Spine emitter their writer (issue #921)
// ---------------------------------------------------------------------------

/**
 * The compiled model's animations and the Spine emitter (issue #921): the
 * groups in `readAnimation`'s order and only when non-empty, the editor's
 * animation order and its refusal raised by the emitter, the every-global
 * physics timeline at the empty name in its track's position, an ik key's flags
 * in effect held and the default ones left out, a hold written `stepped`, the
 * draw-order sort, every key a fresh copy the passes cannot reach back through,
 * `compile.ts` naming no Spine animation type, and — against the base hash
 * document `gateBase` returns — every recipe it lists landing byte-identical.
 */
function runModelAnimationsSuite(): { failures: number; gateHole: boolean } {
  console.log('\n── model-animations: the animations as model records, the Spine emitter their writer (issue #921) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-model-animations-'));
  const probe = buildAnimationProbe();
  checkGroups(say, probe);
  checkKeys(say, probe);
  checkGallery(say, probe, work);
  checkOrdering(say, probe);

  // --- MA12: every recipe of the base document hashes identical --
  let gateHole = false;
  {
    const gate = gateBase();
    if (gate === null) {
      gateHole = true;
      console.log(`  SKIP  MA12 did not run: RIGC_EMIT_HASHES_BASE names no base hash document and there is no ${BASE_FILE} (write it with \`${BASE_COMMAND}\`).`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — the animations\' byte identity against a base commit was not measured here.');
    } else {
      const basePath = gate.shown;
      const probes: string[] = [];
      let base: HashesDocument | null = null;
      try {
        base = readHashes(gate.path);
      } catch (err) {
        probes.push(`the base document ${basePath} could not be read: ${(err as Error).message}`);
      }
      const present = (from: string): boolean => existsSync(isAbsolute(from) ? from : resolve(ROOT, from));
      const rows = (base?.recipes ?? []).filter((r) => r.stage.every((s) => present(s.from)));
      const absent = (base?.recipes ?? []).length - rows.length;
      if (base !== null && rows.length === 0) probes.push('no row of the base document has its inputs in this tree');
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
      if (absent > 0) console.log(`          ⚠️ HOLE: ${absent} row(s) of the base document were not run, their inputs are not in this tree (run \`bun run fetch-examples\`).`);
      const held = probes.length === 0;
      say(
        'MA12_EVERY_RECIPE_WITH_ITS_INPUTS_HERE_HASHES_IDENTICAL_TO_THE_BASE_DOCUMENT',
        held,
        probeDetail(held, probes, `${rows.length} row(s) of ${basePath} built through \`tools/emit_hashes.ts\` on this tree (${absent} without their inputs here): ${verdict}; the same rows with the last one's hash flipped read DIFF naming it alone`),
        'issue #921\'s gate as a control: the ik flag restatement, the events and most draw-order keys the corpus reaches are in the fetched exports, so every row whose inputs are present is run rather than the gallery alone',
      );
    }
  }

  rmSync(work, { recursive: true, force: true });
  return { failures: bad, gateHole };
}

export { runModelAnimationsSuite };
