import {
  buildContourRig,
  CONTOUR_ATTACHMENT,
  CONTOUR_BONE,
  CONTOUR_H,
  CONTOUR_TOLERANCE,
  CONTOUR_W,
  contourRefusal,
  RING_ATTACHMENT,
  type ContourBuild,
} from '../../support/contour-probes.ts';
import { posableFromText, sampleSetupPose, type Posable } from '../../../src/render.ts';
import type { Say } from './shared.ts';

/** The world box of one slot's posed vertices, at the setup pose. */
function slotWorldBox(posable: Posable, slot: string): { cx: number; cy: number; w: number; h: number } {
  const frame = sampleSetupPose(posable.data)[0];
  const piece = frame.pieces.find((p) => p.slot === slot);
  if (!piece) throw new Error(`the setup pose draws nothing on slot "${slot}"`);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < piece.world.length; i += 2) {
    minX = Math.min(minX, piece.world[i]);
    maxX = Math.max(maxX, piece.world[i]);
    minY = Math.min(minY, piece.world[i + 1]);
    maxY = Math.max(maxY, piece.world[i + 1]);
  }
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
}

export function checkPlacementAndRefusals(say: Say): { ring: ContourBuild; ribbon: ContourBuild } {
  // --- issue #1: the placement convention of the no-manifest path ----------
  // ⭐ Ring and ribbon, not contour. A contour's vertices sit on the SILHOUETTE,
  // so its world box is the art's box and not the window's; the two generators
  // that do span their window are the ones this convention is measurable on, and
  // they are the two the issue names.
  const ringControl = [{ name: 'blob_ctl', parent: 'blob', x: 0, y: 0 }];
  const ring = buildContourRig(RING_ATTACHMENT, { bones: ringControl });
  const ribbon = buildContourRig(
    {
      type: 'mesh',
      image: 'blob.png',
      generator: { kind: 'ribbon', size: [CONTOUR_W, CONTOUR_H], rows: 6, chain: ['trail_a', 'trail_b'] },
    },
    {
      bones: [
        { name: 'trail_a', parent: 'blob', x: 0, y: -20 },
        { name: 'trail_b', parent: 'trail_a', x: 0, y: -20 },
      ],
    },
  );
  // The control: the same rig with its slot bone somewhere else. If the boxes did
  // not move with it, the measurement would be about the world origin instead.
  const moved: [number, number] = [-35, 45];
  const ringMoved = buildContourRig(RING_ATTACHMENT, { bones: ringControl, bone: moved });
  const boxes = [
    ['ring', slotWorldBox(posableFromText(ring.result.skeletonText, ring.result.atlasText, ring.opts.outDir), 'blob')],
    [
      'ribbon',
      slotWorldBox(posableFromText(ribbon.result.skeletonText, ribbon.result.atlasText, ribbon.opts.outDir), 'blob'),
    ],
  ] as const;
  const movedBox = slotWorldBox(
    posableFromText(ringMoved.result.skeletonText, ringMoved.result.atlasText, ringMoved.opts.outDir),
    'blob',
  );
  // A thousandth of a pixel. Not exact equality: the bind coordinates are
  // rounded to six decimals on the way into the file and spine-core walks them
  // back out through a world transform, so "centred" is a statement about
  // pixels and has to be measured in them.
  const near = (got: number, want: number): boolean => Math.abs(got - want) < 1e-3;
  const centred = boxes.every(
    ([, box]) => near(box.cx, CONTOUR_BONE[0]) && near(box.cy, CONTOUR_BONE[1]) && near(box.w, CONTOUR_W) && near(box.h, CONTOUR_H),
  );
  const followed = near(movedBox.cx, moved[0]) && near(movedBox.cy, moved[1]);
  say(
    'CT05_A_GENERATOR_WITH_NO_MANIFEST_CENTRES_THE_PART_WINDOW_ON_ITS_SLOT_BONE',
    centred && followed,
    centred
      ? `${boxes.map(([kind, box]) => `${kind} spans ${box.w.toFixed(3)}x${box.h.toFixed(3)} centred on (${box.cx.toFixed(3)}, ${box.cy.toFixed(3)})`).join(', ')}` +
          `, which is the slot bone at (${CONTOUR_BONE.join(', ')}) and the declared ${CONTOUR_W}x${CONTOUR_H} ` +
          `window — and moving that bone to (${moved.join(', ')}) moves the box with it${followed ? '' : ' — IT DID NOT'}`
      : `${boxes
          .map(([kind, box]) => `${kind} spans ${box.w.toFixed(3)}x${box.h.toFixed(3)} centred on (${box.cx.toFixed(3)}, ${box.cy.toFixed(3)})`)
          .join(', ')}; the slot bone is at (${CONTOUR_BONE.join(', ')}), and the moved ring landed at (${movedBox.cx.toFixed(3)}, ${movedBox.cy.toFixed(3)}) for (${moved.join(', ')})`,
    'the convention was a comment on compile.ts and every ring in this repository reaches the builder through a manifest instead (issue #1)',
  );

  // --- what it refuses, by name -------------------------------------------
  // Each of these is a way to get geometry that loads, validates and draws
  // WRONG art, so each has to be refused where the author can read it rather
  // than measured later by somebody comparing pictures.
  const refusals: Array<[string, string | null, string]> = [
    [
      'no image to trace',
      contourRefusal({ type: 'mesh', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } }),
      'needs an "image"',
    ],
    [
      'art with no transparency at all',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        { art: () => true },
      ),
      'silhouette IS the part window',
    ],
    [
      'more vertices than the mesh allows',
      contourRefusal({
        type: 'mesh',
        image: 'blob.png',
        generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE, maxVertices: 4 },
      }),
      'this mesh allows',
    ],
    [
      'art in two islands',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        { art: (x, y) => y > 8 && y < 56 && (x < 30 || x > 66) },
      ),
      'one outline can only enclose the largest',
    ],
    [
      'a silhouette pinched to one corner',
      contourRefusal(
        { type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE } },
        {
          width: 12,
          height: 10,
          art: (x, y) => new Set(['2,2', '3,2', '4,2', '2,3', '4,3', '4,4', '3,4']).has(`${x},${y}`),
        },
      ),
      'pinches to a single point',
    ],
    [
      'a tolerance of zero',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'contour', tolerance: 0 } }),
      'must be a positive number of pixels',
    ],
  ];
  const missed = refusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'CT06_THE_SIX_WAYS_TO_ASK_FOR_A_MESH_THAT_CANNOT_EXIST_ARE_REFUSED_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? refusals.map(([label]) => label).join('; ')
      : missed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'the parser drops an attachment it cannot read and says nothing, so a generator that cannot deliver has to say so itself',
  );

  return { ring, ribbon };
}

