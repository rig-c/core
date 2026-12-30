import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { compile } from '../../../src/compile.ts';
import { Skeleton, Physics, AtlasAttachmentLoader, TextureAtlas, SkeletonJson } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { optsForFixture, ARTICULATED } from '../../support/legacy-fixtures.ts';
import { runCli } from '../../support/run-cli.ts';
import type { createContext } from './context.ts';
import type { runNames, NamedBuild } from './attachment-names.ts';

export function runDefaultPresence(
  { say }: ReturnType<typeof createContext>,
  { namedBuild, buildRows, namedQuad }: ReturnType<typeof runNames>,
): void {
  // --- PS179–PS184: a `default` skin exactly when the spec has one (issue #801) --
  //
  // 🔬 **Measured on the branch point.** An editor export of a rig whose art is
  // all in named skins declares NO `default` skin — 4.3.26 took `skins: [default,
  // alt, base]` with `default` empty and gave back `[alt, base]` — and `compile`
  // wrote one unconditionally, so `ingest → build` of such an export read
  // `attachments.skins 1/2` against it. spine-core takes both spellings alike:
  // `SkeletonData.defaultSkin` is null or an empty skin, and neither fills a
  // slot. So the rule is the spec's: `default` is emitted when `skins` carries the
  // key or a manifest part files its states under it, and never otherwise.
  /** The emitted `skins` array's names, off the file — `[]` for a refused build. */
  const emittedSkinNames = (build: NamedBuild): string[] =>
    build.skeletonText === '' ? [] : (JSON.parse(build.skeletonText) as { skins: Array<{ name: string }> }).skins.map((s) => s.name);
  /** The attachment each slot shows with no skin set and under `skin`, off the runtime — or why it would not pose. */
  const posedUnder = (build: NamedBuild, skin: string): { defaultSkin: string | null; bare: Record<string, string | null>; worn: Record<string, string | null> } | string => {
    try {
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(build.atlasText))).readSkeletonData(JSON.parse(build.skeletonText));
      const read = (worn: string | null): Record<string, string | null> => {
        const skeleton = new Skeleton(data);
        if (worn !== null) skeleton.setSkin(worn);
        skeleton.setupPose();
        skeleton.updateWorldTransform(Physics.update);
        return Object.fromEntries(skeleton.slots.map((slot) => [slot.data.name, slot.pose.attachment?.name ?? null]));
      };
      return { defaultSkin: data.defaultSkin === null ? null : data.defaultSkin.name, bare: read(null), worn: read(skin) };
    } catch (err) {
      return `it did not pose: ${(err as Error).message}`;
    }
  };
  /** The probe's two slots filled by two NAMED skins and nothing else — `extra` merged over the skins. */
  const namedOnlySkins = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    base: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png' } } },
    alt: { marker: { marker: { image: 'marker.png', x: 2 } } },
    ...extra,
  });

  // -- PS179: no `default` in the spec, none in the file --------------------
  const noDefault = namedBuild(writeProbeRig({ skins: namedOnlySkins() }));
  const noDefaultPose = noDefault.refused === null ? posedUnder(noDefault, 'base') : 'not built';
  const noDefaultProbes = [
    ...buildRows(noDefault, 'the named-skins-only rig'),
    ...(emittedSkinNames(noDefault).includes('default') ? [`the file declares skins [${emittedSkinNames(noDefault).join(', ')}], and the spec states no "default"`] : []),
    ...(typeof noDefaultPose === 'string'
      ? [noDefaultPose]
      : [
          ...(noDefaultPose.defaultSkin === null ? [] : [`SkeletonData.defaultSkin is "${noDefaultPose.defaultSkin}", not null`]),
          ...(noDefaultPose.bare.block === null ? [] : [`with no skin set slot "block" shows ${JSON.stringify(noDefaultPose.bare.block)}, and no skin a slot can read fills it`]),
          ...(noDefaultPose.worn.block === 'block' ? [] : [`under skin "base" slot "block" shows ${JSON.stringify(noDefaultPose.worn.block)}, not "block"`]),
        ]),
  ];
  const noDefaultHeld = noDefaultProbes.length === 0;
  say(
    'PS179_A_RIG_WITH_NO_DEFAULT_SKIN_BUILDS_GREEN_AND_ITS_FILE_DECLARES_NONE',
    noDefaultHeld,
    probeDetail(
      noDefaultHeld,
      noDefaultProbes,
      `two named skins and no "default": ${noDefault.gate?.passed.length ?? 0} assertion(s) green, the file declares ` +
        `skins [${emittedSkinNames(noDefault).join(', ')}], spine-core loads defaultSkin null, and the setup pose ` +
        `shows nothing with no skin set and "block" under "base"`,
      (count) => `${count} thing(s) the default skin was not absent from:`,
    ),
    'the shape an editor export of a multi-skin character has, and the one a rebuild of it has to reproduce. The ' +
      'branch point wrote an empty `default` into this file on its own — a value no spec stated — so every rebuild ' +
      'of such an export differed from it by one skin',
  );

  // -- PS180: an empty `default` the spec states is emitted, empty ----------
  const emptyDefault = namedBuild(writeProbeRig({ skins: { default: {}, ...namedOnlySkins() } }));
  const emptyEntry =
    emptyDefault.skeletonText === ''
      ? undefined
      : (JSON.parse(emptyDefault.skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> }).skins[0];
  const emptyProbes = [
    ...buildRows(emptyDefault, 'the rig stating an empty default'),
    ...(emptyEntry?.name === 'default' && Object.keys(emptyEntry.attachments).length === 0
      ? []
      : [`the file's first skin is ${JSON.stringify(emptyEntry?.name ?? null)} with ${Object.keys(emptyEntry?.attachments ?? {}).length} slot(s), and the spec states an empty "default"`]),
  ];
  const emptyHeld = emptyProbes.length === 0;
  say(
    'PS180_AN_EMPTY_DEFAULT_SKIN_THE_SPEC_STATES_IS_EMITTED_FIRST_AND_EMPTY',
    emptyHeld,
    probeDetail(
      emptyHeld,
      emptyProbes,
      `\`"default": {}\` beside the same two named skins emits skins [${emittedSkinNames(emptyDefault).join(', ')}], the default first and filling no slot`,
      (count) => `${count} thing(s) the stated empty default did not keep:`,
    ),
    'the twin of PS179, and the reason the rule is "when the spec has one" rather than "when it holds art": a file ' +
      'that states an empty default — the JSON can — ingests to a spec that states one, and its rebuild must write it back',
  );

  // -- PS181: attachments filed under `default` emit it — spec or manifest --
  const filledDefault = namedBuild(writeProbeRig());
  const filledEntry =
    filledDefault.skeletonText === ''
      ? undefined
      : (JSON.parse(filledDefault.skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> }).skins[0];
  const manifestOnly = JSON.parse(compile(optsForFixture(ARTICULATED)).skeletonText) as { skins: Array<{ name: string; attachments: Record<string, unknown> }> };
  const manifestSpec = JSON.parse(readFileSync(ARTICULATED.rigPath, 'utf8')) as { skins?: unknown };
  const filledProbes = [
    ...buildRows(filledDefault, 'the probe rig'),
    ...(filledEntry?.name === 'default' && Object.keys(filledEntry.attachments).length === 2
      ? []
      : [`the probe's first skin is ${JSON.stringify(filledEntry?.name ?? null)} over ${Object.keys(filledEntry?.attachments ?? {}).length} slot(s), and its spec files both slots under "default"`]),
    ...(manifestSpec.skins === undefined ? [] : [`${ARTICULATED.rig}'s rig spec states \`skins\`, so it no longer measures the manifest-only path`]),
    ...(manifestOnly.skins[0]?.name === 'default' && Object.keys(manifestOnly.skins[0].attachments).length > 0
      ? []
      : [`${ARTICULATED.rig} files its parts under no skin the spec names, and its first skin is ${JSON.stringify(manifestOnly.skins[0]?.name ?? null)}`]),
  ];
  const filledHeld = filledProbes.length === 0;
  say(
    'PS181_ATTACHMENTS_FILED_UNDER_DEFAULT_BY_THE_SPEC_OR_BY_A_MANIFEST_PART_EMIT_IT',
    filledHeld,
    probeDetail(
      filledHeld,
      filledProbes,
      `the probe's spec files 2 slot(s) under "default" and the file's first skin is that; ${ARTICULATED.rig} states no ` +
        `\`skins\` at all and its manifest parts emit "default" over ${Object.keys(manifestOnly.skins[0]?.attachments ?? {}).length} slot(s)`,
      (count) => `${count} thing(s) the filled default skin lost:`,
    ),
    'the positive control: a rule that dropped the default skin whenever the spec map lacked the key would pass PS179 ' +
      'and empty every manifest rig — whose parts are filed under "default" by the compiler, not by a skins map',
  );

  // -- PS182: a setup attachment only a named skin fills still gates --------
  const setupNamed = namedBuild(writeProbeRig({ skins: namedOnlySkins() }));
  const ghostDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'ghost' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
    skins: namedOnlySkins(),
  });
  const ghost = namedBuild(ghostDirs);
  const setupProbes = [
    ...buildRows(setupNamed, 'the rig whose "marker" setup pose only skin "alt" and "base" fill'),
    ...(ghost.refused !== null && ghost.refused.includes('setup attachment "ghost" for slot "block" is not one of [block]')
      ? []
      : [`a setup pose naming "ghost", which no skin fills, was not refused by name: ${ghost.refused ?? 'it compiled'}`]),
  ];
  const setupHeld = setupProbes.length === 0;
  say(
    'PS182_A_SETUP_ATTACHMENT_ONLY_A_NAMED_SKIN_FILLS_STILL_GATES_WITH_NO_DEFAULT_SKIN',
    setupHeld,
    probeDetail(
      setupHeld,
      setupProbes,
      `slot "block" shows "block" in the setup pose, which only skin "base" fills, and the rig builds green with ` +
        `${setupNamed.gate?.passed.length ?? 0} assertion(s); naming "ghost" instead is refused by the compiler: ${ghost.refused ?? ''}`,
      (count) => `${count} thing(s) the setup pose check lost with the default skin:`,
    ),
    'the card\'s second open question, answered on the compiler side: a slot\'s setup attachment is checked against ' +
      'the union of every skin\'s placeholders for it (`names` in `compile`), never against the default skin, so a rig ' +
      'with none keeps the check — the runtime resolves it through the worn skin first (`Skeleton.js:335-346`)',
  );

  // -- PS183: a link that states no skin, with and without a default -------
  // RF65 holds the rig with no default skin; this is its twin with an EMPTY one
  // stated, which is the branch point's emit for every rig and the branch the
  // other sentence belongs to — so the two refusals are told apart on one link.
  const linkRig = (skin: string | undefined, emptyDefault: boolean): ProbeDirs =>
    writeProbeRig({
      slots: [
        { name: 'block', bone: 'block', attachment: 'block' },
        { name: 'marker', bone: 'block', attachment: 'marker' },
        { name: 'echo', bone: 'block', attachment: 'echo' },
      ],
      skins: {
        ...(emptyDefault ? { default: {} } : {}),
        base: {
          ...PROBE_BLOCK_ONLY_SKIN,
          marker: { marker: namedQuad('marker.png', 0) },
          echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', ...(skin === undefined ? {} : { skin }) } },
        },
      },
    });
  const intoNoDefault = namedBuild(linkRig(undefined, false));
  const intoEmptyDefault = namedBuild(linkRig(undefined, true));
  const statedLink = namedBuild(linkRig('base', false));
  const noDefaultRefusal = 'no "skin" is stated, so the parser looks for the source "marker" in the default skin — and this rig declares no default skin';
  const emptyDefaultRefusal = 'skin "default" (the default skin, because no "skin" was stated';
  const unstatedProbes = [
    ...(intoNoDefault.refused !== null && intoNoDefault.refused.includes(noDefaultRefusal) && intoNoDefault.refused.includes('"base"')
      ? []
      : [`with no default skin, the unstated link was not refused for the missing default: ${intoNoDefault.refused ?? 'it compiled'}`]),
    ...(intoEmptyDefault.refused !== null && intoEmptyDefault.refused.includes(emptyDefaultRefusal) && intoEmptyDefault.refused.includes('holds no attachment at all')
      ? []
      : [`with an empty default stated, the unstated link was not refused at its source: ${intoEmptyDefault.refused ?? 'it compiled'}`]),
    ...buildRows(statedLink, 'the same link stating skin "base"'),
  ];
  const unstatedHeld = unstatedProbes.length === 0;
  say(
    'PS183_A_LINK_STATING_NO_SKIN_IS_REFUSED_FOR_THE_DEFAULT_SKIN_IT_LACKS_OR_THE_SOURCE_THAT_SKIN_LACKS',
    unstatedHeld,
    probeDetail(
      unstatedHeld,
      unstatedProbes,
      `no default skin: ${intoNoDefault.refused ?? ''} — an empty default stated: ${intoEmptyDefault.refused ?? ''} — ` +
        `stating "skin": "base" builds green with ${statedLink.gate?.passed.length ?? 0} assertion(s)`,
      (count) => `${count} thing(s) the unstated link was not refused for:`,
    ),
    'the parser resolves a link with no `skin` through `skeletonData.defaultSkin` (`SkeletonJson.js:429`): null in ' +
      'a file with no default skin, where the runtime reads `getAttachment` off it with a TypeError naming nothing, ' +
      'and an empty skin in a file that states one, where the miss is the source. Two files, two sentences, and ' +
      'each has to be the one its file earns',
  );

  // -- PS184: `explain` on a skeleton with no default skin ------------------
  const explainDirs = writeProbeRig({ skins: namedOnlySkins() });
  writeFileSync(join(explainDirs.dir, 'probe.motion.json'), `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const explained = runCli(['explain', '--rig', explainDirs.rigPath, '--motion', join(explainDirs.dir, 'probe.motion.json'), '--out', explainDirs.outDir, '--images', explainDirs.dir]);
  const defaultDirs = writeProbeRig();
  writeFileSync(join(defaultDirs.dir, 'probe.motion.json'), `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const explainedDefault = runCli(['explain', '--rig', defaultDirs.rigPath, '--motion', join(defaultDirs.dir, 'probe.motion.json'), '--out', defaultDirs.outDir, '--images', defaultDirs.dir]);
  const noDefaultLine = 'this skeleton declares no default skin, so the attachments column lists none; its placeholders are in the named skin(s) "alt", "base"';
  const explainProbes = [
    ...(explained.status === 0 ? [] : [`explain exited ${String(explained.status)}: ${explained.stderr.trim().split('\n').pop() ?? ''}`]),
    ...(explained.stdout.includes(noDefaultLine) ? [] : ['explain did not say the skeleton declares no default skin, so its empty attachments column reads as a rig with no art']),
    ...(explainedDefault.status === 0 && !explainedDefault.stdout.includes('declares no default skin') ? [] : ['explain said "no default skin" about the probe rig, whose default skin fills both slots']),
  ];
  const explainHeld = explainProbes.length === 0;
  say(
    'PS184_EXPLAIN_NAMES_THE_MISSING_DEFAULT_SKIN_RATHER_THAN_LISTING_EMPTY_SLOTS',
    explainHeld,
    probeDetail(
      explainHeld,
      explainProbes,
      `explain exits 0 on the named-skins-only rig and prints "${noDefaultLine}"; on the probe rig it prints no such line`,
      (count) => `${count} thing(s) explain did not say about the default skin:`,
    ),
    'the one reader in the tree that looks the default skin up by name (`cmdExplain`, since #541 retired its ' +
      '`skins[0]`) — it tolerated the absence already, and the case is what makes it say so instead of printing ' +
      '`attachments=[]` on every slot of a rig whose art is all in named skins',
  );
}
