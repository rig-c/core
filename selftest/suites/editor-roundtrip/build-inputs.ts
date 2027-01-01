import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { shapeDiff, shapeOf } from '../../../tools/editor_roundtrip.ts';
import { writeBundlePlist, runRoundtrip } from './stubs.ts';
import { writeStubEditor } from '../../support/stub-editor.ts';
import { type Say, type prepareEditor } from './prepare-editor.ts';

export function buildInputs(say: Say, editorFixture: ReturnType<typeof prepareEditor>): void {
  const { root } = editorFixture;

  // A missing editor also exits 1, but only after clearing the output.
  // Check the input bytes as well as the refusal and its position before step 0.
  {
    const faults: string[] = [];
    for (const kind of ['same', 'parent', 'linked', 'export', 'editor', 'sibling']) {
      const dir = join(root, 'output-boundary', kind);
      const build = join(dir, 'build');
      const out = kind === 'same' ? build : kind === 'parent' || kind === 'linked' ? dir : join(dir, 'build-out');
      mkdirSync(build, { recursive: true });
      mkdirSync(out, { recursive: true });
      const files = new Map([[join(build, 'skeleton.json'), '{}\n'], [join(build, 'skeleton.atlas'), 'page.png\n']]);
      const exported = join(out, 'saved.json');
      if (kind === 'export') files.set(exported, '{}\n');
      const editor = kind === 'editor' ? join(out, 'editor') : join(dir, 'missing-editor');
      if (kind === 'editor') files.set(editor, 'editor sentinel');
      for (const [file, bytes] of files) writeFileSync(file, bytes);
      const input = kind === 'linked' ? join(root, 'linked-build') : build;
      if (kind === 'linked') symlinkSync(build, input, process.platform === 'win32' ? 'junction' : 'dir');
      const result = runRoundtrip(['--build', input, '--out', out, '--editor', editor,
        ...(kind === 'export' ? ['--exported', exported] : [])]);
      const flag = kind === 'export' ? '--exported' : kind === 'editor' ? '--editor' : '--build';
      const expected = kind === 'sibling' ? 'Spine editor not found' : `clearing --out ${out} would remove ${flag}`;
      if (result.status !== 1 || !result.stderr.includes(expected) || (kind !== 'sibling' && result.stdout !== '')) {
        faults.push(`${kind} exit=${result.status} stderr=${result.stderr.trim()}`);
      }
      for (const [file, bytes] of files) {
        if (!existsSync(file) || readFileSync(file, 'utf8') !== bytes) faults.push(`${kind} lost ${file}`);
      }
    }
    say('ERT104_OUTPUT_CLEANUP_PRESERVES_THE_BUILD_AND_SAVED_EXPORT', faults.length === 0,
      faults.join('; ') || 'same directory, ancestor, linked build, saved export and editor refused before step 0. A sibling reached the editor check',
      'the tool reads its inputs before clearing --out and still needs them afterwards');
  }

  // --- ERT10-11: step 6 can see a constraint at all — issue #561 -------------
  //
  // 🚨 `shapeOf` counted constraints out of the 4.1-era top-level arrays
  // (`d.ik`, `d.transform`, `d.path`, `d.physics`), and 4.3 puts every
  // constraint in ONE `constraints[]` array keyed by `type` — which is `A01`'s
  // subject and the first thing `src/types.ts` says. So those four rows read
  // `0 -> 0` on every trip the tool has ever run, and if the editor had dropped
  // a constraint whole the line a reader looks at first would have said
  // *"nothing at this resolution"*.
  //
  // ⭐ These two are the only `ERT` cases that do not spawn the tool, because
  // step 6 is a pure function of two skeleton files: it needs no editor AND no
  // rigc subcommand. Reaching it through a real run would mean driving `validate`,
  // `diff`, two `render`s and `check` first — paying for a round trip to test
  // arithmetic.
  //
  // 🔒 ERT11 is the negative one and it is the case that makes ERT10 worth
  // anything. Both stubs carry a **decoy** 4.1-era array, so a summary that
  // still read the old keys fails ERT10 (the decoys are equal, so it emits no
  // row at all) and a summary that read BOTH places fails ERT11 (the decoys
  // differ, so it emits a row for a difference that is not there). A repair that
  // only moved the read would pass one of these and not the other.
  {
    const skel = (constraints: unknown[], decoy: Record<string, unknown> = {}): string =>
      `${JSON.stringify(
        {
          skeleton: { spine: '4.3.13', x: 0, y: 0, width: 100, height: 100, images: './' },
          bones: [{ name: 'root' }, { name: 'rail', parent: 'root' }],
          slots: [{ name: 'track', bone: 'rail' }],
          ...decoy,
          constraints,
          skins: [{ name: 'default', attachments: {} }],
          animations: { travel: {} },
        },
        null,
        2,
      )}\n`;

    const RIDE = { name: 'ride', type: 'path', bones: ['rail'], slot: 'track' };
    const shapeDir = join(root, 'shape');
    mkdirSync(shapeDir, { recursive: true });
    const at = (name: string, text: string): string => {
      const p = join(shapeDir, name);
      writeFileSync(p, text);
      return p;
    };

    // The decoy both sides carry: a 4.1-era `path: [...]` of the SAME length, so
    // no difference can reach a row through it.
    const decoyBoth = { path: [{ name: 'legacy' }] };
    const withIt = at('with.json', skel([RIDE], decoyBoth));
    const without = at('without.json', skel([], decoyBoth));

    const dropped = shapeDiff(shapeOf(withIt), shapeOf(without));
    const constraintRows = dropped.filter((r) => r.includes('constraints'));
    const same = shapeDiff(shapeOf(withIt), shapeOf(at('same.json', skel([RIDE], decoyBoth))));

    say(
      'ERT10_A_CONSTRAINT_THE_EXPORT_LOST_IS_A_ROW_IN_THE_SUMMARY_NAMED_BY_ITS_TYPE',
      constraintRows.length === 1 &&
        constraintRows[0] === 'path constraints: build 1 -> export 0' &&
        shapeOf(withIt).constraints.path === 1 &&
        Object.keys(shapeOf(without).constraints).length === 0 &&
        same.length === 0,
      `two stubs differing only in \`constraints\` give ${constraintRows.length} constraint row(s) — ` +
        `${JSON.stringify(constraintRows)} — and the identical pair gives ${same.length} row(s) of any kind`,
      'the summary is the line this tool exists to print, and for every trip it has ever run its answer to ' +
        '"did the editor drop a constraint" was a constant: four fixed keys read off arrays a 4.3 file does not ' +
        'have. The identical pair is beside it because a row that always fires would pass the first half alone',
    );

    // ERT11 — the other direction. The two files differ ONLY in the 4.1-era
    // array; their real `constraints` are identical, so the summary must be
    // silent. This is the clause that re-planting `(d.path ?? []).length` fails.
    const decoyOnly = shapeDiff(
      shapeOf(at('decoy-a.json', skel([RIDE], { path: [{ name: 'legacy' }] }))),
      shapeOf(at('decoy-b.json', skel([RIDE], { path: [{ name: 'legacy' }, { name: 'legacy2' }] }))),
    );
    say(
      'ERT11_A_4_1_ERA_TOP_LEVEL_ARRAY_IS_NOT_WHAT_THE_SUMMARY_READS',
      decoyOnly.length === 0,
      `two stubs whose only difference is a 4.1-era top-level \`path: [...]\` give ${decoyOnly.length} row(s)` +
        `${decoyOnly.length === 0 ? '' : ` — ${JSON.stringify(decoyOnly)}`}`,
      '4.3 does not read those arrays at all — the constraint vanishes with no error, which is A01 — so a summary ' +
        'that counted them would be reporting a difference the runtime cannot see, and reporting it in the same ' +
        'column as the differences it can',
    );
  }

  {
    const path = join(root, 'own-constraint-types.json');
    writeFileSync(path, JSON.stringify({ constraints: [
      { type: 'constructor' }, { type: '__proto__' }, { type: 'constructor' }, { type: 'path' },
    ] }));
    const shape = shapeOf(path);
    const ordinary = { ...shape, constraints: { path: 1 } };
    const inherited = Object.create({ constructor: 9, path: 4 }) as Record<string, number>;
    const lost = shapeDiff(shape, ordinary);
    const added = shapeDiff({ ...shape, constraints: inherited }, shape);
    const held = Object.hasOwn(shape.constraints, '__proto__') && Object.hasOwn(shape.constraints, 'constructor') &&
      JSON.stringify(lost) === JSON.stringify(['__proto__ constraints: build 1 -> export 0', 'constructor constraints: build 2 -> export 0']) &&
      JSON.stringify(added) === JSON.stringify(['__proto__ constraints: build 0 -> export 1', 'constructor constraints: build 0 -> export 2', 'path constraints: build 0 -> export 1']);
    say(
      'ERT97_CONSTRAINT_COUNTS_AND_SHAPE_DIFF_USE_OWN_TYPES',
      held,
      `counted ${JSON.stringify(shape.constraints)}, lost ${JSON.stringify(lost)}, added ${JSON.stringify(added)}`,
      'both the counter and the exported shape comparison must distinguish declared types from inherited keys',
    );
  }

  // --- ERT12-14: the art the editor will look for — issue #562 --------------
  //
  // 🚨 The editor's JSON import finds art by `skeleton.images` plus the
  // attachment's own name and never through an atlas (#370). A `--pack` build
  // writes ONE shared page into `--out` and no loose parts — measured on
  // `round6/out/packed/build/`, which holds `skeleton.json`, `skeleton.atlas`,
  // `skeleton.png` and nothing else — so its `images` necessarily names the
  // loose parts directory it was packed FROM (`"../../../rigs/packed/parts/"`
  // on that run). Round 6 came back green on it only because those parts were
  // still there; move them and the import produces a skeleton with no pixels,
  // and steps 3-5 then gate, `diff` and `check` a candidate whose every region
  // is blank.
  //
  // 🔒 ERT14 is the load-bearing one, the `ERT05` shape one surface over: a
  // precondition that refuses everything would "pass" both cases above while
  // making the tool useless. It also holds the clause that keeps the refusal
  // honest about the format — a boundingbox attachment names no image, so
  // demanding a file for it would refuse a correct build.
  {
    const pk = join(root, 'pk');
    const parts = join(pk, 'parts');
    mkdirSync(parts, { recursive: true });
    // The bytes are never read: the refusal asks whether the editor would FIND
    // a file, which is `existsSync`, not whether rigc could decode one.
    writeFileSync(join(parts, 'wide.png'), 'not a png, and nothing here decodes it\n');
    const packSkeleton = (images: string): string =>
      `${JSON.stringify(
        {
          skeleton: { spine: '4.3.13', x: 0, y: 0, width: 100, height: 100, images },
          bones: [{ name: 'root' }],
          slots: [{ name: 'wide', bone: 'root' }, { name: 'panel', bone: 'root' }, { name: 'hit', bone: 'root' }],
          skins: [
            {
              name: 'default',
              attachments: {
                wide: { wide: { width: 120, height: 40 } },
                panel: { panel: { type: 'mesh', width: 64, height: 48 } },
                // Names no image, and must not be demanded as one.
                hit: { hit: { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] } },
              },
            },
          ],
          animations: { turn: {} },
        },
        null,
        2,
      )}\n`;
    const buildAt = (name: string, images: string): string => {
      const dir = join(pk, name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'skeleton.json'), packSkeleton(images));
      writeFileSync(join(dir, 'skeleton.atlas'), 'skeleton.png\nsize: 64, 64\n');
      return dir;
    };

    // A stub editor with a sentinel, so "refused" and "refused before the editor
    // was started" stay two different claims — the distinction ERT02/ERT03 were
    // written for, and the one that decides whether a wrong build costs minutes.
    const pkBundle = join(root, 'PkEditor', 'Spine.app');
    const pkEditor = join(pkBundle, 'Contents', 'MacOS', 'Spine');
    writeBundlePlist(pkBundle, 'Spine');

    const runWithStub = (build: string, sentinel: string): { status: number | null; stderr: string; ran: boolean } => {
      const ran = join(root, sentinel);
      writeStubEditor(pkEditor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
      const r = runRoundtrip(['--build', build, '--out', join(root, `out-${sentinel}`), '--editor', pkEditor]);
      return { status: r.status, stderr: r.stderr, ran: existsSync(ran) };
    };

    const gone = runWithStub(buildAt('gone', '../gone-parts/'), 'ert12-ran');
    say(
      'ERT12_A_BUILD_WHOSE_IMAGES_DIRECTORY_IS_NOT_THERE_IS_REFUSED_BEFORE_THE_EDITOR_STARTS',
      gone.status === 1 &&
        gone.stderr.includes('skeleton.images is "../gone-parts/"') &&
        gone.stderr.includes('there is no directory there') &&
        gone.stderr.includes('--copy-images') &&
        !gone.ran,
      `exit=${String(gone.status)}, names the declared path = ${gone.stderr.includes('skeleton.images is "../gone-parts/"')}, ` +
        `names the remedy = ${gone.stderr.includes('--copy-images')}, editor started = ${gone.ran}`,
      'a `--pack` build carries its pages and not its parts, so this is the state it reaches the moment either ' +
        'directory moves — and without the refusal the run imports a skeleton with no pixels and measures it all ' +
        'the way to a MAE, which is the one outcome worse than a red',
    );

    const short = runWithStub(buildAt('short', '../parts/'), 'ert13-ran');
    say(
      'ERT13_A_BUILD_MISSING_ONE_ATTACHMENTS_IMAGE_IS_REFUSED_BY_THAT_ATTACHMENTS_NAME',
      short.status === 1 &&
        short.stderr.includes('1 of 2 attachment image(s) are not under it') &&
        short.stderr.includes('the first is "panel"') &&
        !short.ran,
      `exit=${String(short.status)}, counts and names it = ` +
        `${short.stderr.includes('1 of 2 attachment image(s) are not under it') && short.stderr.includes('the first is "panel"')}, ` +
        `editor started = ${short.ran}`,
      'the directory being there is not the question the editor asks — it asks for one file per attachment, by ' +
        'name — so a check that stopped at the directory would pass a build the editor imports half-blank',
    );

    // ERT14 — the negative control. Every image the editor would ask for is
    // there, so this build must get PAST the images precondition; it then fails
    // for the ordinary reason, which is the assertion.
    writeFileSync(join(parts, 'panel.png'), 'not a png either\n');
    const whole = buildAt('whole', '../parts/');
    const missingEditor = join(root, 'nowhere-at-all', 'Spine');
    const past = runRoundtrip(['--build', whole, '--out', join(root, 'out-ert14'), '--editor', missingEditor]);
    say(
      'ERT14_A_BUILD_WHOSE_ART_IS_ALL_THERE_IS_NOT_REFUSED_AND_THE_BOUNDING_BOX_IS_NOT_DEMANDED',
      past.status === 1 &&
        !past.stderr.includes('skeleton.images') &&
        past.stderr.includes(`Spine editor not found at ${missingEditor}`),
      `exit=${String(past.status)}, images refusal fired = ${past.stderr.includes('skeleton.images')}, ` +
        `stopped instead at the editor = ${past.stderr.includes('Spine editor not found')} ` +
        '(no hit.png exists and the boundingbox attachment names no image)',
      'a precondition that refuses everything is indistinguishable from one that works, and this build differs ' +
        'from ERT13\'s by exactly one file — plus the clause the format decides: a boundingbox reads no texture, ' +
        'so asking for one would refuse correct data',
    );
  }
}
