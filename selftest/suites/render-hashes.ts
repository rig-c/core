import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng, Plate, PNG_SIGNATURE, pngChunk } from '../../tools/plate.ts';
import { galleryRecipe, recipesText } from '../../tools/emit_hashes.ts';
import {
  compareRenderHashes,
  readRenderHashes,
  RENDER_BASE_COMMAND,
  RENDER_BASE_FILE,
  pixelHash,
  RENDER_HASHES_SPEC,
  renderHashesText,
  type RenderFile,
  type RenderHashesDocument,
} from '../../tools/render_hashes.ts';
import { workDirInputs, workDirCases, type SpecBone, editSpecBones } from '../support/hash-fixtures.ts';
import { type ParallelUnit, type RunInParallel, RENDER_HASHES_MAX_BUFFER, runRenderHashes } from './render-hashes/hash-command.ts';
import { runGalleryPoses } from './render-hashes/gallery.ts';
import { runFramingAndSeries } from './render-hashes/framing.ts';
import { runPoserReasonsAndPages } from './render-hashes/poser-guide.ts';
import { runCheckPoses } from './render-hashes/check.ts';
import { runRuntimeIsolation } from './render-hashes/runtime-isolation.ts';
import { runExplain } from './render-hashes/explain.ts';
import { runEntryClosure } from './render-hashes/entry-closure.ts';
import { runCoreBuild } from './render-hashes/core-build.ts';

/**
 * `tools/render_hashes.ts` held the way `emit_hashes` is: two gallery rigs
 * rendered twice, one bone moved, one build refused, the refusals, and the
 * tracked gallery base. Returns null — a HOLE — when `gallery/` has fewer than
 * two rigs.
 *
 * 💰 Cost: five runs over two gallery rigs (each a build, a `render
 * --geometry` and the in-process extras), and three `base` runs over the
 * gallery's seven for RH04 and RH05, and RC11–RC14's CLI runs on the
 * smallest gallery build (eleven over the tree and six over three planted
 * copies for RC11–RC12; eleven over the tree and five over three planted
 * copies for RC13–RC14, with the in-process substitution of every gallery
 * row's first and middle frames through both atlas readers; three over two
 * planted copies for RC17; ten over the tree and eight over four planted
 * copies for RC18–RC19; twelve over the tree and seventeen over five planted
 * copies for RC20–RC23); and RH09's eight hand-shaped runs (issue #1140),
 * none building more than one recipe that refuses, so none renders. The
 * corpus's nineteen rows are never run here; that is PR and CI-artifact
 * material.
 */
