import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig, writeProbePng } from '../../support/probe-rig.ts';
import { join, resolve } from 'node:path';
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { AtlasAttachmentLoader, type TextureAtlasRegion, TextureAtlas, SkeletonJson, Sequence } from '@esotericsoftware/spine-core';
import { ROOT } from '../../support/root.ts';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { docRepathTwin } from '../../support/document-skin-probes.ts';
import { validate, type ModelTwin, threadedModel } from '../../support/supplier-journal.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { modelDocument } from '../../../src/model.ts';
import { type ValidateProfile, VALIDATE_PROFILES, ASSERTION_NAMES, attachmentRegionJoins } from '../../../src/validate.ts';
import { ATLAS_EDIT_TWIN } from '../../support/atlas-fixture-probes.ts';
import type { createContext } from './context.ts';
import type { EmittedSkin } from './skins.ts';
import type { runDefaultSkin } from './default-skin.ts';

export function runRegions(
  { say }: ReturnType<typeof createContext>,
  { threeSkinDirs }: ReturnType<typeof runDefaultSkin>,
): void {
  // --- A08 is one assertion again, under both profiles (issue #574) ---------
  //
  // 🚨 `PS176` builds the very rig #574 was filed on — three fillers of one
  // placeholder, in named skins — and gates it under `spine`. That is the
  // profile A08's retired policy clause was invisible under, which is how the
  // defect reached a consumer with this file green. The clause required a skin
  // entry's PLACEHOLDER to be spelled exactly like the region it resolves to,
  // and #567 made `<skin>/<placeholder>` over a restated `path` the ONLY
  // spelling the Spine editor holds for a shared placeholder. Between #567 and
  // #574, the editor-valid shape and a green `--profile spine-html` were
  // mutually exclusive — and so was any rig that merely named a part something
  // other than its placeholder, which `path` exists to allow (R5).
  //
  // The renderer that profile stands for never performed that join.
  // `spine-html@0.4.1` builds its image map as `put(atlasRegion.name, …)` over
  // the atlas (`DomTexture.js:78,102`) and reads it back at
  // `SpineHtmlRenderer.js:172` as `this.regionImages.get(region.name)`, where
  // `region` came off the attachment — resolved by `AtlasAttachmentLoader`
  // through `path`. No published version of that renderer reads a placeholder.
  //
  // ⇒ These three ask what `PS70` and `PS176` do not: is A08 the same assertion
  // under both profiles now? The middle one is also the first mutant A08 has
  // ever had — it shipped its whole life with no case in this file that made it
  // fire, which is the gate this repository says is not a gate.
  const a08 = 'A08_REGION_NAMES_MATCH_ATTACHMENTS';
  /** A08's whole say about one artifact, as one comparable string. */
  const a08Verdict = (report: ReturnType<typeof validate>): string => {
    const failed = report.failures.filter((f) => f.assertion === a08).map((f) => f.detail);
    if (failed.length > 0) return `FAIL ${[...failed].sort().join(' | ')}`;
    if (report.passed.includes(a08)) return 'PASS';
    const held = report.skipped.find((s) => s.assertion === a08);
    if (held) return `SKIP ${held.reason}`;
    const out = report.profileSkipped.find((s) => s.assertion === a08);
    return out ? `PROF ${out.kind}` : 'did not run at all';
  };
  const a08Compile = (probe: ProbeDirs): ReturnType<typeof compile> => {
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir };
    return compile(opts);
  };
  /**
   * The same texts judged by EVERY profile there is, read off `VALIDATE_PROFILES`
   * so a third profile is covered the day it exists rather than the day somebody
   * remembers this line.
   */
  const a08PerProfile = (
    probe: ProbeDirs,
    built: ReturnType<typeof compile>,
    texts: { skeletonText?: string; atlasText?: string } = {},
    twin?: ModelTwin,
  ): Array<[ValidateProfile, string]> =>
    VALIDATE_PROFILES.map((profile): [ValidateProfile, string] => [
      profile,
      a08Verdict(
        validate({
          skeletonText: texts.skeletonText ?? built.skeletonText,
          atlasText: texts.atlasText ?? built.atlasText,
          atlasDir: probe.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile,
        }, twin),
      ),
    ]);

  const a08SharedProbe = threeSkinDirs(false);
  const a08SharedBuilt = a08Compile(a08SharedProbe);
  // Every (skin, placeholder, attachment) triple slot "marker" carries, so the
  // control states the SHAPE it is judging rather than trusting the fixture.
  const a08Fillers = (JSON.parse(a08SharedBuilt.skeletonText) as { skins: EmittedSkin[] }).skins.flatMap((skin) =>
    Object.entries(skin.attachments.marker ?? {}).map(
      ([placeholder, att]): [string, string, { name?: string; path?: string }] => [skin.name, placeholder, att],
    ),
  );
  const a08SharedVerdicts = a08PerProfile(a08SharedProbe, a08SharedBuilt);
  const a08SharedProbes = [
    ...a08SharedVerdicts.flatMap(([profile, verdict]) => (verdict === 'PASS' ? [] : [`--profile ${profile} said ${verdict}`])),
    ...(a08Fillers.length >= 2
      ? []
      : [`slot "marker" holds ${a08Fillers.length} filler(s), and a contested placeholder needs at least two`]),
    // ⚠️ The shape judged moved with issue #796: the fillers carry NO name
    // (nothing is composed) over a `path` that differs from the placeholder,
    // which is what makes A08's join a join and not the placeholder read twice.
    ...a08Fillers.flatMap(([skin, placeholder, att]) =>
      att.name === undefined && att.path !== undefined && att.path !== placeholder
        ? []
        : [
            `skin "${skin}" fills "${placeholder}" with name=${JSON.stringify(att.name ?? null)} ` +
              `path=${JSON.stringify(att.path ?? null)}, which is not an unnamed entry over a path that differs ` +
              'from the placeholder — the shape this control exists to judge',
          ],
    ),
  ];
  const a08SharedHeld = a08SharedProbes.length === 0;
  say(
    'PS89_A_PLACEHOLDER_TWO_NAMED_SKINS_SHARE_IS_GREEN_ON_A08_UNDER_EVERY_PROFILE',
    a08SharedHeld,
    probeDetail(
      a08SharedHeld,
      a08SharedProbes,
      `slot "marker" holds [${a08Fillers
        .map(([skin, placeholder, att]) => `${skin}: name=${JSON.stringify(att.name ?? null)} path="${att.path}" under placeholder "${placeholder}"`)
        .join(', ')}] and A08 says ${a08SharedVerdicts.map(([p, v]) => `${v} under ${p}`).join(', ')}`,
    ),
    'the consumer in #574 measured the same shape drawn correctly by `spine-html` — three skins, one placeholder, ' +
      'three PNGs, 39 <img> for 3 copies x 13 slots and no console error — while `--profile spine-html` failed it ' +
      'three times on A08. Before the retirement this case reads `FAIL attachment "marker" resolves to region ' +
      '"art_a"; v0 requires them identical` and two more like it. ⚠️ The shape probes are the load-bearing half: ' +
      'a green here over a rig whose paths happened to equal their placeholders would be this control passing on ' +
      'the one input that could never have failed',
  );

  // A08's last loop is the only clause of it a rig can still reach. The two
  // above it — a `path` with stray whitespace, and a `path` naming no region —
  // are preempted by the loader: `AtlasAttachmentLoader.findRegion` throws
  // `Region not found in atlas: <path>` before `readSkeletonData` returns, so
  // A00 reports it and A08 never runs at all (measured both ways under both
  // profiles, #574). ⇒ The mutant is an UNREFERENCED region: nothing joins to
  // it, the loader never looks for it, and A08's walk over `atlas.regions` is
  // the only thing in the gate that sees its name.
  const a08Blocks = a08SharedBuilt.atlasText.trimEnd().split('\n\n');
  const a08Spare = a08Blocks[a08Blocks.length - 1].split('\n');
  // Every header line in this format is `key: value` and a region name is not,
  // so the name is found rather than counted to.
  const a08NameAt = a08Spare.findIndex((line, i) => i > 0 && !line.includes(': '));
  const a08StrayText =
    a08NameAt < 0
      ? null
      : `${a08SharedBuilt.atlasText.trimEnd()}\n\n${a08Spare
          .map((line, i) => (i === a08NameAt ? ` ${line}_unreferenced ` : line))
          .join('\n')}\n`;
  const a08StrayVerdicts =
    a08StrayText === null ? [] : a08PerProfile(a08SharedProbe, a08SharedBuilt, { atlasText: a08StrayText }, ATLAS_EDIT_TWIN);
  const a08StrayProbes = [
    ...(a08NameAt < 0 ? ['no region-name line was found in the last atlas page block, so nothing was mutated'] : []),
    ...a08StrayVerdicts.flatMap(([profile, verdict]) =>
      verdict.startsWith('FAIL') && verdict.includes('has stray whitespace')
        ? []
        : [`--profile ${profile} said ${verdict}, and a region name padded on both sides has to be named by A08`],
    ),
  ];
  const a08StrayHeld = a08StrayProbes.length === 0;
  say(
    'PS90_A_REGION_NAME_WITH_STRAY_WHITESPACE_STILL_MAKES_A08_FIRE_UNDER_EVERY_PROFILE',
    a08StrayHeld,
    probeDetail(
      a08StrayHeld,
      a08StrayProbes,
      a08StrayVerdicts.map(([p, v]) => `${p}: ${v}`).join('; '),
    ),
    'retiring a clause is only honest if what is left can still fail, and A08 had no mutant in this file at all ' +
      'before #574 — it was a gate nobody had seen fire. ⭐ The case also records which clause survived: the ' +
      'attachment-join clauses are unreachable because the loader refuses first, so this is the one A08 still ' +
      'answers for. That A07 names the same defect with a line number is worth knowing and is not this case\'s ' +
      'business — these read A08\'s own failures and nothing else',
  );

  // A rig whose placeholder is simply not its PNG's basename: one skin, no
  // contest, `path` written because R5 says the region name is the basename.
  // This is the shape that shows the retired clause was never about named skins
  // — it refused this too, and this is a spelling §3.4 tells authors to use.
  const a08RenamedProbe = writeProbeRig({
    skins: { default: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'art_a.png' } } } },
  });
  writeProbePng(join(a08RenamedProbe.dir, 'art_a.png'), 14, 9, [200, 90, 60, 255]);
  const a08RenamedBuilt = a08Compile(a08RenamedProbe);
  const a08RenamedVerdicts = a08PerProfile(a08RenamedProbe, a08RenamedBuilt);
  const a08Family: Array<[string, Array<[ValidateProfile, string]>]> = [
    ['a placeholder two named skins share', a08SharedVerdicts],
    ['a placeholder that is not its PNG basename', a08RenamedVerdicts],
    ['an atlas region name padded with whitespace', a08StrayVerdicts],
  ];
  // ⚠️ The outcome probe is not decoration and it was added because the case
  // failed its own claim: with A08's surviving clause deleted, every artifact
  // here read PASS under every profile and agreement was unanimous, so a case
  // that only compared profiles printed green over a validator that had stopped
  // checking anything. Agreement is worth measuring across a PASS **and** a
  // FAIL, or it is agreement about nothing.
  const a08Outcomes = new Set(a08Family.map(([, verdicts]) => (verdicts[0]?.[1] ?? '(nothing)').split(' ')[0]));
  const a08BlindProbes = [
    ...(a08Outcomes.has('PASS') && a08Outcomes.has('FAIL')
      ? []
      : [
          `the three artifacts produced [${[...a08Outcomes].join(', ')}], and profile agreement is only worth ` +
            'measuring when one of them passes and another fails',
        ]),
    ...a08Family.flatMap(([what, verdicts]) => {
      if (verdicts.length !== VALIDATE_PROFILES.length) {
        return [`${what} was judged by ${verdicts.length} profile(s) and there are ${VALIDATE_PROFILES.length}`];
      }
      const distinct = new Set(verdicts.map(([, verdict]) => verdict));
      return distinct.size === 1 ? [] : [`${what}: ${verdicts.map(([p, v]) => `${p} said ${v}`).join(', but ')}`];
    }),
  ];
  const a08BlindHeld = a08BlindProbes.length === 0;
  say(
    'PS91_A08_SAYS_THE_SAME_THING_UNDER_EVERY_PROFILE_ON_A_RIG_THAT_PASSES_AND_ONE_THAT_FAILS',
    a08BlindHeld,
    probeDetail(
      a08BlindHeld,
      a08BlindProbes,
      a08Family.map(([what, verdicts]) => `${what}: ${verdicts[0]?.[1] ?? '(nothing)'} under all of them`).join('; '),
    ),
    'this is the retirement stated as a property rather than as an absence, and it is two-sided on purpose: one ' +
      'of the three artifacts FAILS A08 and it has to fail identically everywhere, so a clause re-gated on ' +
      '`profile` cannot hide in either direction. ⚠️ The second half was learned the hard way rather than ' +
      'designed: stated as profile agreement ALONE it printed green under a validator whose A08 body had been ' +
      'emptied, because unanimous silence is unanimous. So the outcomes are asserted before the agreement is',
  );

  // --- issue #589: the two clauses no input could reach ---------------------
  //
  // 🚨 The comment `PS90` stands on was a measurement and it was also a defect
  // report: two of A08's three clauses were preempted by the loader, so *the
  // assertion named after the join could only ever fire when the join was
  // fine*. Reproduced on `examples/spineboy`, three weakenings × both profiles,
  // before the repair — every one printed `A00 FAIL threw: Region not found in
  // atlas: …` and `A08 SKIP the round trip did not produce a skeleton to
  // measure`. ⚠️ The card predicted `A08 = did not run`; #568's sweep had
  // already turned that absence into a SKIP row, which is the same body not
  // running and a different thing to read.
  //
  // A08 now performs the join on the RAW file, so the three cases below are the
  // two clauses firing by name plus the agreement that makes them safe. What
  // they are worth turns on one thing the loader cannot do: its message is
  // `Region not found in atlas: <path> (attachment: <name>)`, where `<name>` is
  // the attachment's name and never the placeholder or the skin, and where a
  // padded path prints unquoted — `…atlas:  marker  (attachment: marker)` — so
  // the defect is invisible in the only sentence that mentioned it.
  const a08A00 = 'A00_ROUNDTRIP_PARSE';
  // ⚠️ The rig these cases weaken STATES a name on every named-skin entry. Until
  // issue #796 PS89's rig served, because rigc composed `<skin>/<placeholder>`
  // on it; nothing is composed any more, so the three-different-strings entry
  // these cases need is one the spec writes — `<skin>-art` over the `path` its
  // image derives — and the probe states it rather than inheriting it.
  const a08NamedProbe = threeSkinDirs(false);
  {
    const spec = JSON.parse(readFileSync(a08NamedProbe.rigPath, 'utf8')) as {
      skins: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    };
    for (const [skin, table] of Object.entries(spec.skins)) {
      if (skin === 'default') continue;
      for (const perSlot of Object.values(table)) for (const att of Object.values(perSlot)) att.name = `${skin}-art`;
    }
    writeFileSync(a08NamedProbe.rigPath, `${JSON.stringify(spec, null, 2)}\n`);
  }
  const a08NamedBuilt = a08Compile(a08NamedProbe);
  /** The same four texts judged by every profile, as whole reports. */
  const a08ReportsFor = (
    texts: { skeletonText?: string; atlasText?: string },
    twin?: ModelTwin,
  ): Array<[ValidateProfile, ReturnType<typeof validate>]> =>
    VALIDATE_PROFILES.map((profile): [ValidateProfile, ReturnType<typeof validate>] => [
      profile,
      validate({
        skeletonText: texts.skeletonText ?? a08NamedBuilt.skeletonText,
        atlasText: texts.atlasText ?? a08NamedBuilt.atlasText,
        atlasDir: a08NamedProbe.outDir,
        declaredDurations: a08NamedBuilt.declaredDurations,
        modelText: threadedModel(a08NamedBuilt, a08NamedBuilt.atlasText),
        rig: a08NamedBuilt.rig,
        profile,
      }, twin),
    ]);
  /** Which of the four lists an assertion appears in — #568's row, read back. */
  const a08RowsOf = (report: ReturnType<typeof validate>, name: string): string[] => {
    const where: string[] = [];
    if (report.passed.includes(name)) where.push('PASS');
    if (report.failures.some((f) => f.assertion === name)) where.push('FAIL');
    if (report.skipped.some((s) => s.assertion === name)) where.push('SKIP');
    if (report.profileSkipped.some((p) => p.assertion === name)) where.push('PROF');
    return where;
  };
  const a08Said = (report: ReturnType<typeof validate>, name: string): string[] =>
    report.failures.filter((f) => f.assertion === name).map((f) => f.detail);
  /**
   * The entry to weaken, found by its SHAPE rather than by its name: an emitted
   * attachment whose placeholder, whose `name` and whose `path` are three
   * DIFFERENT strings. A fixture where any two of them coincide would let a
   * message naming one of them pass for a message naming all three, which is
   * the defect the card names beside the reachability one.
   */
  const a08Target = ((): { skin: string; slot: string; placeholder: string; name: string; path: string } | null => {
    const skel = JSON.parse(a08NamedBuilt.skeletonText) as { skins: EmittedSkin[] };
    for (const skin of skel.skins) {
      for (const [slot, entries] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(entries)) {
          const { name, path } = att;
          if (typeof name !== 'string' || typeof path !== 'string') continue;
          if (name === placeholder || path === placeholder || path === name) continue;
          return { skin: skin.name, slot, placeholder, name, path };
        }
      }
    }
    return null;
  })();
  /** That one entry's `path` rewritten, and nothing else in the file touched. */
  const a08Repath = (path: string): string => {
    const skel = JSON.parse(a08NamedBuilt.skeletonText) as { skins: EmittedSkin[] };
    for (const skin of skel.skins) {
      if (a08Target === null || skin.name !== a08Target.skin) continue;
      skin.attachments[a08Target.slot][a08Target.placeholder].path = path;
    }
    return `${JSON.stringify(skel, null, 2)}\n`;
  };
  /** The atlas with one region name padded on both sides — `PS90`'s edit, aimed. */
  const a08PadRegion = (region: string): string =>
    `${a08NamedBuilt.atlasText
      .trimEnd()
      .split('\n')
      .map((line) => (line === region ? ` ${line} ` : line))
      .join('\n')}\n`;

  const a08MissPath = a08Target === null ? '' : `${a08Target.path}_no_such_region`;
  const a08MissReports =
    a08Target === null ? [] : a08ReportsFor({ skeletonText: a08Repath(a08MissPath) }, docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08MissPath));
  const a08MissProbes = [
    ...(a08Target === null
      ? ['no emitted attachment has a placeholder, a name and a path that are three different strings']
      : []),
    ...a08MissReports.flatMap(([profile, report]) => {
      const out: string[] = [];
      const said = a08Said(report, a08);
      const whole = said.filter(
        (detail) =>
          detail.includes(`skin "${a08Target?.skin}"`) &&
          detail.includes(`placeholder "${a08Target?.placeholder}"`) &&
          detail.includes(`attachment "${a08Target?.name}"`) &&
          detail.includes(`"${a08MissPath}"`),
      );
      if (whole.length !== 1) {
        out.push(
          `--profile ${profile}: A08 is [${a08RowsOf(report, a08).join(', ') || 'in no list'}] and says [${
            said.join(' | ') || 'nothing'
          }] — one sentence naming the skin, the placeholder, the attachment and the path is what this asks for`,
        );
      }
      const parse = a08Said(report, a08A00);
      if (a08RowsOf(report, a08A00).join(',') !== 'FAIL') {
        out.push(`--profile ${profile}: A00 is [${a08RowsOf(report, a08A00).join(', ') || 'in no list'}]`);
      } else if (!parse.every((detail) => detail.includes(a08) && !detail.includes(a08MissPath))) {
        out.push(`--profile ${profile}: A00 says [${parse.join(' | ')}], which restates the miss instead of deferring`);
      }
      const rowless = ASSERTION_NAMES.filter((name) => a08RowsOf(report, name).length !== 1);
      if (rowless.length > 0) out.push(`--profile ${profile}: ${rowless.length} assertion(s) without exactly one row`);
      return out;
    }),
  ];
  const a08MissHeld = a08MissProbes.length === 0;
  say(
    'PS125_A_PATH_NAMING_NO_REGION_IS_REFUSED_BY_A08_AND_A00_DEFERS_TO_IT',
    a08MissHeld,
    probeDetail(
      a08MissHeld,
      a08MissProbes,
      a08MissReports.length === 0
        ? 'nothing was weakened'
        : `${a08Said(a08MissReports[0][1], a08).join(' | ')} — and A00 says ${
            a08Said(a08MissReports[0][1], a08A00).join(' | ') || 'nothing'
          }`,
    ),
    'this clause was unreachable for A08\'s whole life: the loader threw first and the report named the file that ' +
      'did not load rather than the attachment that broke it. ⚠️ The A00 half is the one that can rot — if A00 ' +
      'went back to restating the throw, the first probe would still be green and a reader would meet one fact ' +
      'twice, in the weaker words second. The row count is the third side: deferring must not cost any assertion ' +
      'its row (issue #568)',
  );

  // The other unreachable clause, and it is the one that can be measured with
  // the round trip GREEN — which is why the second half below exists. A padded
  // path against a padded region resolves, so nothing throws, and A08 is then
  // the only thing in the gate with an opinion about it.
  const a08PadPath = a08Target === null ? '' : ` ${a08Target.path} `;
  const a08StrayPathReports =
    a08Target === null ? [] : a08ReportsFor({ skeletonText: a08Repath(a08PadPath) }, docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08PadPath));
  const a08BothPaddedReports =
    a08Target === null
      ? []
      : a08ReportsFor(
          { skeletonText: a08Repath(a08PadPath), atlasText: a08PadRegion(a08Target.path) },
          docRepathTwin(a08Target.skin, a08Target.slot, a08Target.placeholder, a08PadPath, true),
        );
  const a08StrayPathProbes = [
    ...(a08Target === null ? ['there is no attachment to pad'] : []),
    ...a08StrayPathReports.flatMap(([profile, report]) => {
      const said = a08Said(report, a08);
      const out: string[] = [];
      if (!said.some((detail) => detail.includes('stray whitespace') && detail.includes(JSON.stringify(a08PadPath)))) {
        out.push(
          `--profile ${profile}: A08 is [${a08RowsOf(report, a08).join(', ') || 'in no list'}] and says [${
            said.join(' | ') || 'nothing'
          }] — the padding has to be QUOTED or the message hides what it is reporting`,
        );
      }
      if (!a08Said(report, a08A00).every((detail) => detail.includes(a08) && !detail.includes(a08PadPath))) {
        out.push(`--profile ${profile}: A00 says [${a08Said(report, a08A00).join(' | ')}]`);
      }
      return out;
    }),
    ...a08BothPaddedReports.flatMap(([profile, report]) => {
      const out: string[] = [];
      if (!report.passed.includes(a08A00)) {
        out.push(
          `--profile ${profile}: with the region padded to match, the round trip is [${
            a08RowsOf(report, a08A00).join(', ') || 'in no list'
          }] — this half is only worth anything while it LOADS`,
        );
      }
      if (!a08Said(report, a08).some((detail) => detail.includes('stray whitespace'))) {
        out.push(`--profile ${profile}: the file loads and A08 is [${a08RowsOf(report, a08).join(', ')}] about it`);
      }
      return out;
    }),
  ];
  const a08StrayPathHeld = a08StrayPathProbes.length === 0;
  say(
    'PS126_A_PATH_WITH_STRAY_WHITESPACE_IS_NAMED_BY_A08_WITH_THE_PADDING_SHOWN',
    a08StrayPathHeld,
    probeDetail(
      a08StrayPathHeld,
      a08StrayPathProbes,
      a08StrayPathReports.length === 0
        ? 'nothing was padded'
        : `padded alone: ${a08Said(a08StrayPathReports[0][1], a08).join(' | ')}; padded on both sides of the join, ` +
          `A00 ${a08BothPaddedReports[0]?.[1].passed.includes(a08A00) ? 'PASSES' : 'does not pass'} and A08 still fires`,
    ),
    'the loader prints a path unquoted, so ` marker ` and `marker` read the same in the only sentence that used to ' +
      'mention either — a defect a reader cannot see is the silence this tool converts. ⭐ The second half is the ' +
      'load-bearing one: with the atlas region padded to match, nothing throws at all, and an A08 that had merely ' +
      'been moved in front of a failure it did not understand would have nothing to say here',
  );

  // --- the join is the loader's own join, measured against it ---------------
  //
  // 🚨 A08 now holds a SECOND implementation of a resolution `spine-core`
  // performs, and this tree's standing judgment about a second opinion on
  // somebody else's format is `PKR01`'s: measure it against the runtime that
  // owns it. The cost of being wrong here is worse than the silence #589
  // removed — a mis-derived lookup would refuse correct foreign data BY NAME,
  // which is the one thing an authoring agent has no way to argue with.
  class RecordingAtlasLoader extends AtlasAttachmentLoader {
    readonly asked: string[] = [];
    protected findRegion(name: string, path: string): TextureAtlasRegion | null {
      this.asked.push(path);
      return super.findRegion(name, path);
    }
  }
  /** Every candidate here whose round trip succeeds, so the recording is complete. */
  const a08JoinCandidates: Array<[string, string, string]> = [
    ['the shared-placeholder probe', a08NamedBuilt.skeletonText, a08NamedBuilt.atlasText],
    ['the renamed-placeholder probe', a08RenamedBuilt.skeletonText, a08RenamedBuilt.atlasText],
  ];
  const a08CorpusDir = resolve(ROOT, 'examples');
  if (existsSync(a08CorpusDir)) {
    for (const example of readdirSync(a08CorpusDir).sort()) {
      const exportDir = join(a08CorpusDir, example, 'export');
      if (!existsSync(exportDir)) continue;
      const files = readdirSync(exportDir).sort();
      // Every (skeleton, atlas) pair in the directory, because no naming
      // convention pairs them and a wrong pair simply does not load — which is
      // the filter below, rather than a guess written here.
      for (const skeleton of files.filter((f) => f.endsWith('.json'))) {
        for (const atlas of files.filter((f) => f.endsWith('.atlas'))) {
          a08JoinCandidates.push([
            `${example}/${skeleton} × ${atlas}`,
            readFileSync(join(exportDir, skeleton), 'utf8'),
            readFileSync(join(exportDir, atlas), 'utf8'),
          ]);
        }
      }
    }
  }
  let a08JoinsMeasured = 0;
  let a08LookupsMeasured = 0;
  const a08JoinProbes = a08JoinCandidates.flatMap(([label, skeletonText, atlasText]) => {
    const loader = new RecordingAtlasLoader(new TextureAtlas(atlasText));
    try {
      new SkeletonJson(loader).readSkeletonData(JSON.parse(skeletonText));
    } catch {
      return []; // not a pair; the recording stops at the first miss and proves nothing
    }
    const joins = attachmentRegionJoins(JSON.parse(skeletonText));
    const unguessed = joins.filter((j) => j.lookups === null);
    const predicted = joins.flatMap((j) => j.lookups ?? []);
    a08JoinsMeasured++;
    a08LookupsMeasured += predicted.length;
    if (unguessed.length > 0) {
      return [`${label}: ${unguessed.length} entr(ies) the walk declined to predict, so the lists cannot be compared`];
    }
    if (JSON.stringify(predicted) === JSON.stringify(loader.asked)) return [];
    const first = predicted.findIndex((p, i) => p !== loader.asked[i]);
    return [
      `${label}: A08 predicts ${predicted.length} lookup(s) and the loader asked for ${loader.asked.length}` +
        (first < 0 ? '' : `, first differing at ${first}: ${JSON.stringify(predicted[first])} vs ${JSON.stringify(loader.asked[first])}`),
    ];
  });
  // The `sequence` arithmetic against the class that owns it. Nothing in
  // `examples/` declares a sequence (measured: 0 occurrences in all twelve
  // exports), so without this the branch that keeps A08 off sequence data would
  // ship unmeasured — and a wrong one refuses a correct editor export by name.
  interface SequenceDecl {
    count?: number;
    start?: number;
    digits?: number;
  }
  const a08SequenceTable: Array<[SequenceDecl | undefined, string, string[]]> = [
    [undefined, 'art', ['art']],
    [{ count: 3 }, 'art', ['art1', 'art2', 'art3']],
    [{ count: 2, start: 0 }, 'art', ['art0', 'art1']],
    [{ count: 2, start: 9, digits: 3 }, 'art', ['art009', 'art010']],
    [{}, 'art', []],
  ];
  const a08SequenceProbes = a08SequenceTable.flatMap(([sequence, base, expected]) => {
    const raw = {
      skins: [{ name: 'default', attachments: { slot: { placeholder: { path: base, ...(sequence ? { sequence } : {}) } } } }],
    };
    const predicted = attachmentRegionJoins(raw)[0]?.lookups ?? null;
    // What the runtime does with the same declaration, read off `Sequence`
    // rather than restated: `readSequence` turns an absent map into
    // `new Sequence(1, false)` and a present one into `new Sequence(count ?? 0,
    // true)` with `start`/`digits` assigned after.
    const runtime = ((): string[] => {
      if (sequence === undefined) return [base];
      const seq = new Sequence(sequence.count ?? 0, true);
      seq.start = sequence.start ?? 1;
      seq.digits = sequence.digits ?? 0;
      // ⚠️ `new Sequence(n, …)` allocates `new Array(n)`, whose holes `.map`
      // skips — the first spelling of this line read back `[null, null, null]`
      // and the stated row is what caught it. Index the length instead.
      return Array.from({ length: seq.regions.length }, (_, i) => seq.getPath(base, i));
    })();
    const out: string[] = [];
    if (JSON.stringify(runtime) !== JSON.stringify(expected)) {
      out.push(`${JSON.stringify(sequence)}: the runtime produced ${JSON.stringify(runtime)}, and this row states ${JSON.stringify(expected)}`);
    }
    if (JSON.stringify(predicted) !== JSON.stringify(runtime)) {
      out.push(`${JSON.stringify(sequence)}: A08 predicts ${JSON.stringify(predicted)} and the runtime asks ${JSON.stringify(runtime)}`);
    }
    return out;
  });
  const a08JoinHeld = a08JoinProbes.length === 0 && a08SequenceProbes.length === 0 && a08JoinsMeasured >= 2;
  say(
    'PS127_THE_JOIN_A08_DERIVES_IS_THE_ONE_THE_LOADER_PERFORMS',
    a08JoinHeld,
    probeDetail(
      a08JoinHeld,
      [
        ...a08JoinProbes,
        ...a08SequenceProbes,
        ...(a08JoinsMeasured >= 2 ? [] : [`only ${a08JoinsMeasured} candidate(s) loaded, so this compared almost nothing`]),
      ],
      `${a08LookupsMeasured} lookup(s) over ${a08JoinsMeasured} candidate(s) that load — the paths A08 derives from ` +
        'the raw file are the paths `AtlasAttachmentLoader.findRegion` asked for, in order; and five sequence ' +
        'declarations agree with `Sequence.getPath` itself',
    ),
    'A08 refuses foreign data by name now, so its walk has to BE the parser\'s and not merely resemble it — ' +
      '`findRegion` is overridden to record what it was asked for, which is the one reading neither side can fake. ' +
      '⚠️ A pair whose round trip throws is dropped rather than counted: the recording stops at the first miss, so ' +
      'a truncated list would agree with a truncated prediction for the wrong reason, and the floor on how many ' +
      'candidates loaded is what stops that dropping everything',
  );
  // 🚨 The floor above is met by the two probes written just here, so an absent
  // corpus takes this case from twelve editor exports down to rigc's own art and
  // still prints PASS — measured at 195 lookups over 14 candidates with
  // `examples/` on disk and 6 over 2 without it, the same verdict both times
  // (issue #617). Every other suite that reads the corpus says so out loud; this
  // one did not, and the header's stale count was only the symptom of it. A
  // detail line rather than a verdict, because the case is not vacuous without
  // the corpus — it measured less, and the run has to say which.
  if (!existsSync(a08CorpusDir)) {
    console.log(
      `          ⚠️ This is a HOLE in this run, not a pass — \`examples/\` is absent, so the join above was ` +
        `measured over the ${a08JoinsMeasured} candidate(s) this file wrote and not one skeleton the editor did.`,
    );
  }
}
