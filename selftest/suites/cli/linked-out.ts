import { ROOT } from '../../support/root.ts';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, symlinkSync, realpathSync } from 'node:fs';
import { join, isAbsolute, resolve } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { createHash } from 'node:crypto';
import { RUN_STAMP_FILE, RENDER_RUN_FILE, LINK_RULE, linkRuleFor } from '../../../src/cli/run_stamp.ts';
import { absentTree, runEntryIn } from '../../support/entry-probes.ts';
import { filesUnder as renderHashedFiles } from '../../../tools/render_hashes.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { bytesApart, buildBytes } from '../../support/build-byte-probes.ts';
import { parseAtlasText } from '../../../src/atlas.ts';

/**
 * An output directory named through a link (issue #1773). `build` spells `skeleton.images` and the atlas's page names,
 * and `ingest` the rig spec's `images`, as relative paths from `--out`; computed on the text, `..` climbed out of the
 * linked directory and named a path that did not resolve from the real one, and the two spellings of one directory
 * wrote different bytes. The control makes its own link — two levels shallower than its target, so a climb through it
 * lands somewhere else — and holds both spellings to one set of bytes that resolves from the real directory.
 */
function linkedOutControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-linked-out-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const deep = join(work, 'real', 'deep');
  mkdirSync(deep, { recursive: true });
  const link = join(work, 'link');
  symlinkSync(deep, link, 'dir');
  const FILES = ['skeleton.json', 'skeleton.atlas', 'skeleton.model.json'];
  const bytesOf = (dir: string, files: readonly string[]): string[] => files.map((file) => existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '(absent)');
  // What a reader in the real directory finds: the parts directory `images` names, and the first page the atlas names.
  const resolves = (dir: string): boolean => {
    if (!existsSync(join(dir, 'skeleton.json'))) return false;
    const images = (JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { skeleton: { images?: string } }).skeleton.images;
    const page = readFileSync(join(dir, 'skeleton.atlas'), 'utf8').split('\n')[0];
    return images !== undefined && existsSync(join(dir, images, 'head.png')) && existsSync(join(dir, page));
  };
  const buildBoth = (root: string, entry: string, name: string): { linked: number | null; real: number | null; same: boolean; found: boolean } => {
    const args = (out: string): string[] => ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', out];
    const linked = runEntryIn(root, entry, args(join(link, name)), ROOT);
    const viaLink = bytesOf(join(deep, name), FILES);
    const found = resolves(join(deep, name));
    rmSync(join(deep, name), { recursive: true, force: true });
    const real = runEntryIn(root, entry, args(join(deep, name)), ROOT);
    const same = JSON.stringify(viaLink) === JSON.stringify(bytesOf(join(deep, name), FILES)) && !viaLink.includes('(absent)');
    return { linked: linked.status, real: real.status, same, found };
  };
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const r = buildBoth(ROOT, entry, `build-${entry}`);
    say('LO01_A_BUILD_THROUGH_A_LINKED_OUT_WRITES_THE_BYTES_OF_THE_REAL_PATH', r.linked === 0 && r.real === 0 && r.same && r.found,
      `${entry}: exit through the link=${String(r.linked)}, through the real path=${String(r.real)}, ${FILES.join(', ')} identical=${r.same}, images and first page resolve from the real directory=${r.found}`,
      'one directory under two spellings is one build: the paths it writes are read from where the files really are');
  }
  // `ingest` restates the rig spec's `images` from its `--out` by the same arithmetic.
  {
    const built = join(work, 'built');
    const ran = runEntryIn(ROOT, 'cli.ts', ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', built], ROOT);
    const ingestTo = (out: string): { status: number | null; rig: string } => {
      const run = runEntryIn(ROOT, 'cli.ts', ['ingest', join(built, 'skeleton.json'), '--images', join(fixture, 'parts'), '--out', out], ROOT);
      return { status: run.status, rig: existsSync(join(out, 'rig.json')) ? readFileSync(join(out, 'rig.json'), 'utf8') : '(absent)' };
    };
    const viaLink = ingestTo(join(link, 'specs'));
    const images = viaLink.rig === '(absent)' ? undefined : (JSON.parse(viaLink.rig) as { images?: string }).images;
    const found = images !== undefined && existsSync(join(deep, 'specs', images, 'head.png'));
    rmSync(join(deep, 'specs'), { recursive: true, force: true });
    const viaReal = ingestTo(join(deep, 'specs'));
    say('LO02_INGEST_THROUGH_A_LINKED_OUT_WRITES_THE_IMAGES_OF_THE_REAL_PATH', ran.status === 0 && viaLink.status === 0 && viaReal.status === 0 && viaLink.rig === viaReal.rig && found,
      `build exit=${String(ran.status)}, ingest exit through the link=${String(viaLink.status)}, through the real path=${String(viaReal.status)}, rig.json identical=${viaLink.rig === viaReal.rig}, images ${JSON.stringify(images ?? null)} resolves from the real directory=${found}`,
      'the rig spec\'s images is a path from the directory it is written in, so it is computed from where that directory really is');
  }
  // Planted: the plain arithmetic restored at the door `build`'s paths come in by makes LO01 fail.
  const plantTree = absentTree(join(work, 'plant-tree'));
  rmSync(join(plantTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(plantTree, 'node_modules'), 'dir');
  const modulePath = join(plantTree, 'src', 'cli', 'cut_inputs.ts');
  const source = readFileSync(modulePath, 'utf8');
  const doorLine = '      outDir: spelledDir(flags.out),\n';
  const applied = source.split(doorLine).length === 2;
  writeFileSync(modulePath, source.replace(doorLine, '      outDir: resolve(flags.out),\n'));
  const planted = buildBoth(plantTree, 'cli_core.ts', 'build-planted');
  say('LO03_THE_PLAIN_ARITHMETIC_RESTORED_FAILS_LO01', applied && planted.linked === 0 && planted.real === 0 && !planted.same && !planted.found,
    `plant applied=${applied}, exit through the link=${String(planted.linked)}, through the real path=${String(planted.real)}, identical=${planted.same}, resolves=${planted.found}`,
    'the control must be seen failing on the fault it was written for, or a pass says nothing');

  // Platform link rule (issue #1775): this host's own rule on `build --report`'s receipt, and the win32 rule
  // (`as-spelled`) modelled on every host — with the other platform's rule planted in a source copy to fail it.
  {
    interface RunStampRows {
      inputs: Array<{ role: string; path: string }>;
      outputs: Array<{ path: string }>;
    }
    interface RenderStampRows {
      argv: string[];
      started_at: string;
      finished_at: string;
      inputs: Array<{ role: string; path: string; sha256: string }>;
      outputs: Array<{ path: string; sha256: string }>;
    }
    const stampResolves = (base: string, stampPath: string): boolean => {
      if (!existsSync(stampPath)) return false;
      const stamp = JSON.parse(readFileSync(stampPath, 'utf8')) as RunStampRows;
      const rows = [...stamp.inputs, ...stamp.outputs];
      return rows.length > 0 && rows.every((row) => !isAbsolute(row.path) && !row.path.includes('\\') && existsSync(join(base, row.path)));
    };
    const ruleExpected = process.platform === 'win32' ? 'as-spelled' : 'through-links';
    const tableOk = LINK_RULE === ruleExpected && linkRuleFor('win32') === 'as-spelled' && linkRuleFor('linux') === 'through-links' && linkRuleFor('darwin') === 'through-links';
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const spelledOut = join(link, `host-${entry}`);
      const realOut = join(deep, `host-${entry}`);
      const report = join(link, `host-${entry}.report.json`);
      const ran = runEntryIn(ROOT, entry, ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', spelledOut, '--report', report], ROOT);
      const base = LINK_RULE === 'as-spelled' ? spelledOut : realOut;
      const ok = tableOk && ran.status === 0 && resolves(base) && stampResolves(base, join(realOut, RUN_STAMP_FILE));
      say('LO04_THE_HOST_LINK_RULE_HOLDS_FOR_THIS_PLATFORM', ok,
        `${entry} (${process.platform} -> ${LINK_RULE}): exit=${String(ran.status)}, rule table=${tableOk}, resolves from ${LINK_RULE} base=${resolves(base)}, run.json rows resolve=${stampResolves(base, join(realOut, RUN_STAMP_FILE))}`,
        'each host spells written relative paths by its own platform rule, including --report in run.json');
    }

    // Anchor the win32 model under `realpathSync(work)` so an OS link above `work` (macOS `/var` -> `/private/var`)
    // does not mix into the child's `process.cwd()`: the only link between the paths is `realLink` -> `realDeep`, two
    // levels shallower than its target, modelling a Windows junction under a working directory spelled through it.
    const realWork = realpathSync(work);
    const realFixture = join(realWork, 'fixture');
    const realBuilt = join(realWork, 'built');
    const realDeep = join(realWork, 'real', 'deep');
    const realLink = join(realWork, 'link');
    const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
    const contents = (dir: string): string => JSON.stringify(renderHashedFiles(dir).map((file) => [file, digest(join(dir, file))]));
    const timeless = (r: RenderStampRows | null): string => r === null ? '(none)' : JSON.stringify({ ...r, started_at: 'T', finished_at: 'T' });
    const winTree = absentTree(join(realWork, 'win-tree'));
    rmSync(join(winTree, 'node_modules'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(winTree, 'node_modules'), 'dir');
    const rulesPath = join(winTree, 'src', 'written_path.ts');
    const rulesSource = readFileSync(rulesPath, 'utf8');
    const ruleLine = 'export const LINK_RULE: LinkRule = linkRuleFor(process.platform);';
    const winApplied = rulesSource.split(ruleLine).length === 2;

    // A sibling alias keeps the writer's lexical depth on Windows. On POSIX the alias's depth differs
    // from the physical directory's, so an old lexical reader climbs past the only copy of the art.
    const peer = join(realWork, 'link-peer');
    symlinkSync(realDeep, peer, process.platform === 'win32' ? 'junction' : 'dir');
    const readBuild = (root: string, candidate: string, tag: string) => {
      const render = (entry: string, poser: string) => {
        const out = join(realWork, `${tag}-${poser}`);
        const run = runEntryIn(root, entry, ['render', '--candidate', candidate, '--poser', poser, '--animation', 'idle', '--fps', '1', '--max', '32', '--out', out], realWork);
        return { run, out };
      };
      const core = render('cli_core.ts', 'core');
      const spine = render('cli.ts', 'spine');
      const out = join(realWork, `${tag}-repack`);
      const run = runEntryIn(root, 'cli_core.ts', ['repack', candidate, '--out', out], realWork);
      return { core, spine, repack: { run, out } };
    };
    type BuildReads = ReturnType<typeof readBuild>;
    const readExits = ({ core, spine, repack }: BuildReads): string =>
      `core render=${core.run.status}, Spine render=${spine.run.status}, repack=${repack.run.status}`;
    const readsGreen = ({ core, spine, repack }: BuildReads): boolean =>
      [core, spine].every(({ run, out }) => run.status === 0 && renderHashedFiles(out).some((file) => file.endsWith('.png'))) &&
      repack.run.status === 0 && /\(a\) regions: (\d+) of \1 pixel-identical/.test(repack.run.stdout) &&
      repack.run.stdout.includes('(b) skeleton.json: byte-identical') &&
      repack.run.stdout.includes('(c) gate: green') && existsSync(join(repack.out, MODEL_DOCUMENT_FILE));
    const sameReads = (a: BuildReads, b: BuildReads): boolean =>
      readsGreen(a) && readsGreen(b) && contents(a.core.out) === contents(b.core.out) && contents(a.spine.out) === contents(b.spine.out) &&
      bytesApart(buildBytes(a.repack.out), buildBytes(b.repack.out)).length === 0;
    const pageMissing = (reads: BuildReads, path: string): boolean =>
      reads.core.run.status === 2 && reads.spine.run.status === 2 && reads.repack.run.status === 1 &&
      [reads.core, reads.spine, reads.repack].every(({ run, out }) =>
        run.stderr.includes(path) && !existsSync(out));
    const firstPage = (candidate: string): string => {
      const atlas = join(candidate, 'skeleton.atlas');
      return existsSync(atlas) ? parseAtlasText(readFileSync(atlas, 'utf8')).pages[0]?.name ?? '' : '';
    };
    const pageAtOnly = (goodBase: string, badBase: string, page: string): boolean =>
      page.startsWith('../') && existsSync(resolve(goodBase, page)) && !existsSync(resolve(badBase, page));
    const validateBuild = (root: string, candidate: string): ReturnType<typeof runEntryIn> =>
      runEntryIn(root, 'cli.ts', ['validate', candidate], realWork);
    const validationGreen = (validated: ReturnType<typeof runEntryIn>): boolean =>
      validated.status === 0 && validated.stdout.includes('PASS  A17_ATLAS_PAGE_FILES_EXIST') && validated.stdout.includes('PASS  A06_ATLAS_PAGE_SIZE_MATCHES_PNG');

    const exerciseAsSpelled = (root: string, tag: string, entries: readonly string[]): { buildOk: boolean; ingestOk: boolean; renderOk: boolean } => {
      let buildOk = true;
      let renderOk = true;
      for (const entry of entries) {
        const spelledOut = join(realLink, `${tag}-build-${entry}`);
        const deepOut = join(realDeep, `${tag}-build-${entry}`);
        const report = join(realLink, `${tag}-${entry}.report.json`);
        const builtRun = runEntryIn(root, entry, ['build', '--rig', join(realFixture, 'rig.json'), '--motion', join(realFixture, 'motion.json'), '--out', spelledOut, '--report', report], realWork);
        // Under Windows `..` collapses textually on the spelled path (`join(spelledOut, ...)`), climbing beside the junction.
        buildOk = buildOk && builtRun.status === 0 && resolves(spelledOut) && !resolves(deepOut) && stampResolves(spelledOut, join(deepOut, RUN_STAMP_FILE));

        const spelledRender = join(realLink, `${tag}-render-${entry}`);
        const renderRun = runEntryIn(root, entry, ['render', '--candidate', 'built', '--max', '64', '--geometry', '--out', join('link', `${tag}-render-${entry}`)], realWork);
        const stampFile = join(spelledRender, RENDER_RUN_FILE);
        const stamp = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, 'utf8')) as RenderStampRows : null;
        const rowsResolve = stamp !== null && [...stamp.inputs, ...stamp.outputs].every((row) => !isAbsolute(row.path) && !row.path.includes('\\') && existsSync(join(spelledRender, row.path)));
        // On Windows a process started in `link/<dir>` keeps that two-segment spelling as its cwd and collapses `..`
        // textually, landing at the same place a two-segment directory under `realWork` does on every host.
        const spelledCwd = join(realWork, 'spelled-cwd', `${tag}-${entry}`);
        mkdirSync(spelledCwd, { recursive: true });
        const replay = stamp === null ? null : runEntryIn(root, entry, ['render', ...stamp.argv], spelledCwd);
        const replayStamp = existsSync(join(spelledCwd, RENDER_RUN_FILE)) ? JSON.parse(readFileSync(join(spelledCwd, RENDER_RUN_FILE), 'utf8')) as RenderStampRows : null;
        const sameBytes = renderHashedFiles(spelledRender).length > 0 && contents(spelledRender) === contents(spelledCwd);
        renderOk = renderOk && renderRun.status === 0 && rowsResolve && replay?.status === 0 && sameBytes && timeless(stamp) === timeless(replayStamp);
      }
      const spelledSpecs = join(realLink, `${tag}-specs`);
      const ingestRun = runEntryIn(root, 'cli.ts', ['ingest', join(realBuilt, 'skeleton.json'), '--images', join(realFixture, 'parts'), '--out', spelledSpecs], realWork);
      const rigText = existsSync(join(spelledSpecs, 'rig.json')) ? readFileSync(join(spelledSpecs, 'rig.json'), 'utf8') : null;
      const images = rigText === null ? undefined : (JSON.parse(rigText) as { images?: string }).images;
      const ingestOk = ingestRun.status === 0 && images !== undefined && existsSync(join(spelledSpecs, images, 'head.png')) && !existsSync(join(realDeep, `${tag}-specs`, images, 'head.png'));
      return { buildOk, ingestOk, renderOk };
    };

    writeFileSync(rulesPath, rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('win32');"));
    const win = exerciseAsSpelled(winTree, 'win32', ['cli.ts', 'cli_core.ts']);
    say('LO05_THE_WIN32_LINK_RULE_MODELS_AS_SPELLED_ACROSS_BUILD_INGEST_AND_RENDER', winApplied && win.buildOk && win.ingestOk && win.renderOk,
      `applied=${winApplied}, build=${win.buildOk}, ingest=${win.ingestOk}, render+replay=${win.renderOk}`,
      'on Windows `..` resolves textually beside a junction, so written relative paths must be computed from the paths as spelled');
    const modeledName = 'win32-build-cli_core.ts';
    const modeled = join(peer, modeledName);
    const modeledPhysical = join(realDeep, modeledName);
    const modeledPage = firstPage(modeled);
    const asSpelledOnly = pageAtOnly(modeled, modeledPhysical, modeledPage);
    const winReads = readBuild(winTree, modeled, 'read-win32');
    const winValidation = validateBuild(winTree, modeled);
    writeFileSync(rulesPath, rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('linux');"));
    const other = exerciseAsSpelled(winTree, 'other', ['cli_core.ts']);
    say('LO06_THE_OTHER_PLATFORM_RULE_PLANTED_FAILS_THE_WIN32_MODEL', winApplied && !other.buildOk && !other.ingestOk && !other.renderOk,
      `applied=${winApplied}, build=${other.buildOk}, ingest=${other.ingestOk}, render+replay=${other.renderOk}`,
      'planting through-links into the win32 model climbs one level too many on build, ingest and render replay, reproducing issue #1775');

    const hostName = 'host-cli_core.ts';
    const hostWritten = join(realLink, hostName);
    const hostAlias = join(peer, hostName);
    const hostPhysical = join(realDeep, hostName);
    const hostPage = firstPage(hostWritten);
    const hostHasArt = LINK_RULE === 'as-spelled' ? pageAtOnly(hostWritten, hostPhysical, hostPage) : pageAtOnly(hostPhysical, hostAlias, hostPage);
    const hostRead = readBuild(ROOT, hostWritten, 'read-host-linked');
    const aliasRead = readBuild(ROOT, hostAlias, 'read-host-peer');
    const sameHost = sameReads(hostRead, aliasRead);
    say('LO07_READERS_FOLLOW_THE_HOST_BASE_OF_A_LINK_WRITTEN_BUILD', hostHasArt && sameHost,
      `${LINK_RULE}: page at writer's base only=${hostHasArt}, writer (${readExits(hostRead)}), sibling alias (${readExits(aliasRead)}), outputs identical=${sameHost}`,
      'a linked --out writes page names using the host rule, and the sibling alias resolves those same names from the corresponding base');

    if (LINK_RULE === 'through-links') {
      const physicalName = 'build-cli_core.ts';
      const physical = join(realDeep, physicalName);
      const alias = join(peer, physicalName);
      const separated = pageAtOnly(physical, alias, firstPage(physical));
      const physicalRead = readBuild(ROOT, physical, 'read-host-physical');
      const physicalAliasRead = readBuild(ROOT, alias, 'read-host-physical-peer');
      const same = sameReads(physicalRead, physicalAliasRead);
      say('LO08_A_PHYSICAL_BUILD_READ_THROUGH_AN_ALIAS_KEEPS_ITS_PAGES', separated && same,
        `page at physical base only=${separated}, physical (${readExits(physicalRead)}), alias (${readExits(physicalAliasRead)}), outputs identical=${same}`,
        'a POSIX reader can enter an existing build through an alias because the writer used the physical directory');
    }

    const hostValidation = validateBuild(ROOT, hostAlias);
    const editorOut = join(realWork, 'read-host-editor');
    const editor = runEntryIn(ROOT, 'tools/editor_roundtrip.ts', ['--build', hostAlias, '--out', editorOut, '--editor', join(realWork, 'missing-editor')], realWork);
    const editorFoundImages = editor.status === 1 && editor.stderr.includes('atlas names its pages by path, not by filename') && !existsSync(editorOut);
    say('LO09_VALIDATE_AND_EDITOR_IMAGES_PREFLIGHT_FOLLOW_THE_HOST_BASE', hostHasArt && validationGreen(hostValidation) && editorFoundImages,
      `validate exit=${hostValidation.status}, editor preflight exit=${editor.status}: ${editor.stderr.trim().split('\n')[0]}`,
      'validate measures page presence and size, and the editor tool finds the loose images before refusing an atlas whose external pages cannot travel with the export');

    say('LO10_THE_WIN32_MODEL_READS_PAGES_FROM_THE_JUNCTION_SPELLING', winApplied && win.buildOk && asSpelledOnly && readsGreen(winReads) && validationGreen(winValidation),
      `rule planted=${winApplied}, page at lexical base only=${asSpelledOnly}, ${readExits(winReads)}, validate=${winValidation.status}`,
      'reading through a junction on Windows keeps the lexical base even when the physical directory is at another depth');

    const otherReads = readBuild(winTree, modeled, 'read-other');
    const wrongWinPage = resolve(modeledPhysical, modeledPage);
    const otherValidation = validateBuild(winTree, modeled);
    const validationRed = otherValidation.status === 1 &&
      otherValidation.stdout.includes('FAIL  A17_ATLAS_PAGE_FILES_EXIST') && otherValidation.stdout.includes(wrongWinPage);
    say('LO11_THROUGH_LINKS_READERS_REFUSE_THE_SAME_FROZEN_WIN32_BUILD',
      winApplied && asSpelledOnly && readsGreen(winReads) && pageMissing(otherReads, wrongWinPage) && validationRed,
      `${readExits(otherReads)}, all name the missing page ${wrongWinPage} and leave no output=${pageMissing(otherReads, wrongWinPage)}, A17 red=${validationRed}`,
      'switching only the reader to through-links makes it look for the same written page names beside the physical target');

    // Keep LO06's through-links build frozen, even on Windows. Change only the two read sites in a separate copy.
    const lexicalTree = absentTree(join(realWork, 'lexical-tree'));
    rmSync(join(lexicalTree, 'node_modules'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(lexicalTree, 'node_modules'), 'dir');
    if (process.platform === 'win32') {
      writeFileSync(join(lexicalTree, 'src', 'written_path.ts'), rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('linux');"));
    }
    const through = join(peer, 'other-build-cli_core.ts');
    const throughPhysical = join(realDeep, 'other-build-cli_core.ts');
    const throughPage = firstPage(through);
    const throughOnly = pageAtOnly(throughPhysical, through, throughPage);
    const before = readBuild(lexicalTree, through, 'read-through');
    const plantLine = (file: string, line: string, lexical: string, addResolve = false): boolean => {
      const path = join(lexicalTree, 'src', file);
      const source = readFileSync(path, 'utf8');
      const anchor = `\n${line}\n`;
      if (source.split(anchor).length !== 2) return false;
      const changed = source.replace(anchor, `\n${lexical}\n`);
      writeFileSync(path, addResolve ? `import { resolve } from 'node:path';\n${changed}` : changed);
      return true;
    };
    const renderPlanted = plantLine('render_shared/candidate.ts', '    const path = atlasPagePath(atlasDir, name);', '    const path = join(atlasDir, name);');
    const repackPlanted = plantLine('repack/atlas-refusals.ts', '    const path = resolveWrittenPath(atlasDir, page.name);', '    const path = resolve(atlasDir, page.name);', true);
    const lexical = readBuild(lexicalTree, through, 'read-lexical');
    const wrongPage = resolve(through, throughPage);
    say('LO12_LEXICAL_LOOKUP_PLANTED_IN_A_COPY_REFUSES_THE_THROUGH_LINKS_BUILD',
      winApplied && renderPlanted && repackPlanted && throughOnly && readsGreen(before) && pageMissing(lexical, wrongPage),
      `render plant=${renderPlanted}, repack plant=${repackPlanted}, baseline (${readExits(before)}), lexical (${readExits(lexical)}), all name the missing page and leave no output=${pageMissing(lexical, wrongPage)}`,
      'restoring either reader\'s lexical lookup misses the existing page through the alias');
  }
  rmSync(work, { recursive: true, force: true });
}

export { linkedOutControls };
