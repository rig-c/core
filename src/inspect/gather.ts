import { type AttachmentRest, type Candidate, type Frame, type Viewport, framingViewport, throughPoser } from '../render_shared.ts';
import { type WorldBox, ZOOM_FOLDS, foldsZoomBox, zoomBox } from './zoom.ts';
import { Plate } from '../../tools/plate.ts';
import { type DeclaredAxis, boneLengths, declaredAxes } from './metadata.ts';
import { type VertexWeights, restKey, weightsReader } from './mesh.ts';
import { InspectError, type InspectPlant, type InspectRequest, type InspectTexts, type ShowWord } from './contract.ts';
import { posesOf } from './sampling.ts';
import { slotsLeftOut } from './selection.ts';
import { createHash } from 'node:crypto';

/** One build as the drawing reads it: everything taken off its poser while the poser ran, so drawing poses nothing. */
export interface Gathered {
  tag: 'A' | 'B';
  poser: 'core' | 'spine';
  note: string;
  bones: ReadonlyArray<{ name: string; parent: string | null }>;
  slots: ReadonlyArray<{ name: string; bone: string }>;
  poses: Array<{ frame: Frame; index: number }>;
  /** `render`'s framing of the build — taken only when the picture is framed as a shot. */
  shot: Viewport | null;
  zoom: { box: WorldBox; bone?: string; slot?: string; folds?: string } | null;
  /** `--zoom folds` with nothing folded at the times drawn: which frames do — the refusal's words, when no build has a box. */
  foldsMiss: string | null;
  /** The rest table's topology for every attachment a pose shows, by `slot\0attachment` — taken only when a mesh view is drawn. */
  rest: Map<string, AttachmentRest> | null;
  pages: Map<string, Plate>;
  lengths: Map<string, number>;
  axes: readonly DeclaredAxis[];
  weights: ((slot: string, attachment: string) => VertexWeights | string) | null;
  sha: string;
}

const MESH_VIEWS: readonly ShowWord[] = ['mesh', 'hull', 'weights', 'density', 'folds'];

/** A refusal about the second build says so: the same sentence, under the name of the build it is about. */
export function aboutBuild<T>(tag: 'A' | 'B', run: () => T): T {
  if (tag === 'A') return run();
  try {
    return run();
  } catch (err) {
    if (err instanceof InspectError) throw new InspectError(`the --compare build: ${err.message}`);
    throw err;
  }
}

/** Everything a picture needs off one build, posed through the poser `render` would pose it with. */
export function gather(tag: 'A' | 'B', candidate: Candidate, texts: InspectTexts, request: InspectRequest, plant: InspectPlant): Gathered {
  return aboutBuild(tag, () => {
    const { facts, pages } = candidate;
    if (request.skin !== undefined && !facts.skins.includes(request.skin)) {
      throw new InspectError(`no skin ${JSON.stringify(request.skin)} in this skeleton; it declares [${facts.skins.join(', ') || 'none'}]`);
    }
    const axes = request.show.includes('declared') ? declaredAxes(texts.modelText) : [];
    const lengths = boneLengths(texts.skeletonText);
    const meshViews = request.show.some((w) => MESH_VIEWS.includes(w));
    const needAttachments = request.frame.kind === 'zoom' || meshViews || request.show.includes('slots');
    const zoomFolds = request.frame.kind === 'zoom' && request.frame.target === ZOOM_FOLDS && plant.zoomBone === undefined;
    const posed = throughPoser(candidate.choice, (poser, roster) => {
      if (zoomFolds && (poser.bones.some((b) => b.name === ZOOM_FOLDS) || poser.slots.some((s) => s.name === ZOOM_FOLDS))) {
        // The word and a name in the rig would mean two boxes; which is meant is the caller's to say, as with a bone and a slot.
        throw new InspectError(
          `--zoom ${ZOOM_FOLDS} is the fold reading's box, and this skeleton also has a ${poser.bones.some((b) => b.name === ZOOM_FOLDS) ? 'bone' : 'slot'} named "${ZOOM_FOLDS}"; ` +
            `for that one write --zoom bone:${ZOOM_FOLDS} or --zoom slot:${ZOOM_FOLDS}, and for the folds a --viewport around the box render --folds prints`,
        );
      }
      const { poses, grid } = posesOf(poser, request, needAttachments);
      const shot =
        request.frame.kind === 'shot' ? framingViewport(poser, request.maxSide, request.skin === undefined ? undefined : { skin: request.skin }, roster) : null;
      if (request.frame.kind === 'shot' && shot === null) {
        throw new InspectError('this skeleton poses no drawable attachment in any animation or in its setup pose — there is nothing to frame; name a box with --viewport');
      }
      const folds = zoomFolds ? foldsZoomBox(poser, poses, grid, slotsLeftOut(poser.slots, request.slotFilter, plant.ignoreSlotFilter !== true), request, plant) : null;
      const zoom =
        folds !== null
          ? 'box' in folds
            ? folds
            : null
          : request.frame.kind === 'zoom'
            ? zoomBox(poser, poses, plant.zoomBone ?? request.frame.target, lengths)
            : null;
      const foldsMiss = folds !== null && 'miss' in folds ? folds.miss : null;
      const rest = meshViews
        ? new Map(poser.rest(request.skin, poses.map((p) => p.frame.attachments ?? [])).map((r) => [restKey(r.slot, r.attachment), r]))
        : null;
      return { poses, shot, zoom, foldsMiss, rest, bones: poser.bones, slots: poser.slots };
    });
    return {
      tag,
      poser: posed.poser,
      note: posed.note,
      ...posed.value,
      pages,
      lengths,
      axes,
      weights: request.show.includes('weights') || request.show.includes('density') ? weightsReader(texts.skeletonText, request.skin) : null,
      sha: createHash('sha256').update(texts.skeletonText).digest('hex'),
    };
  });
}
