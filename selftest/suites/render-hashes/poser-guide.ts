import { probeDetail } from '../../support/report.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { withoutPages } from '../../support/emit-hash-helpers.ts';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { loadPosable, candidatePosers, throughPoser, type Poser } from '../../../src/render.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { CoreInputError, readModel } from '../../../src/core/index.ts';
import { corePoser } from '../../../src/render_core.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';
import type { Gallery } from './gallery.ts';
import { writePolygonClipProbe } from './clip-probes.ts';
import { posedDigests, digestDifferences, poserLine } from './digests.ts';

/** Where the guide's `--poser` row opens its list of fallback reasons, and where the list ends (issue #996). */
const POSER_REASONS_OPEN = 'in one of these words: ';
const POSER_REASONS_CLOSE = '. Any other refusal';

/**
 * The `--poser` row of the guide's flag table, read as `RC09` reads it: the
 * list between `POSER_REASONS_OPEN` and `POSER_REASONS_CLOSE`, one item per
 * ` · `, each item's reason its FIRST code span (the parenthesis after it may
 * carry spans of its own); and the catch-all — the first code span after
 * "Any other refusal". `problem` names what could not be read, so a row that
 * stopped matching its own phrasing is a fault rather than an empty list.
 */
function poserRowReasons(guide: string): { row: string; items: string[]; reasons: string[]; other: string | null; problem: string | null } {
  const row = guide.split('\n').find((l) => l.startsWith('| `--poser` |')) ?? '';
  const open = row.indexOf(POSER_REASONS_OPEN);
  const close = row.indexOf(POSER_REASONS_CLOSE, open);
  if (row === '') return { row, items: [], reasons: [], other: null, problem: 'the guide has no `--poser` row' };
  if (open < 0 || close < 0) return { row, items: [], reasons: [], other: null, problem: `the \`--poser\` row carries no ${JSON.stringify(POSER_REASONS_OPEN)} … ${JSON.stringify(POSER_REASONS_CLOSE)} list` };
  const items = row.slice(open + POSER_REASONS_OPEN.length, close).split(' · ');
  const reasons = items.map((item) => /`([^`]+)`/.exec(item)?.[1] ?? '');
  const other = /Any other refusal[^`]*`([^`]+)`/.exec(row.slice(close))?.[1] ?? null;
  const empty = items.filter((_, i) => reasons[i] === '');
  return { row, items, reasons, other, problem: empty.length > 0 ? `list item(s) with no code span: ${empty.map((x) => JSON.stringify(x.slice(0, 40))).join(', ')}` : null };
}

/**
 * `RC09`'s comparison: every probe's printed line carries at least one reason
 * the row lists, every reason the row lists is carried by at least one probe's
 * line, and the catch-all probe's line carries the catch-all and no listed
 * reason (it is "any other" only if none of the list names it).
 */
function poserReasonFaults(reasons: readonly string[], other: string | null, printed: ReadonlyArray<{ label: string; line: string }>, catchAll: { label: string; line: string }): string[] {
  const faults: string[] = [];
  for (const p of printed) {
    if (!reasons.some((r) => p.line.includes(r))) faults.push(`the ${p.label} probe printed ${JSON.stringify(p.line.slice(0, 160))}, and the row lists none of its words`);
  }
  for (const r of reasons) {
    if (!printed.some((p) => p.line.includes(r))) faults.push(`the row lists ${JSON.stringify(r)}, and no probe printed it`);
  }
  if (other === null) faults.push('the row names no catch-all after "Any other refusal"');
  else if (!catchAll.line.includes(other)) faults.push(`the ${catchAll.label} probe printed ${JSON.stringify(catchAll.line.slice(0, 160))}, which does not carry the catch-all ${JSON.stringify(other)}`);
  const listed = reasons.filter((r) => catchAll.line.includes(r));
  if (listed.length > 0) faults.push(`the ${catchAll.label} probe's line carries the listed reason(s) ${listed.map((r) => JSON.stringify(r)).join(', ')}, so it is not "any other"`);
  return faults;
}

