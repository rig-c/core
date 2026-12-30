import { join } from 'node:path';
import { mkdirSync, writeFileSync, existsSync, copyFileSync, readFileSync } from 'node:fs';
import { writeProbePng } from '../../support/probe-rig.ts';
import { runCli } from '../../support/run-cli.ts';
import { runRoundtrip, reportBlock, quotedChildOutput } from './stubs.ts';
import { skinsDeclaredBy } from '../../../tools/editor_roundtrip.ts';
import { probeDetail } from '../../support/report.ts';
import { type Say, type prepareEditor } from './prepare-editor.ts';

export function emptyRenders(say: Say, editorFixture: ReturnType<typeof prepareEditor>): void {
  const { root } = editorFixture;

  // --- ERT66-68: step 5 on a rig with nothing to draw — issue #621 ----------
  //
  // 🚨 A rig whose only attachment is a `boundingbox` draws nothing, and since
  // #608 that is a build rigc writes: the atlas is the empty file and `validate`
  // is green on it. Step 5 rendered both sides, threw both renderers' words
  // away, printed a bare `exit=1` off the `check` that then had no frames to
  // read, and the tool exited 1 on a correct rig. Two defects in one line — the
  // silence this repository exists to remove, and a red that is not a finding.
  //
  // ⭐ These run the WHOLE tool through `--exported`, which is the route that
  // needs no editor: the export is a file, and every measurement after step 2
  // runs against it. Three builds' worth of fixture, all three written here, so
  // nothing outside this block has to hold a shape for them.
  //
  // 🔒 ERT68 was aimed at the recognition rule rather than at the verdict:
  // `render`'s refusal is a `UsageError`, exit 2, and so was the export being
  // asked for a skin it had renamed — a tool reading a 2 as "nothing to draw"
  // would have reported that as a SKIP. Since #801 a skin one file lacks never
  // reaches a renderer (`skinRoster` names it first), so the case now holds the
  // verdict that rule protected: the renamed skin is red, by name.
  {
    const s621 = join(root, 's621');
    mkdirSync(s621, { recursive: true });
    writeProbePng(join(s621, 'block.png'), 12, 8, [40, 60, 90, 255]);
    const spec = (name: string, body: Record<string, unknown>): string => {
      const path = join(s621, name);
      writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`);
      return path;
    };
    const motionFor = (rig: string): string =>
      spec(`${rig}.motion.json`, { spec: 'rigc-motion/1', archetype: rig, cut: rig, easings: {}, animations: {} });

    // The rig the card is about. Two NAMED skins rather than one default,
    // because the per-skin roll-up only prints for a rig that declares more than
    // one block — and "never as a pass, never as MAE 0" is a claim about that
    // roll-up. The spec states an empty `default` beside them, so this build
    // declares three skins and none of them draws. ⚠️ Stated rather than left to
    // the compiler since #801: rigc used to add that skin on its own, and ERT67
    // needs it — the drawn build's one skin is `default`, and it is under a skin
    // BOTH files declare that one side can be blank while the other draws.
    const boxRig = spec('hitbox_probe.rig.json', {
      spec: 'rigc-rig/1',
      name: 'hitbox_probe',
      skeleton: { width: 64, height: 64 },
      bones: [{ name: 'root' }, { name: 'body', parent: 'root', x: 0, y: 0 }],
      slots: [{ name: 'hit', bone: 'body', attachment: 'hit' }],
      skins: {
        default: {},
        base: { hit: { hit: { type: 'boundingbox', vertexCount: 4, vertices: [-8, -8, 8, -8, 8, 8, -8, 8] } } },
        alt: { hit: { hit: { type: 'boundingbox', vertexCount: 3, vertices: [-4, -4, 4, -4, 0, 6] } } },
      },
    });
    // The other side of ERT67: one region attachment, so `render` draws.
    const drawRig = spec('drawn_probe.rig.json', {
      spec: 'rigc-rig/1',
      name: 'drawn_probe',
      skeleton: { width: 64, height: 64 },
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
      slots: [{ name: 'block', bone: 'block', attachment: 'block' }],
      skins: { default: { block: { block: { image: 'block.png' } } } },
    });
    const boxBuild = join(s621, 'box-build');
    const drawBuild = join(s621, 'draw-build');
    // `--copy-images` for the reason the tool refuses without it: an ordinary
    // build's atlas names its pages by a path back to the art directory, and the
    // round trip copies that atlas to another depth.
    const boxBuilt = runCli(['build', '--rig', boxRig, '--motion', motionFor('hitbox_probe'), '--images', s621, '--out', boxBuild, '--copy-images']);
    const drawBuilt = runCli(['build', '--rig', drawRig, '--motion', motionFor('drawn_probe'), '--images', s621, '--out', drawBuild, '--copy-images']);
    const boxSkeleton = join(boxBuild, 'skeleton.json');

    // ERT66 — both sides have nothing to draw. The export is the build's own
    // skeleton, which is the identity an editor that changed nothing would
    // return, so every other step is green and the exit code is the claim.
    const identity = join(s621, 'identity-export.json');
    if (existsSync(boxSkeleton)) copyFileSync(boxSkeleton, identity);
    const bothOut = join(s621, 'out-both');
    const both = runRoundtrip(['--build', boxBuild, '--out', bothOut, '--exported', identity]);
    const SKIPPED = 'SKIP  neither side draws a frame, so the check is not measured';
    const NOT_MEASURED = 'NOT MEASURED — neither side draws a frame under this skin';
    /**
     * A block's own SKIP VERDICT, which is a line of its own at a fixed indent.
     *
     * ⚠️ Not `includes('SKIP')`, which was the first spelling and was wrong in
     * the direction that matters: the one-sided FAIL sentence ends *"so it is a
     * failure and never a SKIP"*, so the substring search read the verdict that
     * says it is not a skip as one. Measured — ERT67 went red on a correct tool.
     */
    const skipped = (block: string[]): boolean => block.some((l) => /^ {2}SKIP\b/.test(l));
    const skinsOf = (path: string): string[] =>
      existsSync(path) ? skinsDeclaredBy(path) : [];
    const boxSkins = skinsOf(boxSkeleton);
    const headingOf = (i: number, of: number, skin: string): string => `## 5.${i + 1}/${of} skin "${skin}"`;
    const bothProbes = [
      ...(boxBuilt.status === 0 ? [] : [`the boundingbox build did not compile: ${(boxBuilt.stderr.trim().split('\n')[0] ?? '').slice(0, 200)}`]),
      // More than one skin, or the roll-up this case reads never prints.
      ...(boxSkins.length > 1 ? [] : [`the build declares ${boxSkins.length} skin(s), so step 5 prints no per-skin roll-up to read`]),
      ...boxSkins.flatMap((skin, i) => {
        const block = reportBlock(both.stdout, headingOf(i, boxSkins.length, skin));
        const quoted = quotedChildOutput(both.stdout, headingOf(i, boxSkins.length, skin));
        return [
          ...(block.some((l) => l.includes(SKIPPED)) ? [] : [`skin "${skin}" did not report the SKIP: ${JSON.stringify(block.join(' / ').slice(0, 200))}`]),
          // Both renderers, quoted — defect one. Two lines, one per side.
          ...(quoted.filter((l) => l.includes('there is nothing to draw')).length === 2
            ? []
            : [`skin "${skin}" quoted ${quoted.length} child line(s) and ${quoted.filter((l) => l.includes('there is nothing to draw')).length} of them the refusal`]),
        ];
      }),
      // The roll-up, and the two shapes it must never take.
      ...(both.stdout.split(NOT_MEASURED).length - 1 === boxSkins.length
        ? []
        : [`the roll-up printed ${both.stdout.split(NOT_MEASURED).length - 1} "not measured" row(s) for ${boxSkins.length} skin(s)`]),
      ...(both.stdout.includes('worst mean MAE') ? ['the roll-up printed an MAE for a block where nothing was compared'] : []),
      ...(both.stdout.includes('check exit=') ? ['the roll-up printed a `check` exit code for a block where `check` never ran'] : []),
      ...(both.status === 0 ? [] : [`the tool exited ${String(both.status)} on a rig every other step passed`]),
    ];
    const bothHeld = bothProbes.length === 0;
    say(
      'ERT66_A_RIG_NEITHER_SIDE_CAN_DRAW_IS_A_NAMED_SKIP_AND_NOT_A_RED_ROUND_TRIP',
      bothHeld,
      probeDetail(
        bothHeld,
        bothProbes,
        `${boxSkins.length} skin block(s), each quoting both renderers' refusal and reporting the SKIP by name; ` +
          `the roll-up shows every one as not measured and none as a figure; exit=${String(both.status)}`,
      ),
      'the question step 5 asks is whether what comes back still PLAYS the same, and a rig that draws nothing on ' +
        'both sides gives `check` nothing to compare — so the honest answer is the one this tree gives everywhere ' +
        'else, a SKIP by name, never a pass and never a red. A round trip ending red on a correct rig is the shape ' +
        '#608 removed from `build`, one tool further out',
    );

    // ERT67 — one side only, which is the loss the round trip exists to find.
    // The build draws and the export does not, so the SKIP above must not fire:
    // it is guarded by `&&` and never by `||`.
    const oneOut = join(s621, 'out-one');
    const one = runRoundtrip(['--build', drawBuild, '--out', oneOut, '--exported', boxSkeleton]);
    const drawSkins = skinsOf(join(drawBuild, 'skeleton.json'));
    const oneHeading = drawSkins.length === 1 ? headingOf(0, 1, drawSkins[0]) : '## 5 ';
    const oneBlock = reportBlock(one.stdout, oneHeading);
    const oneQuoted = quotedChildOutput(one.stdout, oneHeading);
    const oneProbes = [
      ...(drawBuilt.status === 0 ? [] : [`the drawable build did not compile: ${(drawBuilt.stderr.trim().split('\n')[0] ?? '').slice(0, 200)}`]),
      ...(oneBlock.length > 0 ? [] : [`no step-5 block was printed under ${JSON.stringify(oneHeading)}`]),
      ...(oneBlock.some((l) => l.includes('FAIL  the export has nothing to draw and the build draws'))
        ? []
        : [`the block did not name the one-sided loss: ${JSON.stringify(oneBlock.join(' / ').slice(0, 240))}`]),
      ...(skipped(oneBlock) ? ['a block with one side drawing reported a SKIP'] : []),
      // The refusing child's own sentence, under the step that ran it.
      ...(oneQuoted.some((l) => l.includes('there is nothing to draw'))
        ? []
        : [`the refusing renderer was not quoted — ${oneQuoted.length} child line(s) under the heading`]),
      // Exactly one side refused, so exactly one side is quoted.
      ...(oneQuoted.filter((l) => l.includes('there is nothing to draw')).length === 1
        ? []
        : [`${oneQuoted.filter((l) => l.includes('there is nothing to draw')).length} side(s) quoted the refusal where one was expected`]),
      ...(one.status === 0 ? ['the tool exited 0 on a round trip where one side came back with nothing to draw'] : []),
    ];
    const oneHeld = oneProbes.length === 0;
    say(
      'ERT67_ONE_SIDE_WITH_NOTHING_TO_DRAW_IS_A_NAMED_FAILURE_AND_NEVER_THE_SKIP',
      oneHeld,
      probeDetail(
        oneHeld,
        oneProbes,
        'the build draws and the export does not: the block names which side is blank, quotes that side alone, ' +
          `reports no SKIP, and the tool exits ${String(one.status)}`,
      ),
      '"nothing to draw" is an honest answer about a RIG and the loss itself about one SIDE of a round trip — an ' +
        'editor that drops every attachment in a skin says exactly this, and a SKIP guarded by `||` rather than ' +
        '`&&` would report that as not measured and exit green',
    );

    // ERT68 — the export renamed a skin the build declares. Until #801 the
    // renamed skin was RENDERED on both sides and both children exited 2 — the
    // export's for "no skin", the build's for "nothing to draw" — so this case
    // was aimed at the recognition rule that tells those two apart. Step 5 now
    // compares the two rosters first (`skinRoster`), so a skin one file lacks is
    // named as lost by the export, its new name as added, and neither is handed
    // to a renderer. What the case still holds is the verdict the old one did:
    // a skin the build declares and the export does not is RED, by name, and the
    // skins the rename left alone still SKIP on the same run.
    const renamedSkin = boxSkins.find((s) => s !== 'default' && s !== '(unnamed)') ?? 'base';
    const renamed = join(s621, 'renamed-export.json');
    if (existsSync(boxSkeleton)) {
      const skeleton = JSON.parse(readFileSync(boxSkeleton, 'utf8')) as { skins?: Array<{ name?: unknown }> };
      for (const skin of skeleton.skins ?? []) if (skin.name === renamedSkin) skin.name = `${renamedSkin}_renamed`;
      writeFileSync(renamed, `${JSON.stringify(skeleton, null, 2)}\n`);
    }
    const renamedOut = join(s621, 'out-renamed');
    const gone = runRoundtrip(['--build', boxBuild, '--out', renamedOut, '--exported', renamed]);
    const logged = existsSync(join(renamedOut, 'roundtrip.log'))
      ? readFileSync(join(renamedOut, 'roundtrip.log'), 'utf8')
      : '';
    const lostLine = `FAIL  skin "${renamedSkin}" is lost by the export: the build declares it and the export does not (diff attachments.skins `;
    const addedLine = `FAIL  skin "${renamedSkin}_renamed" is added by the export: the export declares it and the build does not (diff attachments.skins `;
    const goneProbes = [
      ...(boxSkins.includes(renamedSkin) ? [] : [`the build declares no skin to rename — it declares [${boxSkins.join(', ')}]`]),
      ...(gone.stdout.includes(lostLine) ? [] : [`the renamed skin was not named lost by the export — no line starting ${JSON.stringify(lostLine)}`]),
      ...(gone.stdout.includes(addedLine) ? [] : [`the new name was not named added by the export — no line starting ${JSON.stringify(addedLine)}`]),
      // Rendered on neither side: no block for either name.
      ...(gone.stdout.includes(`skin "${renamedSkin}" — render both`) || gone.stdout.includes(`skin "${renamedSkin}_renamed" — render both`)
        ? ['a step-5 block was planned for a skin only one file declares']
        : []),
      ...(logged.includes(lostLine) ? [] : ['the lost-skin line did not reach roundtrip.log']),
      ...(gone.status === 0 ? ['the tool exited 0 on a run where a skin the build declares was not in the export'] : []),
      // The skins the rename left alone are still the SKIP, on the same run —
      // so this is not passed by a tool that stopped skipping altogether.
      ...(gone.stdout.includes(SKIPPED) ? [] : ['no other skin on the same run reported the SKIP, so this case cannot tell the two verdicts apart']),
    ];
    const goneHeld = goneProbes.length === 0;
    say(
      'ERT68_A_SKIN_THE_EXPORT_RENAMED_IS_NAMED_LOST_AND_ADDED_BEFORE_ANY_RENDER_AND_STAYS_RED',
      goneHeld,
      probeDetail(
        goneHeld,
        goneProbes,
        `skin "${renamedSkin}" is missing from the export under its own name: it is named lost by the export and ` +
          `"${renamedSkin}_renamed" added, with diff's attachments.skins beside each, neither is rendered, ` +
          `roundtrip.log carries it, the untouched skins still SKIP, exit=${String(gone.status)}`,
      ),
      'a skin one file does not declare is the finding, and rendering it measured nothing: the export side refused ' +
        '"no skin" and the build side "nothing to draw", two exit-2 refusals for one absence. Reading the rosters ' +
        'first says it once, by name, and a run that loses a skin still cannot come back green',
    );
  }
}
