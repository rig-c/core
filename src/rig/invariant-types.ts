import type { DeformSliderCombination } from '../types.ts';

// ---------------------------------------------------------------------------
// invariants — what skeleton JSON cannot say about itself
// ---------------------------------------------------------------------------

/**
 * Structural facts the emitted artifact does not record, handed to the validator
 * so its archetype assertions have something to check instead of a guess.
 *
 * These are the fields that used to be properties of a hard-coded formation.
 * They are optional, and an assertion whose field is absent reports **SKIP** —
 * never a pass, because an assertion with nothing to look at has not looked.
 */
export interface RigInvariants {
  /**
   * How many slots of this rig may carry a mesh. A budget, not a Spine rule:
   * every mesh is a canvas that re-rasterises whenever a bone driving it moves.
   */
  meshSlots?: number;
  /**
   * How many triangles one of those meshes may carry. Also a budget, and also
   * not a Spine rule — the editor's own example projects ship meshes several
   * times this size and they are perfectly valid.
   *
   * ⚠️ Declare it or `A13_MESH_BUDGET` has nothing to measure against and SKIPs.
   * A number baked into the validator would be one project's frame time
   * masquerading as a property of the format, and would fail every foreign
   * skeleton that is merely denser than that project can afford.
   */
  meshTriangles?: number;
  /**
   * The bone whose setup rotation carries the cut's insertion axis. Its subtree
   * is authored in **axis space** — translateX only — which is what lets one set
   * of keys move to a cut at another camera angle (`A24`).
   */
  axisBone?: string;
  /**
   * The bone carrying the inserting mass. Its own inward keys spend the same
   * clearance the stroke does, so `A29`/`A30` add them together.
   */
  massBone?: string;
  /** Parentage that must never happen, with the reason it is tempting (`A25`). */
  detached?: RigDetachedRule[];
  /**
   * Mesh slots whose `deform` timelines are allowed to turn a triangle inside
   * out, exempting them from `A39_DEFORM_KEEPS_TRIANGLE_WINDING`.
   *
   * 🚨 **This is an opt-OUT, and the default is gated.** A39's whole value is
   * that a fold is caught without anybody suspecting one, so an author who has
   * not thought about folding gets the check. What the field exists for is the
   * art that folds on purpose — a page turning over, a cloth creasing back on
   * itself — where the reversed winding IS the drawing and refusing it would be
   * refusing correct work.
   *
   * ⚠️ `why` is **required**, and empty is refused by name. An exemption with no
   * reason is the failure mode this field would otherwise introduce: somebody
   * declares a slot to get a green build, and the next reader cannot tell a
   * deliberate page turn from a defect that was waved through. The one exemption
   * in this repository (`gallery/flex`'s leaf) says outright that it is the
   * second kind, and names the issue.
   */
  deformMayFold?: RigDeformFoldExemption[];
  /** Explicit tuples of slider inputs to check together for reversed winding. */
  deformSliderCombinations?: DeformSliderCombination[];
  /**
   * Ik and transform constraints whose mix **the consumer sets**, from code,
   * rather than any animation in this file — so `A47` / `A48` do not refuse
   * them for resting muted with nothing keying them up (issue #784).
   *
   * 🔑 **The file cannot say this about itself.** A constraint resting at 0
   * that no animation keys above 0 is either a leftover that moves nothing or a
   * dial a game turns on at runtime, and the two export as the same bytes. The
   * gate refuses the shape because nothing *in the file* ever moves it; this is
   * the statement that something outside it does. It is the rig-side spelling of
   * `gallery/look`'s rule that a face angle is a value rather than a time: the
   * object offers the dial and the consumer decides when it turns.
   *
   * 🚨 **An opt-OUT, held to `deformMayFold`'s standard.** Each entry names the
   * constraint AND its `type` — names are unique per kind (issue #692), so a
   * name alone could mean an ik and a transform at once — and a `why`, required
   * and non-blank. A name that resolves to nothing, a kind that has no such
   * rule (a path, physics or slider constraint: `A36`, `A23` and `A37` read no
   * declaration, so the entry would exempt nothing), a repeat and a blank `why`
   * are each refused by name. A declared constraint that the file itself
   * switches on — resting live, or keyed above 0 — is refused at the gate, for
   * the same reason: the declaration would exempt nothing.
   *
   * ⚠️ What it buys is a SKIP, never a pass: a declared constraint is not
   * measured, and `A47`/`A48` say so by name when nothing else of that kind is
   * left to measure, and on the build's stats line when something is.
   */
  consumerDrivenMix?: RigConsumerDrivenMix[];
  /**
   * The rig's `idle` deforms meshes **on purpose**, so
   * `A15_IDLE_NO_MESH_BONE_KEYS` reports the renderer cost instead of refusing
   * each keyed bone (issues #855, #858).
   *
   * 🔑 **What A15 assumes, and the genre that breaks it.** The rule exists for a
   * renderer that skips redrawing a mesh nothing moved, so an `idle` keying a
   * mesh-driving bone spends that skip on every frame — right for a rig whose
   * meshes are mostly static, wrong for a painting rig: one illustration
   * decomposed into layers, most of them weighted meshes over bone chains, with
   * an `idle` whose whole job is to move them (hair, sleeves, breathing). The
   * only way through without this field was a same-origin parent above every
   * keyed bone — 42 extra bones on the first such rig, the same pose, the rule's
   * wording met and its purpose not.
   *
   * 🚨 **An opt-OUT, held to `deformMayFold`'s standard.** The shape is
   * `{ "why": … }` and a missing, blank or non-string `why` is refused by name.
   * What it buys is a **SKIP, never a pass**, and the SKIP carries the cost —
   * the keyed bones, how many mesh attachments they drive and how many vertices
   * those hold. A declaration on a rig whose `idle` keys no mesh-driving bone is
   * refused at the gate: it would switch off nothing while reading like it did.
   */
  idleDrivesMeshes?: RigIdleDrivesMeshes;
  /**
   * Lines some of the rig's bones are held to: for each entry, the line
   * through the setup-pose world origins of the two `through` bones, and every
   * bone in `bones` with its setup-pose world x axis within `tolerance` degrees
   * of it, as a line — `A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS` (issue #1351).
   *
   * 🔑 **Why a bone's axes are the rig's business.** A `scaleY` key squashes
   * along the bone's own y axis and a `translateY` key moves along it. On a face
   * painted upright with every bone at rotation 0 that is the face's axis; on a
   * face painted tilted it is the page's, so a blink squashes the eye along the
   * page's vertical rather than across the eye line, a brow rises toward the
   * page's top rather than the forehead — and the parser, the round trip and
   * every other rule accept it. The author cannot see it. Rotating the bones to
   * the face's line (their attachments counter-rotated, so the setup pose is
   * unmoved) is the fix, and this is the declaration that holds it.
   *
   * 🚨 **Held whether or not any animation keys the bones.** A consumer writes
   * them at run time (`openTrack({ adjust })` on the core entry), which no
   * animation in the file shows, so "nothing keys it" is not "nothing reads it".
   *
   * ⚠️ `tolerance` is **required**, finite, above 0 and below 90 — the compiler
   * does not invent one. Two lines meet at 0° to 90°, so a tolerance of 90 or
   * more admits every orientation and could never fail; and a bone's world
   * angle is read off a posed matrix in floating point, so 0 would refuse a
   * bone rotated exactly onto the line whenever the arithmetic rounds.
   *
   * Every name resolves or is refused by name: an unknown bone in `through` or
   * `bones`, `through` naming one bone twice, a repeated entry `name`. Two
   * `through` bones that land on one world origin draw no line, and that is
   * known only once the setup pose is posed — constraints included — so the
   * gate refuses it, by the entry's name, rather than this parser.
   */
  axes?: RigAxis[];
}