export function runPoserReasonsAndPages({ work, say, galleryBuilds, coreDigests }: Gallery): void {
  // --- RC09: the guide's `--poser` row lists the reasons the probes print, and no other (issue #996) --
  //
  // The reasons a render falls back to spine-core are composed from dozens of
  // `CoreInputError` sites whose words are built deeper still, with no
  // enumeration behind them — deriving the set from the code would be a table
  // kept by hand in a parser's clothes. So the probes are the set: one input
  // per reason, rendered through the CLI, the `poser` line read off it (off the
  // `--poser core` refusal where the auto path cannot print it), and the row
  // held to them both ways — a probe whose line the row names nothing of is
  // red, and so is a reason the row lists that no probe printed.
  {
    const probes: string[] = [];
    let figures = '';
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const read = poserRowReasons(guide);
    if (read.problem !== null) probes.push(read.problem);
    const base = writeProbeRig();
    const motionPath = join(base.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
    const built = runCli(['build', '--rig', base.rigPath, '--motion', motionPath, '--images', base.dir, '--out', base.outDir, '--copy-images']);
    const extra: ProbeDirs[] = [];
    /** A rig over the base probe's art, built beside it, or null with the refusal recorded. */
    const buildOver = (label: string, rig: Record<string, unknown>, motion: unknown = SLIDE_MOTION): string | null => {
      const dirs = writeProbeRig(rig);
      extra.push(dirs);
      const m = join(dirs.dir, 'probe.motion.json');
      writeFileSync(m, `${JSON.stringify(motion, null, 2)}\n`);
      const b = runCli(['build', '--rig', dirs.rigPath, '--motion', m, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
      if (b.status !== 0) {
        probes.push(`the ${label} probe did not build: ${b.stderr.trim().split('\n')[0]}`);
        return null;
      }
      return dirs.outDir;
    };
    /** A copy of the base build beside it, `edit` applied to the copy. */
    const copyOf = (label: string, edit: (dir: string) => void): string => {
      const dir = join(base.dir, `rc09-${label}`);
      cpSync(base.outDir, dir, { recursive: true });
      edit(dir);
      return dir;
    };
    const printed: Array<{ label: string; line: string }> = [];
    const drawnByCore: string[] = [];
    let catchAll = { label: 'unreadable-document', line: '(not rendered)' };
    const renderLine = (label: string, candidate: string, args: string[] = []): string => {
      const out = join(work, `rc09-${label}`);
      const run = runCli(['render', '--candidate', candidate, '--out', out, ...args]);
      const line = poserLine(run.stdout);
      if (run.status !== 0 || !line.startsWith('spine-core — ')) probes.push(`the ${label} probe rendered with exit ${run.status} and poser line ${JSON.stringify(line)}${run.status === 0 ? '' : `: ${run.stderr.trim().split('\n')[0]}`}`);
      return line;
    };
    if (built.status !== 0) probes.push(`the base probe did not build: ${built.stderr.trim().split('\n')[0]}`);
    else {
      const bare = copyOf('no-model', (dir) => rmSync(join(dir, MODEL_DOCUMENT_FILE)));
      printed.push({ label: 'no-model-document', line: renderLine('no-model', bare) });
      const away = join(base.dir, 'rc09-atlas-away');
      mkdirSync(away, { recursive: true });
      for (const f of readdirSync(base.outDir)) if (f === 'skeleton.atlas' || f.endsWith('.png')) cpSync(join(base.outDir, f), join(away, f));
      printed.push({ label: 'atlas-elsewhere', line: renderLine('atlas-away', join(base.outDir, 'skeleton.json'), ['--atlas', join(away, 'skeleton.atlas')]) });
      const stale = copyOf('stale', (dir) => {
        const model = JSON.parse(readFileSync(join(dir, MODEL_DOCUMENT_FILE), 'utf8')) as { animations: Array<{ name: string }>; editorOrder?: { animations: string[] } };
        // A document consistent in itself (issue #1026: its editor order names the renamed animation too), and another build's.
        const was = model.animations[0].name;
        model.animations[0].name = `${was}-renamed`;
        if (model.editorOrder !== undefined) model.editorOrder.animations = model.editorOrder.animations.map((n) => (n === was ? `${was}-renamed` : n));
        writeFileSync(join(dir, MODEL_DOCUMENT_FILE), `${JSON.stringify(model, null, 2)}\n`);
      });
      printed.push({ label: 'another-build', line: renderLine('stale', stale) });
      const edited = copyOf('edited', (dir) => {
        const skeleton = JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { bones: Array<Record<string, unknown>> };
        skeleton.bones[skeleton.bones.length - 1].x = 7;
        writeFileSync(join(dir, 'skeleton.json'), JSON.stringify(skeleton, null, 2));
      });
      printed.push({ label: 'edited-skeleton', line: renderLine('edited', edited) });
      const crossing = writePolygonClipProbe([-2, -2, 2, 2, 2, -2, -2, 2]);
      extra.push(crossing.dirs);
      if (crossing.status !== 0) probes.push(`the self-crossing clip probe did not build: ${crossing.stderr.trim().split('\n')[0]}`);
      else printed.push({ label: 'self-crossing-clip', line: renderLine('crossing', crossing.dirs.outDir) });
      // Issue #1051: the two inputs whose reasons the row listed until the core posed them — a default skin naming a skin-required
      // bone, and skins with no default one — are drawn by the core now, so they are held to that rather than listed: the first's
      // poser line is the core's, and the second stops at "there is nothing to draw" under the auto path and under --poser core alike.
      const named = buildOver('default-skin-names', {
        bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'extra', parent: 'root', x: 3, length: 4, skin: true }],
        skins: { default: { attachments: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } }, bones: ['extra'] } },
      });
      if (named !== null) {
        const run = runCli(['render', '--candidate', named, '--out', join(work, 'rc09-default-names')]);
        const line = poserLine(run.stdout);
        if (run.status !== 0 || !line.startsWith('rigc core — ')) probes.push(`the default-skin-names probe rendered with exit ${run.status} and poser line ${JSON.stringify(line)}, not through the core (issue #1051)`);
        else drawnByCore.push('a default skin naming a skin-required bone: rigc core');
      }
      const skinless = buildOver('no-default-skin', { skins: { patch: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } } } });
      if (skinless !== null) {
        for (const args of [[], ['--poser', 'core']]) {
          const out = join(work, `rc09-no-default${args.length}`);
          const run = runCli(['render', '--candidate', skinless, '--out', out, ...args]);
          if (run.status !== 2 || !run.stderr.includes('there is nothing to draw') || existsSync(out)) probes.push(`the no-default-skin probe ${args.join(' ') || '(auto)'} rendered with exit ${run.status}, not "there is nothing to draw": ${JSON.stringify(run.stderr.trim().split('\n')[0])}`);
        }
        drawnByCore.push('skins and no default one: "there is nothing to draw" under the auto path and --poser core alike');
      }
      // CC15's shape through the CLI: transform "w" writes into the inactive "arm", transform "r" reads "hand" below it onto the posed "leaf".
      const leak = buildOver(
        'history-leak',
        {
          bones: [
            { name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'mid', parent: 'root', x: 3, rotation: 10 },
            { name: 't', parent: 'root', x: 30, y: 20, rotation: 15 }, { name: 'leaf', parent: 'root', x: -6, y: 5, rotation: 20, length: 6 },
            { name: 'arm', parent: 'mid', x: 10, y: 4, rotation: 30, length: 8, skin: true }, { name: 'hand', parent: 'arm', x: 8, y: -1, rotation: -25, length: 4 },
          ],
          slots: [{ name: 'block', bone: 'leaf', attachment: 'block' }, { name: 'marker', bone: 'block', attachment: 'marker' }],
          constraints: [
            { type: 'transform', name: 'w', bones: ['arm'], source: 't', mixX: 0.5, mixY: 0.5, properties: { x: { to: { x: {} } }, y: { to: { y: {} } } } },
            { type: 'transform', name: 'r', bones: ['leaf'], source: 'hand', mixX: 1, mixY: 1, mixRotate: 1, properties: { x: { to: { x: {} } }, y: { to: { y: {} } }, rotate: { to: { rotate: {} } } } },
          ],
          skins: { default: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } }, extra: { bones: ['arm'], attachments: {} } },
        },
        {
          ...SLIDE_MOTION,
          animations: {
            a: {
              duration: 1, loop: false,
              tracks: [
                { bone: 't', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [-40] }] },
                { bone: 'mid', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [-150] }] },
              ],
            },
          },
        },
      );
      if (leak !== null) printed.push({ label: 'history-dependent-read', line: renderLine('leak', leak) });
      printed.push({ label: '--poser spine', line: renderLine('forced-spine', base.outDir, ['--poser', 'spine']) });
      const unreadable = copyOf('unreadable', (dir) => writeFileSync(join(dir, MODEL_DOCUMENT_FILE), '{ not json'));
      catchAll = { label: 'unreadable-document', line: renderLine('unreadable', unreadable) };
    }
    const faults = poserReasonFaults(read.reasons, read.other, printed, catchAll);
    probes.push(...faults);
    // Planted, each way. Every listed item dropped from the row in turn must turn it red; and the row's retired
    // clause — the core refusing a clip "that is not strictly convex" — added back as an item must turn it red too.
    const withItems = (items: string[]): string => {
      const open = read.row.indexOf(POSER_REASONS_OPEN) + POSER_REASONS_OPEN.length;
      const close = read.row.indexOf(POSER_REASONS_CLOSE, open);
      return guide.replace(read.row, `${read.row.slice(0, open)}${items.join(' · ')}${read.row.slice(close)}`);
    };
    const quiet: string[] = [];
    read.items.forEach((_, i) => {
      const planted = poserRowReasons(withItems(read.items.filter((__, j) => j !== i)));
      if (poserReasonFaults(planted.reasons, planted.other, printed, catchAll).length === 0) quiet.push(JSON.stringify(read.reasons[i]));
    });
    if (quiet.length > 0) probes.push(`the row with ${quiet.join(', ')} dropped still held — a probe's line matches another listed reason, so the item is not held`);
    const retired = poserRowReasons(withItems([...read.items, '`is not strictly convex` (a clip polygon the core used to refuse)']));
    const retiredFaults = poserReasonFaults(retired.reasons, retired.other, printed, catchAll);
    if (retiredFaults.length === 0) probes.push('the row with the retired "is not strictly convex" added back still held');
    figures =
      `${printed.length} probe(s) rendered through the CLI, each falling back to spine-core, and the two inputs issue #1051 took off the list held to the core (${drawnByCore.join('; ')}), ` +
      `against the row's ${read.reasons.length} listed reason(s) [${read.reasons.join(' | ')}] and its catch-all ${JSON.stringify(read.other)}, which the unreadable document's line carries alone; ` +
      `planted: each of the ${read.items.length} item(s) dropped in turn is red, and the retired "is not strictly convex" added back is red (${retiredFaults[0] ?? ''})`;
    rmSync(base.dir, { recursive: true, force: true });
    for (const dirs of extra) rmSync(dirs.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'RC09_THE_GUIDES_POSER_ROW_LISTS_EVERY_FALLBACK_REASON_A_PROBE_PRINTS_AND_NO_OTHER',
      held,
      probeDetail(held, probes, figures),
      'issue #996: the row said the core refuses "a clip polygon that is not strictly convex or an inverse clip" for as long as ' +
        'it took #982 to draw both, and left out three refusals the render prints — one stale sentence found by reading, where ' +
        'the only list that cannot go stale is one read off the lines themselves',
    );
  }

  // --- RC10: a build drawn with its atlas removed (issue #1016) --
  //
  // Every gallery row RH05 built, its `skeleton.atlas` moved away for the run:
  // the core poser handed no atlas text and the page images loaded by the names
  // the document's `pages` states draws every file RC01 digested through the
  // core with the atlas present. Two plants on the first row: the document with
  // its pages dropped (a `/1` document) is refused by name where there is no
  // atlas, and posed through the atlas as before where there is; one region's
  // `x` moved in the document moves the picture where there is no atlas, and
  // beside the atlas is refused naming the region, the render falling back to
  // spine-core rather than drawing it.
  {
    const probes: string[] = [];
    let figures = '';
    let frames = 0;
    let rows = 0;
    const modelOf = (out: string): string => readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
    const skeletonOf = (out: string): { path: string; bytes: Uint8Array } => ({ path: join(out, 'skeleton.json'), bytes: readFileSync(join(out, 'skeleton.json')) });
    const pagesOf = (out: string, modelText: string): Map<string, Plate> => new Map((readModel(modelText).pages ?? []).map((page) => [page.name, readPlate(join(out, page.name))] as const));
    const refusalOf = (run: () => unknown): string => {
      try {
        run();
        return '';
      } catch (err) {
        return err instanceof CoreInputError ? err.message : `not a CoreInputError: ${(err as Error).message}`;
      }
    };
    let dropped = '';
    let moved = '';
    for (const [i, { name, out }] of galleryBuilds.entries()) {
      const atlasPath = join(out, 'skeleton.atlas');
      const away = join(out, 'skeleton.atlas.away');
      const withAtlas = coreDigests.get(name);
      if (withAtlas === undefined) {
        probes.push(`${name}: RC01 holds no core digests for it`);
        continue;
      }
      copyFileSync(atlasPath, away);
      rmSync(atlasPath);
      try {
        const modelText = modelOf(out);
        let digests = new Map<string, string>();
        const refused = refusalOf(() => {
          digests = posedDigests(corePoser(modelText, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)), pagesOf(out, modelText), undefined);
        });
        if (refused !== '') probes.push(`${name}: with the atlas removed the core refused it — ${refused}`);
        const diff = digestDifferences(digests, withAtlas);
        if (diff.length > 0 || digests.size !== withAtlas.size) probes.push(`${name}: drawn with the atlas removed, it differs on ${diff.join(', ') || `the roster (${digests.size} against ${withAtlas.size})`}`);
        rows += 1;
        frames += [...digests.keys()].filter((k) => /\/f\d+$/.test(k)).length;
        if (i === 0) {
          // The row's own document as rigc-compiled/1 (`withoutPages`: since issue #1026 its stage, editor order and page flags go too, which /1 does not have).
          const unpaged = withoutPages(modelText) ?? '';
          dropped = refusalOf(() => corePoser(unpaged, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)));
          if (!dropped.includes('rigc-compiled/1') || !dropped.includes('pages section') || !dropped.includes('no atlas was given')) probes.push(`${name}: a document with its pages dropped and no atlas read ${JSON.stringify(dropped)}, not the by-name refusal`);
          const shifted = JSON.parse(modelText) as { pages: Array<{ regions: Array<{ x: number }> }> };
          shifted.pages[0].regions[0].x += 1;
          const shiftedText = `${JSON.stringify(shifted, null, 2)}\n`;
          let shiftedDigests = new Map<string, string>();
          const shiftRefused = refusalOf(() => {
            shiftedDigests = posedDigests(corePoser(shiftedText, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)), pagesOf(out, shiftedText), undefined);
          });
          if (shiftRefused !== '') probes.push(`${name}: one region's x moved, drawn with no atlas, was refused — ${shiftRefused}`);
          const movedKeys = digestDifferences(shiftedDigests, withAtlas, 1000);
          if (!movedKeys.some((k) => /\/f\d+$/.test(k))) probes.push(`${name}: one region's x moved in the document, drawn with no atlas, moved no frame — the pages were not what was drawn from`);
          moved = `${movedKeys.length} digest(s) moved with no atlas`;
        }
      } finally {
        copyFileSync(away, atlasPath);
        rmSync(away);
      }
      if (i === 0) {
        // The same two plants beside the atlas, through the render's own choice.
        const { data, pages } = loadPosable(join(out, 'skeleton.json'), atlasPath, out);
        const swap = (edit: (text: string) => string) => (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }): Poser => corePoser(edit(modelText), atlasText, where, skeleton);
        const unpage = (text: string): string => withoutPages(text) ?? '';
        const v1 = candidatePosers(data, join(out, 'skeleton.json'), atlasPath, undefined, swap(unpage));
        if (v1.core === null) probes.push(`${name}: a /1 document beside its atlas was not posed by the core — ${v1.why}`);
        else {
          const diff = digestDifferences(posedDigests(v1.core, pages, undefined), withAtlas);
          if (diff.length > 0) probes.push(`${name}: a /1 document drawn through its atlas differs on ${diff.join(', ')}`);
        }
        const shift = (text: string): string => {
          const doc = JSON.parse(text) as { pages: Array<{ name: string; regions: Array<{ name: string; x: number }> }> };
          doc.pages[0].regions[0].x += 1;
          return `${JSON.stringify(doc, null, 2)}\n`;
        };
        const beside = candidatePosers(data, join(out, 'skeleton.json'), atlasPath, undefined, swap(shift));
        const region = JSON.stringify(readModel(modelOf(out)).pages?.[0]?.regions[0]?.name ?? '');
        if (beside.core !== null || !beside.why.includes('is not the one it was written beside') || !beside.why.includes(`region ${region}: x is`)) probes.push(`${name}: a moved x beside the atlas read core ${beside.core === null ? 'refused' : 'chosen'} — ${beside.why}`);
        const throughSpine = throughPoser(beside, () => 0);
        if (throughSpine.poser !== 'spine') probes.push(`${name}: the moved x was drawn through ${throughSpine.poser}, not spine-core`);
        const said = (text: string, from: string): string => text.slice(Math.max(0, text.indexOf(from)), Math.max(0, text.indexOf(from)) + 170);
        figures = `; on ${name}: a document with its pages dropped (\`rigc-compiled/1\`) and no atlas is refused — "…${said(dropped, 'is a rigc-compiled/1')}…" — and beside its atlas is posed through it, identical; one region's x moved by 1 in \`pages\` drawn with no atlas moves the picture (${moved}), and beside the atlas is refused — "…${said(beside.why, 'is not the one')}…" — and drawn by spine-core`;
      }
    }
    if (rows === 0) probes.push('RC01 left no gallery build to draw without its atlas');
    const held = probes.length === 0;
    say(
      'RC10_A_BUILD_DRAWS_WITH_ITS_ATLAS_REMOVED_PIXEL_IDENTICAL_AND_A_DOCUMENT_WITHOUT_PAGES_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `${rows} gallery row(s), each with skeleton.atlas moved away, drawn by the core from \`pages\` alone with the page images loaded by the names it states: the framing box, ${frames} frame(s)' pixels, every contact sheet, geometry file and bone snapshot set, the setup pose and the texture-carrying pieces identical to RC01's core digests with the atlas present${figures}`),
      'issue #1016: the model document is the build\'s own record and the core its reader, and the one thing the core still took from a file in another format was where the pixels are. A placement the core read and drew wrong would be a wrong picture rather than a refusal, so the plants are a moved number and a missing section',
    );
  }
}