export function runRenderHashesSuite(inParallel: RunInParallel, JOBS: number): number | null {
  console.log('\n── render-hashes: every render of every build hashed, and two runs compared (issue #965) ──');
  const galleryRoot = resolve(ROOT, 'gallery');
  const pair = existsSync(galleryRoot)
    ? readdirSync(galleryRoot)
        .sort()
        .filter((name) => existsSync(join(galleryRoot, name, 'rig.json')))
        .slice(0, 2)
    : [];
  if (pair.length < 2) {
    console.log(`  SKIP  RH01–RH08, RC01–RC23 and CH01–CH03 did not run: fewer than two gallery rigs under ${galleryRoot}.`);
    console.log('          ⚠️ This is a HOLE in this run, not a pass — no render was hashed, so render identity across runs was not measured.');
    return null;
  }
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-hashes-selftest-'));
  const recipes = pair.map((name) => galleryRecipe(ROOT, name).recipe);
  const recipesPath = join(work, 'recipes.json');
  writeFileSync(recipesPath, recipesText(recipes));
  const runArgs = (label: string, workDir: string, root?: string): string[] => [
    'run', '--recipes', recipesPath, '--out', join(work, `${label}.json`), '--work', workDir, ...(root === undefined ? [] : ['--root', root]),
  ];
  const runRead = (label: string, run: ReturnType<typeof runRenderHashes>): { run: ReturnType<typeof runRenderHashes>; out: string; doc: RenderHashesDocument | null } => {
    const out = join(work, `${label}.json`);
    let doc: RenderHashesDocument | null = null;
    try {
      doc = existsSync(out) ? readRenderHashes(out) : null;
    } catch {
      doc = null;
    }
    return { run, out, doc };
  };
  const plantRoot = (label: string): string => {
    const root = join(work, `${label}-root`);
    for (const name of pair) cpSync(join(galleryRoot, name), join(root, 'gallery', name), { recursive: true });
    return root;
  };
  /** A spec edit made before the runs, and the probe its control prints if it could not be made — in the place the control printed it. */
  const plantBones = (path: string, edit: (bones: SpecBone[]) => string): { what: string; failed: string | null } => {
    try {
      return { what: editSpecBones(path, edit), failed: null };
    } catch (err) {
      return { what: '', failed: `the plant could not be made: ${(err as Error).message}` };
    }
  };
  const moveLastX = (bones: SpecBone[]): string => {
    const bone = [...bones].reverse().find((x) => typeof x.x === 'number');
    if (bone === undefined) return '';
    bone.x = (bone.x as number) + 1;
    return `bone "${bone.name}" x ${bone.x - 1} → ${bone.x}`;
  };
  const trackedBase = resolve(ROOT, RENDER_BASE_FILE);

  // ⚡ The eight `render_hashes.ts` runs RH01–RH06 read (issue #1128) — four
  // `run`s over the pair and four `base` runs over the gallery's seven, the
  // bulk of this suite's time — each with its own work directory and its own
  // output, none reading what another writes. Their inputs are prepared first
  // (the plants are copies under `work`), the runs go through `inParallel`,
  // and the controls below read the results in the order they always printed.
  // `--jobs 1` runs them one after another before RH01, which is the only
  // thing it changes: when they ran, never what a control saw.
  const movedRoot = plantRoot('moved');
  const movedPlant = plantBones(join(movedRoot, 'gallery', pair[1], 'rig.json'), moveLastX);
  const refusedRoot = plantRoot('refused');
  const refusedPlant = plantBones(join(refusedRoot, 'gallery', pair[0], 'rig.json'), (bones) => {
    const bone = [...bones].reverse().find((x) => typeof x.parent === 'string');
    if (bone === undefined) return '';
    bone.parent = '__render_hashes_no_such_bone';
    return `bone "${bone.name}"'s parent renamed to a bone that does not exist`;
  });
  const freshBase = join(work, 'fresh-base.json');
  const editedBase = join(work, 'hand-edited-base.json');
  if (existsSync(trackedBase)) writeFileSync(editedBase, readFileSync(trackedBase, 'utf8').replace('{\n  "spec"', '{\n "spec"'));
  const baseMovedRoot = join(work, 'base-moved-root');
  const builtInGallery = /[\\/]gallery[\\/][^\\/]+[\\/](build|render|preview\.html)$/;
  cpSync(galleryRoot, join(baseMovedRoot, 'gallery'), { recursive: true, filter: (from) => !builtInGallery.test(from) });
  const baseMovedPlant = plantBones(join(baseMovedRoot, 'gallery', pair[1], 'rig.json'), moveLastX);
  const hashesUnit = (args: string[]): ParallelUnit => ({ argv: [process.execPath, 'tools/render_hashes.ts', ...args], cwd: ROOT, maxBuffer: RENDER_HASHES_MAX_BUFFER });
  // Longest first — the four `base` runs render seven recipes each, the four
  // `run`s two — so the last lane to finish is not a seven-recipe run started late.
  const [wroteRun, checkRun, handRun, baseMovedRun, aRun, bRun, movedRun, refusedRun] = inParallel([
    hashesUnit(['base', '--file', freshBase, '--work', join(work, 'wf')]),
    hashesUnit(['base', '--check', '--work', join(work, 'wk')]),
    hashesUnit(['base', '--check', '--file', editedBase, '--work', join(work, 'wh')]),
    hashesUnit(['base', '--check', '--root', baseMovedRoot, '--work', join(work, 'wbm')]),
    hashesUnit(runArgs('a', join(work, 'wa'))),
    hashesUnit(runArgs('b', join(work, 'w', 'one', 'level', 'deeper', 'wb'))),
    hashesUnit(runArgs('moved', join(work, 'wm'), movedRoot)),
    hashesUnit(runArgs('refused', join(work, 'wr'), refusedRoot)),
  ]);

  // --- RH01: two runs of one recipe set, at two work depths, are byte-identical --
  const a = runRead('a', aRun);
  const b = runRead('b', bRun);
  {
    const probes: string[] = [];
    for (const [label, r] of [['A', a], ['B', b]] as const) {
      if (r.run.status !== 0) probes.push(`run ${label} exited ${r.run.status}: ${r.run.stderr.trim().slice(0, 200)}`);
      if (r.doc === null) probes.push(`run ${label} wrote no readable ${RENDER_HASHES_SPEC} document`);
      for (const row of r.doc?.recipes ?? []) {
        if (row.renderExit !== 0) probes.push(`run ${label}: ${row.name} rendered with exit ${String(row.renderExit)}`);
        if (row.framing === null) probes.push(`run ${label}: ${row.name} recorded no framing box`);
        for (const want of ['render/frames.json', 'extra/setup.png', 'extra/bones/setup-pose.jsonl']) {
          if (!row.files.some((f) => f.path === want)) probes.push(`run ${label}: ${row.name} hashed no ${want}`);
        }
        for (const suffix of ['/geometry.json', '/f0000.png']) {
          if (!row.files.some((f) => f.path.startsWith('render/') && f.path.endsWith(suffix))) probes.push(`run ${label}: ${row.name} hashed no render/…${suffix}`);
        }
      }
    }
    if (a.doc !== null && b.doc !== null && !readFileSync(a.out).equals(readFileSync(b.out))) probes.push('the two documents differ in their bytes');
    const same = runRenderHashes(['compare', a.out, b.out]);
    const last = same.stdout.trim().split('\n').pop() ?? '';
    if (same.status !== 0 || !last.startsWith('IDENTICAL')) probes.push(`compare of the twins exited ${same.status}: ${JSON.stringify(last)}`);
    const files = a.doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0;
    const held = probes.length === 0;
    say(
      'RH01_TWO_RUNS_OF_ONE_RECIPE_SET_AT_TWO_WORK_DEPTHS_RENDER_BYTE_IDENTICAL',
      held,
      probeDetail(
        held,
        probes,
        `${pair.map((n) => `gallery/${n}`).join(' and ')} built and rendered twice, the second work directory four levels ` +
          `deeper: ${existsSync(a.out) ? statSync(a.out).size : 0}-byte documents equal to the byte over ${files} hashed ` +
          `file(s) — frames, sheets, geometry, the sidecar, the setup pose and the bone snapshots — and compare reads ${JSON.stringify(last)}`,
      ),
      'the instrument stands on this: a render that moved between two runs of one commit would make every DIFF across ' +
        'two commits a statement about the run. Step 3 of #380 is gated by it',
    );
  }

  // --- RH02: one bone moved in a spec copy is the one row compare names --
  {
    const probes: string[] = [];
    const target = pair[1];
    const what = movedPlant.what;
    if (movedPlant.failed !== null) probes.push(movedPlant.failed);
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a numeric x to move`);
    const moved = runRead('moved', movedRun);
    const run = runRenderHashes(['compare', a.out, moved.out]);
    let named: string[] = [];
    let geometry = 0;
    if (moved.run.status !== 0) probes.push(`the planted run exited ${moved.run.status}: ${moved.run.stderr.trim().slice(0, 200)}`);
    if (run.status !== 1) probes.push(`compare exited ${run.status} over the plant, not 1`);
    if (a.doc !== null && moved.doc !== null) {
      const c = compareRenderHashes(a.doc, moved.doc);
      named = c.differ.map((d) => d.name);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      const findings = c.differ.flatMap((d) => d.findings);
      geometry = findings.filter((f) => /^render\/.*\/geometry\.json differs:/.test(f)).length;
      if (geometry === 0) probes.push(`no geometry.json is named among ${JSON.stringify(findings.slice(0, 6))}`);
      if (!run.stdout.includes(`DIFF  gallery/${target}`)) probes.push('the printed report does not carry the row\'s DIFF line');
    } else probes.push('a document to compare is missing');
    const held = probes.length === 0;
    say(
      'RH02_ONE_BONE_MOVED_IN_A_SPEC_COPY_IS_THE_ONE_ROW_COMPARE_NAMES',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json, run under --root: compare exits 1 naming ${named.join(', ')} alone, ${geometry} geometry file(s) among what moved`),
      'the smallest edit a refactor could make by mistake, and the row an agent needs to act on it; the twin row staying ' +
        'IDENTICAL is the half that keeps the verdict from passing by making everything noisy',
    );
  }

  // --- RH03: a refused build is its exit code, no render, named against its green twin --
  {
    const probes: string[] = [];
    const target = pair[0];
    const what = refusedPlant.what;
    if (refusedPlant.failed !== null) probes.push(refusedPlant.failed);
    const refused = runRead('refused', refusedRun);
    const row = refused.doc?.recipes.find((r) => r.name === `gallery/${target}`);
    if (refused.run.status !== 0) probes.push(`the run exited ${refused.run.status} over a refusing recipe; a refusal is data, not a failed run`);
    if (row === undefined) probes.push(`the planted document has no row for gallery/${target} — the refusal was dropped`);
    else {
      if (!row.exits.some((e) => e !== 0)) probes.push(`gallery/${target} recorded build exits ${JSON.stringify(row.exits)}; it was planted to refuse`);
      if (row.renderExit !== null || row.framing !== null || row.files.length !== 0) probes.push(`a refused build still recorded render exit ${String(row.renderExit)} and ${row.files.length} file(s)`);
    }
    if (a.doc !== null && refused.doc !== null) {
      const c = compareRenderHashes(a.doc, refused.doc);
      const findings = c.differ.flatMap((d) => d.findings);
      if (c.differ.length !== 1 || c.differ[0].name !== `gallery/${target}`) probes.push(`compare named [${c.differ.map((d) => d.name).join(', ')}], not gallery/${target} alone`);
      for (const want of ['build exit codes [0] in A', 'render exit 0 in A, null in B', 'render/frames.json only in A']) {
        if (!findings.some((f) => f.startsWith(want))) probes.push(`no finding starts ${JSON.stringify(want)}`);
      }
    }
    const held = probes.length === 0;
    say(
      'RH03_A_REFUSED_BUILD_IS_RECORDED_UNRENDERED_AND_NAMED_AGAINST_ITS_GREEN_TWIN',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json: the run exits 0 and records the refusal with no render and no file; compare names the build's exit codes, the render that did not run and every file only the green twin wrote`),
      'a refactor that makes a green row refuse is the loudest regression there is, and an instrument that skipped it ' +
        'would read it as a smaller corpus',
    );
  }

  // --- RH04: a bad input exits 2, by name, and writes nothing --
  {
    const probes: string[] = [];
    const out = join(work, 'bad-input-out.json');
    const emitDoc = join(work, 'emit-doc.json');
    writeFileSync(emitDoc, '{"spec":"emit-hashes/1","recipes":[]}\n');
    const otherRender = join(work, 'other-render.json');
    const otherSet = join(work, 'other-set.json');
    if (a.doc !== null) {
      const copy = JSON.parse(readFileSync(a.out, 'utf8')) as RenderHashesDocument;
      writeFileSync(otherRender, renderHashesText({ ...copy, render: [...copy.render, '--fps', '24'] }));
      copy.recipes[0].commands[0] = [...copy.recipes[0].commands[0], '--profile', 'rig-play'];
      writeFileSync(otherSet, renderHashesText(copy));
    }
    const full = join(work, 'full');
    mkdirSync(full, { recursive: true });
    writeFileSync(join(full, 'left-over'), '');
    const cases: Array<[string, string[], string]> = [
      ['a file that does not exist', ['compare', join(work, 'absent.json'), a.out], 'no such file'],
      ['a document that is not a render-hashes document', ['compare', emitDoc, a.out], `not ${JSON.stringify(RENDER_HASHES_SPEC)}`],
      ['two documents from two different renders', ['compare', a.out, otherRender], 'ran different renders'],
      ['one name standing for two builds', ['compare', a.out, otherSet], 'different recipe sets'],
      ['a work directory that is not fresh', ['run', '--recipes', recipesPath, '--out', out, '--work', full], 'is not empty'],
      ['an unknown command', ['hash'], 'unknown command "hash"'],
    ];
    for (const [label, args, expect] of cases) {
      const run = runRenderHashes(args);
      if (run.status !== 2) probes.push(`${label}: exit ${run.status}, not 2`);
      if (!run.stderr.includes(expect)) probes.push(`${label}: stderr ${JSON.stringify(run.stderr.trim().slice(0, 200))} does not say ${JSON.stringify(expect)}`);
      if (existsSync(out)) {
        probes.push(`${label}: ${basename(out)} was written by a refused run`);
        rmSync(out);
      }
    }
    const held = probes.length === 0;
    say(
      'RH04_A_BAD_INPUT_EXITS_2_BY_NAME_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${cases.length} refusals, each exit 2 with its sentence and no document written: ${cases.map(([l]) => l).join('; ')}`),
      'exit 2 is the third answer — not IDENTICAL, not DIFF, but "these cannot be compared"; two documents from two ' +
        'different render commands would otherwise read DIFF on every frame and blame the commit',
    );
  }

  const staleLines = (run: ReturnType<typeof runRenderHashes>): string[] => run.stdout.split('\n').filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY') || l.startsWith('STALE') || l.startsWith('          '));

  // --- RH05: the tracked base is what `base` writes on this tree, PNGs only --
  {
    const probes: string[] = [];
    const fresh = freshBase;
    const wrote = wroteRun;
    if (wrote.status !== 0) probes.push(`\`${RENDER_BASE_COMMAND} --file …\` exited ${wrote.status}: ${wrote.stderr.trim().slice(0, 300)}`);
    if (!existsSync(trackedBase)) probes.push(`there is no ${RENDER_BASE_FILE}; write it with \`${RENDER_BASE_COMMAND}\``);
    else if (existsSync(fresh) && !readFileSync(fresh).equals(readFileSync(trackedBase))) probes.push(`${RENDER_BASE_FILE} is not byte-identical to a fresh \`${RENDER_BASE_COMMAND}\` on this tree`);
    const doc = existsSync(fresh) ? readRenderHashes(fresh) : null;
    const notPng = doc?.recipes.flatMap((r) => r.files.filter((f) => !f.path.endsWith('.png')).map((f) => `${r.name} ${f.path}`)) ?? [];
    if (notPng.length > 0) probes.push(`the base holds ${notPng.length} file(s) that are not PNGs, e.g. ${notPng[0]} — those carry full doubles off libm`);
    const notPixels = doc?.recipes.flatMap((r) => r.files.filter((f) => f.pixels === undefined || f.sha256 !== undefined || f.size !== undefined).map((f) => `${r.name} ${f.path}`)) ?? [];
    if (notPixels.length > 0) probes.push(`${notPixels.length} base entr(ies) carry file bytes or no pixel hash, e.g. ${notPixels[0]} — the PNG encoder's bytes differ between macOS and Linux (PR #972)`);
    if (doc?.recipes.some((r) => r.framing !== null)) probes.push('the base records a framing box, whose numbers carry full doubles off libm');
    const check = checkRun;
    const verdict = check.stdout.trim().split('\n').pop() ?? '';
    if (check.status !== 0 || !verdict.startsWith('CURRENT')) probes.push(`\`${RENDER_BASE_COMMAND} --check\` exited ${check.status}: ${staleLines(check).join(' | ') || JSON.stringify(verdict)}`);
    const edited = editedBase;
    const hand = handRun;
    if (hand.status !== 1 || !hand.stdout.includes('but not in its bytes') || !staleLines(hand).some((l) => l.startsWith('STALE') && l.includes(`\`${RENDER_BASE_COMMAND} --file ${edited}\``))) {
      probes.push(`a hand-edited copy of the base exited ${hand.status} and printed ${JSON.stringify(staleLines(hand))}, not a STALE naming its bytes and the command`);
    }
    const held = probes.length === 0;
    say(
      'RH05_THE_TRACKED_RENDER_BASE_IS_BYTE_IDENTICAL_TO_WHAT_BASE_WRITES_AND_HOLDS_PIXEL_HASHES_ONLY',
      held,
      probeDetail(
        held,
        probes,
        `${RENDER_BASE_FILE}, ${existsSync(trackedBase) ? statSync(trackedBase).size : 0} bytes over ${doc?.recipes.length ?? 0} gallery row(s) and ` +
          `${doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0} PNG pixel hash(es) with no file bytes and no framing box, equals a fresh \`${RENDER_BASE_COMMAND}\` to the byte and ` +
          `\`--check\` reads ${verdict.split(' ')[0] || 'nothing'}; a copy re-indented by one space reads STALE with exit 1 naming its bytes and the command`,
      ),
      'issue #965: the base CI checks on every run is the half of a render a second machine can be held to — the PNGs\' ' +
        'pixels, which a one-ulp change of every libm result moved by no byte, where every geometry file, sidecar, bone ' +
        'snapshot and framing box moved; and pixels rather than file bytes, because the first Linux run read every gallery ' +
        'PNG\'s bytes differently from the macOS base (PR #972). Written by one command and never by hand, so the file\'s ' +
        'own bytes are the criterion',
    );
  }

  // --- RH06: a gallery render moved on purpose is named with the row and the command --
  {
    const probes: string[] = [];
    const target = pair[1];
    const what = baseMovedPlant.what;
    if (baseMovedPlant.failed !== null) probes.push(baseMovedPlant.failed);
    const check = baseMovedRun;
    const lines = staleLines(check);
    const rows = lines.filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY'));
    if (check.status !== 1) probes.push(`\`--check\` over the moved copy exited ${check.status}, not 1: ${check.stderr.trim().slice(0, 200)}`);
    if (rows.length !== 1 || rows[0] !== `  DIFF  gallery/${target}`) probes.push(`the rows named are ${JSON.stringify(rows)}, not gallery/${target} alone`);
    if (!lines.some((l) => /^\s+render\/.*\.png differs:/.test(l))) probes.push('no line names a PNG that moved');
    const last = lines[lines.length - 1] ?? '';
    if (!last.startsWith(`STALE — ${RENDER_BASE_FILE} `) || !last.includes(`\`${RENDER_BASE_COMMAND}\``)) probes.push(`the verdict ${JSON.stringify(last)} does not name ${RENDER_BASE_FILE} and \`${RENDER_BASE_COMMAND}\``);
    const held = probes.length === 0;
    say(
      'RH06_A_GALLERY_RENDER_MOVED_ON_PURPOSE_IS_NAMED_WITH_THE_ROW_AND_THE_REGENERATION_COMMAND',
      held,
      probeDetail(held, probes, `${what} in a copy of the gallery, checked under --root: exit 1, DIFF naming gallery/${target} alone with the PNGs that moved, and a verdict naming ${RENDER_BASE_FILE} and \`${RENDER_BASE_COMMAND}\``),
      'a change that moves a gallery render on purpose is legitimate and must still go red until the base is regenerated ' +
        'in the same change, and the red has to carry the row, the file and the one command',
    );
  }

  // --- RH07: a re-encoded PNG is the same render; a moved pixel is not --
  {
    const probes: string[] = [];
    let figures = '';
    const row = a.doc?.recipes.find((r) => r.files.some((f) => f.path.endsWith('.png')));
    const file = row?.files.find((f) => f.path.endsWith('.png'));
    const onDisk = row === undefined || file === undefined ? null : join(work, 'wa', String(a.doc?.recipes.indexOf(row) ?? 0), file.path);
    if (a.doc === null || row === undefined || file === undefined || onDisk === null || !existsSync(onDisk)) probes.push('run A left no PNG on disk to re-encode');
    else {
      const bytes = readFileSync(onDisk);
      const plate = decodePng(bytes);
      const stride = plate.width * 4 + 1;
      const raw = new Uint8Array(plate.height * stride);
      for (let y = 0; y < plate.height; y++) raw.set(plate.data.subarray(y * plate.width * 4, (y + 1) * plate.width * 4), y * stride + 1);
      const ihdr = new Uint8Array(13);
      new DataView(ihdr.buffer).setUint32(0, plate.width);
      new DataView(ihdr.buffer).setUint32(4, plate.height);
      ihdr[8] = 8;
      ihdr[9] = 6;
      const levelOne = Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', new Uint8Array(deflateSync(raw, { level: 1 }))), pngChunk('IEND', new Uint8Array(0))].map((c) => Buffer.from(c)));
      const moved = new Plate(plate.width, plate.height);
      moved.data.set(plate.data);
      moved.data[0] = (moved.data[0] + 1) & 255;
      const reencoded = join(work, 'reencoded.png');
      const movedPath = join(work, 'moved.png');
      writeFileSync(reencoded, levelOne);
      moved.writePng(movedPath);
      const [p0, p1, p2] = [pixelHash(bytes), pixelHash(levelOne), pixelHash(readFileSync(movedPath))];
      if (levelOne.equals(bytes)) probes.push('the level-1 re-encoding wrote the same bytes, so it measured nothing');
      if (p1.sha256 !== p0.sha256) probes.push('re-encoding at deflate level 1 changed the pixel hash');
      if (p2.sha256 === p0.sha256) probes.push('one red channel moved by one left the pixel hash unchanged');
      // The same two plants through `compare`: a document whose PNG bytes differ and pixels agree, and one whose pixels differ.
      const doc = a.doc;
      const plant = (label: string, edit: (f: RenderFile) => RenderFile): { status: number | null; out: string } => {
        const path = join(work, `${label}.json`);
        writeFileSync(path, renderHashesText({ ...doc, recipes: doc.recipes.map((r) => (r.name !== row.name ? r : { ...r, files: r.files.map((f) => (f.path === file.path ? edit(f) : f)) })) }));
        const run = runRenderHashes(['compare', a.out, path]);
        return { status: run.status, out: run.stdout };
      };
      const encoded = plant('encoded', (f) => ({ ...f, size: levelOne.length, sha256: createHash('sha256').update(levelOne).digest('hex'), pixels: p1 }));
      const pixelled = plant('pixelled', (f) => ({ ...f, pixels: p2 }));
      const encodedLast = encoded.out.trim().split('\n').pop() ?? '';
      if (encoded.status !== 0 || !encodedLast.startsWith('IDENTICAL IN PIXELS') || !encoded.out.includes(`  BYTES  ${row.name}`) || !encoded.out.includes(`${file.path}: bytes differ`)) {
        probes.push(`the re-encoded document read exit ${String(encoded.status)} ${JSON.stringify(encodedLast)}, not IDENTICAL IN PIXELS naming ${file.path}`);
      }
      if (pixelled.status !== 1 || !pixelled.out.includes(`${file.path} differs: pixels`)) probes.push(`the moved-pixel document read exit ${String(pixelled.status)}, not a DIFF naming ${file.path}'s pixels`);
      figures =
        `${row.name} ${file.path}: ${bytes.length} bytes at deflate level 9 and ${levelOne.length} at level 1, pixel hash ${p0.sha256.slice(0, 12)} for both; ` +
        `one red channel +1 hashes ${p2.sha256.slice(0, 12)}. Through compare: the re-encoded document reads IDENTICAL IN PIXELS with exit 0 naming the file under BYTES, the moved pixel a DIFF with exit 1`;
    }
    const held = probes.length === 0;
    say(
      'RH07_A_REENCODED_PNG_IS_THE_SAME_RENDER_AND_A_MOVED_PIXEL_IS_NOT',
      held,
      probeDetail(held, probes, figures),
      'PR #972: the first Linux run read every gallery PNG\'s bytes differently from the macOS base on an unmoved renderer. ' +
        'A render is its pixels, so the pixel hash has to be blind to the encoder and sighted for one channel of one ' +
        'pixel, and an encoder-only difference is its own named verdict rather than a DIFF or a silent pass',
    );
  }

  // --- RH08: this suite's units hand back at any --jobs what --jobs 1 does (issue #1128) --
  // The eight runs above went through `inParallel` at this run's --jobs; the
  // controls read only what came back, so the log is the same text at any
  // --jobs exactly when every unit's result is. Held here on five cheap
  // `render_hashes.ts` units of the same kind — three compares, a refusal and
  // an unknown command, each answering differently — run sequentially and at
  // max(2, --jobs): the same status, stdout and stderr, unit for unit, in the
  // units' order. The whole log at --jobs 1, 2 and 4 is the PR's measurement;
  // a second full pass of this suite here would double its cost to say it.
  {
    const probes: string[] = [];
    const parallel = Math.max(2, JOBS);
    const units = [
      ['compare', a.out, b.out],
      ['compare', a.out, join(work, 'moved.json')],
      ['compare', a.out, join(work, 'refused.json')],
      ['compare', join(work, 'absent.json'), a.out],
      ['hash'],
    ].map((args) => hashesUnit(args));
    const one = inParallel(units, 1);
    const many = inParallel(units, parallel);
    const statuses = one.map((r) => String(r.status)).join(' ');
    one.forEach((r, k) => {
      const m = many[k];
      if (m === undefined || m.status !== r.status || m.stdout !== r.stdout || m.stderr !== r.stderr) {
        probes.push(`unit ${k} (${units[k].argv.slice(2, 3).join(' ')}): --jobs 1 read exit ${String(r.status)} over ${r.stdout.length}+${r.stderr.length} character(s), --jobs ${parallel} exit ${String(m?.status)} over ${m?.stdout.length ?? 0}+${m?.stderr.length ?? 0}`);
      }
    });
    if (new Set(one.map((r) => `${r.status}|${r.stdout}|${r.stderr}`)).size !== units.length) probes.push('two of the units answered alike, so an order swapped between them would not be seen');
    const held = probes.length === 0;
    say(
      'RH08_THE_RENDER_HASHES_UNITS_HAND_BACK_AT_ANY_JOBS_WHAT_JOBS_1_HANDS_BACK_IN_THE_UNITS_ORDER',
      held,
      probeDetail(held, probes, `${units.length} render_hashes.ts unit(s), each answering differently (exits ${statuses}), run one after another and max(2, --jobs) at a time: the same status, stdout and stderr, unit for unit, in order`),
      'issue #1128: the units run at --jobs at once and the controls print after every one has finished, so the log is the same text ' +
        'at any --jobs exactly when each unit hands back what it handed back alone, in its own place',
    );
  }

  // --- RH09: render_hashes run by hand removes the work directory it made (issue #1140) --
  // Every run here builds one recipe that refuses, so none renders: the gallery
  // is rendered by the eight units above and nowhere else.
  {
    const parent = join(work, 'rh09');
    const { probes, said } = workDirCases('render_hashes', parent, workDirInputs(join(parent, 'inputs')));
    const held = probes.length === 0;
    say(
      'RH09_RENDER_HASHES_RUN_BY_HAND_REMOVES_THE_WORK_DIRECTORY_IT_MADE_ON_EVERY_EXIT_PATH_UNLESS_KEEP_WORK',
      held,
      probeDetail(held, probes, said),
      'issue #1140: `bun tools/render_hashes.ts base --check`, run by hand without --work, left a 19 MB staged copy of the ' +
        'gallery and its renders under tmpdir() every time; the units above all pass --work, so nothing here saw it',
    );
  }

  const gallery = runGalleryPoses(work, say);
  runFramingAndSeries(gallery);
  runPoserReasonsAndPages(gallery);
  runCheckPoses(gallery);
  runRuntimeIsolation(gallery);
  runExplain(gallery);
  runEntryClosure(gallery, inParallel);
  runCoreBuild(gallery, inParallel);

  rmSync(work, { recursive: true, force: true });
  return bad;
}