export function checkGeneratorBudget(say: Say): void {
  // --- issue #274: the refusal names the field that fixes it ----------------
  //
  // The refusal itself is deliberate and stays: geometry rigc BUILT is geometry
  // it will not ship unmeasured, and `A13_MESH_BUDGET` has nothing to measure a
  // generated mesh against until the rig declares a budget. What was wrong is
  // that it was the first thing to happen to the first stranger who copied
  // AUTHORING §3.4's own worked example, and the message named no remedy — while
  // three places a reader checks (§3.4's example, §3.7's "optional", §5.2's
  // "SKIP when the rig declares neither") all read as "you do not need this".
  const noBudget = contourRefusal(CONTOUR_ATTACHMENT, { invariants: null });
  say(
    'CT10_A_GENERATOR_WITH_NO_DECLARED_BUDGET_IS_REFUSED_BY_THE_FIELD_THAT_FIXES_IT',
    noBudget !== null &&
      noBudget.includes('allows 0') &&
      noBudget.includes('`invariants.meshSlots`') &&
      noBudget.includes('"meshTriangles"') &&
      noBudget.includes('Authored geometry is exempt'),
    noBudget === null
      ? 'a contour generator under a rig that declares no `invariants.meshSlots` compiled'
      : `refused with: ${noBudget}`,
    'issue #274: `1 mesh slot(s) emitted but the rig "hello" allows 0` named the count, the rig and the number 0, ' +
      'and not one of the three was the thing to change',
  );
}
