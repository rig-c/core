import { ROOT } from '../../support/root.ts';
import { resolve, join } from 'node:path';
import { existsSync, writeFileSync, cpSync, readFileSync, statSync } from 'node:fs';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { readHashes, BASE_FILE, BASE_COMMAND } from '../../../tools/emit_hashes.ts';
import { runHashes } from '../../support/emit-hash-helpers.ts';
import { editSpecBones } from '../../support/hash-fixtures.ts';

export function checkTrackedBase(work: string, pair: string[], galleryRoot: string, say: (...args: Parameters<typeof reportCase>) => void): void {
  /** A copy of the whole gallery — every rig and the index README — with nothing a README's commands built beside it. */
  const galleryCopy = (label: string): string => {
    const root = join(work, `${label}-root`);
    const built = /[\\/]gallery[\\/][^\\/]+[\\/](build|render|preview\.html)$/;
    cpSync(galleryRoot, join(root, 'gallery'), { recursive: true, filter: (from) => !built.test(from) });
    return root;
  };
  const trackedBase = resolve(ROOT, BASE_FILE);
  const stale = (run: ReturnType<typeof runHashes>): string[] => run.stdout.split('\n').filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY') || l.startsWith('STALE') || l.startsWith('          '));

  // --- EH06: the tracked base is exactly what `base` writes on this tree --
  {
    const probes: string[] = [];
    const fresh = join(work, 'fresh-base.json');
    const wrote = runHashes(['base', '--file', fresh, '--work', join(work, 'wf')]);
    if (wrote.status !== 0) probes.push(`\`${BASE_COMMAND} --file …\` exited ${wrote.status}: ${wrote.stderr.trim().slice(0, 300)}`);
    if (!existsSync(trackedBase)) probes.push(`there is no ${BASE_FILE}; write it with \`${BASE_COMMAND}\``);
    else if (existsSync(fresh) && !readFileSync(fresh).equals(readFileSync(trackedBase))) {
      probes.push(`${BASE_FILE} is not byte-identical to a fresh \`${BASE_COMMAND}\` on this tree`);
    }
    const check = runHashes(['base', '--check', '--work', join(work, 'wk')]);
    const verdict = check.stdout.trim().split('\n').pop() ?? '';
    if (check.status !== 0 || !verdict.startsWith('CURRENT')) probes.push(`\`${BASE_COMMAND} --check\` exited ${check.status}: ${stale(check).join(' | ') || JSON.stringify(verdict)}`);
    // The plant: the tracked base with its bytes changed and not one hash — a hand edit — must read STALE and name the command.
    const edited = join(work, 'hand-edited-base.json');
    if (existsSync(trackedBase)) writeFileSync(edited, readFileSync(trackedBase, 'utf8').replace('{\n  "spec"', '{\n "spec"'));
    const hand = runHashes(['base', '--check', '--file', edited, '--work', join(work, 'wh')]);
    const handLines = stale(hand);
    if (hand.status !== 1) probes.push(`a hand-edited copy of the base read exit ${hand.status}, not 1`);
    if (!hand.stdout.includes('but not in its bytes') || !handLines.some((l) => l.startsWith('STALE') && l.includes(`\`${BASE_COMMAND} --file ${edited}\``))) {
      probes.push(`a hand-edited copy of the base printed ${JSON.stringify(handLines)}, not a STALE naming its bytes and the command that rewrites it`);
    }
    const doc = existsSync(fresh) ? readHashes(fresh) : null;
    const held = probes.length === 0;
    say(
      'EH06_THE_TRACKED_BASE_IS_BYTE_IDENTICAL_TO_WHAT_BASE_WRITES_ON_THIS_TREE',
      held,
      probeDetail(
        held,
        probes,
        `${BASE_FILE}, ${existsSync(trackedBase) ? statSync(trackedBase).size : 0} bytes over ${doc?.recipes.length ?? 0} gallery recipe(s) and ` +
          `${doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0} file(s), equals a fresh \`${BASE_COMMAND}\` to the byte and \`--check\` reads ${verdict.split(' ')[0] || 'nothing'}; ` +
          'a copy re-indented by one space, every hash unchanged, reads STALE with exit 1 naming its bytes and the command',
      ),
      'issue #930\'s currency rule: the five step-1 gates read the tracked base when no fuller one is named, so a base ' +
        'that fell behind the tree would turn them into a record of the past. It is written by one command and never ' +
        'by hand, and a file whose hashes agree but whose bytes do not is exactly a hand edit, so bytes are the criterion',
    );
  }

  // --- EH07: a gallery build moved on purpose is named with the file and the command --
  {
    const probes: string[] = [];
    const target = pair[1];
    const root = galleryCopy('base-moved');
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
    const check = runHashes(['base', '--check', '--root', root, '--work', join(work, 'wbm')]);
    const lines = stale(check);
    const rows = lines.filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY'));
    if (check.status !== 1) probes.push(`\`--check\` over the moved copy exited ${check.status}, not 1: ${check.stderr.trim().slice(0, 200)}`);
    if (rows.length !== 1 || rows[0] !== `  DIFF  gallery/${target}`) probes.push(`the rows named are ${JSON.stringify(rows)}, not gallery/${target} alone`);
    if (!lines.some((l) => l.trim().startsWith('skeleton.json differs:'))) probes.push('no line names skeleton.json as the file that moved');
    const last = lines[lines.length - 1] ?? '';
    if (!last.startsWith(`STALE — ${BASE_FILE} `) || !last.includes(`\`${BASE_COMMAND}\``)) probes.push(`the verdict ${JSON.stringify(last)} does not name ${BASE_FILE} and \`${BASE_COMMAND}\``);
    const held = probes.length === 0;
    say(
      'EH07_A_GALLERY_BUILD_MOVED_ON_PURPOSE_IS_NAMED_WITH_THE_FILE_AND_THE_REGENERATION_COMMAND',
      held,
      probeDetail(held, probes, `${what} in a copy of the gallery, checked under --root: exit 1, DIFF naming gallery/${target} alone and skeleton.json in it, and a verdict naming ${BASE_FILE} and \`${BASE_COMMAND}\``),
      'issue #930: a change that moves a gallery build on purpose is legitimate and must still go red until the base is ' +
        'regenerated in the same change, and the red has to carry the three things the author acts on — the row, the ' +
        'file and the one command — or it is a refusal nobody can clear',
    );
  }
}
