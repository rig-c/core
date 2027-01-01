/**
 * The render's second poser (issue #968, step 3d of issue #380): the posing
 * seam of `src/render.ts` (`Poser` / `Posed`) implemented over rigc's own
 * core — the compiled model document (`skeleton.model.json`) posed by
 * `src/core/`, each drawn region placed on its page by the document's own
 * `pages` section (issue #1016; a `rigc-compiled/1` document, which has none,
 * by the atlas beside it, read by rigc's own reader `src/atlas.ts`). Nothing
 * here links spine-core, and nothing here is reached
 * from `src/core/`: the core stays pure, and this module is the adapter from
 * its raw entry to the renderer's shapes.
 *
 * ⭐ Why a module of its own rather than a second block in `src/render.ts`.
 * `render.ts` links spine-core (an export's atlas pages and texture
 * substitution, and `spinePoser`), so a core poser written there would share an import list
 * with the runtime it replaces — and "the core poser imports nothing from
 * spine-core" could then only be said, not read off the file. Here it can be:
 * the adapter modules under `render_core/` depend on the core, model, atlas reader and channel helpers, and
 * the renderer's types come from `render_shared/` (nothing from `render.ts`). The
 * modules that link spine-core stay three (`CUR07`).
 *
 * ## What each part of a pose is read from
 *
 * - **The walk** is `poseRawAnimation` (`src/core/raw.ts`, issue #966) with
 *   `count` steps of `1/fps` and the reset taken at the animation
 *   (`'animation'`): pose `i` is the running sum of `i` steps, applied at
 *   `min(sum, duration)`, physics reset at pose 0 and stepped by `1/fps` after
 *   — the recipe `spinePoser` runs, measured bit-exact against it on every
 *   frame of the nineteen tree rows by the core suite's `CR03`. The setup pose
 *   is `poseRawSetup`. Since issue #1180 the walk is `poseRawAnimationEach`,
 *   the same walk handing each pose over as it is posed (`CORE_RAW_WALK`), so
 *   one pose is held at a time. Since issue #1380 the physics clock — and
 *   nothing else — moves by `physicsClockStep(1/fps)` rather than by the step
 *   (`PHYSICS_CLOCK_LEAD`, `../core/raw.ts`), in both posers: `CR03` still holds the walk
 *   under the step itself, and the loop-seam suite's `LS06` holds the two
 *   posers equal under the render's clock.
 * - **Vertices, triangles, bones, slot colours, draw order** are the raw
 *   pose's, unchanged: the same doubles `computeWorldVertices`,
 *   `getWorldRotationX` and the slot pose hold (`CR03`).
 * - **The page and page UVs** are `../core/uvs.ts`'s (issue #967): which
 *   region a drawn attachment samples (`drawnRegions` over the pose's `shown`
 *   records and draw order), a region's four UVs (`regionPageUvs`) and a
 *   mesh's (`meshPageUvs`), each held to `sequence.getUVs(index)` at
 *   tolerance 0 on every corpus by `core_gate`'s `uvs` blocks. Where each
 *   region sits — its page, `x`, `y`, turn and the page's size — is the
 *   document's `pages` section (issue #1016, `placementOf`), the atlas `build`
 *   wrote spelled into the document, so a build draws with its `.atlas`
 *   removed.
 * - **The tint** is the slot's light colour times the attachment's colour,
 *   channel by channel, as `src/render.ts`'s `tintOf` forms it; the dark
 *   colour is the slot's, absent where the slot carries none.
 * - **The clip.** Which slot a clip covers is the core's walk
 *   (`../core/clipping.ts`, issue #964), whose rows the raw pose carries with
 *   the attachment's LOCAL UVs. The render samples PAGE UVs, so each clipped
 *   row is cut again with `clipThrough` over the page UVs — the UV rule is
 *   linear in the corner UVs, and the vertices and triangles depend on
 *   positions alone, so the second cut must return the core's vertices,
 *   triangles and verdict to the bit, and a disagreement is thrown as a
 *   defect here rather than drawn. The polygon is the clip slot's world
 *   polygon from the pose's `clips` rows, and the walk that pairs a slot with
 *   the clip over it is the core's rule restated: a clip whose bone is active
 *   starts when none is active, and ends after its end slot is walked.
 * - **A concave or inverse clip** is cut through the core's own convex
 *   decomposition (`clipThrough`, issue #964), and each drawn triangle carries
 *   its source triangle (`clipSourceOf`, `Mesh.source`): the rasteriser
 *   samples it at the source triangle's affine UV, so the pixels are the
 *   spine-core render's whatever pieces either clipper cut (`RC08`). A clip
 *   that is not simple is refused by the raw entry, naming the slot
 *   (`CoreInputError`); the render then falls back to `spinePoser` for that
 *   input and says so (`throughPoser` in `src/render.ts`).
 *
 * ## The skin
 *
 * `--skin <name>` poses `underSkin(doc, name)` — the named skin's record,
 * else the default skin's; the named skin's bones and constraints —
 * measured against spine-core's `setSkin(name)` by the per-skin gate
 * (issue #932). No `--skin` is spine-core's "no skin set" — a fresh skeleton
 * whose `setSkin` was never called — posed as `underNoSkin` (`noSkinView`,
 * issue #1051): no skin's bones or constraints applied, the default skin's
 * included, and every slot resolved through the default skin alone, or
 * through nothing where the document declares skins and no `default` one
 * (`../core/skins.ts`, *No skin set*, for the measurement). Until #1051 it was
 * posed as `underSkin(doc, 'default')`, and the two documents that reading
 * did not cover — a default skin naming a skin-required member, skins with
 * no default one — were refused here and rendered through spine-core.
 */
