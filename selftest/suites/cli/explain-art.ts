import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { parseAtlasText, type ParsedAtlas, pageFootprint } from '../../../src/atlas.ts';
import { runCli } from '../../support/run-cli.ts';
import { turnedPack } from '../../support/packer-probe-art.ts';
import { floorProbes } from '../../support/floor-probes.ts';

function explainArtControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- CLI77-CLI81: `explain` poses, so it needs the art a pose resolves -----
  //
  // 🚨 `explain` loads the emitted pair through `spine-core` to measure what each
  // deform key did, and that load resolves EVERY attachment against the atlas —
  // deformed or not. On the specs `ingest --art none` writes there is nothing to
  // resolve against: the entries state a size and name no image, so the compile
  // atlases nothing, and the load threw the runtime's own `Region not found in
  // atlas: shade (attachment: shade)` with a spine-core stack trace under it and
  // exit 1 (issue #697). `build` reads those same two files through `--atlas-in
  // <pack>` and gates them green, which is what made the gap a gap rather than a
  // limit — and `--atlas-in` already reached `explain` through the shared cut
  // resolver, so what was missing on that half was the help row saying so.
  //
  // ⭐ The fixture is written here rather than taken from the tree, because the
  // shape under test is a spec with sizes and NO art and every rig in this
  // repository has art. Its pack is a few lines of atlas text in rigc's own
  // emitted dialect: a pose reads region rectangles out of the TEXT and never
  // opens a page, which is why an attachment resolves against a pack whose PNG
  // does not exist. Nothing here is fetched, so none of these five can HOLE.
  {
    const artless = mkdtempSync(join(harnessTemp(), 'rigc-sizes-only-'));
    const rigPath = join(artless, 'rig.json');
    const motionPath = join(artless, 'motion.json');
    const packPath = join(artless, 'pack.atlas');
    const outDir = join(artless, 'out');
    // The slot, the placeholder and the animation are three different words on
    // purpose: a refusal that names one of them can then be told from one that
    // names all three, which is the whole of what CLI78 measures. They are bound
    // once and read by the fixture, the probes and the plants alike, so nothing
    // below is a second spelling of a name this block chose.
    const slot = 'lamp';
    const placeholder = 'shade';
    const animation = 'sway';
    writeFileSync(
      rigPath,
      JSON.stringify({
        spec: 'rigc-rig/1',
        name: placeholder,
        skeleton: { width: 200, height: 200 },
        bones: [{ name: 'root' }, { name: slot, parent: 'root', x: 0, y: 40 }],
        slots: [{ name: slot, bone: slot, attachment: placeholder }],
        skins: { default: { [slot]: { [placeholder]: { width: 64, height: 48 } } } },
      }),
    );
    writeFileSync(
      motionPath,
      JSON.stringify({
        spec: 'rigc-motion/1',
        archetype: placeholder,
        cut: placeholder,
        easings: {},
        animations: {
          [animation]: {
            duration: 1,
            loop: true,
            tracks: [{ bone: slot, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [12] }] }],
          },
        },
      }),
    );
    writeFileSync(
      packPath,
      `pack.png\nsize: 64, 48\nfilter: Linear, Linear\npma: false\n${placeholder}\nbounds: 0, 0, 64, 48\noffsets: 0, 0, 64, 48\nrotate: 0\n`,
    );

    const withPack = runCli(['explain', '--rig', rigPath, '--motion', motionPath, '--out', outDir, '--atlas-in', packPath]);
    // The report is checked on what the two specs put in it rather than on a
    // count of its sections: a section list is this fixture's shape and would go
    // red the day `explain` grows a block, while the slot and the animation are
    // what the files say and what the report is an account OF.
    const missing = [`setup=${placeholder}`, `${animation}  declared=1s`, `${slot}.rotate`].filter(
      (said) => !withPack.stdout.includes(said),
    );
    say(
      'CLI77_EXPLAIN_READS_A_SIZE_ONLY_SPEC_THROUGH_THE_PACK_ITS_SIZES_WERE_WRITTEN_FOR',
      withPack.status === 0 && withPack.stderr === '' && missing.length === 0,
      `exit=${String(withPack.status)} stderr=${JSON.stringify(withPack.stderr.split('\n')[0])} ` +
        (missing.length === 0
          ? "the report names the slot's setup attachment, the animation and its one track"
          : `the report never printed: ${missing.join(', ')}`),
      'the half of #697 that was reachable and undocumented: the cut resolver has always read `--atlas-in` for ' +
        'every command that goes through it, so this exact run was green before the flag was listed anywhere. ' +
        'It is here as the positive half — a rule that only ever refuses is a rule nobody can tell from a break',
    );

    const withoutPack = runCli(['explain', '--rig', rigPath, '--motion', motionPath, '--out', outDir]);
    /**
     * What the refusal has to say, as a probe list — one sentence per term that
     * is NOT there. The plants below are handed the same function, so what they
     * catch is what the live run is being held to rather than a second reading
     * of it, and every content probe reads rigc's OWN line rather than stderr at
     * large: a term that reaches the screen only inside somebody else's stack
     * trace is not a term the refusal said.
     */
    const refusalFaults = (status: number | null, stderr: string): string[] => {
      const said = stderr.split('\n').find((line) => line.startsWith('rigc explain: ')) ?? '';
      return [
        ...(status === 2 ? [] : [`it exited ${String(status)} rather than 2`]),
        ...(said === '' ? ['it printed no `rigc explain:` line at all'] : []),
        ...(said.includes(`slot "${slot}"`) ? [] : ['it does not name the slot']),
        ...(said.includes(`placeholder "${placeholder}"`) ? [] : ['it does not name the placeholder']),
        ...(said.includes(`wants region "${placeholder}"`) ? [] : ['it does not name the region that was wanted']),
        ...(said.includes('--atlas-in') ? [] : ['it does not name `--atlas-in`, the way this spec reaches art']),
        ...(said.includes('--images') ? [] : ['it does not name `--images`, the other way art reaches a compile']),
        ...(/^\s+at \S+ \(/m.test(stderr) ? ['it carries a stack frame'] : []),
        ...(stderr.includes('Region not found in atlas') ? ["it hands back the runtime's own sentence"] : []),
      ];
    };
    const liveFaults = refusalFaults(withoutPack.status, withoutPack.stderr);
    say(
      'CLI78_A_SPEC_WITH_NO_ART_TO_POSE_IS_REFUSED_BY_NAME_RATHER_THAN_THROWN_THROUGH',
      liveFaults.length === 0,
      probeDetail(
        liveFaults.length === 0,
        liveFaults,
        `exit=${String(withoutPack.status)}, and the refusal names the slot, the placeholder, the region it ` +
          'wanted and both ways art reaches a compile, with no stack frame under it',
        (count) => `${count} thing(s) the refusal owes an author it did not say:`,
      ),
      'the branch point printed the whole bone and timeline dump and then died inside `AtlasAttachmentLoader` at ' +
        'exit 1, on the one input `docs/INGEST.md` §2.0 sends an author to — a runtime exception standing in for ' +
        "rigc's own sentence, which is the first paragraph of CLAUDE.md inverted",
    );

    // CLI78 passing means nothing until the criterion has been seen to fault, so
    // it is handed the shape the branch point actually printed and four
    // abridgements of the live one — each breaking a different term of the
    // sentence and none of them touching the function that reads it.
    const plants: Array<[string, number | null, string]> = [
      [
        'the runtime exception this used to print',
        1,
        `error: Region not found in atlas: ${placeholder} (attachment: ${placeholder})\n` +
          '      at findRegion (node_modules/@esotericsoftware/spine-core/dist/AtlasAttachmentLoader.js:58:23)\n',
      ],
      ['the same refusal at exit 0', 0, withoutPack.stderr],
      [
        'the refusal with its object dropped',
        2,
        withoutPack.stderr.split(`skin "default" slot "${slot}" placeholder "${placeholder}": `).join(''),
      ],
      [
        'the refusal with the region it wanted left vague',
        2,
        withoutPack.stderr.split(`wants region "${placeholder}"`).join('wants a region'),
      ],
      [
        'the refusal with neither remedy named',
        2,
        withoutPack.stderr.split('--atlas-in').join('a pack flag').split('--images').join('a loose-art flag'),
      ],
    ];
    const uncaught = plants.filter(([, status, stderr]) => refusalFaults(status, stderr).length === 0).map(([what]) => what);
    say(
      'CLI79_THE_REFUSAL_CRITERION_FAULTS_THE_RUNTIME_EXCEPTION_AND_EVERY_ABRIDGED_SENTENCE',
      uncaught.length === 0 && liveFaults.length === 0,
      probeDetail(
        uncaught.length === 0 && liveFaults.length === 0,
        [
          ...uncaught.map((what) => `${what} passed the criterion unfaulted`),
          ...(liveFaults.length === 0 ? [] : ['the live refusal itself faulted, so this control cannot be two-sided']),
        ],
        `${plants.length} planted stderr(s) each faulted by name, and the live refusal faulted nothing — the two ` +
          'sides a criterion needs before a green from it means anything',
        (count) => `${count} side(s) of this control did not hold:`,
      ),
      'a criterion assembled out of `includes` is exactly the shape that goes green on a sentence nobody wrote: ' +
        'every plant here leaves the reader intact and breaks the DATA, which is the only way to find out whether ' +
        'the reader reads',
    );

    // Read off `--help` rather than off `FLAG_MEANINGS`, for CLI71's reason — a
    // wording that stops reaching the page has stopped being the UI — and
    // compared against `build`'s own row, because the claim is that this is the
    // SAME flag rather than a second one worded here.
    const atlasInRow = (command: string): string =>
      (runCli([command, '--help']).stdout.split('\n').find((line) => line.startsWith('  --atlas-in ')) ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    const explainRow = atlasInRow('explain');
    const buildRow = atlasInRow('build');
    say(
      'CLI80_EXPLAIN_HELP_LISTS_ATLAS_IN_IN_THE_WORDING_BUILD_PRINTS',
      explainRow !== '' && explainRow === buildRow,
      explainRow === ''
        ? '`explain --help` prints no `--atlas-in` row at all, so the flag is reachable and undocumented'
        : explainRow === buildRow
          ? `both commands print ${JSON.stringify(explainRow.slice(0, 72))}…, one wording for one flag`
          : `explain prints ${JSON.stringify(explainRow.slice(0, 48))}… where build prints ${JSON.stringify(buildRow.slice(0, 48))}…`,
      'the flag worked and no page said so, which for a tool whose messages are its UI is the same as not having ' +
        'it: an agent that cannot see the rig cannot try a flag it has never been shown',
    );

    // The other side of CLI78, on a rig whose art DOES resolve: the pre-check
    // has to be invisible there, and the DEFORM block is the proof the pose it
    // guards actually ran rather than being skipped into a green.
    const withArt = runCli([
      'explain',
      '--rig',
      'gallery/look/rig.json',
      '--motion',
      'gallery/look/motion.json',
      '--out',
      join(artless, 'look-out'),
    ]);
    const deformLines = withArt.stdout.split('\n').filter((line) => line.startsWith('  DEFORM  ')).length;
    say(
      'CLI81_A_RIG_WHOSE_ART_RESOLVES_STILL_POSES_AND_PRINTS_ITS_DEFORM_BLOCK',
      withArt.status === 0 && withArt.stderr === '' && deformLines > 0,
      `exit=${String(withArt.status)} stderr=${JSON.stringify(withArt.stderr.split('\n')[0])} ` +
        `DEFORM key line(s): ${deformLines}`,
      'a check that runs before a pose is one refusal away from refusing every rig in the tree, and the cheapest ' +
        'way for it to be wrong is to be right about a name and wrong about the atlas it reads names out of',
    );
  }

  // --- CLI82-CLI83: the rectangle a turned region occupies, on the line that
  // already says where it is (issue #718) -------------------------------------
  //
  // ⭐ The atlas line prints the DRAWING's size, because that is what an
  // attachment's width and height mean — and a packer that turned the drawing a
  // quarter to fit it wrote `bounds:` in the drawing's orientation too. So
  // neither the report nor the pack stated the rectangle an author has to cut
  // out of the page to measure a part against a rendered frame, and the one
  // place rigc printed it was `A06`'s overlap text, reachable only under
  // `--profile spine-html`. `pageFootprint` has derived that rectangle for every
  // reader of it since issue #579; nothing an author reads said it.
  //
  // 🔒 The pair is what makes either half worth anything, and one pack supplies
  // both sides of `CLI82` on its own: the probe rig's two parts are 12x8 and
  // 6x6, so at `rotate: 90` the first has a footprint `bounds:` does not state
  // and the second has one it does. The rule is therefore measured as an `iff`
  // rather than as "a turned region carries a clause", which is the form that
  // would go quiet the day the clause started printing a restatement.
  //
  // ⚠️ `CLI83` is "no line this repository already quotes moves", in the only
  // form a run holding one version of the tool can state it: on a pack laid flat
  // by the same packer, nothing is appended after the coordinates. Byte identity
  // against the branch point is measurable, but only from outside a run — the
  // landing measures it there, against a `git archive` copy of the branch point.
  {
    const dirs = writeProbeRig();
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const parts = ['block', 'marker'].map((region) => ({ region, absPath: join(dirs.dir, `${region}.png`) }));
    type PackedRegion = ParsedAtlas['regions'][number];
    /** A `--atlas-in` build through one pack: its exit, and its part lines by region name. */
    const buildThrough = (
      pack: ReturnType<typeof turnedPack>,
      out: string,
    ): { status: number | null; stderr: string; stdout: string; lines: Map<string, string> } => {
      const run = runCli([
        'build',
        '--rig',
        dirs.rigPath,
        '--motion',
        motionPath,
        '--out',
        join(dirs.dir, out),
        '--atlas-in',
        pack.atlasPath,
      ]);
      const lines = new Map<string, string>();
      for (const line of run.stdout.split('\n')) {
        const named = /^ {2}\.{2} {6}(\S+) +\d+x\d+ {2}<- /.exec(line);
        if (named) lines.set(named[1], line);
      }
      return { status: run.status, stderr: run.stderr, stdout: run.stdout, lines };
    };
    const regionsOf = (pack: ReturnType<typeof turnedPack>): Map<string, PackedRegion> =>
      new Map(parseAtlasText(readFileSync(pack.atlasPath, 'utf8')).regions.map((r) => [r.name.trim(), r]));
    /**
     * The whole criterion, as one function, so the live line and the forged ones
     * are judged by the same thing rather than by two readings of it: the clause
     * is present exactly where `pageFootprint`'s rectangle is not the one
     * `bounds:` states, and its two numbers are that rectangle's.
     */
    const clauseFaults = (region: PackedRegion, line: string): string[] => {
      const foot = pageFootprint(region);
      const stated = foot.width === region.width && foot.height === region.height;
      const want = `, occupies ${foot.width}x${foot.height}`;
      const name = region.name.trim();
      if (stated) {
        return / occupies \d+x\d+/.test(line)
          ? [`"${name}" occupies the rectangle its own bounds: line states and the report restates it: ${JSON.stringify(line)}`]
          : [];
      }
      return line.endsWith(want)
        ? []
        : [`the line for "${name}" does not end in "${want}": ${JSON.stringify(line)}`];
    };

    const quarter = turnedPack(parts, 90, 90, dirs.dir);
    const quarterRun = buildThrough(quarter, 'out_quarter');
    const quarterRegions = regionsOf(quarter);
    const clauseProbes: string[] = [];
    if (quarterRun.status !== 0) {
      clauseProbes.push(
        `the build through a rotate: 90 pack exited ${String(quarterRun.status)}: ` +
          JSON.stringify(quarterRun.stderr.split('\n')[0]),
      );
    }
    let transposed = 0;
    let untransposed = 0;
    const said: string[] = [];
    for (const [name, region] of quarterRegions) {
      const line = quarterRun.lines.get(name);
      if (line === undefined) {
        clauseProbes.push(`the build printed no part line for "${name}", which the pack declares`);
        continue;
      }
      const foot = pageFootprint(region);
      const differs = foot.width !== region.width || foot.height !== region.height;
      if (differs) transposed++;
      else untransposed++;
      clauseProbes.push(...clauseFaults(region, line));
      said.push(`${name} ${region.width}x${region.height} at rotate ${region.degrees} -> ${line.split('<- ')[1] ?? line}`);
      if (!differs) continue;
      // The plant, aimed at the DATA the criterion reads rather than at the
      // criterion: the same line with the two numbers swapped, and the same line
      // with the clause struck out. Either passing would mean this case is
      // reading the clause's presence and not its content.
      const swapped = line.replace(`, occupies ${foot.width}x${foot.height}`, `, occupies ${foot.height}x${foot.width}`);
      if (clauseFaults(region, swapped).length === 0) {
        clauseProbes.push(`the criterion passes a line whose two numbers are swapped: ${JSON.stringify(swapped)}`);
      }
      const struck = line.replace(/, occupies \d+x\d+$/, '');
      if (clauseFaults(region, struck).length === 0) {
        clauseProbes.push(`the criterion passes a line with the clause struck out: ${JSON.stringify(struck)}`);
      }
    }
    clauseProbes.push(
      ...floorProbes(
        [
          [transposed, 1, `${transposed} region(s) of the pack occupy a rectangle their bounds: line does not state`],
          [untransposed, 1, `${untransposed} turned region(s) of the pack occupy the rectangle it does state`],
        ],
        'one turned region of each kind is what makes this an `iff` rather than a count of clauses — a pack of ' +
          'squares could not tell a right print from a swapped one, and a pack of oblongs could not show the ' +
          'clause staying silent',
      ),
    );
    const clauseHeld = clauseProbes.length === 0;
    say(
      'CLI82_A_TURNED_REGIONS_LINE_CARRIES_THE_RECTANGLE_IT_OCCUPIES_ON_ITS_PAGE',
      clauseHeld,
      probeDetail(
        clauseHeld,
        clauseProbes,
        `${quarterRegions.size} region(s) through a rotate: 90 pack — ${said.join('; ')} — every clause equal to ` +
          `\`pageFootprint\`'s rectangle, present on the ${transposed} whose bounds: line does not state it and ` +
          `absent on the ${untransposed} whose does; the same line with its two numbers swapped, and with the ` +
          'clause struck out, are each refused',
      ),
      'an author holding the pack had neither end of this rectangle: `bounds:` is the kept rectangle in the ' +
        "DRAWING's orientation and the size on the left of this line is the drawing's, so the page rectangle was " +
        'the one quantity a turned region never stated. The numbers are `pageFootprint`\'s rather than a second ' +
        'reading of `degrees`, which is the duplication #579 was filed on — four readers derived this rectangle ' +
        'and two derived it wrongly',
    );

    const flat = turnedPack(parts, 0, 0, dirs.dir);
    const flatRun = buildThrough(flat, 'out_flat');
    const flatProbes: string[] = [];
    if (flatRun.status !== 0) {
      flatProbes.push(
        `the build through a rotate: 0 pack exited ${String(flatRun.status)}: ` +
          JSON.stringify(flatRun.stderr.split('\n')[0]),
      );
    }
    for (const [name, line] of flatRun.lines) {
      if (!/ @ \d+,\d+$/.test(line)) {
        flatProbes.push(`the line for "${name}" carries something after its coordinates: ${JSON.stringify(line)}`);
      }
    }
    if (/ occupies /.test(flatRun.stdout)) {
      flatProbes.push('the build through an unturned pack printed an `occupies` clause somewhere in its report');
    }
    // The pairing, and the half that stops this being a case that would pass on a
    // tool that never learnt to print the clause at all.
    if (![...quarterRun.stdout.split('\n')].some((line) => / occupies \d+x\d+$/.test(line))) {
      flatProbes.push('the turned build printed no `occupies` clause either, so this silence says nothing');
    }
    flatProbes.push(
      ...floorProbes(
        [[flatRun.lines.size, parts.length, `${flatRun.lines.size} part line(s) were read`]],
        'a build whose report this case could not read would be silent for a reason that is not the rule',
      ),
    );
    const flatHeld = flatProbes.length === 0;
    say(
      'CLI83_AN_UNTURNED_REGIONS_LINE_ENDS_WHERE_IT_ALWAYS_DID',
      flatHeld,
      probeDetail(
        flatHeld,
        flatProbes,
        `${flatRun.lines.size} part line(s) through a rotate: 0 pack laid out by the same packer — ` +
          `${[...flatRun.lines.values()].map((line) => line.split('<- ')[1] ?? line).join('; ')} — each ending at ` +
          'its coordinates with nothing appended, and no `occupies` anywhere in that report, while the turned ' +
          'build of the same rig printed one',
      ),
      'the clause is a report line and not an emitted byte, so the thing it must not do is move a line somebody ' +
        'already quotes. Byte identity against the branch point cannot be measured inside a run that holds one ' +
        'version of the tool; what can is that nothing was appended, and the turned build beside it is what ' +
        'stops that passing on a tool that prints the clause nowhere',
    );
  }
}

export { explainArtControls };
