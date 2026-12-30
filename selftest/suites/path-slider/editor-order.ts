import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { CompileError, editorNamesInOrder } from '../../../src/compile.ts';
import { ROOT } from '../../support/root.ts';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import type { createContext } from './context.ts';
import type { runAnimationOrder } from './animation-order.ts';
import type { runSkins } from './skins.ts';

export function runEditorOrder(
  { say }: ReturnType<typeof createContext>,
  { emittedOrderOf }: ReturnType<typeof runAnimationOrder>,
  { skinEmit, markerSkin, skinOrderOf }: ReturnType<typeof runSkins>,
): void {
  // --- the editor's own name order, off five stored round trips (issue #728) --
  //
  // 🔒 The oracle is `fixtures/editor-order/probe{1..5}.{in,out}.json`: five name
  // lists handed to a licensed 4.3.26 editor as JSON and read back as JSON, each
  // carried as `skins` AND as `animations`. **No order below is typed.** Every
  // expectation is a position in the editor's own output, and a probe whose files
  // cannot be read is a fault rather than a case that quietly measures nothing.
  //
  // ⚠️ `Object.keys` hoists an integer-like key and probe 5 declares one (`1`),
  // so the animation lists are read off the FILE's key order rather than off the
  // parsed object. File order is the whole of what a tie resolves to, so reading
  // it through a JavaScript object would be reading the wrong thing.
  interface ProbeList {
    which: 'skins' | 'animations';
    given: string[];
    editor: string[];
  }
  interface OrderProbe {
    at: string;
    spine: string;
    lists: ProbeList[];
  }
  const fileKeyOrder = (text: string, block: string): string[] => {
    const at = text.indexOf(`"${block}"`);
    if (at < 0) return [];
    const body = text.slice(text.indexOf('{', at) + 1);
    return [...body.matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*\{\s*\}/g)].map((hit) => JSON.parse(`"${hit[1]}"`) as string);
  };
  const roundTrips: OrderProbe[] = [];
  const probeFileFaults: string[] = [];
  for (const which of [1, 2, 3, 4, 5]) {
    const at = `fixtures/editor-order/probe${which}`;
    try {
      const halves = (['in', 'out'] as const).map((half) => {
        const text = readFileSync(join(ROOT, `${at}.${half}.json`), 'utf8');
        const parsed = JSON.parse(text) as {
          skeleton: { spine: string };
          skins: Array<{ name: string }>;
          animations: Record<string, unknown>;
        };
        const animations = fileKeyOrder(text, 'animations');
        if (animations.length !== Object.keys(parsed.animations).length) {
          probeFileFaults.push(
            `${at}.${half}.json: the file's key order gave ${animations.length} animation name(s) and the parsed ` +
              `object has ${Object.keys(parsed.animations).length} — the reader missed some`,
          );
        }
        return { spine: parsed.skeleton.spine, skins: parsed.skins.map((skin) => skin.name), animations };
      });
      roundTrips.push({
        at,
        spine: halves[1].spine,
        lists: [
          { which: 'skins', given: halves[0].skins, editor: halves[1].skins },
          { which: 'animations', given: halves[0].animations, editor: halves[1].animations },
        ],
      });
    } catch (err) {
      probeFileFaults.push(`${at}: ${(err as Error).message}`);
    }
  }
  /** rigc's own emit for a list of names — `default` pinned the way the emitter pins it. */
  const emittedNameOrder = (names: string[], which: 'skins' | 'animations'): string[] =>
    which === 'skins'
      ? ['default', ...editorNamesInOrder(names.filter((name) => name !== 'default'), which)]
      : editorNamesInOrder(names, which);
  const listsOf = (probe: OrderProbe): ProbeList[] => probe.lists;

  const reproduction = roundTrips.flatMap((probe) =>
    listsOf(probe).map((list) => {
      try {
        const sorted = emittedNameOrder(list.given, list.which);
        const again = emittedNameOrder(list.editor, list.which);
        return {
          at: `${probe.at} ${list.which}`,
          moved: JSON.stringify(list.given) !== JSON.stringify(list.editor),
          faults: [
            JSON.stringify(sorted) === JSON.stringify(list.editor)
              ? null
              : `is emitted [${sorted.join(', ')}] and the editor returned [${list.editor.join(', ')}]`,
            JSON.stringify(again) === JSON.stringify(list.editor)
              ? null
              : `is not a fixed point — re-sorting the editor's own output gives [${again.join(', ')}]`,
          ].filter((one): one is string => one !== null),
        };
      } catch (err) {
        return {
          at: `${probe.at} ${list.which}`,
          moved: false,
          faults: [`was REFUSED: ${err instanceof CompileError ? err.message.slice(0, 200) : String(err)}`],
        };
      }
    }),
  );
  /** The probes that carried ONE name list as both collections — the one-comparator evidence. */
  const bothCollections = roundTrips.filter(
    (probe) =>
      JSON.stringify(listsOf(probe)[0].given.filter((name) => name !== 'default')) ===
      JSON.stringify(listsOf(probe)[1].given),
  );
  const sameBothWays = bothCollections.filter(
    (probe) =>
      JSON.stringify(listsOf(probe)[0].editor.filter((name) => name !== 'default')) ===
      JSON.stringify(listsOf(probe)[1].editor),
  );
  const reproductionProbes = [
    ...probeFileFaults,
    ...reproduction.filter((one) => one.faults.length > 0).map((one) => `${one.at} ${one.faults.join('; ')}`),
    ...(roundTrips.length > 0 ? [] : ['no probe file was read at all, so nothing below measures anything']),
    ...(reproduction.some((one) => one.moved)
      ? []
      : ['every probe was already given in the order the editor returned, so the sort is doing nothing']),
    ...(bothCollections.length === sameBothWays.length && bothCollections.length > 0
      ? []
      : [
          `${bothCollections.length} probe(s) carried one name list as both collections and ${sameBothWays.length} ` +
            'of them came back in one order, so "one comparator" is not what these files say',
        ]),
  ];
  const reproductionHeld = reproductionProbes.length === 0;
  say(
    'PS165_EVERY_STORED_ROUND_TRIP_IS_REPRODUCED_NAME_FOR_NAME_AND_IS_A_FIXED_POINT_OF_THE_EDITORS_SORT',
    reproductionHeld,
    probeDetail(
      reproductionHeld,
      reproductionProbes,
      `${reproduction.length} list(s) over ${roundTrips.length} round trip(s) at data version ` +
        `${[...new Set(roundTrips.map((probe) => probe.spine))].join(', ')}: each is emitted exactly as the ` +
        `editor returned it, each survives a second sort unchanged, ${
          reproduction.filter((one) => one.moved).length
        } of them were given in another order, and ${sameBothWays.length} probe(s) carried one name list as both ` +
        'collections and got one order back',
      (count) => `${count} stored list(s) the emitted order does not reproduce:`,
    ),
    'this is the positive control the other seven clauses are cut out of, and the fixed-point half is why it is ' +
      "stated twice: a slider's animation and a linked mesh's skin are ORDINALS (#535, #541), so what has to hold " +
      'is not that the emit is sorted but that the editor re-sorting it moves nothing. ⚠️ The third probe clause ' +
      'is the anti-vacuity floor — a probe already given in the returned order would pass with the emitter ' +
      'doing nothing at all',
  );

  // 🌱 The plants. Each is the measured rule with ONE clause swapped, and the
  // fault it raises is the EDITOR'S OWN OUTPUT contradicting it — so a clause
  // nothing in the files discriminates cannot be stated here at all. None of
  // these is rigc's comparator and none is ever used as an expectation: the
  // expectation is always a position in a stored `.out.json`.
  const foldedUp = (name: string): string =>
    [...name].map((char) => ([...char.toUpperCase()].length === 1 ? char.toUpperCase() : char)).join('');
  const byCodePoint = (a: string, b: string): number => {
    const x = [...a];
    const y = [...b];
    for (let at = 0; at < Math.min(x.length, y.length); at++) {
      if (x[at] !== y[at]) return (x[at].codePointAt(0) ?? 0) < (y[at].codePointAt(0) ?? 0) ? -1 : 1;
    }
    return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
  };
  interface RivalClauses {
    numbers: boolean;
    skipSpaces: boolean;
    zerosFirst: boolean;
    /** Settle two runs that are one number at the run, rather than at the end. */
    decideAtRun?: boolean;
  }
  const rivalLeaf =
    (clauses: RivalClauses) =>
    (a: string, b: string): number => {
      const read = (name: string): string[] =>
        [...foldedUp(name)].filter((char) => !(clauses.skipSpaces && char === ' '));
      const x = read(a);
      const y = read(b);
      const deferred: number[] = [];
      let i = 0;
      let j = 0;
      while (i < x.length && j < y.length) {
        if (clauses.numbers && /[0-9]/.test(x[i]) && /[0-9]/.test(y[j])) {
          let ei = i;
          while (ei < x.length && /[0-9]/.test(x[ei])) ei++;
          let ej = j;
          while (ej < y.length && /[0-9]/.test(y[ej])) ej++;
          const rx = x.slice(i, ei).join('');
          const ry = y.slice(j, ej).join('');
          if (BigInt(rx) !== BigInt(ry)) return BigInt(rx) < BigInt(ry) ? -1 : 1;
          if (rx.length !== ry.length) {
            if (clauses.decideAtRun === true) return rx.length < ry.length ? -1 : 1;
            deferred.push(rx.length < ry.length ? -1 : 1);
          }
          i = ei;
          j = ej;
          continue;
        }
        if (x[i] !== y[j]) return (x[i].codePointAt(0) ?? 0) < (y[j].codePointAt(0) ?? 0) ? -1 : 1;
        i++;
        j++;
      }
      if (i < x.length) return 1;
      if (j < y.length) return -1;
      const spaces = [...a].filter((char) => char === ' ').length - [...b].filter((char) => char === ' ').length;
      const zeros = deferred.length > 0 ? deferred[0] : 0;
      const bySpaces = spaces === 0 ? 0 : spaces < 0 ? -1 : 1;
      return clauses.zerosFirst ? zeros || bySpaces : bySpaces || zeros;
    };
  const rivalPath =
    (leavesLeadAtRoot: boolean, foldersLeadInside: boolean) =>
    (a: string, b: string): number => {
      const pa = a.split('/');
      const pb = b.split('/');
      const depth = Math.min(pa.length, pb.length);
      let at = 0;
      while (at < depth && pa[at] === pb[at]) at++;
      const leavesLead = at === 0 ? leavesLeadAtRoot : !foldersLeadInside;
      if (at === depth) {
        if (pa.length === pb.length) return 0;
        return (pa.length < pb.length) === leavesLead ? -1 : 1;
      }
      const aLeaf = at === pa.length - 1;
      const bLeaf = at === pb.length - 1;
      if (aLeaf !== bLeaf) return aLeaf === leavesLead ? -1 : 1;
      return rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: true })(pa[at], pb[at]);
    };

  /** One pair a clause rests on, and the rule that gets that pair wrong. */
  interface ClausePair {
    probe: number;
    which: 'skins' | 'animations';
    a: string;
    b: string;
    rival: (a: string, b: string) => number;
  }
  const clause = (name: string, pairs: ClausePair[], why: string): void => {
    const probes: string[] = [...probeFileFaults];
    const notes: string[] = [];
    for (const pair of pairs) {
      const probe = roundTrips.find((one) => one.at.endsWith(`probe${pair.probe}`));
      const list = probe === undefined ? undefined : listsOf(probe).find((one) => one.which === pair.which);
      if (list === undefined || !list.editor.includes(pair.a) || !list.editor.includes(pair.b)) {
        probes.push(`probe${pair.probe} ${pair.which} does not carry both "${pair.a}" and "${pair.b}"`);
        continue;
      }
      const editorSays = Math.sign(list.editor.indexOf(pair.a) - list.editor.indexOf(pair.b));
      const emitted = emittedNameOrder(list.given, pair.which);
      const rigcSays = Math.sign(emitted.indexOf(pair.a) - emitted.indexOf(pair.b));
      const rivalSays = Math.sign(pair.rival(pair.a, pair.b));
      const lead = editorSays < 0 ? pair.a : pair.b;
      const after = editorSays < 0 ? pair.b : pair.a;
      if (editorSays === 0) probes.push(`probe${pair.probe} puts "${pair.a}" and "${pair.b}" at one index`);
      else if (rigcSays !== editorSays) {
        probes.push(`the emit puts "${after}" before "${lead}", where probe${pair.probe} returned "${lead}" first`);
      } else if (rivalSays === editorSays) {
        probes.push(`the planted rule orders "${pair.a}" / "${pair.b}" exactly as the editor did, so it plants nothing`);
      } else notes.push(`probe${pair.probe} returned "${lead}" before "${after}" and its plant reverses them`);
    }
    const held = probes.length === 0;
    say(
      name,
      held,
      probeDetail(held, probes, `${pairs.length} pair(s) read off the stored round trips — ${notes.join(' · ')}`),
      why,
    );
  };

  const foldDownward = (a: string, b: string): number => byCodePoint(a.toLowerCase(), b.toLowerCase());
  const wholeStringUpper = (a: string, b: string): number => byCodePoint(a.toUpperCase(), b.toUpperCase());
  clause(
    'PS166_CASE_IS_FOLDED_UPWARD_PER_CHARACTER_AND_ONLY_WHERE_THE_CHARACTER_HAS_A_SINGLE_UPPER_CASE',
    [
      { probe: 5, which: 'animations', a: 'z', b: '_x', rival: foldDownward },
      { probe: 5, which: 'skins', a: 'z', b: '_x', rival: foldDownward },
      { probe: 5, which: 'animations', a: 'z', b: 'ß', rival: wholeStringUpper },
      { probe: 5, which: 'skins', a: 'z', b: 'ß', rival: wholeStringUpper },
    ],
    '`_` is 0x5F — above `Z` and below `a` — so the DIRECTION of the fold is the whole of what orders the first ' +
      "pair, and folding down returns it the other way round. The second pair is the fold's shape: " +
      "`'ß'.toUpperCase()` is `'SS'`, which would sort it among the `S`s and ahead of `z`, and it came back at " +
      '0xDF instead — after `z`, after `é`. So the fold is per character and leaves a character with no ' +
      'single-character upper case where it is, which a whole-string fold would break in silence on any German name',
  );
  clause(
    'PS167_A_RUN_OF_DIGITS_COMPARES_AS_A_NUMBER_AT_ANY_POSITION_AND_AFTER_ANY_SCRIPT',
    (
      [
        { probe: 5, which: 'animations', a: 'x2', b: 'x10' },
        { probe: 5, which: 'animations', a: '中2', b: '中10' },
        { probe: 1, which: 'skins', a: '2', b: '10' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalLeaf({ numbers: false, skipSpaces: true, zerosFirst: true }) })),
    'the third pair is the whole name and the second sits behind a character no ASCII rule reaches, so between ' +
      'them they say the digit rule is neither a suffix rule nor an ASCII one. A comparator reading the runs as ' +
      'text puts `x10` before `x2`, which is the defect #543 was filed about, one collection over',
  );
  clause(
    'PS168_AT_THE_ROOT_A_LEAF_LEADS_A_FOLDER_WHATEVER_THE_TWO_ARE_CALLED',
    (
      [
        { probe: 3, which: 'skins', a: 'h', b: 'f/sub1/deep/q' },
        { probe: 2, which: 'animations', a: 'c', b: 'b/one' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalPath(false, true) })),
    '`h` came back ahead of everything under `f`, and `c` ahead of everything under `b` — in both cases the leaf ' +
      'sorts LATER than the folder by name, so the rule cannot be read off the names. A rule that led with ' +
      'folders at the root reverses both, and so does a rule with no folders in it at all, which is what rigc had',
  );
  clause(
    'PS169_INSIDE_A_FOLDER_THE_SIDE_THAT_LEADS_IS_THE_OTHER_ONE',
    (
      [
        { probe: 3, which: 'skins', a: 'f/sub1/x', b: 'f/leafA' },
        { probe: 2, which: 'skins', a: 'apple/y/B', b: 'apple/a' },
      ] as Array<Omit<ClausePair, 'rival'>>
    ).map((pair) => ({ ...pair, rival: rivalPath(true, false) })),
    'the two folder clauses point OPPOSITE WAYS, which is the whole reason both are stated: one rule for both ' +
      'levels reproduces one of these pairs and reverses the other, whichever way it is written. The plant here ' +
      "is `PS168`'s own rule applied one level down",
  );
  clause(
    'PS170_A_SPACE_IS_SKIPPED_THE_SHORTER_NAME_WINS_THAT_TIE_AND_A_LEADING_ZERO_IS_SETTLED_BEFORE_IT',
    [
      {
        probe: 5,
        which: 'animations',
        a: 'bc',
        b: 'b c',
        rival: rivalLeaf({ numbers: true, skipSpaces: false, zerosFirst: true }),
      },
      {
        probe: 5,
        which: 'animations',
        a: 'b c',
        b: 'b  c',
        rival: rivalLeaf({ numbers: true, skipSpaces: false, zerosFirst: true }),
      },
      {
        probe: 4,
        which: 'animations',
        a: 'a 1',
        b: 'a01',
        rival: rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: false }),
      },
      {
        probe: 4,
        which: 'animations',
        a: 'a01',
        b: 'a1b',
        rival: rivalLeaf({ numbers: true, skipSpaces: true, zerosFirst: true, decideAtRun: true }),
      },
    ],
    'a space is 0x20, below every letter, so a comparator that COUNTED it would put `b c` ahead of `bc`; the ' +
      'editor put `bc` first and the two-space spelling last. ⭐ The last two pairs carry what nothing else does. ' +
      '`a 1` before `a01` says the leading-zero tie-break runs BEFORE the space one — run the other way round it ' +
      'puts `a01` first. And `a01` before `a1b` says the comparison walked PAST the equal runs rather than ' +
      'deciding there, because deciding at `01` against `1` would have put `a1b` ahead',
  );

  // --- a tie is file order, which makes such a pair KNOWN rather than open ----
  //
  // 🎯 The card this landed from proposed "upper case first" off probes 1 and 2,
  // where `Beta` before `beta` and `Mango` before `mango` are BOTH readings —
  // those names were given in that order too. Probe 4 separates them.
  const tieGroup = ['turn', 'Turn', 'TURN'];
  const tieProbe = roundTrips.find((one) => one.at.endsWith('probe4'));
  const tieList = tieProbe === undefined ? undefined : listsOf(tieProbe).find((one) => one.which === 'animations');
  const positionsIn = (list: string[]): number[] => tieGroup.map((name) => list.indexOf(name));
  const rising = (values: number[]): boolean =>
    values.every((value, at) => value >= 0 && (at === 0 || value > values[at - 1]));
  const upperFirst = [...tieGroup].sort((a, b) => (foldedUp(a) === foldedUp(b) ? byCodePoint(a, b) : 0));
  const reversedBack = tieList === undefined ? [] : editorNamesInOrder([...tieGroup].reverse(), 'animations');
  const skinTieCase = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, Zulu: markerSkin(1), mike: markerSkin(2) });
  const skinTieDigits = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, mike10: markerSkin(1), mike2: markerSkin(2) });
  const tieProbes = [
    ...probeFileFaults,
    ...(tieList === undefined ? ['probe4 carries no animation list, so nothing below reads an order'] : []),
    ...(tieList !== undefined && rising(positionsIn(tieList.given)) && rising(positionsIn(tieList.editor))
      ? []
      : [`probe4 gave [${tieGroup.join(', ')}] at ${JSON.stringify(tieList === undefined ? [] : positionsIn(tieList.given))} and returned them at ${JSON.stringify(tieList === undefined ? [] : positionsIn(tieList.editor))}, which is not one order kept`]),
    ...(JSON.stringify(upperFirst) === JSON.stringify(tieGroup)
      ? ['"upper case first" reproduces the file order here, so this probe separates nothing']
      : []),
    ...(JSON.stringify(reversedBack) === JSON.stringify([...tieGroup].reverse())
      ? []
      : [`handed the same three names reversed the emit returns [${reversedBack.join(', ')}], so the tie is a preference rather than the order it was given`]),
    ...(typeof skinTieCase === 'string' ? [`"Zulu"/"mike" is still refused as a skin pair: ${skinTieCase.slice(0, 160)}`] : []),
    ...(typeof skinTieDigits === 'string' ? [`"mike10"/"mike2" is still refused as a skin pair: ${skinTieDigits.slice(0, 160)}`] : []),
    ...(typeof skinTieCase === 'string' ||
    JSON.stringify(skinOrderOf(skinTieCase).slice(1)) === JSON.stringify(emittedOrderOf(['Zulu', 'mike']) ?? [])
      ? []
      : ['"Zulu"/"mike" builds as a skin pair and as an animation pair in DIFFERENT orders']),
    ...(typeof skinTieDigits === 'string' ||
    JSON.stringify(skinOrderOf(skinTieDigits).slice(1)) === JSON.stringify(emittedOrderOf(['mike10', 'mike2']) ?? [])
      ? []
      : ['"mike10"/"mike2" builds as a skin pair and as an animation pair in DIFFERENT orders']),
  ];
  const tieHeld = tieProbes.length === 0;
  say(
    'PS171_A_TIE_IS_THE_ORDER_THE_SPEC_DECLARED_SO_A_PAIR_THE_COMPARATOR_CANNOT_SEPARATE_IS_KNOWN',
    tieHeld,
    probeDetail(
      tieHeld,
      tieProbes,
      `probe4 gave [${tieGroup.join(', ')}] and returned them in that order, which "upper case first" would write ` +
        `[${upperFirst.join(', ')}]; handed them reversed the emit returns [${reversedBack.join(', ')}]. The two ` +
        'pairs #541 refused as SKIN names build, in the same order they build as animation names: ' +
        `[${typeof skinTieCase === 'string' ? '(refused)' : skinOrderOf(skinTieCase).slice(1).join(', ')}] and ` +
        `[${typeof skinTieDigits === 'string' ? '(refused)' : skinOrderOf(skinTieDigits).slice(1).join(', ')}]`,
      (count) => `${count} clause(s) of the tie rule did not hold:`,
    ),
    '⭐ this is what retires a refusal rather than narrowing one. A pair the comparator cannot separate used to be ' +
      'ambiguous; a tie kept in file order makes it KNOWN — the emitted order is the order the spec declared and ' +
      'the editor keeps it, so no ordinal moves and there is nothing left to refuse. The reversed half is the ' +
      'clause that says so: a rule with a preference in it would return one order whichever way it was handed them',
  );

  // --- `default` is pinned, on names a comparator would put ahead of it -------
  const pinnedProbes = [
    ...probeFileFaults,
    ...roundTrips.flatMap((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined || !skins.editor.includes('default')) return [];
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      const ahead = sortedWithIt.slice(0, sortedWithIt.indexOf('default'));
      if (ahead.length === 0) return [];
      return [
        ...(skins.editor[0] === 'default'
          ? []
          : [`${probe.at} returned "${skins.editor[0]}" at index 0 rather than "default"`]),
        ...(emittedNameOrder(skins.given, 'skins')[0] === 'default'
          ? []
          : [`${probe.at} is emitted with "${emittedNameOrder(skins.given, 'skins')[0]}" at index 0`]),
      ];
    }),
    ...(roundTrips.some((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined) return false;
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      return sortedWithIt.indexOf('default') > 0;
    })
      ? []
      : ['no probe declares a skin the comparator puts ahead of "default", so the pinning is unobservable here']),
  ];
  const pinnedHeld = pinnedProbes.length === 0;
  const pinnedWitness = roundTrips
    .map((probe) => {
      const skins = listsOf(probe).find((one) => one.which === 'skins');
      if (skins === undefined) return null;
      const sortedWithIt = editorNamesInOrder(skins.given, 'skins');
      const ahead = sortedWithIt.slice(0, sortedWithIt.indexOf('default'));
      return ahead.length === 0 ? null : `${probe.at}: [${ahead.join(', ')}]`;
    })
    .filter((one): one is string => one !== null);
  say(
    'PS172_DEFAULT_LEADS_THE_SKINS_ARRAY_OVER_NAMES_THE_SAME_COMPARATOR_PUTS_AHEAD_OF_IT',
    pinnedHeld,
    probeDetail(
      pinnedHeld,
      pinnedProbes,
      `sorted WITH "default" in the list these skins come out ahead of it — ${pinnedWitness.join(' · ')} — and ` +
        'every one of those round trips returned "default" at index 0 anyway',
      (count) => `${count} clause(s) of the pinning did not hold:`,
    ),
    '#541 measured this on `alpha`, one letter of one name. The stored probes say it on a digit and on a capital, ' +
      'which is a different part of the comparator reaching the same answer — and the last probe clause is what ' +
      'stops the case being vacuous, because a probe whose skins all sort after "default" would pass it with the ' +
      'pinning deleted',
  );
}