import { clipThrough, type ShapeClipper } from '../core/clipping.ts';
import { stepPhysics, type PhysicsStepper } from '../core/constraints_physics.ts';
import type { DialOverride } from '../core/hooks.ts';
import { CoreInputError, readModel, underSkin, type CompiledDocument } from '../core/index.ts';
import { poseRawDial, poseRawSetup } from '../core/raw.ts';
import { CORE_DEFAULT_SKIN } from '../core/skins.ts';
import { readUvSequences } from '../core/uvs.ts';
import { spineFileSha256 } from '../model.ts';
import { localChannels } from '../render_channels.ts';
import type { ChannelValue } from '../render_shared/pose.ts';
import type { Posed, Poser } from '../render_shared/poser.ts';
import { keptPieceArrays } from './arrays.ts';
import { noSkinView } from './document.ts';
import { placementOf, type CoreInput } from './pages.ts';
import { corePosed } from './pose.ts';
import { restOf } from './rest.ts';
import { subsetOver, type SubsetRoster } from './subset.ts';
import { CORE_RAW_WALK, steppedClock, type CorePoserPlants } from './walk.ts';

/**
 * `Poser` over rigc's own core: `modelText` a `rigc-compiled/3` or `/2` document
 * (`skeleton.model.json`), which states where each region sits on its page
 * (`pages`, issue #1016), so `atlasText` may be `''`; given, it is held to
 * the document's `pages` (`placementOf`). A `rigc-compiled/1` document states
 * no placement and is drawn through `atlasText`, the atlas `build` wrote
 * beside it, as before; with none given it is refused by name. With `skeleton`, the Spine file beside the document
 * is held to the digest the document records (`spine.sha256`, issue #968) and
 * refused, naming both digests, when it is not that build's. Refused by
 * `CoreInputError`, naming why, where the document or the atlas cannot be read; a pose the core leaves a block of out
 * is refused the same way when it is asked for (the header).
 */
