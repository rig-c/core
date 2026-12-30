import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { frameSetDir } from '../../src/render_shared.ts';
import { FRAMES_SIDECAR, type FramesSidecar, PROTOCOL_FPS } from '../../src/render.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { ANGLE_PROBE, buildAngleProbe } from './angle-range.ts';
import { ROOT } from '../support/root.ts';
import {
  frameSetSpelling,
  setupNamingFragments,
  setupNamingFaults,
  readmeRenderPlaces,
  fpsNamingFragments,
  fpsNamingFaults,
  renderOutRow,
} from './render-naming/spelling.ts';
import { checkGeometry } from './render-naming/geometry.ts';
import { checkSets } from './render-naming/sets.ts';
import { checkAnimationNames } from './render-naming/animation-names.ts';
import { checkSegments } from './render-naming/segments.ts';

// ---------------------------------------------------------------------------
// render-naming — what a render's directories and geometry.json are called, held to the code (issue #1414)
// ---------------------------------------------------------------------------

function runRenderNamingSuite(): number {
  console.log('\n── render-naming: the set directories and geometry.json\'s keys, as the code writes them (issue #1414) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const guide = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
  const help = runCli(['render', '--help']);
  const probe = buildAngleProbe(ANGLE_PROBE.inertia.low);
  const pre = [...probe.built];
  if (help.status !== 0) pre.push(`render --help exited ${String(help.status)}`);
  const render = (out: string, extra: string[]): ReturnType<typeof runCli> | null => (pre.length > 0 ? null : runCli(['render', '--candidate', probe.outDir, '--max', '32', ...extra, '--out', join(probe.work, out)]));
  const environmentPath = join(probe.work, 'environment.json');
  writeFileSync(environmentPath, `${JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0.5, wind: [2, 0] }] })}\n`);
  const at24 = render('r_24', ['--fps', '24']);
  const atDefault = render('r_default', ['--geometry']);
  const full = render('r_full', ['--geometry', '--skin', 'default', '--environment', environmentPath]);
  for (const [name, run] of [['--fps 24', at24], ['--geometry', atDefault], ['--geometry --skin --environment', full]] as const) {
    if (pre.length === 0 && (run === null || run.status !== 0)) pre.push(`render ${name} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
  }
  const readmeRender = readmeRenderPlaces(guide);
  pre.push(...readmeRender.faults);
  const outRow = renderOutRow(help.stdout);
  if (outRow.fault !== null) pre.push(outRow.fault);
  const guideOutLead = 'Three commands take `--out`';
  const guideOutAt = guide.indexOf(guideOutLead);
  const guideOutEnd = guideOutAt < 0 ? -1 : guide.indexOf('`guide` reads this page', guideOutAt);
  if (guideOutAt < 0 || guideOutEnd < 0) pre.push(`docs/AUTHORING.md has no paragraph from ${JSON.stringify(guideOutLead)} to "\`guide\` reads this page"`);
  const places: ReadonlyArray<readonly [string, string]> = [
    ['render --help', help.stdout],
    ['render --help --out row', outRow.row ?? ''],
    ['docs/AUTHORING.md', guide],
    ['docs/AUTHORING.md --out sentence', guideOutAt < 0 || guideOutEnd < 0 ? '' : guide.slice(guideOutAt, guideOutEnd)],
    ...readmeRender.places,
  ];
  const outPlaces = places.filter(([label]) => label === 'render --help --out row' || label === 'docs/AUTHORING.md --out sentence');
  const setupPlantSaid: string[] = [];
  const planted = (animation: string, fps: number): string => (fps === PROTOCOL_FPS ? animation : `${animation}_${fps}fps`);

  // RN01 — item 4: the sentence is in both places, held to the naming function, and the directories on disk are its.
  {
    const probes = pre.length > 0 ? [...pre] : [...fpsNamingFaults(places, frameSetSpelling), ...setupNamingFaults(outPlaces, frameSetDir)];
    if (pre.length === 0) {
      // The plant: each --out place with the setup-pose clause's directories cut, named by that place.
      for (const [label, text] of outPlaces) {
        const without = setupNamingFragments(frameSetDir)
          .slice(0, 3)
          .reduce((t, fragment) => t.split(fragment).join(''), text.replace(/\s+/g, ' '));
        const raised = raisedBy(setupNamingFaults([[label, without]], frameSetDir), { at: label, was: setupNamingFaults(outPlaces, frameSetDir) });
        if (raised.length === 0) probes.push(`${label} with the setup-pose case dropped read clean`);
        else setupPlantSaid.push(raised[0]);
      }
      for (const [root, fps] of [['r_24', 24], ['r_default', PROTOCOL_FPS]] as const) {
        const sheet = JSON.parse(readFileSync(join(probe.work, root, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
        for (const set of ['turn', 'spin']) {
          const want = frameSetDir(set, fps);
          if (want !== frameSetSpelling(set, fps)) probes.push(`frameSetDir(${JSON.stringify(set)}, ${fps}) is ${JSON.stringify(want)}, and the sentence spells ${JSON.stringify(frameSetSpelling(set, fps))}`);
          if (!sheet.sets.some((s) => s.dir === want) || !existsSync(join(probe.work, root, want))) probes.push(`render at ${fps} fps wrote no "${want}" set for "${set}" (frames.json sets [${sheet.sets.map((s) => s.dir).join(', ')}])`);
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'RN01_THE_FPS_DIRECTORY_SENTENCE_IS_THE_NAMING_FUNCTIONS',
      ok,
      probeDetail(
        ok,
        probes,
        `${places.map(([label]) => label).join(', ')} each say ${fpsNamingFragments(frameSetSpelling).join(', ')} — every fragment derived from frameSetSuffix, the rate rule frameSetDir appends — and a render at 24 fps and at the default writes the directories it names; ` +
          `${outPlaces.map(([label]) => label).join(' and ')} also say the setup-pose case ${setupNamingFragments(frameSetDir).join(', ')}, and with its directories dropped each is named: ${setupPlantSaid.join('; ')}`,
      ),
      'issue #1414 item 4: `--fps 24` wrote `dance@24fps/` and nothing a reader could open said so; a sentence held to the function cannot drift from it — and issue #1468: README.md described `<animation>/` at every rate, so its two places are held to the same function — and issue #1524: a rig with no animation writes `setup/`, which the --out row and paragraph described as "each animation"',
    );
  }

  // RN02 — a naming function the sentence does not describe is named in both places.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults(places, frameSetSpelling);
    const faults = pre.length > 0 ? [] : fpsNamingFaults(places, planted);
    say(
      'RN02_A_NAMING_FUNCTION_THE_SENTENCE_DOES_NOT_DESCRIBE_IS_RED',
      cleanFaults.length === 0 && faults.length >= places.length,
      cleanFaults.length > 0 ? `the sentence is already red: ${cleanFaults[0]}` : faults.length < places.length ? `a planted \`<anim>_<fps>fps\` naming was named in ${faults.length} place(s), required both` : `a planted \`<anim>_<fps>fps\` naming: ${faults.length} fault(s), the first ${faults[0]}`,
      'issue #1414: a doc check nobody has seen fail is not a check',
    );
  }

  checkGeometry(say, guide, probe, pre);

  // RN05 — issues #1468/#1648: AUTHORING.md with the sentence taken out of either place is red, by that place's name.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults(readmeRender.places, frameSetSpelling);
    const fragment = fpsNamingFragments(frameSetSpelling)[0];
    const misses: string[] = [];
    for (const [label, text] of readmeRender.places) {
      const without = text.replace(/\s+/g, ' ').split(fragment).join('');
      const named = fpsNamingFaults([[label, without]], frameSetSpelling);
      if (!named.some((f) => f.startsWith(label))) misses.push(`${label} with ${fragment} removed read clean`);
    }
    const cut = readmeRenderPlaces(guide.replace('**`render`** samples every animation', '**`render`** draws every animation'));
    if (cut.faults.length === 0) misses.push('an AUTHORING.md whose render paragraph lost its lead was still read as a place');
    say(
      'RN05_AUTHORING_WITHOUT_THE_FPS_DIRECTORY_SENTENCE_IS_RED',
      cleanFaults.length === 0 && misses.length === 0 && readmeRender.places.length === 2,
      cleanFaults.length > 0
        ? `the unplanted AUTHORING.md is already red: ${cleanFaults[0]}`
        : misses.length > 0
          ? misses[0]
          : `${fragment} removed from each of ${readmeRender.places.map(([label]) => label).join(' and ')} is named by that place, and a paragraph whose lead is gone is a fault rather than an empty place`,
      'issue #1468: a doc check nobody has seen fail is not a check — the sentence gone is the plausible regression, and a place that silently stopped being found would pass on nothing',
    );
  }

  // RN06 — issue #1505: the `--out` row with the 24-fps directory spelled another way is red, by the row's name.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults([['render --help --out row', outRow.row ?? '']], frameSetSpelling);
    const at = frameSetSpelling('<anim>', 24);
    const alteredRow = (outRow.row ?? '').split(at).join(`<anim>_24fps`);
    const named = pre.length > 0 ? [] : fpsNamingFaults([['render --help --out row', alteredRow]], frameSetSpelling);
    const fired = named.filter((f) => f.startsWith('render --help --out row'));
    say(
      'RN06_AN_OUT_ROW_THAT_MISNAMES_THE_SET_DIRECTORY_IS_RED',
      cleanFaults.length === 0 && alteredRow !== outRow.row && fired.length > 0,
      cleanFaults.length > 0
        ? `the unplanted --out row is already red: ${cleanFaults[0]}`
        : alteredRow === outRow.row
          ? `the --out row carries no ${JSON.stringify(at)} for the plant to alter`
          : fired.length === 0
            ? `the --out row with ${JSON.stringify(at)} spelled \`<anim>_24fps\` read clean`
            : `the --out row with ${JSON.stringify(at)} spelled \`<anim>_24fps\`: ${fired[0]}`,
      'issue #1505: an examinee read `--out` and not `--fps`, so the row it read is held on its own — and a hold nobody has seen fail is not a hold',
    );
  }

  checkSets(say, probe, pre, at24, atDefault, outRow);
  checkAnimationNames(say);
  checkSegments(say);
  return bad;
}

export { runRenderNamingSuite };
