import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { probeDetail, reportCase } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateBase, runHashes, withoutAddedModelDocument } from '../support/emit-hash-helpers.ts';
import { BASE_COMMAND, BASE_FILE, compareHashes, comparisonLines, type HashesDocument, readHashes, recipesText } from '../../tools/emit_hashes.ts';
import { ROOT } from '../support/root.ts';
import { checkAttachments } from './model-records/attachments.ts';
import { checkConstraintsEventsAndSkins } from './model-records/constraints-events-skins.ts';
import { checkCompiler } from './model-records/compiler.ts';

// ---------------------------------------------------------------------------
// the compiled model's remaining records: slots, skins, constraints, events (issue #919)
// ---------------------------------------------------------------------------

/**
 * The compiled model's remaining structural records and the Spine emitter
 * (issue #919): each record kind emits its keys in the order its constructor
 * wrote them, each omission the constructors made inline is the emitter's and
 * leaves the value in the model, the editor's skin order is applied at
 * emission, the read-back sites read the model and refuse in the words they
 * did, `compile.ts` names no Spine record type, and — against the base hash
 * document `gateBase` returns — every recipe it lists lands byte-identical.
 */
function runModelRecordsSuite(): { failures: number; gateHole: boolean } {
  console.log('\n── model-records: slots, skins, constraints and events as model records, the Spine emitter their one writer (issue #919) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-model-records-'));

  checkAttachments(say);
  checkConstraintsEventsAndSkins(say);
  checkCompiler(say, work);

  // --- MS12: every recipe of the base document hashes identical --
  let gateHole = false;
  {
    const gate = gateBase();
    if (gate === null) {
      gateHole = true;
      console.log(`  SKIP  MS12 did not run: RIGC_EMIT_HASHES_BASE names no base hash document and there is no ${BASE_FILE} (write it with \`${BASE_COMMAND}\`).`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — the structural records\' byte identity against a base commit was not measured here.');
    } else {
      const basePath = gate.shown;
      const probes: string[] = [];
      let base: HashesDocument | null = null;
      try {
        base = readHashes(gate.path);
      } catch (err) {
        probes.push(`the base document ${basePath} could not be read: ${(err as Error).message}`);
      }
      // Every row whose staged inputs this tree has: the gallery always, the fetched exports when `examples/` is linked.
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
          const first = flipped.recipes[0];
          const file = first.files[0];
          if (file === undefined) probes.push(`${first.name} has no hashed file in the base`);
          else {
            file.sha256 = `${file.sha256[0] === '0' ? '1' : '0'}${file.sha256.slice(1)}`;
            const p = compareHashes(flipped, withoutAddedModelDocument(flipped, after, join(work, 'gate')));
            if (p.identical || p.differ.length !== 1 || p.differ[0].name !== first.name) probes.push(`one flipped base hash read ${p.identical ? 'IDENTICAL' : comparisonLines(p).join(' | ')}`);
          }
        }
      }
      if (absent > 0) console.log(`          ⚠️ HOLE: ${absent} row(s) of the base document were not run, their inputs are not in this tree (run \`bun run fetch-examples\`).`);
      const held = probes.length === 0;
      say(
        'MS12_EVERY_RECIPE_WITH_ITS_INPUTS_HERE_HASHES_IDENTICAL_TO_THE_BASE_DOCUMENT',
        held,
        probeDetail(held, probes, `${rows.length} row(s) of ${basePath} built through \`tools/emit_hashes.ts\` on this tree (${absent} without their inputs here): ${verdict}; the same rows with the first one's hash flipped read DIFF naming it alone`),
        'issue #919\'s gate as a control: the null setups and the physics table\'s omitted defaults the corpus does reach live in the fetched exports and the gallery alike, so every row whose inputs are present is run rather than the gallery alone',
      );
    }
  }

  rmSync(work, { recursive: true, force: true });
  return { failures: bad, gateHole };
}

export { runModelRecordsSuite };
