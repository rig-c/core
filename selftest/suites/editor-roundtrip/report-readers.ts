import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { diffSummaryLines, shapeOf, skinsDeclaredBy } from '../../../tools/editor_roundtrip.ts';
import { ROOT } from '../../support/root.ts';
import type { Say } from './prepare-editor.ts';

export function reportReaders(say: Say, root: string): void {
  const measure = { id: 'attachments.skins', matched: 1, total: 1, ratio: 1, what: 'skins' };
  const rate = { id: 'animations.key_density', matched: 2.125, total: 4.25, ratio: 0.5, what: 'keys per second' };
  const header = { measures: [{ id: 'skeleton.bounds_box', matched: 0, total: 0, ratio: 1, what: 'bounds' }] };
  const report = (measures: unknown[]) => JSON.stringify({ sections: [{ measures }], header });
  const stored = join(root, 'report-reader.json');
  writeFileSync(stored, report([measure, rate]));
  const sound = diffSummaryLines(stored).join('\n');
  const cases = [
    [report([measure, measure]), 'sections[0].measures[1] ("attachments.skins") repeats a measure ID'],
    [JSON.stringify({ sections: [], header }), 'sections contain no measures'],
    [report([{ ...measure, matched: 0 }]), 'has ratio 1 for 0/1'],
    [report([measure]).replace('"ratio":1', '"ratio":1e999'), '.ratio holds Infinity'],
    ['{"sections":{}}', 'sections holds an object, expected an array'],
    ['{"sections":[{}]}', 'sections[0].measures holds no value, expected an array'],
    ['{', 'could not read the diff report'],
  ];
  const faults = cases.map(([text, expected]) => {
    writeFileSync(stored, text);
    try {
      const lines = diffSummaryLines(stored).join('\n');
      return lines.includes(stored) && lines.includes(expected) && !lines.includes('every one a perfect match') ? '' : lines;
    } catch (error) {
      return String(error);
    }
  }).filter(Boolean);
  say(
    'ERT98_STORED_DIFF_NAMES_BAD_FIELDS_AND_KEEPS_FRACTIONAL_AND_VACUOUS_MEASURES',
    faults.length === 0 && sound.includes('2.125/4.25 (50.00%)') && !sound.includes('FAIL'),
    `${cases.length - faults.length}/${cases.length} faults named, fractional rate read = ${sound.includes('2.125/4.25 (50.00%)')}` +
      (faults.length === 0 ? '' : ` — ${JSON.stringify(faults)}`),
    'a malformed report must give its file and field instead of a stack or a perfect-match claim',
  );

  const malformedSkeleton = join(root, 'malformed-summary.json');
  const shapeFault = (read: (path: string) => unknown, value: unknown): string => {
    writeFileSync(malformedSkeleton, JSON.stringify(value));
    try {
      read(malformedSkeleton);
      return '';
    } catch (error) {
      return String(error);
    }
  };
  const faultsByField = [
    [shapeFault(shapeOf, { bones: 'root' }), ': bones holds a string'],
    [shapeFault(skinsDeclaredBy, { skins: [{ name: 'constructor' }, { name: 'constructor' }] }), 'skins[1].name repeats skin "constructor"'],
    [shapeFault(skinsDeclaredBy, { skins: 'named' }), ': skins holds a string'],
  ];
  say(
    'ERT99_SKELETON_SUMMARY_NAMES_MALFORMED_TABLES_AND_DUPLICATE_SKINS',
    faultsByField.every(([said, expected]) => said.includes(malformedSkeleton) && said.includes(expected)),
    faultsByField.map(([said]) => said || '(accepted)').join(' | '),
    'a string has a length and is iterable, so casts alone can turn malformed tables into ordinary measurements',
  );

  // Copy the shipped tool beside a CLI stub. Even the positive control never renders or starts Spine.
  const fixture = join(root, 'roundtrip-report-stub');
  const tool = join(fixture, 'tools', 'editor_roundtrip.ts');
  mkdirSync(join(fixture, 'tools'), { recursive: true });
  mkdirSync(join(fixture, 'src'));
  copyFileSync(join(ROOT, 'tools', 'editor_roundtrip.ts'), tool);
  cpSync(join(ROOT, 'tools', 'editor_roundtrip'), join(fixture, 'tools', 'editor_roundtrip'), { recursive: true });
  copyFileSync(join(ROOT, 'src', 'written_path.ts'), join(fixture, 'src', 'written_path.ts'));
  const source = join(fixture, 'build');
  mkdirSync(source);
  writeFileSync(join(source, 'skeleton.json'), '{}');
  writeFileSync(join(source, 'skeleton.atlas'), 'page.png\nsize: 1, 1\n');
  const added = join(fixture, 'added.json');
  writeFileSync(added, JSON.stringify({ skins: [{ name: 'added' }] }));
  const calls = join(fixture, 'commands.log');
  writeFileSync(join(fixture, 'cli.ts'), `
import { appendFileSync, writeFileSync } from 'node:fs';
const argv = process.argv.slice(2);
const cmd = argv[0];
const mode = process.env.ERT_REPORT_STUB;
appendFileSync(${JSON.stringify(calls)}, cmd + '\\n');
if (cmd === 'diff') {
  if (mode === 'diff-refusal') {
    console.error('rigc: DIFF_DUPLICATE: repeated skin name');
    process.exit(2);
  }
  if (mode !== 'diff-absent') writeFileSync(argv.at(-1), ${JSON.stringify(report([measure]))});
}
if (cmd === 'check' && mode !== 'check-absent') {
  const setup = { animation: null, dir: 'setup', compared: mode === 'check-blank' ? 0 : 1,
    meanMae: 0, worstMae: 0, worstDrift: 0, worstDriftSlot: null, worstDriftFrame: -1 };
  const text = JSON.stringify({ animations: [setup] });
  writeFileSync(argv.at(-1), mode === 'check-nonfinite' ? text.replace('"meanMae":0', '"meanMae":1e999') : text);
}
`);
  const out = join(fixture, 'out');
  const trip = (mode: string, exportPath = join(source, 'skeleton.json'), flags: string[] = []) => {
    writeFileSync(calls, '');
    const ran = spawnSync(
      process.execPath,
      [tool, '--build', source, '--out', out, '--exported', exportPath, ...flags],
      { encoding: 'utf8', env: { ...process.env, ERT_REPORT_STUB: mode } },
    );
    return { ...ran, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) };
  };

  const valid = trip('valid');
  const diffRefusal = trip('diff-refusal');
  const diffAbsent = trip('diff-absent');
  say(
    'ERT100_AN_UNMEASURED_OR_REFUSED_DIFF_CANNOT_GIVE_A_GREEN_TRIP',
    valid.status === 0 && valid.stdout.includes('every one a perfect match') &&
      diffRefusal.status === 1 && diffRefusal.stdout.includes('DIFF_DUPLICATE: repeated skin name') &&
      diffAbsent.status === 1 && diffAbsent.stdout.includes('no diff report was written'),
    `valid=${valid.status}, child refused=${diffRefusal.status}, no report=${diffAbsent.status}`,
    'rendering and checking successfully must not hide a diff that refused its input or wrote no report',
  );

  const checkAbsent = trip('check-absent');
  const checkBlank = trip('check-blank');
  const checkNonfinite = trip('check-nonfinite');
  say(
    'ERT101_A_CHECK_NEEDS_FRAMES_AND_FINITE_FIGURES_TO_MEASURE_A_SKIN',
    valid.stdout.includes('1 frame(s)  mean MAE 0.0000') &&
      checkAbsent.status === 1 && checkAbsent.stdout.includes('no check report was written') &&
      checkBlank.status === 1 && checkBlank.stdout.includes('0 frame(s)  NOT MEASURED') && !checkBlank.stdout.includes('mean MAE 0.0000') &&
      checkNonfinite.status === 1 && checkNonfinite.stderr === '' &&
      checkNonfinite.stdout.includes(join(out, 'check.json')) && checkNonfinite.stdout.includes('animations[0].meanMae holds Infinity'),
    `missing=${checkAbsent.status}, zero pairs=${checkBlank.status}, nonfinite=${checkNonfinite.status}`,
    'missing or blank reports cannot certify a skin, while a genuine setup frame at zero MAE remains a measurement',
  );

  const onlyExport = trip('valid', added);
  say(
    'ERT102_AN_EXPORT_ONLY_SKIN_NEVER_TRIGGERS_AN_IMPLICIT_DEFAULT_RENDER',
    onlyExport.status === 1 && onlyExport.stdout.includes('skin "added" is added by the export') &&
      onlyExport.stdout.includes('## 6 what the editor rewrote') &&
      !onlyExport.calls.some((cmd) => cmd === 'render' || cmd === 'check'),
    `exit=${onlyExport.status}, child commands=${onlyExport.calls.join(', ')}`,
    'an implicit setup render is the fallback only when both skeletons declare no skin',
  );

  const keep = join(out, 'sentinel');
  writeFileSync(keep, 'prior output');
  const flags = [['--fps', 'Infinity'], ['--fps', 'NaN'], ['--timeout', 'Infinity'], ['--timeout', 'NaN'], ['--timeout', '0']];
  const refused = flags.map(([flag, value]) => {
    const ran = trip('valid', undefined, [flag, value]);
    return ran.status === 2 && ran.stdout === '' && ran.stderr.includes(flag) &&
      ran.stderr.includes(JSON.stringify(value)) && ran.calls.length === 0;
  });
  say(
    'ERT103_NONFINITE_FPS_AND_UNBOUNDED_TIMEOUT_REFUSE_BEFORE_CHILDREN',
    refused.every(Boolean) && readFileSync(keep, 'utf8') === 'prior output',
    `${refused.filter(Boolean).length}/${flags.length} rejected before a child or replacement output`,
    'invalid numeric options are refused before starting any process, even when no render would be needed',
  );

  {
    const faults: string[] = [];
    const jpgBuild = join(root, 'jpg-stage-build');
    mkdirSync(jpgBuild, { recursive: true });
    writeFileSync(join(jpgBuild, 'skeleton.json'), JSON.stringify({
      skeleton: { images: './parts' },
      skins: [{ name: 'default', attachments: { body: { body: { type: 'region', path: 'hero' } } } }],
    }));
    writeFileSync(join(jpgBuild, 'skeleton.atlas'), 'page.JPG\nsize: 1, 1\n');
    writeFileSync(join(jpgBuild, 'page.JPG'), 'jpg-bytes');
    mkdirSync(join(jpgBuild, 'parts'), { recursive: true });
    writeFileSync(join(jpgBuild, 'parts', 'hero.jpg'), 'hero-bytes');
    mkdirSync(join(jpgBuild, 'dir.png'), { recursive: true });
    const jpgOut = join(root, 'jpg-stage-out');
    const jpgRan = spawnSync(
      process.execPath,
      [tool, '--build', jpgBuild, '--out', jpgOut, '--exported', join(jpgBuild, 'skeleton.json')],
      { encoding: 'utf8', env: { ...process.env, ERT_REPORT_STUB: 'valid' } },
    );
    if (jpgRan.status !== 0) faults.push(`exit=${jpgRan.status}: ${jpgRan.stderr || jpgRan.stdout}`);
    if (!readFileSync(join(jpgOut, 'export-cand', 'page.JPG'), 'utf8').includes('jpg-bytes')) {
      faults.push('uppercase .JPG atlas page was not staged');
    }
    if (!readFileSync(join(jpgOut, 'roundtrip.log'), 'utf8').includes('## 6 what the editor rewrote')) {
      faults.push('roundtrip.log missing final section');
    }
    say(
      'ERT105_STAGING_COPIES_CASE_INSENSITIVE_JPEG_PAGES_AND_ACCEPTS_EXPLICIT_REGION_TYPE',
      faults.length === 0,
      faults.length === 0 ? 'explicit region type probed, uppercase .JPG page staged, directory .png skipped' : faults.join('; '),
      'step 3 must match readBuildAtlas extensions and skip directories rather than throwing EISDIR or triggering false A17 failures',
    );
  }

  {
    const faults: string[] = [];
    const conflictOut = join(root, 'conflict-out');
    const conflictBuild = join(root, 'conflict-build-outside');
    const imgDir = join(conflictOut, 'images-inside-out');
    mkdirSync(imgDir, { recursive: true });
    mkdirSync(conflictBuild, { recursive: true });
    writeFileSync(join(conflictBuild, 'skeleton.json'), JSON.stringify({
      skeleton: { images: '../conflict-out/images-inside-out' },
    }));
    writeFileSync(join(conflictBuild, 'skeleton.atlas'), 'page.png\nsize: 1, 1\n');
    const conflictRan = spawnSync(
      process.execPath,
      [tool, '--build', conflictBuild, '--out', conflictOut, '--exported', join(conflictBuild, 'skeleton.json')],
      { encoding: 'utf8', env: { ...process.env, ERT_REPORT_STUB: 'valid' } },
    );
    if (conflictRan.status !== 1 || !conflictRan.stderr.includes('skeleton.images')) {
      faults.push(`expected skeleton.images conflict refusal, got exit=${conflictRan.status} stderr=${JSON.stringify(conflictRan.stderr)}`);
    }
    say(
      'ERT106_OUTPUT_CONFLICT_PROTECTS_DECLARED_IMAGES_DIRECTORY',
      faults.length === 0,
      faults.length === 0 ? 'refused --out containing skeleton.images before clearing output' : faults.join('; '),
      'clearing --out before import must not delete the loose images directory declared by skeleton.images',
    );
  }

  {
    const dupUnnamed = join(root, 'dup-unnamed.json');
    writeFileSync(dupUnnamed, JSON.stringify({ skins: [{}, { name: '' }] }));
    let caught = '';
    try {
      skinsDeclaredBy(dupUnnamed);
    } catch (error) {
      caught = error instanceof Error ? error.message : String(error);
    }
    say(
      'ERT107_MULTIPLE_UNNAMED_SKINS_ARE_REFUSED_AS_DUPLICATES',
      caught.includes('repeats skin "(unnamed)"'),
      caught || '(accepted duplicate unnamed skins)',
      'unnamed skins must enter the duplicate check instead of colliding silently in skinRoster',
    );
  }
}