/** One line some bones are held to — `invariants.axes` (`A51`). */
export interface RigAxis {
  /** Names the entry in every failure; unique among the rig's axes. */
  name: string;
  /** The two bones whose setup-pose world origins draw the line, first to second. Two different bones. */
  through: string[];
  /** The bones whose setup-pose world x axis must lie along it. */
  bones: string[];
  /** Degrees, required: above 0 and below 90 — see `RigInvariants.axes`. */
  tolerance: number;
}

/** The rig's `idle` is meant to deform meshes — `invariants.idleDrivesMeshes` (`A15`). */
export interface RigIdleDrivesMeshes {
  /** Required, and blank is refused by name — see `idleDrivesMeshes`. */
  why: string;
}

/** One constraint whose mix the consumer drives — `invariants.consumerDrivenMix`. */
export interface RigConsumerDrivenMix {
  /** The constraint's `name`. */
  constraint: string;
  /** Its `type`: `ik` or `transform`, the two kinds `A47`/`A48` read the declaration for. */
  type: 'ik' | 'transform';
  /** Required, and blank is refused by name — see `consumerDrivenMix`. */
  why: string;
}

/** One forbidden parentage — `invariants.detached` (`A25`). */
export interface RigDetachedRule {
  bone: string;
  notUnder: string;
  why?: string;
}

/** One slot exempted from `A39` — `invariants.deformMayFold`. */
export interface RigDeformFoldExemption {
  slot: string;
  /** Required, and empty is refused by name — see `deformMayFold`. */
  why: string;
}
