import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { trackedFiles } from '../support/tracked-paths.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expandShippedSet, packageNameOf } from '../support/package-paths.ts';
import {
  SKILL_DESCRIPTION_MAX,
  type SkillFaultKind,
  SKILL_FAULT_KINDS,
  type SkillFault,
  readSkillFrontmatter,
  auditSkillSurface,
} from './agent-skill/surface.ts';
import { type SkillClaimFault, skillClaimTruth, readSkillClaims, SKILL_CLAIM_PROBES, SKILL_CLAIM_BLIND_SPOTS } from './agent-skill/claims.ts';
import {
  type SkillInstallShape,
  SKILL_INSTALL_SHAPES,
  type SkillReferenceForm,
  type SkillShapeReading,
  SKILL_REPO_URL,
  readSkillInstallShapes,
} from './agent-skill/install-shapes.ts';

function runSkillSurfaceSuite(): number {
  console.log('\n── the agent-skill surface: skills/ and .claude-plugin/ (issue #366) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  const surface = auditSkillSurface(root);
  const of = (...kinds: SkillFaultKind[]): SkillFault[] => surface.faults.filter((f) => kinds.includes(f.kind));
  const listed = (faults: SkillFault[]): string => faults.map((f) => `\n          ${f.where}  ${f.what}`).join('');

  // --- SKL01: the derivation floor -------------------------------------------
  // PKG01's argument once more. Which skills, which links, which manifests are all
  // derived, and each can come back empty — a `skills/` that was renamed, a
  // manifest that failed to parse, a link regex that matched nothing — and each of
  // those makes SKL02–SKL04 pass while reading nothing.
  const structural = of('no-skills', 'manifest-absent', 'manifest-unreadable', 'entry-skill-absent');
  // A pointer into docs/ is spelled one of two ways: a relative link, which SKL03
  // resolves in the repository, or since issue #831 a repository URL, which SKL10
  // resolves in every install shape. The floor is on the two together, so a skill
  // surface that moved from one spelling to the other is still required to point
  // somewhere — and one whose reader matched neither is still a fault.
  const intoDocs = surface.links.filter((l) => l.resolved !== null && l.resolved.startsWith('docs/')).length;
  const urls = surface.skills.flatMap((doc) => [...readFileSync(join(root, doc), 'utf8').matchAll(SKILL_REPO_URL)].map((m) => m[1]));
  const urlsIntoDocs = urls.filter((path) => path.startsWith('docs/')).length;
  say(
    'SKL01_THE_SKILL_SCAN_READ_BOTH_MANIFESTS_EVERY_SKILL_AND_THEIR_LINKS',
    structural.length === 0 &&
      surface.skills.length > 0 &&
      surface.manifests.length === 2 &&
      surface.links.length + urls.length > 0 &&
      intoDocs + urlsIntoDocs > 0,
    structural.length > 0
      ? `the surface is not whole:${listed(structural)}`
      : `${surface.skills.length} skill(s) — ${surface.skills.map((s) => basename(dirname(s))).join(', ')} — under ` +
        `plugin "${surface.pluginName}"; both manifests read; ${surface.links.length} relative link(s) and ` +
        `${urls.length} repository URL(s), ${intoDocs + urlsIntoDocs} of them into docs/`,
    'SKL02–SKL04 are scans over a derived list, and every step of the derivation can come back empty; a manifest ' +
      'that did not parse or a skills directory that moved would otherwise report a clean surface',
  );

  // --- SKL02: the frontmatter -------------------------------------------------
  const front = of(
    'skill-without-file',
    'frontmatter-absent',
    'frontmatter-unclosed',
    'name-absent',
    'name-invalid',
    'name-mismatch',
    'description-absent',
    'description-too-long',
  );
  say(
    'SKL02_EVERY_SKILL_CARRIES_THE_FRONTMATTER_THE_SPECIFICATION_REQUIRES',
    front.length === 0,
    front.length === 0
      ? `${surface.skills.length} skill(s) open with \`---\` on line 1, close it, name themselves after their ` +
        `directory in the specification's alphabet, and describe themselves inside ${SKILL_DESCRIPTION_MAX} characters`
      : `${front.length} skill(s) a loader would refuse or misread:${listed(front)}`,
    'a skill with unparseable or absent frontmatter loads with empty metadata — it exists and never triggers — and a ' +
      '`name` that is not the directory name is refused by the specification and re-keyed by Claude Code, so the ' +
      'two fields the whole surface turns on are asserted, not assumed',
  );

  // --- SKL03: the links -------------------------------------------------------
  const dead = of('dead-link', 'manifest-path');
  say(
    'SKL03_EVERY_RELATIVE_LINK_IN_THE_SKILL_SURFACE_RESOLVES_IN_THE_REPOSITORY',
    dead.length === 0,
    dead.length === 0
      ? `${surface.links.length} relative link(s) across ${surface.skills.length} skill(s), and every path the ` +
        'manifests name, resolve to a file or directory in the repository'
      : `${dead.length} pointer(s) resolve to nothing:${listed(dead)}`,
    'a router is nothing but its pointers: a skill that links a guide which is not where it says has told the ' +
      'agent to open a file that does not exist, and the repository is the one place that reads as fine',
  );

  // --- SKL04: the manifests agree ---------------------------------------------
  const manifest = of(
    'manifest-name',
    'manifest-version',
    'marketplace-owner',
    'marketplace-plugins',
    'marketplace-entry',
    'marketplace-root-entry',
  );
  say(
    'SKL04_THE_MANIFESTS_NAME_ONE_PLUGIN_AND_AGREE_WITH_PACKAGE_JSON',
    manifest.length === 0,
    manifest.length === 0
      ? `plugin "${surface.pluginName}" is the entry the marketplace sources at "./", the marketplace names an ` +
        'owner, and no manifest carries a version that package.json does not'
      : `${manifest.length} disagreement(s):${listed(manifest)}`,
    '`/plugin install` reads the marketplace entry and the skill namespace reads plugin.json, so the two names are ' +
      'one fact stated twice; and a `version` written here would be a hand-maintained copy of package.json, which ' +
      'is the class of drift the currency gate exists against',
  );

  // --- SKL05: the planted surfaces --------------------------------------------
  // The reader above, aimed at directories built to be wrong in every way it
  // knows, and at one built to be right. Two-sided like CUR06: a check that
  // stops matching goes silent rather than red, and a check that starts matching
  // good input is the false refusal this file exists against.
  const plant = (label: string, files: Record<string, string>): string => {
    const dir = mkdtempSync(join(harnessTemp(), `rigc-skills-${label}-`));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return dir;
  };
  const broken = plant('broken', {
    'package.json': '{ "name": "probe", "version": "9.9.9" }\n',
    '.claude-plugin/plugin.json': '{ "name": "probe", "version": "1.0.0", "skills": ["./skills/", "./nowhere/"] }\n',
    '.claude-plugin/marketplace.json':
      '{ "name": "Probe Market", "plugins": [ { "name": "other", "source": "./" }, ' +
      '{ "name": "gone", "source": "./missing" }, { "name": "Bad Name", "source": 42 } ] }\n',
    'skills/probe/SKILL.md': '---\nname: not-probe\n---\n\nSee [the guide](../../docs/NOWHERE.md).\n',
    'skills/hollow/.keep': '',
    'skills/late/SKILL.md': '\n---\nname: late\ndescription: opens on line 2\n---\n',
    'skills/open/SKILL.md': '---\nname: open\ndescription: never closes\n',
    'skills/Bad_Name/SKILL.md': '---\nname: Bad_Name\ndescription: uppercase and an underscore\n---\n',
    'skills/long/SKILL.md': `---\nname: long\ndescription: ${'x'.repeat(SKILL_DESCRIPTION_MAX + 1)}\n---\n`,
    'skills/nameless/SKILL.md': '---\ndescription: has no name\n---\n',
  });
  const empty = plant('empty', {
    '.claude-plugin/plugin.json': '{ "name": "probe" }\n',
    '.claude-plugin/marketplace.json': 'not json\n',
  });
  const bare = plant('bare', {
    '.claude-plugin/marketplace.json': '{ "name": "bare", "owner": { "name": "somebody" }, "plugins": [] }\n',
  });
  const clean = plant('clean', {
    'package.json': '{ "name": "probe", "version": "9.9.9" }\n',
    'README.md': '# probe\n',
    '.claude-plugin/plugin.json': '{ "name": "probe" }\n',
    '.claude-plugin/marketplace.json':
      '{ "name": "probe", "owner": { "name": "somebody" }, "plugins": [ { "name": "probe", "source": "./" } ] }\n',
    'skills/probe/SKILL.md':
      '---\nname: probe\ndescription: >\n  A folded description,\n  over two lines.\nlicense: MIT\n---\n\n' +
      'See [the readme](../../README.md).\n',
  });
  const planted = [broken, empty, bare].flatMap((dir) => auditSkillSurface(dir).faults);
  const seen = new Set(planted.map((f) => f.kind));
  const missed = SKILL_FAULT_KINDS.filter((kind) => !seen.has(kind));
  const cleanFaults = auditSkillSurface(clean).faults;
  const folded = readSkillFrontmatter(readFileSync(join(clean, 'skills/probe/SKILL.md'), 'utf8')).fields.get(
    'description',
  );
  const foldedRight = folded === 'A folded description, over two lines.';
  say(
    'SKL05_A_PLANTED_SURFACE_FAULTS_IN_EVERY_WAY_THIS_GATE_READS_AND_A_CLEAN_ONE_IN_NONE',
    missed.length === 0 && cleanFaults.length === 0 && foldedRight,
    missed.length > 0
      ? `planted defects the reader did NOT fault: ${missed.join(', ')}`
      : cleanFaults.length > 0
        ? `a correct surface was refused:${listed(cleanFaults)}`
        : !foldedRight
          ? `a folded description read as ${JSON.stringify(folded ?? null)}`
          : `${planted.length} fault(s) across three planted surfaces cover all ${SKILL_FAULT_KINDS.length} kinds this ` +
            'reader knows, a correct surface produces none, and a description folded over two lines reads as its text',
    'a gate nobody has seen fail is not a gate: every refusal above is exercised on input built to trigger it, and ' +
      'the clean surface is the positive control that keeps the reader from refusing what the specification allows',
  );

  // --- SKL06: the body scan's derivation floor -------------------------------
  // SKL01's argument about the same surface one layer in. Every quantity SKL07
  // and SKL08 read is derived and each can come back empty — a `docs/` that moved
  // and so has no sections, a usage banner that stopped printing its commands, a
  // reference form that no longer matches the way these files spell it — and each
  // of those makes the two cases below pass over text they never read.
  const truth = skillClaimTruth(root);
  const bodies = surface.skills.map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const claims = readSkillClaims(bodies, truth);
  const claimSites = (limb: string): number => claims.sites.get(limb) ?? 0;
  const thinForms = ['assertion reference', 'section reference', 'command', 'flag', 'negative verdict'].filter(
    (limb) => claimSites(limb) === 0,
  );
  say(
    'SKL06_THE_SKILL_BODY_SCAN_READ_THE_REGISTRY_THE_SECTIONS_THE_COMMANDS_AND_EVERY_SKILL',
    bodies.length > 0 &&
      bodies.every((body) => body.text.trim() !== '') &&
      truth.names.size > 0 &&
      truth.commands.size > 0 &&
      truth.flags.size > 0 &&
      [...truth.sections.values()].some((numbers) => numbers.size > 0) &&
      thinForms.length === 0,
    thinForms.length > 0
      ? `${thinForms.length} form(s) matched nothing across ${bodies.length} skill(s): ${thinForms.join(', ')}`
      : `${bodies.length} skill body(ies) read against ${truth.names.size} registry rule(s), ` +
        `${truth.commands.size} command(s), ${truth.flags.size} flag(s) and ${truth.sections.size} page(s) of headings — ` +
        `${claimSites('assertion reference')} rule mention(s), ${claimSites('section reference')} section ` +
        `reference(s), ${claimSites('command')} command mention(s), ${claimSites('flag')} flag mention(s) and ${claimSites('negative verdict')} ` +
        'negative verdict(s)',
    'each figure below is a count of what a form matched, and a form that has stopped matching the way these files ' +
      'are written goes SILENT rather than red; the negative-verdict floor is the sharpest of the five, because one ' +
      'unanchored sentence is the whole of what issue #673 found',
  );

  // --- SKL07: every reference a skill makes resolves --------------------------
  const unresolved = claims.faults.filter((f) => f.kind !== 'verdict');
  const claimListed = (faults: SkillClaimFault[]): string =>
    faults.map((f) => `\n          ${f.where}  ${f.what}`).join('');
  say(
    'SKL07_EVERY_RULE_SECTION_AND_COMMAND_A_SKILL_NAMES_RESOLVES_IN_THE_TOOL',
    unresolved.length === 0,
    unresolved.length === 0
      ? `${claimSites('assertion reference')} rule mention(s), ${claimSites('section reference')} \`§N.M\` ` +
        `reference(s), ${claimSites('command')} command spelling(s) and ${claimSites('flag')} \`--flag\` ` +
        `spelling(s) across ${bodies.length} skill(s) all resolve — the rules against the registry, the sections ` +
        'against the headings of the page each sentence names, the commands and flags against rigc\'s own usage and `--help`'
      : `${unresolved.length} reference(s) resolve to nothing:${claimListed(unresolved)}`,
    'a skill is read by an agent that cannot open a second window: a renamed rule, a renumbered section or a ' +
      'command or flag that never existed sends it to look for something that is not there, and the repository — where the ' +
      'reader knows what was meant — is the one place that reads as fine',
  );

  // --- SKL08: a verdict the registry can be held against ----------------------
  const unanchored = claims.faults.filter((f) => f.kind === 'verdict');
  say(
    'SKL08_A_SKILL_THAT_SAYS_NOTHING_MEASURES_THIS_NAMES_THE_RULE_IT_IS_SPEAKING_ABOUT',
    unanchored.length === 0,
    unanchored.length === 0
      ? `${claimSites('negative verdict')} negative verdict(s) across ${bodies.length} skill(s), each naming a rule ` +
        `the registry's ${truth.names.size} hold — the form this file can check, and \`SKL09\` measures the four ` +
        'kinds of staleness it cannot see'
      : `${unanchored.length} verdict(s) the registry contradicts or cannot be held against:${claimListed(unanchored)}`,
    'whether a claim is TRUE is not readable here, so the blanket form is what is refused: a sentence saying the ' +
      'toolchain measures nothing about X, with no rule named, cannot be compared against anything — which is ' +
      'exactly how `skills/face` went on telling agents that a folded mesh gates green for the two months after ' +
      '`A39_DEFORM_KEEPS_TRIANGLE_WINDING` began refusing one',
  );

  // --- SKL09: the reader on the sentences that shipped ------------------------
  // #673's rows in both spellings, and the two halves are two different claims:
  // the first that the defect faults and its repair does not, the second that the
  // rows this reader CANNOT read are silent in both spellings. The second is what
  // keeps the blind-spot list above from being prose nobody measures.
  const probeFile = 'skills/probe/SKILL.md';
  const probeHead = '---\nname: probe\ndescription: a planted skill body\n---\n\n';
  const probeLine = probeHead.split('\n').length;
  const readProbe = (body: string): SkillClaimFault[] =>
    readSkillClaims([{ path: probeFile, text: `${probeHead}${body}\n` }], truth).faults;
  const probeRows = SKILL_CLAIM_PROBES.map((probe) => {
    const stale = readProbe(probe.stale);
    const clean = readProbe(probe.clean);
    const located = stale.every((fault) => fault.where === `${probeFile}:${String(probeLine)}`);
    return { probe, stale, clean, ok: stale.length > 0 && located && clean.length === 0 };
  });
  const blindRows = SKILL_CLAIM_BLIND_SPOTS.map((probe) => {
    const stale = readProbe(probe.stale);
    const clean = readProbe(probe.clean);
    return { probe, stale, clean, ok: stale.length === 0 && clean.length === 0 };
  });
  const brokenProbes = probeRows.filter((row) => !row.ok);
  const brokenBlind = blindRows.filter((row) => !row.ok);
  say(
    'SKL09_THE_SENTENCES_THAT_SHIPPED_FAULT_THEIR_REPAIRS_DO_NOT_AND_THE_ROWS_THIS_READER_CANNOT_SEE_ARE_SILENT_IN_BOTH',
    brokenProbes.length === 0 && brokenBlind.length === 0,
    brokenProbes.length > 0
      ? brokenProbes
          .map(
            (row) =>
              `${row.probe.row}: the shipped sentence faulted ${row.stale.length} time(s) ` +
              `(${row.stale.map((f) => f.where).join(', ') || 'nowhere'}, and line ${String(probeLine)} is where it ` +
              `was planted) and its repair faulted ${row.clean.length} time(s)`,
          )
          .join('\n          ')
      : brokenBlind.length > 0
        ? brokenBlind
            .map(
              (row) =>
                `${row.probe.row} is listed as unreadable and the reader answered: ${row.stale.length} fault(s) on ` +
                `the shipped sentence, ${row.clean.length} on its repair`,
            )
            .join('\n          ')
        : `${probeRows.length} row(s) this reader sees fault on the sentence that shipped — ` +
          `${probeRows.reduce((n, row) => n + row.stale.length, 0)} fault(s), each naming the planted file and ` +
          `line ${String(probeLine)} — and none on the repair; ${blindRows.length} row(s) it cannot see are silent ` +
          'in both spellings, which is what makes the four blind spots a measurement instead of a comment',
    'a gate nobody has seen fail is not a gate, and a gate whose REACH nobody has measured is a gate that grows a ' +
      'comment instead of a case: the second half goes red the day a widening makes a blind spot readable, so the ' +
      'list above cannot quietly stop being true',
  );


  // --- SKL10: every guide reference resolves in every install shape ---------
  // SKL03's question asked of the three shapes it cannot see. The shipped set is
  // PKG02's own derivation, so the package the shapes are built around is the
  // one npm would install and not a copy of the repository.
  const allowlist = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files?: string[] }).files ?? [];
  const { shipped: shippedSet, unreadable: unexpanded } = expandShippedSet(root, allowlist);
  const trackedSet = new Set(trackedFiles(root));
  const packageName = packageNameOf(root);
  const shapes = readSkillInstallShapes(root, surface.skills, shippedSet, trackedSet, packageName);
  const perSkill = new Map(surface.skills.map((doc) => [doc, shapes.references.filter((r) => r.where.startsWith(`${doc}:`)).length]));
  const unreferenced = [...perSkill].filter(([, n]) => n === 0).map(([doc]) => doc);
  const shapeFloor = [
    ...(unexpanded.length > 0 ? [`the shipped set did not expand: ${unexpanded.join('; ')}`] : []),
    ...(surface.skills.length === 0 ? ['no skill was read'] : []),
    ...unreferenced.map((doc) => `${doc} makes no guide reference in any form this reader knows, so nothing about it was measured`),
  ];
  const shapeProbes = [...shapeFloor, ...shapes.faults];
  const shapesHeld = shapeProbes.length === 0;
  const byForm = (form: SkillReferenceForm): number => shapes.references.filter((r) => r.form === form).length;
  say(
    'SKL10_EVERY_GUIDE_REFERENCE_A_SKILL_MAKES_RESOLVES_IN_ALL_FOUR_INSTALL_SHAPES',
    shapesHeld,
    probeDetail(
      shapesHeld,
      shapeProbes,
      `${shapes.references.length} reference(s) across ${surface.skills.length} skill(s) — ${byForm('relative link')} ` +
        `relative link(s), ${byForm('repository URL')} repository URL(s), ${byForm('package path')} package path(s), ` +
        `${byForm('plugin path')} plugin path(s) — resolve in each of ` +
        SKILL_INSTALL_SHAPES.map((shape) => `the ${shape} (${String(shapes.resolved.get(shape) ?? 0)})`).join(', ') +
        `, with each folder installed alone beside a package of ${shippedSet.size} shipped file(s)`,
      (n) =>
        `${n} fault(s) over ${shapes.references.length} reference(s), which resolve ` +
        SKILL_INSTALL_SHAPES.map((shape) => `${String(shapes.resolved.get(shape) ?? 0)} in the ${shape}`).join(', ') +
        ` (${shapes.physical} of the relative links open in the symlinked folder only when \`..\` is resolved ` +
        'through the link):',
    ),
    'issue #831: every guide link was `../../docs/…`, which resolves in the repository and in no folder a host other ' +
      'than Claude Code installs — so SKL03 read green over a router whose every pointer was dead where three of the ' +
      'four hosts would read it',
  );

  // --- SKL11: the shapes, planted --------------------------------------------
  // A planted package through the same reader: each defect is one line, in its
  // own skill, and is required to fault in exactly the shapes it breaks — the
  // climbing link in the two installed shapes and nowhere else, which is the
  // whole of the difference between this reader and SKL03's.
  const plantRoot = mkdtempSync(join(harnessTemp(), 'rigc-skill-shape-plant-'));
  const plantFiles: Record<string, string> = {
    'README.md': '# probe\n',
    'docs/GUIDE.md': '# a shipped guide\n',
    'docs/UNSHIPPED.md': '# a guide the package leaves out\n',
    'skills/climbs/SKILL.md': '---\nname: climbs\ndescription: x\n---\n\n[GUIDE.md](../../docs/GUIDE.md)\n',
    'skills/unshipped/SKILL.md': `---\nname: unshipped\ndescription: x\n---\n\n\`node_modules/${packageName}/docs/UNSHIPPED.md\`\n`,
    'skills/deadurl/SKILL.md':
      '---\nname: deadurl\ndescription: x\n---\n\n[GUIDE.md](https://github.com/rig-c/core/blob/main/docs/NOWHERE.md)\n',
    'skills/deadplugin/SKILL.md': '---\nname: deadplugin\ndescription: x\n---\n\n`${CLAUDE_PLUGIN_ROOT}/docs/NOWHERE.md`\n',
    'skills/clean/SKILL.md':
      '---\nname: clean\ndescription: x\n---\n\n[GUIDE.md](https://github.com/rig-c/core/blob/main/docs/GUIDE.md), ' +
      `installed at \`node_modules/${packageName}/docs/GUIDE.md\` and in the plugin at \`\${CLAUDE_PLUGIN_ROOT}/docs/\`, ` +
      'beside [a file of its own](notes.md).\n',
    'skills/clean/notes.md': 'notes\n',
  };
  for (const [path, text] of Object.entries(plantFiles)) {
    mkdirSync(join(plantRoot, dirname(path)), { recursive: true });
    writeFileSync(join(plantRoot, path), text);
  }
  const plantTracked = new Set(Object.keys(plantFiles));
  const plantShipped = new Set([...plantTracked].filter((path) => path !== 'docs/UNSHIPPED.md'));
  const plantedSkill = (name: string): SkillShapeReading => readSkillInstallShapes(plantRoot, [`skills/${name}/SKILL.md`], plantShipped, plantTracked, packageName);
  const expectShapes: Array<[string, SkillInstallShape[]]> = [
    ['climbs', ['bare folder', 'symlinked folder']],
    ['unshipped', SKILL_INSTALL_SHAPES],
    ['deadurl', SKILL_INSTALL_SHAPES],
    ['deadplugin', SKILL_INSTALL_SHAPES],
    ['clean', []],
  ];
  const plantProbes: string[] = [];
  let plantFaults = 0;
  let climbPhysical = 0;
  for (const [name, broken] of expectShapes) {
    const reading = plantedSkill(name);
    plantFaults += reading.faults.length;
    if (name === 'climbs') climbPhysical = reading.physical;
    if (reading.references.length !== (name === 'clean' ? 4 : 1)) {
      plantProbes.push(`skills/${name} was read as ${reading.references.length} reference(s)`);
    }
    for (const shape of SKILL_INSTALL_SHAPES) {
      const faulted = reading.faults.some((f) => f.endsWith(`in the ${shape}`));
      if (faulted !== broken.includes(shape)) {
        plantProbes.push(`skills/${name} ${faulted ? 'faulted' : 'did not fault'} in the ${shape}`);
      }
    }
  }
  rmSync(plantRoot, { recursive: true, force: true });
  const plantHeld = plantProbes.length === 0;
  say(
    'SKL11_A_CLIMBING_LINK_AN_UNSHIPPED_GUIDE_AND_A_DEAD_URL_FAULT_IN_THE_SHAPES_THEY_BREAK_AND_A_CLEAN_SKILL_IN_NONE',
    plantHeld,
    probeDetail(
      plantHeld,
      plantProbes,
      `${plantFaults} fault(s) over five planted skills, each in exactly the shapes its defect breaks: ` +
        '`../../docs/GUIDE.md` in the bare and the symlinked folder and in neither the repository nor the package as a plugin; a package ' +
        'path to a guide `files` leaves out, a repository URL to no file and a plugin path to no file in all four; ' +
        `and none on a skill using each form correctly. The climbing link opens ${climbPhysical} time(s) through the ` +
        'symlink when `..` is resolved physically, which is why the logical reading is the one held',
    ),
    'a gate nobody has seen fail is not a gate, and this one is two-sided on purpose: a climbing link that faulted ' +
      'in the repository would be SKL03 again, and one that did not fault in the installed shapes would be the defect',
  );

  // --- SKL12: names that survive a flat directory -----------------------------
  // `.agents/skills/` has no namespace, so a skill called `motion` beside
  // somebody else's `motion` is a coin toss — Codex lists both, Gemini CLI takes
  // the higher-precedence one — and the entry skill's routing table, which names
  // skills by that bare word, points at whichever won. Every skill carries the
  // plugin's name, every own skill the router hands an agent is a skill that ships,
  // and every sibling package row (`| The request is… | Tool | Skill |`) routes
  // `@rig-c/<sub>` to `rig-<sub>` (issue #1672).
  const namingFaults = (skillDocs: string[], plugin: string | null, router: string | null): { faults: string[]; routed: number; siblingRouted: number } => {
    const faults: string[] = [];
    const names = skillDocs.map((doc) => basename(dirname(doc)));
    if (plugin === null) faults.push('no plugin name to hold the skill names to');
    for (const name of names) {
      if (plugin !== null && name !== plugin && !name.startsWith(`${plugin}-`)) {
        faults.push(`skills/${name} is not "${plugin}" and does not start with "${plugin}-", so in a flat skills directory it is anybody's ${name}`);
      }
    }
    let routed = 0;
    let siblingRouted = 0;
    if (router === null) {
      faults.push('the entry skill could not be read, so no routed name was checked');
      return { faults, routed, siblingRouted };
    }
    const SIBLING_ROW_CONTRACTS: Readonly<Record<string, { required: readonly string[]; forbidden: readonly string[] }>> = {
      'rig-parts': { required: ['See-through', 'painting'], forbidden: ['loose PNGs'] },
      'rig-pose': { required: ['body-18', 'retarget'], forbidden: ['chainfit', 'rigc pose'] },
      'rig-review': { required: ['person', 'feedback'], forbidden: ['rigc review'] },
      'rig-play': { required: ['skeleton.model.json', 'DOM'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-pixi': { required: ['skeleton.model.json', 'PixiJS 8'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-phaser': { required: ['skeleton.model.json', 'Phaser 4.2+'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-three': { required: ['skeleton.model.json', 'Three.js'], forbidden: ['Spine pair', 'skeleton.json'] },
    };
    let column = -1;
    let toolColumn = -1;
    router.split('\n').forEach((line, i) => {
      if (!line.startsWith('|')) {
        column = -1;
        toolColumn = -1;
        return;
      }
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      if (column === -1) {
        column = cells.indexOf('Skill');
        toolColumn = cells.indexOf('Tool');
        return;
      }
      const named = /^`([^`]+)`$/.exec(cells[column] ?? '')?.[1];
      if (named === undefined) return;
      if (toolColumn !== -1) {
        siblingRouted += 1;
        const pkgSub = /`@rig-c\/([a-z0-9-]+)`/.exec(cells[toolColumn] ?? '')?.[1];
        const expected = pkgSub === undefined ? null : `rig-${pkgSub}`;
        if (expected === null || named !== expected) {
          faults.push(
            `the router's line ${i + 1} routes tool ${cells[toolColumn] ?? '(none)'} to skill \`${named}\`, where ${expected === null ? 'a `@rig-c/<name>` tool cell' : `\`${expected}\``} was required`,
          );
          return;
        }
        const requestCell = cells[0] ?? '';
        const contract = SIBLING_ROW_CONTRACTS[named];
        if (contract !== undefined) {
          for (const reqTerm of contract.required) {
            if (!requestCell.includes(reqTerm)) {
              faults.push(`the router's line ${i + 1} for \`${named}\` omits required frontmatter term ${JSON.stringify(reqTerm)}: ${JSON.stringify(requestCell)}`);
            }
          }
          for (const badTerm of contract.forbidden) {
            if (requestCell.includes(badTerm)) {
              faults.push(`the router's line ${i + 1} for \`${named}\` contains forbidden conflation ${JSON.stringify(badTerm)}: ${JSON.stringify(requestCell)}`);
            }
          }
        }
        return;
      }
      routed += 1;
      if (!names.includes(named)) faults.push(`the router's line ${i + 1} sends an agent to skill \`${named}\`, and no skill of that name ships`);
    });
    if (routed === 0) faults.push('the entry skill\'s routing table named no skill, so the router\'s pointers were not read');
    return { faults, routed, siblingRouted };
  };
  const entryDoc = surface.pluginName === null ? null : join(root, 'skills', surface.pluginName, 'SKILL.md');
  const naming = namingFaults(surface.skills, surface.pluginName, entryDoc !== null && existsSync(entryDoc) ? readFileSync(entryDoc, 'utf8') : null);
  const table = '| The request is… | Open | Skill |\n| --- | --- | --- |\n';
  const siblingTable = '\n| The request is… | Tool | Skill |\n| --- | --- | --- |\n';
  const namingPlants: Array<[string, string[], string, number]> = [
    ['a bare name', ['skills/probe/SKILL.md', 'skills/motion/SKILL.md'], `${table}| a move | x | \`motion\` |\n`, 1],
    ['a routed name that does not ship', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-moves\` |\n`, 1],
    ['a table that routes nowhere', ['skills/probe/SKILL.md'], `${table}| a person | x | — |\n`, 1],
    ['a sibling row whose skill does not match its @rig-c/<name> tool', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| Turn one painting and See-through into a rig | \`@rig-c/parts\` | \`parts\` |\n`, 1],
    ['a sibling row that conflates rig-pose with chainfit', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| retarget a body-18 pose (chainfit) | \`@rig-c/pose\` | \`rig-pose\` |\n`, 1],
    ['a clean surface', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| Turn one painting and See-through into a rig | \`@rig-c/parts\` | \`rig-parts\` |\n`, 0],
  ];
  const namingProbes = [
    ...naming.faults,
    ...(naming.siblingRouted < 7 ? [`the entry skill's sibling routing table named ${naming.siblingRouted} sibling skill(s); at least 7 were required`] : []),
  ];
  for (const [label, docs, router, expected] of namingPlants) {
    const got = namingFaults(docs, 'probe', router).faults.length;
    if (got !== expected) namingProbes.push(`the plant "${label}" produced ${got} fault(s); ${expected} was required`);
  }
  const namingHeld = namingProbes.length === 0;
  say(
    'SKL12_EVERY_SKILL_CARRIES_THE_PLUGIN_NAME_AND_EVERY_SKILL_THE_ROUTER_NAMES_SHIPS',
    namingHeld,
    probeDetail(
      namingHeld,
      namingProbes,
      `${surface.skills.length} skill(s) named "${surface.pluginName ?? ''}" or "${surface.pluginName ?? ''}-…", the ` +
        `entry skill's guide table routes to ${naming.routed} of them by name (each one that ships) and its sibling ` +
        `table routes ${naming.siblingRouted} \`@rig-c/<name>\` tool(s) to \`rig-<name>\` with their frontmatter domain terms and no core-command conflation; six planted surfaces — ` +
        'a bare name, a routed name that does not ship, a table routing nowhere, a mismatched sibling skill, a conflated sibling description, and a clean one — fault 1, 1, 1, 1, 1 and 0 times',
    ),
    'issues #831, #1672: `face`, `motion`, `rigging` and `ingest` are namespaced under the Claude plugin and bare everywhere ' +
      'else, and the router named them by the bare word — a pointer that resolves to whatever else is installed under it',
  );
  return bad;
}

export { runSkillSurfaceSuite };
