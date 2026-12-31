import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  boneDistance,
  BoneDistError,
  BONE_QUANTITIES,
  BONEDIST_SPEC,
  IDENTITY_CORRESPONDENCE,
  type BoneDistReport,
  type BoneQuantity,
} from '../../src/bonedist.ts';

// ---------------------------------------------------------------------------
// `rigc bonedist` — the ladder's stage 3, and the same discipline again
// ---------------------------------------------------------------------------
//
// A per-frame pose distance is the one measure on the ladder that had never
// existed, and `docs/LADDER.md` said so in as many words: *"None of it exists.
// Do not report a per-frame figure until it does"* (issue #8). What makes a
// figure like that trustworthy is not that it is large when a rig is wrong — a
// broken measure is large too — but that it is **exactly zero** when the two
// skeletons are the same file, and that a single deliberate edit moves exactly
// the quantities that edit can reach.
//
// So the four controls below are one positive and three negatives, and every
// negative names the quantities it may move AND the ones it must leave at zero:
//
//   BD01  the same skeleton on both sides            all four exactly 0
//   BD02  one leaf bone translated in setup          position only
//   BD03  the same bone rotated in setup             rotation and linear only
//   BD04  the same bone renamed                      unmatched under `identity`,
//                                                   and back to 0 under a map
//
// ⭐ BD03 is what stops BD02 being a measure of one thing wearing four hats: a
// translation that moved the rotation figure, or a rotation that moved the
// scale figure, would mean the decomposition is not a decomposition. And BD04 is
// the control for the *input* — a correspondence that is quietly ignored would
// leave BD01–BD03 all passing, because they use the identity mapping.
//
// The fixture is `6-arcs-pro`: 14 bones, four transform constraints, one deform
// timeline. The two negatives move two DIFFERENT bones, and each choice is
// load-bearing rather than arbitrary — writing down why is most of what the
// suite teaches about the conventions.
//
// ⚠️ **BD03 needs an identity parent.** Under a parent carrying **non-uniform
// scale** a local rotation changes the child's world scale and shear as well as
// its rotation — correctly; that is what a world matrix does — so BD03 measured
// on a bone down the `tail` chain (which an animation scales) reads 30.263° and
// a scale difference of 0.023, and the control would be asserting the fixture's
// arithmetic rather than the instrument's. `platform` hangs off `root`, which
// is unrotated and unscaled, and has no children: the one place a 30° local
// turn is a 30° world turn and nothing else.
//
// ⚠️ **BD02 must not move the bone that sets the SIZE.** Positions are divided by
// each skeleton's own size (greatest root-to-bone distance in the setup pose),
// and `platform` sits at x≈1068 — it *is* 6-arcs' size. Translating it moves
// the normaliser, so every bone's normalised position shifts and the worst
// reading lands on whichever bone is farthest rather than on the one that
// moved. That is a true property of a scale measured from the rig, which is why
// the report names the bone that set it; it is not a property a control should
// be quietly exercising. `arc-tracker` is 445 units out against `platform`'s
// 1068, so translating it 50 units leaves the size alone. Rotating `platform`
// is safe for the same test because a rotation about a bone's own origin does
// not move that origin.

const BONEDIST_FIXTURE = resolve(ROOT, 'examples/6-arcs/export/6-arcs-pro.json');
const BONEDIST_ATLAS = resolve(ROOT, 'examples/6-arcs/export/6-arcs.atlas');
/** BD02's bone: a leaf off the scaled `tail` chain, and NOT the size-setter. */
const BONEDIST_MOVED = 'arc-tracker';
/** BD03's and BD04's bone: a childless leaf off the identity `root`. */
const BONEDIST_PROBE = 'platform';
/** What BD04 renames it to. */
const BONEDIST_RENAMED = 'probe-platform';
/** How far BD02 translates its bone, in the rig's own units. */
const BONEDIST_NUDGE = 50;
/** How far BD03 rotates its bone, in degrees. */
const BONEDIST_TURN = 30;
/**
 * Floating-point slack for the *"must stay at zero"* halves of the negatives.
 *
 * The positive control is asserted at **exactly** zero and does not use this:
 * the two sides are the same numbers through the same code, so anything but
 * zero there is a bug and not arithmetic. The negatives do need slack, because
 * the edited bone's world matrix is recomposed — a 30° turn leaves 1e-8 on the
 * scale magnitudes, which is `Math.sqrt` and not a scale difference.
 */
const BONEDIST_EPSILON = 1e-6;

