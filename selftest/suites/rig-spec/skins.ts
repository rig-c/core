import { refusalOf } from '../../support/build-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { reportCase, probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { parseRigSpec } from '../../../src/rig.ts';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function checkSkins(): number {
  let bad = 0;
  // --- RF62–RF66: the linked mesh's own fields (issue #691) ------------------
  //
  // 🔑 The key check is the half that had no coverage at all, because it had
  // nothing to check against: `linkedmesh` was in no `ATTACHMENT_SHAPE` entry
  // and `checkRigSpecKeys` skipped a `type: "mesh"` carrying `source` outright,
  // so on the branch point EVERY key of a link went unread in both spellings.
  {
    /** One rig, one slot, one attachment — the smallest thing `parseRigSpec` takes. */
    const parseFault = (att: Record<string, unknown>): string | null => {
      try {
        parseRigSpec(
          {
            spec: 'rigc-rig/1',
            name: 'link_keys',
            skeleton: { width: 64, height: 64 },
            bones: [{ name: 'root' }],
            slots: [{ name: 'panel', bone: 'root' }],
            skins: { default: { panel: { panel: att } } },
          },
          'link_keys.rig.json',
        );
        return null;
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const wellFormed = { type: 'linkedmesh', source: 'other', width: 8, height: 8 };
    const misspelt = parseFault({ ...wellFormed, timeline: false });
    const clean = parseFault(wellFormed);
    bad += reportCase(
      'RF62_a_misspelt_key_on_a_linked_mesh_is_refused_and_the_correct_spelling_is_not',
      misspelt !== null && misspelt.includes('"timeline"') && misspelt.includes('timelines') && clean === null,
      misspelt === null
        ? 'a key no shape declares went through on a linked mesh — every key of one was unread on the branch point'
        : `${misspelt}; the same attachment spelling \`timelines\` ${clean === null ? 'parses clean' : `was ALSO refused: ${clean}`}`,
      'a key nothing reads is a value the author wrote and the emitted skeleton does not contain, and on a link ' +
        'the likeliest one is a near-miss of `source`, `slot`, `skin` or `timelines` — the four fields that are ' +
        'the whole construct. The second half is the positive control, or this is a rule against links',
    );

    const otherSpelling = parseFault({ type: 'mesh', source: 'other', width: 8, height: 8, timeline: false });
    const otherClean = parseFault({ type: 'mesh', source: 'other', width: 8, height: 8 });
    bad += reportCase(
      'RF63_the_mesh_spelling_of_a_link_is_checked_against_the_links_keys_and_not_a_meshs',
      otherSpelling !== null && otherSpelling.includes('"timeline"') && otherClean === null,
      otherSpelling === null
        ? 'a `type: "mesh"` carrying `source` skipped the key check entirely, which is the branch point\'s own `continue`'
        : `${otherSpelling}; the same map without the typo ${otherClean === null ? 'parses clean' : `was ALSO refused: ${otherClean}`}`,
      '`type: "mesh"` and `type: "linkedmesh"` share one parser branch and `source` decides between them ' +
        '(`SkeletonJson.ts:568-569`, `:582`), so the keys a link may carry are the same set under both spellings. ' +
        'Checked against a MESH\'s set the fault came out as *2 keys this compiler does not read: "source", ' +
        '"skin" … fix the spelling or remove it*, whose remedy deletes the key that makes it a link (#577) — ' +
        'which is why the branch point skipped the check rather than running the wrong one',
    );

    const geometryKey = parseFault({ ...wellFormed, uvs: [0, 0, 1, 1] });
    const nonsenseKey = parseFault({ ...wellFormed, uvz: [0, 0, 1, 1] });
    bad += reportCase(
      'RF64_a_geometry_key_reaches_the_builders_sentence_and_a_key_no_shape_has_reaches_the_typo_one',
      geometryKey === null && nonsenseKey !== null && nonsenseKey.includes('"uvz"'),
      `\`uvs\` on a link ${geometryKey === null ? 'passes the key check, so the refusal is the builder\'s own' : `was refused HERE: ${geometryKey}`}; ` +
        `\`uvz\` ${nonsenseKey === null ? 'went through' : `is the typo refusal: ${nonsenseKey}`}`,
      'the geometry fields are declared ON the link shape so the refusal can name the construct — the same move ' +
        '`RigPathAttachment.lengths` makes. Left out of the shape they come back as *keys this compiler does not ' +
        'read … fix the spelling or remove it*, and the fault is not a typo: the parser reads none of them on a ' +
        'link, which is a sentence about linked meshes and not about spelling',
    );

    const twoSkinRig = (linkFields: Record<string, unknown>): Options => {
      const probe = writeProbeRig({
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
        ],
        skins: {
          base: {
            block: {
              block: {
                type: 'mesh',
                image: 'block.png',
                uvs: [0, 0, 1, 0, 1, 1, 0, 1],
                triangles: [0, 1, 2, 0, 2, 3],
                weights: [
                  [{ bone: 'block', x: -6, y: 4, weight: 1 }],
                  [{ bone: 'block', x: 6, y: 4, weight: 1 }],
                  [{ bone: 'block', x: 6, y: -4, weight: 1 }],
                  [{ bone: 'block', x: -6, y: -4, weight: 1 }],
                ],
                hull: 4,
              },
            },
          },
          alt: { marker: { marker: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', ...linkFields } } },
        },
      });
      const motionPath = join(probe.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      return { rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir };
    };
    const defaulted = refusalOf(() => compile(twoSkinRig({})));
    const stated = refusalOf(() => compile(twoSkinRig({ skin: 'base' })));
    bad += reportCase(
      'RF65_an_omitted_skin_on_a_link_is_the_default_skin_and_not_the_skin_the_link_is_written_in',
      defaulted !== null &&
        defaulted.includes('no "skin" is stated, so the parser looks for the source "block" in the default skin') &&
        defaulted.includes('this rig declares no default skin') &&
        stated === null,
      defaulted === null
        ? 'a link in skin "alt" found its source in skin "base" with no `skin` key, which is not where the runtime looks'
        : `${defaulted}; the same link stating \`"skin": "base"\` ${stated === null ? 'compiles' : `was ALSO refused: ${stated}`}`,
      'the parser reads `!linkedMesh.skin ? skeletonData.defaultSkin : findSkin(...)` (`SkeletonJson.ts:429`), so ' +
        'an omitted `skin` means the DEFAULT skin and never the one the link is written in. This rig declares ' +
        'none, and since #801 rigc emits none either, so the miss lands on the SKIN — `defaultSkin` is null — and ' +
        'the sentence says no skin was stated rather than that one called "default" was. Until #801 an empty ' +
        'default was always emitted and the miss fell to the source sentence; PS183 keeps that branch, on a rig ' +
        'that states one. Both halves are read: the two differ by the one key',
    );

    const spellings = ['linkedmesh', 'mesh'].map((type) => {
      const probe = writeProbeRig({
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
        ],
        skins: {
          default: {
            block: { block: { type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices: [0, 0, 12, 0, 12, 8, 0, 8], hull: 4 } },
            marker: { marker: { type, image: 'marker.png', source: 'block', slot: 'block' } },
          },
        },
      });
      const motionPath = join(probe.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      try {
        return compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir }).skeletonText;
      } catch (err) {
        return `REFUSED: ${(err as Error).message}`;
      }
    });
    bad += reportCase(
      'RF66_both_spellings_of_one_link_compile_to_the_same_bytes',
      spellings[0] === spellings[1] && !spellings[0].startsWith('REFUSED:'),
      spellings[0].startsWith('REFUSED:') || spellings[1].startsWith('REFUSED:')
        ? `linkedmesh: ${spellings[0].slice(0, 120)}; mesh+source: ${spellings[1].slice(0, 120)}`
        : `${spellings[0].length} B out of both, ${spellings[0] === spellings[1] ? 'byte for byte identical' : 'and they DIFFER'}`,
      'this suite\'s positive control for the construct, and it is the claim the whole design rests on: the two ' +
        'spellings are one thing, so they take one builder and emit one file. Two builders that agreed today ' +
        'would be two builders to keep agreeing, and the format has no third spelling to catch the drift',
    );
  }

  // --- RF67–RF70: a member list is a per-skin SET (issue #725) --------------
  //
  // The rig spec used to refuse a bone or a constraint named by two skins — *"a
  // bone belongs to one skin"* — and the comment above that refusal said it was
  // not the parser's rule. It was not the format's either: two mutually
  // exclusive variants of one body region both listing the bone they switch on
  // is a shape a production rig has, and `Skeleton.updateCache` answers it, so
  // rigc was refusing a file every runtime loads and poses (the activation
  // itself is measured in the path-and-slider suite, off `bone.active`).
  //
  // 🔒 These four are here to say what the removal did NOT take with it. Three
  // of the refusals on a skin's lists are derivable from the file — a name the
  // rig does not declare, a name declared under another constraint kind, and
  // both halves of the `skin: true` switch — and every one of them is now
  // reached on a rig whose FIRST fault used to be the retired sentence, which
  // is the only arrangement that can tell a rule that was removed from a rule
  // that was removed along with its neighbours.
  {
    const sharedRoot = mkdtempSync(join(harnessTemp(), 'rigc-sharedskin-'));
    const TRACK = { type: 'path', vertexCount: 6, vertices: [0, 0, 10, 10, 20, 10, 30, 0, 40, -10, 50, -10] };
    /**
     * A rig with no art at all — a path attachment is geometry — carrying one
     * skin-owned bone and one skin-owned constraint for two skins to name.
     */
    const sharedRig = (skins: Record<string, unknown>, edit?: (rig: Record<string, unknown>) => void): Record<string, unknown> => {
      const rig: Record<string, unknown> = {
        spec: 'rigc-rig/1',
        name: 'sharedskin',
        skeleton: { width: 64, height: 64 },
        bones: [
          { name: 'root' },
          { name: 'hinge', parent: 'root', x: 10 },
          { name: 'wing', parent: 'hinge', x: 20, length: 10, skin: true },
          { name: 'wing-target', parent: 'root', x: 20, y: 20 },
        ],
        slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
        skins,
        constraints: [{ name: 'wing-ik', type: 'ik', bones: ['wing'], target: 'wing-target', mix: 1, skin: true }],
      };
      edit?.(rig);
      return rig;
    };
    const sharedMotion = { spec: 'rigc-motion/1', archetype: 'sharedskin', cut: 'sharedskin', easings: {}, animations: {} };
    let sharedLeaf = 0;
    /** Compile one of these rigs; the refusal, or the emitted skeleton. */
    const sharedBuild = (
      skins: Record<string, unknown>,
      edit?: (rig: Record<string, unknown>) => void,
    ): { text: string | null; refusal: string | null } => {
      const at = join(sharedRoot, `case${sharedLeaf++}`);
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, 'rig.json'), `${JSON.stringify(sharedRig(skins, edit), null, 2)}\n`);
      writeFileSync(join(at, 'motion.json'), `${JSON.stringify(sharedMotion, null, 2)}\n`);
      let text: string | null = null;
      const refused = refusalOf(() => {
        text = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'build') }).skeletonText;
      });
      return { text, refusal: refused };
    };
    /** The attachment table, plus whatever the caller's skins activate. */
    const withTrack = (extra: Record<string, unknown>): Record<string, unknown> => ({
      default: { attachments: { track: { track: TRACK } } },
      ...extra,
    });
    /** `skinName -> [bones, ik]` off an emitted skeleton, so a claim reads the file. */
    const emittedLists = (text: string | null): Record<string, string> => {
      if (text === null) return {};
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]));
    };
    /**
     * The sentence this landing retired, in the two spellings it had. Written
     * out because what a removal has to be held to is the STRING nobody should
     * be able to make rigc print again.
     */
    const RETIRED = ['a bone belongs to one skin', 'a constraint belongs to one skin'];
    const printsRetired = (message: string | null): string[] =>
      message === null ? [] : RETIRED.filter((sentence) => message.includes(sentence));

    const bothBones = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['wing-ik'] } }),
    );
    const bothLists = emittedLists(bothBones.text);
    const boneProbes = [
      ...(bothBones.refusal === null ? [] : [`refused: ${bothBones.refusal}`]),
      ...printsRetired(bothBones.refusal).map((s) => `the refusal still prints ${JSON.stringify(s)}`),
      ...(bothLists.variantA === 'bones=[wing] ik=[wing-ik]' ? [] : [`skin "variantA" emitted ${bothLists.variantA ?? '(absent)'}`]),
      ...(bothLists.variantB === 'bones=[wing] ik=[wing-ik]' ? [] : [`skin "variantB" emitted ${bothLists.variantB ?? '(absent)'}`]),
    ];
    const boneHeld = boneProbes.length === 0;
    bad += reportCase(
      'RF67_two_skins_may_name_one_bone_and_the_emitted_file_carries_it_in_both',
      boneHeld,
      probeDetail(
        boneHeld,
        boneProbes,
        `the two skins emit ${JSON.stringify(bothLists.variantA)} and ${JSON.stringify(bothLists.variantB)}`,
        (count) => `${count} thing(s) the shared rig did not do:`,
      ),
      'the card\'s own reproduction. On the branch point this spec did not compile at all — `skin "variantB" ' +
        'activates bone "wing", which skin "variantA" already activates; a bone belongs to one skin` — so the ' +
        'emitted lists are read back rather than the exit code: a compiler that accepted the spec and emitted the ' +
        'bone under one skin would pass an exit-code check and ship the variant that loses its bone',
    );

    const sharedCon = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['wing-ik'] } }),
      (rig) => {
        // A second constraint of another KIND under the same name, listed by one
        // skin only: the namespace the skin lookup uses is (name, type), and a
        // rule rewritten over names alone would read this as a third sharing.
        (rig.constraints as Array<Record<string, unknown>>).push({
          name: 'wing-ik',
          type: 'transform',
          bones: ['hinge'],
          source: 'wing-target',
          properties: { rotate: { to: { rotate: {} } } },
          mixRotate: 1,
          skin: true,
        });
        (rig.skins as Record<string, Record<string, unknown>>).variantA.transform = ['wing-ik'];
      },
    );
    const conLists = (text: string | null): Record<string, string> => {
      if (text === null) return {};
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; ik?: string[]; transform?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `ik=[${(s.ik ?? []).join(', ')}] transform=[${(s.transform ?? []).join(', ')}]`]),
      );
    };
    const conEmitted = conLists(sharedCon.text);
    const conProbes = [
      ...(sharedCon.refusal === null ? [] : [`refused: ${sharedCon.refusal}`]),
      ...printsRetired(sharedCon.refusal).map((s) => `the refusal still prints ${JSON.stringify(s)}`),
      ...(conEmitted.variantA === 'ik=[wing-ik] transform=[wing-ik]' ? [] : [`skin "variantA" emitted ${conEmitted.variantA ?? '(absent)'}`]),
      ...(conEmitted.variantB === 'ik=[wing-ik] transform=[]' ? [] : [`skin "variantB" emitted ${conEmitted.variantB ?? '(absent)'}`]),
    ];
    const conHeld = conProbes.length === 0;
    bad += reportCase(
      'RF68_two_skins_may_name_one_constraint_and_the_kind_is_still_half_of_the_name',
      conHeld,
      probeDetail(
        conHeld,
        conProbes,
        `"wing-ik" is an ik constraint two skins activate and a transform constraint one of them does: ` +
          `variantA ${JSON.stringify(conEmitted.variantA)}, variantB ${JSON.stringify(conEmitted.variantB)}`,
        (count) => `${count} thing(s) the shared constraint did not do:`,
      ),
      'the constraint half of the same removal, with the (name, type) namespace of #692 held against it in the ' +
        'same rig: a `transform` "wing-ik" listed by ONE skin must not be read as a second sharing of the `ik` of ' +
        'that name, which is exactly what a set keyed on the bare name would do',
    );

    const undeclaredBone = sharedBuild(withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['nosuch'] } }));
    const undeclaredCon = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['no-such-ik'] } }),
    );
    const wrongKind = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], transform: ['wing-ik'] } }),
    );
    const missProbes = [
      ...(undeclaredBone.refusal?.includes('activates bone "nosuch", which this rig does not declare')
        ? []
        : [`a bone no rig declares: ${undeclaredBone.refusal ?? 'compiled clean'}`]),
      ...(undeclaredCon.refusal?.includes('activates ik constraint "no-such-ik", which this rig does not declare')
        ? []
        : [`a constraint no rig declares: ${undeclaredCon.refusal ?? 'compiled clean'}`]),
      ...(wrongKind.refusal?.includes('lists "wing-ik" under "transform", but the rig declares it as a "ik" constraint')
        ? []
        : [`a name declared under another kind: ${wrongKind.refusal ?? 'compiled clean'}`]),
      ...[undeclaredBone, undeclaredCon, wrongKind].flatMap((r) => printsRetired(r.refusal)).map((s) => `a refusal still prints ${JSON.stringify(s)}`),
    ];
    const missHeld = missProbes.length === 0;
    bad += reportCase(
      'RF69_a_name_the_rig_does_not_declare_is_still_refused_by_name_in_the_second_skin',
      missHeld,
      probeDetail(
        missHeld,
        missProbes,
        `three misses in the SECOND skin, each named: ${JSON.stringify(undeclaredBone.refusal?.split(': ').slice(1).join(': '))}; ` +
          `${JSON.stringify(undeclaredCon.refusal?.split(': ').slice(1).join(': '))}; ` +
          `${JSON.stringify(wrongKind.refusal?.split(': ').slice(1).join(': '))}`,
        (count) => `${count} miss(es) the second skin no longer catches:`,
      ),
      'what the format itself refuses, and the reason the removal is not "stop reading the second list": ' +
        '`SkeletonJson` throws `Couldn\'t find bone nosuch for skin variantB` in the consumer\'s process, where ' +
        'the message can name neither the rig spec nor the file. Two of the three are red-first — the branch ' +
        'point reached the retired sentence before either, because the skin naming them also names the shared ' +
        'bone — and the first is not: an undeclared name was checked before the sharing was, so it answered this ' +
        'way already. All three are in the SECOND skin, so a rule that dropped that list would go red here',
    );

    // ⭐ The unflagged bone is BEHIND the shared one in the second skin's list,
    // which is what makes this half red-first: on the branch point the list was
    // refused at "wing" and the flag on "hinge" was never read, so the message
    // moved rather than stayed.
    const unflagged = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing', 'hinge'], ik: ['wing-ik'] } }),
    );
    const unlisted = sharedBuild(withTrack({ variantA: {}, variantB: {} }));
    const switchProbes = [
      ...(unflagged.refusal?.includes('skin "variantB" activates bone "hinge", but that bone does not declare `"skin": true`')
        ? []
        : [`an unflagged bone behind a shared one: ${unflagged.refusal ?? 'compiled clean'}`]),
      ...(unlisted.refusal?.includes('bone "wing" declares `"skin": true` but no skin activates it')
        ? []
        : [`a flagged bone in neither list: ${unlisted.refusal ?? 'compiled clean'}`]),
      ...[unflagged, unlisted].flatMap((r) => printsRetired(r.refusal)).map((s) => `a refusal still prints ${JSON.stringify(s)}`),
    ];
    const switchHeld = switchProbes.length === 0;
    bad += reportCase(
      'RF70_both_halves_of_the_skin_true_switch_still_fire_on_a_shared_member',
      switchHeld,
      probeDetail(
        switchHeld,
        switchProbes,
        `unflagged, behind the shared name in the second skin's list: ${JSON.stringify(unflagged.refusal?.split(': ').slice(1).join(': '))}; ` +
          `flagged and listed by neither skin: ${JSON.stringify(unlisted.refusal?.split(': ').slice(1).join(': '))}`,
        (count) => `${count} half/halves of the switch that stopped firing:`,
      ),
      'the pairing is the half of a member list the Spine parser never checks, so it is the half that would go ' +
        'silent unnoticed. The first plant is red-first and the second is not, deliberately: the branch point read ' +
        '"variantB": ["wing", "hinge"] as far as "wing" and refused the SHARING, so the flag on "hinge" was never ' +
        'reached and the sentence an author got was about the wrong bone. The second needs no sharing at all and ' +
        'passed before this landing too — it is what says the removal did not also stop counting a shared bone as ' +
        'activated, which is the one way a set could have been wired wrong',
    );
  }

  return bad;
}
