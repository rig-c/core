import { refusalOf } from '../../support/build-probes.ts';
import { refusal } from '../../support/probe-refusal.ts';
import { evaluateDeformTransform } from '../../../src/deformgen.ts';
import { CompileError } from '../../../src/errors.ts';
import { parseMotionSpec } from '../../../src/motion.ts';
import { join } from 'node:path';
import { type MotionProbes } from './probes.ts';

export function checkTimelineValues({ dirs, base, withField, named, say, rotate, beside }: MotionProbes): void {
  // --- what this parse does NOT decide about a physics number (issue #727) ---
  //
  // `strength` used to be refused at 0 on a KEY as well as at rest, and the
  // widening of the keyed bound is the kind of change that gets made in two
  // places by accident: the parse reads every physics number too. It states
  // exactly one thing about them — `optFinite`, because a non-number becomes
  // `r6`'s NaN and ships as `null`, which the runtime reads as zero — and the
  // two cases below are that boundary from both sides, so a later bound written
  // into this file has somewhere to go red.
  const tuning = (value: unknown): Record<string, unknown> => withField('physics', { settle: { bone: 'block', x: 1, strength: value } });
  const tuningString = refusal(dirs, tuning('0'));
  const tuningZero = refusal(dirs, tuning(0));
  say(
    'MP38_A_PHYSICS_TUNING_NUMBER_IS_PARSED_FOR_FINITENESS_AND_NOT_FOR_ITS_BOUND',
    tuningString !== null &&
      tuningString.includes(join(dirs.dir, 'probe.motion.json')) &&
      tuningString.includes('`physics."settle".strength` is the string "0"') &&
      tuningZero === null,
    `a tuning strength of the string "0" ${tuningString === null ? 'COMPILED' : `is refused with: ${tuningString}`}; the number 0 ` +
      `${tuningZero === null ? 'passes the parse and the compiler, and is left to A23' : `is refused at compile: ${tuningZero}`}`,
    'the bound and the type are different questions with different owners, and a setup `strength` of 0 is the value ' +
      'that makes the difference visible: it is a real refusal — `A23` names it on the emitted skeleton — and it is ' +
      'not this file\'s. A parse that grew its own copy of the bound would be the second reading of one rule that ' +
      '`PHYSICS_POSE_RULES` exists to prevent',
  );

  const strengthKeyed = (value: unknown): Record<string, unknown> => ({
    ...base,
    physics: { settle: { bone: 'block', x: 1 } },
    animations: {
      move: {
        duration: 1,
        loop: false,
        tracks: [{ physics: 'settle', property: 'strength', keys: [{ t: 0, v: [value] }, { t: 1, v: [100] }] }],
      },
    },
  });
  const parsedAnyway = ([0, -100, '0'] as unknown[]).map((value) => [value, refusalOf(() => parseMotionSpec(strengthKeyed(value), 'probe.motion.json'))] as const);
  const parseRefused = parsedAnyway.filter(([, message]) => message !== null);
  const keyedZero = refusal(dirs, strengthKeyed(0));
  const keyedNegative = refusal(dirs, strengthKeyed(-100));
  const keyedString = refusal(dirs, strengthKeyed('0'));
  say(
    'MP39_A_PHYSICS_KEYS_VALUE_REACHES_THE_COMPILER_WHATEVER_IT_IS_AND_THE_RUNTIMES_TABLE_IS_WHAT_JUDGES_IT',
    parseRefused.length === 0 &&
      keyedZero === null &&
      keyedNegative !== null &&
      keyedNegative.includes('must be >= 0') &&
      keyedString !== null &&
      keyedString.includes('non-finite value'),
    `${parsedAnyway.length} spec(s) keying strength 0, -100 and "0" ` +
      `${parseRefused.length === 0 ? 'all parse clean — `MotionKey.v` is deliberately not a shape here' : `NOT all parsed: ${parseRefused.map(([value, message]) => `${JSON.stringify(value)}: ${message}`).join('; ')}`}` +
      `; the compiler then takes 0 (${keyedZero === null ? 'compiled' : keyedZero}), refuses -100 (${keyedNegative ?? 'COMPILED'}) and ` +
      `refuses "0" (${keyedString ?? 'COMPILED'})`,
    'the three values are one shape to this file and three different answers one layer down, which is what "the ' +
      'parse proves the shape and `compileValueTrack` proves the number" means when it is measured rather than ' +
      'stated. ⚠️ The string is the half that keeps the other two honest: `v` carries no type check here either, so ' +
      'a parse that had quietly started judging values would show up as the wrong one of these three going red',
  );

  // --- the separable colour keys: what a `v` spells (issue #730) -------------
  //
  // The three shapes the slot table gained, refused where their key is spelt
  // wrong. None of it is this parse's — `MotionKey.v` is deliberately not a
  // shape here, as MP39 measures — so these are the compiler's sentences, held
  // to naming this file, because a `v` in the wrong shape is the likeliest way
  // to write each of them: the sibling timeline's spelling on the wrong track.
  // The duration is the last key's, because a declared duration its keys do not
  // reach is its own refusal and would answer before the key is read.
  const colourKeyed = (property: string, keys: Array<{ t: number; v: unknown }>): Record<string, unknown> => ({
    ...base,
    animations: {
      move: { duration: Math.max(...keys.map((k) => k.t)), loop: false, tracks: [{ slot: 'block', property, keys }] },
    },
  });
  named(
    'MP40_AN_ALPHA_KEY_WRITTEN_AS_A_BARE_NUMBER_IS_REFUSED_WITH_ITS_SPELLING',
    dirs,
    colourKeyed('alpha', [{ t: 0, v: 0.5 }]),
    'slot "block" alpha: alpha key value must be [a]',
    'every other one-channel track is `[value]`, and an alpha is the one a writer is likeliest to leave bare, because ' +
      'the FILE stores it bare (`{ time, value }`). The spelling in the message is the value required, and it is the ' +
      'one the `SLOT_TRACKS` row reads out of `COLOUR_KEYS`, so the two cannot disagree',
  );
  named(
    'MP41_AN_RGB_KEY_CARRYING_AN_ALPHA_IS_REFUSED_BY_ITS_CHANNEL_COUNT',
    dirs,
    colourKeyed('rgb', [{ t: 0, v: [1, 1, 1, 1] }]),
    'rgb value needs 3 channels, got 4',
    'the `rgba` spelling on an `rgb` track — the mistake the separable shape invites, and the one that would matter: ' +
      'an emitter that took the fourth channel would be writing an alpha the timeline never poses. It is the sentence ' +
      '`rgba` and `rgba2` already refused their own counts with, so the family refuses in one set of words',
  );
  const alphaAt = (value: number): string | null => refusal(dirs, colourKeyed('alpha', [{ t: 0, v: [value] }]));
  const alphaOver = alphaAt(1.5);
  const alphaUnder = alphaAt(-0.25);
  const alphaEnds = [alphaAt(0), alphaAt(1)];
  say(
    'MP42_AN_ALPHA_OUTSIDE_ZERO_TO_ONE_IS_REFUSED_AND_BOTH_ENDS_ARE_TAKEN',
    alphaOver !== null &&
      alphaOver.includes(join(dirs.dir, 'probe.motion.json')) &&
      alphaOver.includes('key at t=0 is 1.5; an alpha is a number from 0 to 1') &&
      alphaUnder !== null &&
      alphaUnder.includes('is -0.25;') &&
      alphaEnds.every((message) => message === null),
    `1.5: ${alphaOver ?? 'COMPILED'}; -0.25: ${alphaUnder ?? 'COMPILED'}; 0 and 1: ` +
      `${alphaEnds.map((message) => message ?? 'compiled').join(', ')}`,
    'the one colour shape written as a number rather than a byte, so the one `channelHex` does not clamp on the way ' +
      'out — and clamping it here would be the compiler choosing the value. The runtime clamps the POSED alpha after ' +
      'interpolating the stored one, so a key of 1.5 reaches full opacity at a different time from a key of 1: a ' +
      'curve nobody keyed. Both ends are taken because the bound is closed, and a refusal that fired on 1 would ' +
      'refuse the setup alpha itself',
  );

  // --- the timeline that names no constraint has one spelling (issue #726) ---
  //
  // The skeleton file spells it with the empty name and the motion spec with
  // `"*"`, and each has to be unavailable for the other job: `""` because it is
  // the shape of a target somebody forgot to fill in, `"*"` because a
  // constraint called that could not be keyed by name.
  named(
    'MP43_A_TRACK_WHOSE_PHYSICS_TARGET_IS_THE_EMPTY_NAME_IS_REFUSED_AND_POINTED_AT_THE_STAR',
    dirs,
    { ...base, animations: { move: { duration: 1, loop: false, tracks: [{ physics: '', property: 'strength', keys: [{ t: 0, v: [1] }] }] } } },
    '`animations."move".tracks[0].physics` is the string ""; the empty name is how a skeleton file spells a physics ' +
      'timeline that names no constraint, and a motion spec spells that "*"',
    'on the branch point this reached the compiler and was refused as "keys unknown physics constraint """, which ' +
      'is true of the rig and says nothing about the format: the empty name is a real target in a skeleton file ' +
      '(`SkeletonJson.js:1048-1054`), and the author needs to be told its spelling here rather than that a ' +
      'constraint is missing',
  );
  named(
    'MP44_A_PHYSICS_TUNING_ENTRY_CALLED_STAR_IS_REFUSED_AS_RESERVED',
    dirs,
    withField('physics', { '*': { bone: 'block', x: 1 } }),
    '`physics."*"` names a physics constraint "*", and that name is reserved',
    'the table\'s keys are constraint names, and this is the one name a track could not reach: `"physics": "*"` ' +
      'means every constraint declaring the keyed property global. On the branch point it built green',
  );

  // Exercise the public reader directly. A JSON round trip would replace a
  // hole with null, erase prototypes and run the getter before the outer parse.
  const read = (input: unknown): string => {
    try {
      parseMotionSpec(input, 'probe.motion.json');
      return 'parsed';
    } catch (error) {
      return error instanceof CompileError ? error.message : String(error);
    }
  };
  const curve = [0.25, 0, 0.75, 1];
  const sparse = curve.slice();
  delete sparse[1];
  const curveRead = (value: unknown) => read(rotate([{ t: 0, v: [0], curve: value }, { t: 1, v: [1] }]));
  const hole = curveRead(sparse);
  const text = curveRead([0.25, '0', 0.75, 1]);
  const dense = curveRead(curve);
  say(
    'MP54_RAW_CURVE_ARRAYS_REQUIRE_A_NUMBER_AT_EACH_INDEX',
    [hole, text].every((message) => message.includes('tracks[0].keys[0].curve[1]` is ') && message.includes('a number is required')) &&
      dense === 'parsed',
    `sparse ${hole}, string ${text}, dense ${dense}`,
    'The finite-number walk skips array holes. A dense curve and its copy with one missing element have the same length.',
  );

  const inherited = read(withField('animations', { move: Object.assign(Object.create({ duration: 0 }), { tracks: [] }) }));
  const version = read(Object.create(base));
  const mix = read(Object.assign(Object.create({ mix: { default: Infinity } }), base));
  say(
    'MP55_INHERITED_FIELDS_CANNOT_SUPPLY_MOTION_DATA',
    inherited.includes('animations."move".duration (inherited)') && version.includes('unknown motion spec version: undefined') &&
      mix.includes('mix (inherited)'),
    `${inherited} / ${version} / ${mix}`,
    'An inherited field disappears from the serialized input and from the own-key validation walks.',
  );

  const faults: string[] = [];
  for (const name of ['constructor', '__proto__']) {
    const motion = rotate([{ t: 0, v: [0], ease: name }, { t: 1, v: [1] }]);
    const ease = read(motion);
    const group = read({ ...beside({ tracks: [{ group: name, property: 'rotate', keys: [] }] }), groups: {} });
    const stated = read({ ...motion, easings: { [name]: curve } });
    if (!ease.includes(`keys[0].ease\` is the string "${name}"`) || !group.includes(`tracks[0].group\` is the string "${name}"`) ||
        stated !== 'parsed') faults.push(`${name} easing ${ease}, group ${group}, declared ${stated}`);
    const transform = refusalOf(() => {
      const raw = beside({ deform: [{ slot: 'block', attachment: 'block', keys: [{ t: 0, transform: { kind: name } }] }] });
      const parsed = parseMotionSpec(raw, 'probe.motion.json');
      evaluateDeformTransform(parsed.animations.move.deform![0].keys[0].transform!, [0, 0], Math.fround, 'block');
    });
    if (!transform?.includes(`"transform" has kind "${name}"`)) faults.push(`${name} transform ${transform}`);
  }
  say(
    'MP56_PROTOTYPE_NAMES_ARE_NEITHER_TABLE_ENTRIES_NOR_DEFORM_KINDS',
    faults.length === 0,
    faults.join(', ') || 'constructor and __proto__ refused as inherited references, accepted as own easings, diagnosed by the transform evaluator',
    'The transform evaluator owns an unknown kind. A prototype lookup used to crash in the key scan before reaching it.',
  );

  const nested = read({
    ...base,
    get animations() {
      parseMotionSpec(base, 'inner.motion.json');
      return { move: { duration: 0, tracks: [], events: [{ t: 0, name: 'cue', float: '5' }] } };
    },
  });
  say(
    'MP57_NESTED_PARSE_PRESERVES_THE_OUTER_TYPE_WALK',
    nested.includes('probe.motion.json: `animations."move".events[0].float` is a string "5"'),
    nested,
    'An inner parse must not clear the outer reader’s visit list before it registers the event key.',
  );
}
