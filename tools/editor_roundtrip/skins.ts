import { join } from 'node:path';
import { NOTHING_MEASURED, nothingToDraw, type RigcCommand, rigcSaid, run, verdictLines } from './exec.ts';
import { readCheckFigures } from './reports.ts';

/** How one step-5 block ended (issue #621). */
export type BlockVerdict = 'measured' | 'not measured' | 'no frames';

/** One render-and-check block of step 5: which skin, where its frames go. */
export interface SkinBlock {
  /** The skin this block poses under — `null` when the skeleton declares none. */
  skin: string | null;
  /** The heading printed above the block, which is where the skin's name is read. */
  heading: string;
  /** `--skin <name>`, or nothing at all when there is no skin to name. */
  args: string[];
  buildFrames: string;
  exportFrames: string;
  checkJson: string;
}

function skinDirName(name: string, index: number): string {
  return `${index}-${name.replace(/[^A-Za-z0-9._-]+/g, '_')}`;
}

/** Step 5's plan: one block per declared skin, or one implicit block when none are declared. */
export function skinBlocks(skins: string[], out: string, fps: number): SkinBlock[] {
  if (skins.length === 0) {
    return [
      {
        skin: null,
        heading: `## 5 render both @${fps}fps, check the export against the build's own frames (no skin declared)`,
        args: [],
        buildFrames: join(out, 'render-build'),
        exportFrames: join(out, 'render-export'),
        checkJson: join(out, 'check.json'),
      },
    ];
  }
  return skins.map((skin, i) => ({
    skin,
    heading:
      `## 5.${i + 1}/${skins.length} skin "${skin}" — render both @${fps}fps, check the export against the ` +
      "build's own frames",
    args: ['--skin', skin],
    buildFrames: join(out, 'render-build', skinDirName(skin, i)),
    exportFrames: join(out, 'render-export', skinDirName(skin, i)),
    checkJson: join(out, `check-${skinDirName(skin, i)}.json`),
  }));
}

/** Split both sides' skin rosters into shared, lost by export, and added by export (issue #801). */
export function skinRoster(
  build: string[],
  exported: string[],
): { both: string[]; lostByExport: string[]; addedByExport: string[] } {
  const inExport = new Set(exported);
  const inBuild = new Set(build);
  return {
    both: build.filter((skin) => inExport.has(skin)),
    lostByExport: build.filter((skin) => !inExport.has(skin)),
    addedByExport: exported.filter((skin) => !inBuild.has(skin)),
  };
}

export type SkinCheck = { skin: string | null } & (
  | { verdict: 'not measured' | 'no frames' }
  | { verdict: 'no comparison'; status: number | null }
  | { verdict: 'measured'; status: number | null; mae: number }
);

export function measureSkin(
  block: SkinBlock,
  build: string,
  fps: number,
  candidate: string,
  rigc: RigcCommand,
  emit: (line: string) => void,
): SkinCheck {
  emit('');
  emit(block.heading);
  const args = ['--fps', String(fps), ...block.args];
  const drawBuild = run(rigc.cmd, [...rigc.prefix, 'render', '--candidate', build, ...args, '--out', block.buildFrames], 900);
  const drawExport = run(rigc.cmd, [...rigc.prefix, 'render', '--candidate', candidate, ...args, '--out', block.exportFrames], 900);
  for (const [what, ran] of [
    ['render (the build)', drawBuild],
    ['render (the export)', drawExport],
  ] as const) {
    if (ran.status !== 0 || ran.timedOut) for (const line of rigcSaid(what, ran)) emit(line);
  }
  const buildBlank = nothingToDraw(drawBuild);
  const exportBlank = nothingToDraw(drawExport);
  const buildDrew = drawBuild.status === 0 && !drawBuild.timedOut;
  const exportDrew = drawExport.status === 0 && !drawExport.timedOut;

  if (buildBlank && exportBlank) {
    emit(`  SKIP  ${NOTHING_MEASURED}`);
    return { skin: block.skin, verdict: 'not measured' };
  }
  if ((buildBlank && exportDrew) || (exportBlank && buildDrew)) {
    const blank = buildBlank ? 'the build' : 'the export';
    const drawn = buildBlank ? 'the export' : 'the build';
    emit(
      `  FAIL  ${blank} has nothing to draw and ${drawn} draws — one side drawing where the other does not IS ` +
        'the divergence this step measures, so it is a failure and never a SKIP',
    );
    return { skin: block.skin, verdict: 'no frames' };
  }
  if (!buildDrew || !exportDrew) {
    emit(
      '  FAIL  a render did not do what it was for, so there is no frame set to compare — `check` is not run, ' +
        'because with a frame set missing its message would name the directory rather than the refusal above',
    );
    return { skin: block.skin, verdict: 'no frames' };
  }
  const check = run(
    rigc.cmd,
    [...rigc.prefix, 'check', '--candidate', candidate, '--frames', block.buildFrames, ...block.args, '--json', block.checkJson],
    900,
  );
  emit(`  exit=${check.status}${check.timedOut ? '  TIMED OUT' : ''}`);
  if (check.status !== 0 || check.timedOut) for (const line of rigcSaid('check', check)) emit(line);
  for (const line of verdictLines(check.stdout)) emit(`  ${line}`);
  const figures = readCheckFigures(block.checkJson);
  for (const line of figures.lines) emit(`  ${line}`);
  if (figures.mae === null && check.status === 0 && !check.timedOut) {
    emit('  FAIL  the check report gives no frame comparison for this skin');
  }
  const status = check.timedOut ? null : check.status;
  return figures.mae === null
    ? { skin: block.skin, verdict: 'no comparison', status }
    : { skin: block.skin, verdict: 'measured', status, mae: figures.mae };
}

export function emitSkinRollup(checks: SkinCheck[], emit: (line: string) => void): void {
  if (checks.length <= 1) return;
  const figures = checks.flatMap((check) => check.verdict === 'measured' ? [check.mae] : []);
  const worst = figures.reduce<number | null>((max, figure) => max === null ? figure : Math.max(max, figure), null);
  const agreed = figures.length === checks.length && new Set(figures).size === 1;
  emit('');
  emit(`  per skin  ${checks.length} block(s)`);
  for (const check of checks) {
    const { skin, verdict } = check;
    if (verdict === 'no comparison') {
      emit(`    ${String(skin).padEnd(20)} check exit=${check.status}  ⚠️ NOT MEASURED — no frame comparison`);
      continue;
    }
    if (verdict !== 'measured') {
      emit(
        `    ${String(skin).padEnd(20)} ` +
          (verdict === 'not measured'
            ? 'NOT MEASURED — neither side draws a frame under this skin'
            : '⚠️ NOT MEASURED — a render did not do what it was for, and this skin is red for it'),
      );
      continue;
    }
    const { status, mae } = check;
    emit(
      `    ${String(skin).padEnd(20)} check exit=${status}  worst mean MAE ` +
        `${mae.toFixed(4)}` +
        `${status === 0 ? '' : '   ⚠️ this skin did not come back'}` +
        `${!agreed && figures.length > 1 && mae === worst ? `   ⚠️ the worst of the ${figures.length} measured skins` : ''}`,
    );
  }
  if (agreed) emit('    ⤷ every skin came back at the same figure, so no skin is carrying a difference the others are not.');
}