export function corePoser(
  modelText: string,
  atlasText: string,
  where = 'skeleton.model.json',
  skeleton?: { path: string; bytes: Uint8Array },
  through: ShapeClipper = clipThrough,
  plants: CorePoserPlants = {},
): Poser & { dial(name: string, override: DialOverride, skin?: string): { posed: Posed; read: number | null; applied: number } } {
  const doc = readModel(modelText, where);
  // The document poses the rig it was built with; the Spine file beside it must be that build's (issue #968).
  if (skeleton !== undefined) {
    const found = spineFileSha256(skeleton.bytes);
    if (found !== doc.spine.sha256) {
      throw new CoreInputError(
        `${skeleton.path} is not the skeleton.json ${where} was written beside: its sha256 is ${found}, the document records ${doc.spine.sha256} — ` +
          'the Spine file was edited or replaced after the build, and the core would draw the build\'s rig instead of it',
      );
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(modelText);
  } catch (err) {
    throw new CoreInputError(`${where}: not JSON — ${(err as Error).message}`);
  }
  const sequences = readUvSequences(parsed);
  const { lookup, region } = placementOf(doc, atlasText, where);
  const views = new Map<string, CompiledDocument>();
  const arrays = (plants.arrays ?? keptPieceArrays)();
  const walk = plants.walk ?? CORE_RAW_WALK;
  const inputOf = (skin: string | undefined): CoreInput => {
    const key = skin === undefined ? '' : `=${skin}`;
    let view = views.get(key);
    if (view === undefined) {
      view = skin === undefined ? noSkinView(doc) : underSkin(doc, skin);
      views.set(key, view);
    }
    return { doc: view, source: { lookup, sequences }, region, arrays };
  };
  const roster: SubsetRoster = {
    declared: doc.slots.map((s) => s.name),
    carriers: (slot) => doc.skins.filter((k) => Object.keys(k.attachments[slot] ?? {}).length > 0).map((k) => k.name),
    defaultSkin: doc.skins.some((k) => k.name === CORE_DEFAULT_SKIN) ? CORE_DEFAULT_SKIN : null,
  };
  return {
    animations: doc.animations.map((a) => ({ name: a.name, duration: a.timelines.duration })),
    bones: doc.bones.map((b) => ({ name: b.name, parent: b.parent ?? null })),
    slots: doc.slots.map((s) => ({ name: s.name, bone: s.bone })),
    subset: (opts, skin) => subsetOver(roster, opts, skin),
    dial: (name, override, skin) => {
      const input = inputOf(skin);
      const result = poseRawDial(input.doc, override, name, { through });
      return { posed: corePosed(input, result.pose, through, []), read: result.read, applied: result.applied };
    },
    setup: (skin, channels, physicsMode) => {
      const input = inputOf(skin);
      let values: ChannelValue[] | undefined;
      const observe = channels ? { readLocals: (bones: readonly import('../model.ts').ModelBone[], sliders: readonly import('../core/constraints_slider.ts').SliderApplication[]) => { values = localChannels(bones, sliders); } } : {};
      const pose = poseRawSetup(input.doc, { through, ...observe, ...(physicsMode === 'off' ? { physicsStep: () => false } : {}) });
      return corePosed(input, pose, through, [], values);
    },
    animation: (name, skin, fps, count, visit, environment, channels, times, loop, clockSteps, physicsMode) => {
      let values: ChannelValue[] | undefined;
      const observe = channels ? { readLocals: (bones: readonly import('../model.ts').ModelBone[], sliders: readonly import('../core/constraints_slider.ts').SliderApplication[]) => { values = localChannels(bones, sliders); } } : {};
      const input = inputOf(skin);
      const step = 1 / fps;
      // Each pose is drawn as it is posed and released before the next (issue #1180), so the walk holds one pose and not
      // the animation's series. What is thrown is what was thrown when the series was posed first and drawn after: a
      // walk that refuses a later pose still refuses the call, and a draw that throws is re-thrown once the walk has
      // finished without refusing — the first such throw, by frame — and no frame after it is drawn.
      const drawFailed: unknown[] = [];
      // `Posed.physics` on the core (issue #1467): the constraints whose state's clock reads the skeleton's after a step
      // that moved it — spine-core's reading (`steppedPhysicsOf` in `src/render.ts`), taken off the same state the step
      // writes, as each constraint is stepped, and handed to the pose the step made.
      const steppedNow = new Set<string>();
      const inner = plants.physicsStep ?? stepPhysics;
      const physicsStep: PhysicsStepper = (r, w, length, ctx) => {
        if (physicsMode === 'off') return false;
        const moved = inner(r, w, length, ctx);
        if (ctx.time > 0 && ctx.states.get(r.name)?.lastTime === ctx.time) steppedNow.add(r.name);
        return moved;
      };
      const clock = clockSteps === undefined ? undefined : steppedClock(clockSteps);
      walk(input.doc, name, times === undefined ? new Array<number>(count).fill(step) : times.slice(1).map((t, i) => t - times[i]), { through, physicsStep, ...observe }, (pose, i) => {
        const stepped = [...steppedNow].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        steppedNow.clear();
        if (drawFailed.length > 0) return;
        try {
          visit(i, corePosed(input, pose, through, stepped, values));
        } catch (thrown) {
          drawFailed.push(thrown);
        }
      }, environment, loop, clock);
      if (drawFailed.length > 0) throw drawFailed[0];
    },
    rest: (skin, shown) => {
      const input = inputOf(skin);
      return restOf(input.doc, poseRawSetup(input.doc), shown);
    },
  };
}
