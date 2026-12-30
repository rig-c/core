import { MeshAttachment } from '@esotericsoftware/spine-core';
import { type ContourBuild, buildContourRig, RING_ATTACHMENT, CONTOUR_W, CONTOUR_H, contourRefusal } from '../../support/contour-probes.ts';
import { reportCase } from '../../support/report.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { type Posable, posableFromText } from '../../../src/render.ts';

/** A refusal with its `where` prefix off and a bound on its length. */
function gistOf(message: string): string {
  const body = message.replace(/^.*?attachment "[^"]*": /, '');
  return body.length > 150 ? `${body.slice(0, 150)}…` : body;
}

export function runLinkedControls(): number {
  let bad = 0;
  // --- M57–M61: a mesh that borrows another mesh's geometry (issue #691) -----
  //
  // 🔗 A LINKED mesh is the one attachment whose geometry is not its own, which
  // is why it needs its own block here: every rule in this file about a mesh's
  // vertices is a rule about vertices somebody put there, and a link puts none.
  // The source is a rigc `ring` deliberately — a topology the gate HAS an
  // opinion about — and the link sits in a slot on a different bone, which is
  // where that opinion goes wrong if nothing tells the two apart.
  {
    const linkSlot = 'aside';
    const linkBone = [{ name: 'blob_ctl', parent: 'blob', x: 0, y: 0 }, { name: 'aside_bone', parent: 'root', x: 140, y: 40 }];
    /** The ring, plus whatever attachment is put in a second slot beside it. */
    const ringWithLink = (link: Record<string, unknown> | null): NonNullable<Parameters<typeof buildContourRig>[1]> => ({
      bones: linkBone,
      // Two mesh SLOTS, because a link is a mesh slot of its own to
      // `A13_MESH_BUDGET` — the runtime draws it as one. Measured with the
      // helper's own `meshSlots: 1`: `2 mesh slots, the rig budgets 1`, which is
      // the budget working rather than the link being wrong.
      invariants: { meshSlots: 2, meshTriangles: 120 },
      slots: link === null ? [] : [{ name: linkSlot, bone: 'aside_bone', attachment: 'linked' }],
      attachments: link === null ? {} : { [linkSlot]: { linked: link } },
    });
    /** The link's own art is the source's PNG: one file, one region, two attachments. */
    const linkArt = { image: 'blob.png' };
    // 🚨 ONE parse per build, handed to both lookups. `timelineAttachment` is an
    // object identity — the link's is the source object itself — so two calls to
    // `posableFromText` would compare two attachments that were never the same
    // object and report the switch off in every position. Measured: the case
    // below printed `the link's timelineAttachment is NOT the source` on a build
    // where it was.
    const loadOf = (build: ContourBuild): Posable =>
      posableFromText(build.result.skeletonText, build.result.atlasText, build.opts.outDir);
    const loadedIn = (posable: Posable, slot: string, placeholder: string): MeshAttachment | null => {
      const found = posable.data.findSlot(slot);
      const att = found ? posable.data.findSkin('default')?.getAttachment(found.index, placeholder) : null;
      return att instanceof MeshAttachment ? att : null;
    };
    const emitted = (build: ContourBuild, slot: string, placeholder: string): Record<string, unknown> | undefined => {
      const skins = (JSON.parse(build.result.skeletonText) as {
        skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }>;
      }).skins;
      return skins.find((s) => s.name === 'default')?.attachments[slot]?.[placeholder];
    };
    const shapeOf = (mesh: MeshAttachment | null): string =>
      mesh === null
        ? 'not a mesh in the loaded skin'
        : `${mesh.worldVerticesLength / 2} vertices / ${(mesh.triangles?.length ?? 0) / 3} triangles / ` +
          `hull ${mesh.hullLength / 2} / ${mesh.regionUVs?.length ?? 0} uv number(s)`;

    const linkedBuild = buildContourRig(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob' }));
    const linkedLoad = loadOf(linkedBuild);
    const sourceMesh = loadedIn(linkedLoad, 'blob', 'blob');
    const linkMesh = loadedIn(linkedLoad, linkSlot, 'linked');
    const sameGeometry =
      sourceMesh !== null &&
      linkMesh !== null &&
      shapeOf(sourceMesh) === shapeOf(linkMesh) &&
      linkMesh.worldVerticesLength > 0 &&
      (linkMesh.bones?.length ?? 0) === (sourceMesh.bones?.length ?? 0);
    bad += reportCase(
      'M57_A_LINKED_MESH_READS_BACK_WITH_ITS_SOURCES_GEOMETRY_AND_ITS_OWN_EMIT',
      sameGeometry && JSON.stringify(emitted(linkedBuild, linkSlot, 'linked')) === JSON.stringify({
        type: 'linkedmesh',
        source: 'blob',
        width: CONTOUR_W,
        height: CONTOUR_H,
        path: 'blob',
        slot: 'blob',
      }),
      `the source loads ${shapeOf(sourceMesh)} and the link loads ${shapeOf(linkMesh)}, binding ` +
        `${linkMesh?.bones?.length ?? 0} bone index/indices against the source's ${sourceMesh?.bones?.length ?? 0}; ` +
        `the file says ${JSON.stringify(emitted(linkedBuild, linkSlot, 'linked'))}`,
      'the emit carries no geometry at all, so everything the link draws has to arrive through the runtime\'s own ' +
        'linked-mesh pass — and `timelines`/`skin` are absent because they are at the parser\'s defaults, which is ' +
        'what keeps the file the editor\'s own shape',
    );

    const geometryOnALink: Array<[string, Record<string, unknown>]> = [
      ['uvs + triangles', { uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2] }],
      ['weights', { weights: [[{ bone: 'blob', x: 0, y: 0, weight: 1 }]] }],
      ['a generator', { generator: RING_ATTACHMENT.generator }],
      ['hull alone', { hull: 4 }],
    ];
    const geometryRefusals = geometryOnALink.map(
      ([what, keys]) =>
        [what, contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', ...keys }))] as const,
    );
    const namesItsKeys = geometryRefusals.every(
      ([, message]) => message !== null && message.includes('a linked mesh states') && message.includes('has no geometry of its own'),
    );
    bad += reportCase(
      'M58_GEOMETRY_ON_A_LINKED_MESH_IS_REFUSED_BY_NAME_AND_THE_SAME_LINK_WITHOUT_IT_BUILDS',
      namesItsKeys && sameGeometry,
      geometryRefusals
        .map(([what, message]) => `${what} — ${message === null ? 'COMPILED, and the parser reads none of it' : gistOf(message)}`)
        .join('; ') + `; the same link with none of it builds and loads ${shapeOf(linkMesh)}`,
      'the parser returns from the `source` branch before `readVertices` (`SkeletonJson.ts:582-586`), so these keys ' +
        'are read by NOTHING: measured on a forged skeleton, a link declaring 5 uvs, 3 triangles, hull 5 and ' +
        'edges [0,2] beside a 4-vertex source loaded the source\'s 8-long worldVerticesLength, 6 triangles, ' +
        'hullLength 8 and 10 edges. The second half is the positive control, or this is a rule against links',
    );

    const missRefusals: Array<[string, string | null]> = [
      [
        'a source no slot holds',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'nope', slot: 'blob' })),
      ],
      [
        'a source in this slot rather than the one named',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob' })),
      ],
      [
        'a slot the rig does not declare',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'nope' })),
      ],
      [
        'a skin the rig does not declare',
        contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', skin: 'nope' })),
      ],
      [
        'a source that is itself a link',
        contourRefusal(
          RING_ATTACHMENT,
          (() => {
            const shape = ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob' });
            (shape.attachments![linkSlot] as Record<string, unknown>).chained = {
              type: 'linkedmesh',
              ...linkArt,
              source: 'linked',
            };
            return shape;
          })(),
        ),
      ],
      ['no source at all', contourRefusal(RING_ATTACHMENT, ringWithLink({ type: 'linkedmesh', ...linkArt, slot: 'blob' }))],
    ];
    const namedMisses = [
      missRefusals[0][1]?.includes('slot "blob" holds 1: "blob"') === true,
      missRefusals[1][1]?.includes(`slot "${linkSlot}" (this attachment's own slot`) === true,
      missRefusals[2][1]?.includes('which the rig does not declare as a slot') === true,
      missRefusals[3][1]?.includes('the rig declares no such skin') === true,
      missRefusals[4][1]?.includes('which is itself a linked mesh, and a chain of them is refused') === true,
      missRefusals[5][1]?.includes('a linked mesh needs "source"') === true,
    ];
    bad += reportCase(
      'M59_EVERY_NAME_A_LINK_RESOLVES_IS_REFUSED_UNDER_THE_NAME_IT_MISSED',
      namedMisses.every(Boolean),
      missRefusals
        .map(([what, message], i) => `${what} — ${message === null ? 'COMPILED' : `${namedMisses[i] ? '' : 'WRONG MESSAGE: '}${gistOf(message)}`}`)
        .join('; '),
      'left to the round trip these are the runtime\'s `Source mesh not found`, `Source mesh slot not found` and ' +
        '`Skin not found` — thrown Errors that `A00_ROUNDTRIP_PARSE` reports in the runtime\'s words, naming ' +
        'neither the attachment that asked nor where it looked. The chain has no runtime error at ALL: it loads ' +
        'the source\'s geometry or a 0x0 nothing depending on which key comes first in the file',
    );

    const untimed = buildContourRig(
      RING_ATTACHMENT,
      ringWithLink({ type: 'linkedmesh', ...linkArt, source: 'blob', slot: 'blob', timelines: false }),
    );
    const untimedLoad = loadOf(untimed);
    const untimedLink = loadedIn(untimedLoad, linkSlot, 'linked');
    const untimedSource = loadedIn(untimedLoad, 'blob', 'blob');
    const followsSource = linkMesh !== null && linkMesh.timelineAttachment === sourceMesh;
    const ownsItself = untimedLink !== null && untimedLink.timelineAttachment === untimedLink;
    bad += reportCase(
      'M60_TIMELINES_DECIDES_WHICH_ATTACHMENT_A_DEFORM_KEY_REACHES_AND_IS_WRITTEN_ONLY_WHEN_FALSE',
      followsSource &&
        ownsItself &&
        emitted(untimed, linkSlot, 'linked')?.timelines === false &&
        emitted(linkedBuild, linkSlot, 'linked')?.timelines === undefined &&
        // The other half of the same switch: with `timelines` on, the SOURCE
        // learns the link's slot, which is how a deform keyed on the source
        // reaches a link sitting somewhere else.
        (sourceMesh?.timelineSlots.length ?? 0) > 0 &&
        (untimedSource?.timelineSlots.length ?? 0) === 0,
      `default: the link's timelineAttachment is ${followsSource ? 'the source' : 'NOT the source'} and the source ` +
        `carries timelineSlots [${sourceMesh?.timelineSlots.join(', ') ?? ''}]; with \`timelines: false\` it is ` +
        `${ownsItself ? 'itself' : 'NOT itself'} and the source carries [${untimedSource?.timelineSlots.join(', ') ?? ''}]. ` +
        `The file writes ${JSON.stringify(emitted(untimed, linkSlot, 'linked')?.timelines)} for the first and ` +
        `${JSON.stringify(emitted(linkedBuild, linkSlot, 'linked')?.timelines)} for the second`,
      'the default is TRUE, so writing it out would be a byte the editor\'s own export does not carry — and the ' +
        'key is what decides whether a deform written against the source moves this attachment too, which no ' +
        'other field of a link can be read off',
    );

    const gateOf = (build: ContourBuild): ReturnType<typeof validate> =>
      validate({
        skeletonText: build.result.skeletonText,
        atlasText: build.result.atlasText,
        atlasDir: build.opts.outDir,
        declaredDurations: build.result.declaredDurations,
        modelText: threadedModel(build.result, build.result.atlasText),
        rig: build.result.rig,
        profile: 'rig-play',
      });
    const withLinkReport = gateOf(linkedBuild);
    const ringOnly = buildContourRig(RING_ATTACHMENT, ringWithLink(null));
    const ringOnlyReport = gateOf(ringOnly);
    const rimRule = 'A21_MESH_RIM_PINNED';
    const rimFailures = withLinkReport.failures.filter((f) => f.assertion === rimRule);
    bad += reportCase(
      'M61_THE_RIM_RULE_MEASURES_THE_RING_AND_PASSES_OVER_THE_LINK_THAT_BORROWED_IT',
      rimFailures.length === 0 &&
        withLinkReport.passed.includes(rimRule) &&
        // The positive control, and it is the half that makes the first one mean
        // something: the same rule on the same ring with no link at all.
        ringOnlyReport.passed.includes(rimRule) &&
        ringOnlyReport.failures.length === 0,
      rimFailures.length === 0
        ? `${rimRule} ${withLinkReport.passed.includes(rimRule) ? 'ran and held' : 'did NOT run'} on a rig whose ring ` +
            `sits on bone "blob" and whose link sits on "aside_bone"; the same ring with no link ` +
            `${ringOnlyReport.passed.includes(rimRule) ? 'also holds' : 'does NOT hold'}, with ` +
            `${ringOnlyReport.failures.length} failure(s)`
        : `${rimFailures.length} rim failure(s) on correct geometry: ${rimFailures.slice(0, 3).map((f) => f.detail).join('; ')}`,
      'measured with the link compiling and this clause absent, on a rig of the same shape (a ring on slot "sa", ' +
        'bone "a"; a link to it on slot "sb", bone "b"): **8 failures**, one per hull vertex, reading ' +
        '`mesh "sb" rim vertex 0 is pinned to "a", not the slot bone "b"` — the rim pinned exactly where the ' +
        'ring\'s own slot put it, which is the only place it could be. That is issue #44\'s `|| "ring"` default ' +
        'reached by a new route, because `meshKinds` is keyed by SLOT and a link\'s slot is not its geometry\'s. ' +
        'Writing the link INTO `meshKinds` would have gone the other way and silenced the rule on the ring itself ' +
        'wherever the two share a slot, which is the commonest link there is',
    );
  }
  return bad;
}