function runBoneDistSuite(): number | null {
  if (!existsSync(BONEDIST_FIXTURE) || !existsSync(BONEDIST_ATLAS)) {
    console.log('\n── rigc bonedist ──');
    console.log('  SKIP  the stage-3 self-checks did not run: no `examples/6-arcs` on disk.');
    console.log(`          expected ${BONEDIST_FIXTURE}`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `rigc bonedist` was not exercised at all.');
    return null;
  }
  console.log('\n── rigc bonedist (fixture: 6-arcs-pro, the ladder\'s stage 3) ──');
  const exportDir = dirname(BONEDIST_FIXTURE);
  const text = readFileSync(BONEDIST_FIXTURE, 'utf8');
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-bonedist-'));
  let bad = 0;

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const variant = (name: string, mutate: (j: any) => void): string => {
    const j = JSON.parse(text);
    mutate(j);
    const path = join(dir, `${name}.json`);
    writeFileSync(path, JSON.stringify(j));
    return path;
  };
  const boneOf = (j: any, name: string): any => {
    const bone = j.bones.find((b: any) => b.name === name);
    if (!bone) throw new Error(`bonedist fixture has no bone "${name}"`);
    return bone;
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */

  const run = (candidateSkeleton: string, bones: string): BoneDistReport =>
    boneDistance({
      candidateSkeleton,
      candidateAtlas: BONEDIST_ATLAS,
      candidateAtlasDir: exportDir,
      referenceSkeleton: BONEDIST_FIXTURE,
      referenceAtlas: BONEDIST_ATLAS,
      referenceAtlasDir: exportDir,
      bones,
    });

  /** `position=0.000000 rotation=0.0000 …`, for a control's own detail line. */
  const worstLine = (report: BoneDistReport): string =>
    BONE_QUANTITIES.map((q) => `${q}=${report.worst[q].value.toExponential(3)}`).join(' ');
  const zeroExcept = (report: BoneDistReport, moved: BoneQuantity[]): boolean =>
    BONE_QUANTITIES.every((q) =>
      moved.includes(q) ? report.worst[q].value > BONEDIST_EPSILON : report.worst[q].value <= BONEDIST_EPSILON,
    );

  // --- BD01, the positive control -------------------------------------------
  const identity = run(BONEDIST_FIXTURE, IDENTITY_CORRESPONDENCE);
  const frames = identity.animations.reduce((n, a) => n + a.compared, 0);
  bad += reportCase(
    'BD01_CONTROL_THE_SAME_SKELETON_IS_EXACTLY_ZERO',
    BONE_QUANTITIES.every((q) => identity.worst[q].value === 0) && frames > 0 && identity.correspondence.pairs === 14,
    `${frames} frame(s) × ${identity.correspondence.pairs} bone pair(s): ${worstLine(identity)}`,
    'a pose distance that is not exactly zero on one file against itself is measuring its own arithmetic, and that ' +
      'noise looks exactly like a small honest gap',
  );

  // --- BD02, translation ----------------------------------------------------
  const nudged = run(
    variant('nudged', (j) => {
      const bone = boneOf(j, BONEDIST_MOVED);
      bone.x = (bone.x ?? 0) + BONEDIST_NUDGE;
    }),
    IDENTITY_CORRESPONDENCE,
  );
  bad += reportCase(
    'BD02_A_TRANSLATED_BONE_MOVES_POSITION_AND_NOTHING_ELSE',
    zeroExcept(nudged, ['position']) && nudged.worst.position.bone === BONEDIST_MOVED,
    `\`${BONEDIST_MOVED}\` moved ${BONEDIST_NUDGE} units in setup: ${worstLine(nudged)}; worst position is bone ` +
      `\`${nudged.worst.position.bone}\``,
    'a translation cannot rotate, scale or shear anything, so a rotation or scale figure that noticed it would ' +
      'mean the four quantities are one quantity in four costumes. It also has to land on the bone that MOVED, ' +
      'which is what makes the per-bone table a diagnosis rather than an alarm',
  );

  // --- BD03, rotation -------------------------------------------------------
  const turned = run(
    variant('turned', (j) => {
      const bone = boneOf(j, BONEDIST_PROBE);
      bone.rotation = (bone.rotation ?? 0) + BONEDIST_TURN;
    }),
    IDENTITY_CORRESPONDENCE,
  );
  bad += reportCase(
    'BD03_A_ROTATED_BONE_MOVES_ROTATION_AND_THE_MATRIX',
    zeroExcept(turned, ['rotation', 'linear']) &&
      turned.worst.rotation.bone === BONEDIST_PROBE &&
      Math.abs(turned.worst.rotation.value - BONEDIST_TURN) < BONEDIST_EPSILON,
    `\`${BONEDIST_PROBE}\` turned ${BONEDIST_TURN}° in setup: ${worstLine(turned)}; the rotation figure reads ` +
      `${turned.worst.rotation.value.toFixed(6)}° on bone \`${turned.worst.rotation.bone}\``,
    'the negative control for BD02, and the one that pins the UNIT: a leaf bone off an identity root turned 30° must ' +
      'read 30°, or the figure is an angle in some scale nobody stated. Its world position is unchanged because a ' +
      'rotation about its own origin moves no origin and it has no children, and its scale is unchanged because a ' +
      'rotation is not a scale — but `linear` MUST move, since rotation lives in the matrix it reports, and it ' +
      'reads 0.5 because that is sin(30°)',
  );

  // --- BD04, the correspondence is an input, and it is honoured -------------
  // A real candidate renaming a bone renames every reference to it too, so the
  // mutant does the same — otherwise the skeleton does not parse and the case
  // would be testing the parser.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const renamedPath = variant('renamed', (j: any) => {
    boneOf(j, BONEDIST_PROBE).name = BONEDIST_RENAMED;
    for (const bone of j.bones) if (bone.parent === BONEDIST_PROBE) bone.parent = BONEDIST_RENAMED;
    for (const slot of j.slots) if (slot.bone === BONEDIST_PROBE) slot.bone = BONEDIST_RENAMED;
    for (const anim of Object.values(j.animations) as any[]) {
      if (!anim.bones?.[BONEDIST_PROBE]) continue;
      anim.bones[BONEDIST_RENAMED] = anim.bones[BONEDIST_PROBE];
      delete anim.bones[BONEDIST_PROBE];
    }
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const unmapped = run(renamedPath, IDENTITY_CORRESPONDENCE);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const names: string[] = (JSON.parse(text).bones as any[]).map((b: any) => b.name);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const mapPath = join(dir, 'correspondence.json');
  writeFileSync(
    mapPath,
    JSON.stringify({
      spec: BONEDIST_SPEC,
      bones: Object.fromEntries(names.map((n) => [n === BONEDIST_PROBE ? BONEDIST_RENAMED : n, n])),
    }),
  );
  const mapped = run(renamedPath, mapPath);
  bad += reportCase(
    'BD04_A_SUPPLIED_CORRESPONDENCE_IS_USED_AND_A_MISSING_ONE_IS_NAMED',
    unmapped.correspondence.pairs === 13 &&
      unmapped.correspondence.candidateUnmatched.length === 1 &&
      unmapped.correspondence.candidateUnmatched[0].startsWith(BONEDIST_RENAMED) &&
      unmapped.correspondence.referenceUnpaired.includes(BONEDIST_PROBE) &&
      mapped.correspondence.pairs === 14 &&
      mapped.correspondence.candidateUnmatched.length === 0 &&
      BONE_QUANTITIES.every((q) => mapped.worst[q].value === 0),
    `renamed to \`${BONEDIST_RENAMED}\`: under \`${IDENTITY_CORRESPONDENCE}\` ${unmapped.correspondence.pairs} pair(s) ` +
      `with [${unmapped.correspondence.candidateUnmatched.join(', ')}] unmatched and ` +
      `[${unmapped.correspondence.referenceUnpaired.join(', ')}] unpaired; under the supplied map ` +
      `${mapped.correspondence.pairs} pair(s) and ${worstLine(mapped)}`,
    'the mapping is an INPUT (a candidate is entitled to its own vocabulary), so a correspondence that were quietly ' +
      'ignored would leave BD01–BD03 all green — they use the identity mapping — while every real run read a renamed ' +
      'rig as a rig that poses wrongly',
  );

  // Small slot-free rigs isolate the arithmetic from the example's constraints.
  const fixture = (name: string, bones: object[], idle: object = {}): string => {
    const path = join(dir, `${name}.json`);
    writeFileSync(path, JSON.stringify({ skeleton: { spine: '4.3.0' }, bones, animations: { idle } }));
    return path;
  };
  const root = { name: 'root' };
  const tip = { name: 'tip', parent: 'root', x: 2 };
  const plain = fixture('plain', [root, tip]);
  const compare = (candidateSkeleton: string, referenceSkeleton = plain, fps = 2): BoneDistReport =>
    boneDistance({
      candidateSkeleton, referenceSkeleton, candidateAtlas: BONEDIST_ATLAS, referenceAtlas: BONEDIST_ATLAS,
      bones: IDENTITY_CORRESPONDENCE, fps,
    });
  const refusal = (measure: () => BoneDistReport): string => {
    try {
      measure();
      return 'returned a report';
    } catch (error) {
      if (!(error instanceof BoneDistError)) throw error;
      return error.message;
    }
  };

  const duplicate = fixture('duplicate', [root, tip, { ...tip, x: 1 }]);
  const left = refusal(() => compare(duplicate));
  const right = refusal(() => compare(plain, duplicate));
  bad += reportCase(
    'BD05_DUPLICATE_BONE_NAMES_ARE_AMBIGUOUS_ON_EITHER_SIDE',
    left.includes('candidate: duplicate bone "tip"') && right.includes('reference: duplicate bone "tip"'),
    `${left} / ${right}`,
    'an identity map would collapse the two tips and each frame would read only the first one',
  );

  const angled = fixture('angle', [root, { ...tip, rotation: 1e308, shearX: 1e308 }]);
  const angle = refusal(() => compare(plain, angled));
  bad += reportCase(
    'BD06_NONFINITE_SETUP_MATRIX_NAMES_SIDE_BONE_AND_FIELD',
    angle.includes('reference setup: bone "tip" a is NaN'),
    angle,
    'two finite angles can overflow before taking the cosine, leaving a NaN that never wins a worst comparison',
  );

  const distant = fixture('distant', [root, { ...tip, x: 1e200 }]);
  const size = refusal(() => compare(distant));
  bad += reportCase(
    'BD07_SETUP_SIZE_OVERFLOW_IS_NOT_A_NORMALISER',
    size.includes('candidate setup: distance from root "root" to bone "tip" is Infinity'),
    size,
    'a finite offset can overflow when squared, so every finite position divided by that size would read zero',
  );

  const scaled = fixture('scale', [root, { ...tip, scaleX: 1e150 }], {
    bones: { tip: { scale: [{ x: 1e10, y: 1 }] } },
  });
  const frame = refusal(() => compare(scaled));
  bad += reportCase(
    'BD08_NONFINITE_ANIMATED_SCALE_NAMES_THE_FRAME',
    frame.includes('candidate "idle" frame 0: bone "tip" scaleX is Infinity'),
    frame,
    'the setup scale has a finite square but the keyed scale overflows the world magnitude',
  );

  const tiny = fixture('tiny', [root, { ...tip, x: 1e-150 }], {
    bones: { tip: { translate: [{ x: 1e10 }] } },
  });
  const position = refusal(() => compare(tiny));
  bad += reportCase(
    'BD09_NORMALISED_POSITION_OVERFLOW_NAMES_PAIR_AND_FRAME',
    position.includes('"idle" frame 0, bone "tip" vs "tip": position distance is Infinity'),
    position,
    'both world positions and both sizes can be finite while the squared normalised offset overflows',
  );

  const interval = refusal(() => compare(plain, plain, Number.MIN_VALUE));
  bad += reportCase(
    'BD10_FRAME_INTERVAL_MUST_BE_FINITE',
    interval.includes(`fps ${Number.MIN_VALUE} gives an infinite frame interval`),
    interval,
    'the sampler records frame zero at zero times the interval, which gives NaN for an infinite interval',
  );

  const singular = fixture('singular', [
    { name: 'constructor' }, { name: '__proto__', parent: 'constructor', scaleX: 0, scaleY: 0 },
  ]);
  const finite = compare(singular, singular);
  bad += reportCase(
    'BD11_SINGULAR_TRANSFORMS_AND_PROTOTYPE_NAMES_ARE_MEASURABLE',
    finite.candidate.size.degenerate && finite.correspondence.pairs === 2 &&
      finite.animations[0]?.bones.map((b) => b.candidate).join(',') === 'constructor,__proto__' &&
      finite.animations[0].bones.every((b) => b.frames === 1 && BONE_QUANTITIES.every((q) => b[q].mean === 0)),
    `${finite.correspondence.pairs} pairs at size ${finite.candidate.size.size}: ${worstLine(finite)}`,
    'the raw-unit fallback needs no matrix inverse and both names are ordinary keys in the correspondence',
  );

  return bad;
}

export { runBoneDistSuite };
