import { join } from 'node:path';
import { existsSync, cpSync, readFileSync, statSync } from 'node:fs';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { type HashesDocument, readHashes, compareHashes } from '../../../tools/emit_hashes.ts';
import { runHashes } from '../../support/emit-hash-helpers.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { editSpecBones } from '../../support/hash-fixtures.ts';

export function checkHashRuns(work: string, pair: string[], galleryRoot: string, recipesPath: string, say: (...args: Parameters<typeof reportCase>) => void) {
  const runAt = (label: string, workDir: string, root?: string): { run: ReturnType<typeof runHashes>; out: string; doc: HashesDocument | null } => {
    const out = join(work, `${label}.json`);
    const run = runHashes(['run', '--recipes', recipesPath, '--out', out, '--work', workDir, ...(root === undefined ? [] : ['--root', root])]);
    let doc: HashesDocument | null = null;
    try {
      doc = existsSync(out) ? readHashes(out) : null;
    } catch {
      doc = null;
    }
    return { run, out, doc };
  };
  /** A copy of the pair's gallery directories, the root a plant is made in. */
  const plantRoot = (label: string): string => {
    const root = join(work, `${label}-root`);
    for (const name of pair) cpSync(join(galleryRoot, name), join(root, 'gallery', name), { recursive: true });
    return root;
  };

  // --- EH01: two runs of one recipe set, at two work depths, are byte-identical --
  const a = runAt('a', join(work, 'wa'));
  const b = runAt('b', join(work, 'w', 'one', 'level', 'deeper', 'wb'));
  {
    const probes: string[] = [];
    for (const [label, r] of [['A', a], ['B', b]] as const) {
      if (r.run.status !== 0) probes.push(`run ${label} exited ${r.run.status}: ${r.run.stderr.trim().slice(0, 200)}`);
      if (r.doc === null) probes.push(`run ${label} wrote no readable hash document`);
      for (const recipe of r.doc?.recipes ?? []) {
        if (recipe.exits.some((e) => e !== 0)) probes.push(`run ${label}: ${recipe.name} exited ${JSON.stringify(recipe.exits)}, not green`);
        if (!recipe.files.some((f) => f.path === 'skeleton.json')) probes.push(`run ${label}: ${recipe.name} hashed no skeleton.json`);
        // The model document is a file `build` writes (issue #922), so the twin
        // runs hold it byte-identical at two depths like the Spine pair.
        if (!recipe.files.some((f) => f.path === MODEL_DOCUMENT_FILE)) probes.push(`run ${label}: ${recipe.name} hashed no ${MODEL_DOCUMENT_FILE}`);
      }
    }
    if (a.doc !== null && b.doc !== null && !readFileSync(a.out).equals(readFileSync(b.out))) probes.push('the two hash documents differ in their bytes');
    const same = runHashes(['compare', a.out, b.out]);
    const last = same.stdout.trim().split('\n').pop() ?? '';
    if (same.status !== 0 || !last.startsWith('IDENTICAL')) probes.push(`compare of the twins exited ${same.status}: ${JSON.stringify(last)}`);
    const files = a.doc?.recipes.reduce((s, r) => s + r.files.length, 0) ?? 0;
    const held = probes.length === 0;
    say(
      'EH01_TWO_RUNS_OF_ONE_RECIPE_SET_AT_TWO_WORK_DEPTHS_HASH_BYTE_IDENTICAL',
      held,
      probeDetail(
        held,
        probes,
        `${pair.map((n) => `gallery/${n}`).join(' and ')} built twice through \`rigc build\`, the second work directory four ` +
          `levels deeper: ${existsSync(a.out) ? statSync(a.out).size : 0}-byte documents equal to the byte over ${files} hashed ` +
          `file(s), and compare reads ${JSON.stringify(last)} with exit 0`,
      ),
      'the brief\'s row EH01, and the one the instrument stands on: a hash document that moved between two runs of one ' +
        'commit would make every cross-commit DIFF a statement about the run. The two depths are the half that is ' +
        'measured rather than assumed — built in place, `build` spells `images` and every atlas page as a path from ' +
        '`--out`, and one level of depth changed the skeleton file; staged inputs are what make it hold',
    );
  }

  // --- EH02: one number edited in a spec copy is the ONE recipe compare names --
  {
    const probes: string[] = [];
    const target = pair[1];
    const root = plantRoot('moved');
    let what = '';
    try {
      what = editSpecBones(join(root, 'gallery', target, 'rig.json'), (bones) => {
        const bone = [...bones].reverse().find((x) => typeof x.x === 'number');
        if (bone === undefined) return '';
        bone.x = (bone.x as number) + 1;
        return `bone "${bone.name}" x ${bone.x - 1} → ${bone.x}`;
      });
    } catch (err) {
      probes.push(`the plant could not be made: ${(err as Error).message}`);
    }
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a numeric x to move`);
    const moved = runAt('moved', join(work, 'wm'), root);
    const run = runHashes(['compare', a.out, moved.out]);
    let named: string[] = [];
    if (moved.run.status !== 0) probes.push(`the planted run exited ${moved.run.status}: ${moved.run.stderr.trim().slice(0, 200)}`);
    if (run.status !== 1) probes.push(`compare exited ${run.status} over the plant, not 1`);
    if (a.doc !== null && moved.doc !== null) {
      const c = compareHashes(a.doc, moved.doc);
      named = c.differ.map((d) => d.name);
      if (c.onlyA.length + c.onlyB.length > 0) probes.push(`recipes on one side only: ${[...c.onlyA, ...c.onlyB].join(', ')}`);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      // Two files and no third: the bone's number is in the Spine skeleton and
      // in the model document written beside it (issue #922), and in no page.
      const findings = c.differ.flatMap((d) => d.findings);
      const changed = findings.map((f) => f.slice(0, f.indexOf(' differs:'))).sort();
      if (findings.length !== 2 || JSON.stringify(changed) !== JSON.stringify(['skeleton.json', MODEL_DOCUMENT_FILE].sort())) {
        probes.push(`the findings are ${JSON.stringify(findings)}, not skeleton.json and ${MODEL_DOCUMENT_FILE} alone — a bone's x moves no part's page`);
      }
      if (!run.stdout.includes(`DIFF  gallery/${target}`)) probes.push('the printed report does not carry the recipe\'s DIFF line');
    } else probes.push('a document to compare is missing');
    const held = probes.length === 0;
    say(
      'EH02_ONE_NUMBER_EDITED_IN_A_SPEC_COPY_IS_THE_ONE_RECIPE_AND_FILE_COMPARE_NAMES',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json, run under --root: compare exits 1 naming ${named.join(', ')} and skeleton.json and ${MODEL_DOCUMENT_FILE} in it, and nothing else`),
      'the brief\'s row EH02: the smallest edit a cut could make by mistake, and the two names an agent needs to act ' +
        'on it. "Nothing else" is the half that keeps it from passing by making everything noisy — the untouched ' +
        'twin recipe and the untouched atlas both stay IDENTICAL',
    );
  }

  // --- EH03: a refused build is recorded as its exit code and named, never dropped --
  {
    const probes: string[] = [];
    const target = pair[0];
    const root = plantRoot('refused');
    const ghost = '__emit_hashes_no_such_bone';
    let what = '';
    try {
      what = editSpecBones(join(root, 'gallery', target, 'rig.json'), (bones) => {
        const bone = [...bones].reverse().find((x) => typeof x.parent === 'string');
        if (bone === undefined) return '';
        bone.parent = ghost;
        return `bone "${bone.name}"'s parent renamed to "${ghost}"`;
      });
    } catch (err) {
      probes.push(`the plant could not be made: ${(err as Error).message}`);
    }
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a parent`);
    const refused = runAt('refused', join(work, 'wr'), root);
    const run = runHashes(['compare', a.out, refused.out]);
    let exits = '';
    if (refused.run.status !== 0) probes.push(`the run exited ${refused.run.status} over a refusing recipe; a refusal is data, not a failed run`);
    if (run.status !== 1) probes.push(`compare exited ${run.status}, not 1`);
    const row = refused.doc?.recipes.find((r) => r.name === `gallery/${target}`);
    if (row === undefined) probes.push(`the planted document has no row for gallery/${target} — the refusal was dropped`);
    else {
      exits = JSON.stringify(row.exits);
      if (!row.exits.some((e) => e !== 0)) probes.push(`gallery/${target} recorded exits ${exits}; the build was planted to refuse`);
      if (row.files.length !== 0) probes.push(`a refused build left ${row.files.length} file(s) under --out`);
    }
    if (a.doc !== null && refused.doc !== null) {
      const c = compareHashes(a.doc, refused.doc);
      const named = c.differ.map((d) => d.name);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      const findings = c.differ.flatMap((d) => d.findings);
      if (!findings.some((f) => f.startsWith('exit codes [0] in A'))) probes.push(`no finding names the exit codes: ${JSON.stringify(findings)}`);
      for (const file of a.doc.recipes.find((r) => r.name === `gallery/${target}`)?.files ?? []) {
        if (!findings.some((f) => f.startsWith(`${file.path} only in A`))) probes.push(`${file.path}, written by the green twin, is not named as only in A`);
      }
    }
    const held = probes.length === 0;
    say(
      'EH03_A_REFUSED_BUILD_IS_ITS_EXIT_CODE_NAMED_AGAINST_ITS_GREEN_TWIN_NEVER_DROPPED',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json: the run exits 0 and records exits ${exits} with no file; compare exits 1 naming that recipe's exit codes and every file only its green twin wrote`),
      'the brief\'s row EH03: a cut that makes a green build refuse is the loudest regression there is, and an ' +
        'instrument that skipped refused recipes would read it as a smaller corpus. Never a partial verdict',
    );
  }

  return a;
}
