import { isObj, type Json, objs, str } from './json.ts';
import { agreement, counted, histogram, jaccard, lcs, measure, sectionOf } from './measures.ts';
import type { DiffMeasure, DiffSection } from './report-types.ts';

/**
 * Order agreement over a sequence of SHAPES rather than names — the
 * name-agnostic half of an `order` measure.
 *
 * LCS over the signatures, against the larger roster, exactly as the
 * name-matched `order` measures do it, so the two read on the same scale. Two
 * elements with the same signature are interchangeable here and swapping them
 * is correctly invisible: name-agnostically they ARE the same element. The
 * name-matched `order` measure is what catches that swap.
 */
function orderShape(id: string, what: string, a: string[], b: string[]): DiffMeasure {
  return measure(id, what, lcs(a, b), Math.max(a.length, b.length));
}

interface BoneFacts {
  order: string[];
  parent: Map<string, string | null>;
  hasLength: Map<string, boolean>;
  hasInherit: Map<string, boolean>;
  depths: Map<string, number>;
  children: Map<string, number>;
}

function boneFacts(root: Json): BoneFacts {
  const bones = objs(root.bones);
  const order: string[] = [];
  const parent = new Map<string, string | null>();
  const hasLength = new Map<string, boolean>();
  const hasInherit = new Map<string, boolean>();
  const children = new Map<string, number>();
  for (const b of bones) {
    const name = str(b.name);
    if (name === null) continue;
    order.push(name);
    parent.set(name, str(b.parent));
    hasLength.set(name, 'length' in b);
    hasInherit.set(name, 'inherit' in b);
    children.set(name, children.get(name) ?? 0);
  }
  for (const [, p] of parent) {
    if (p !== null) children.set(p, (children.get(p) ?? 0) + 1);
  }
  // Depth by walking to the root. A parent declared after its child is invalid
  // Spine, so the walk terminates on any file the parser would accept; the
  // `seen` guard is there so a malformed candidate cannot hang the comparison.
  const depths = new Map<string, number>();
  for (const name of order) {
    let depth = 0;
    const seen = new Set<string>([name]);
    for (let at = parent.get(name) ?? null; at !== null; at = parent.get(at) ?? null) {
      depth++;
      if (seen.has(at)) break;
      seen.add(at);
    }
    depths.set(name, depth);
  }
  return { order, parent, hasLength, hasInherit, depths, children };
}

/**
 * The shape of a bone nothing declares — a slot bound to a name no bone
 * carries. A real answer rather than a gap: it says "this hangs off nothing".
 */
const UNDECLARED = '?';

/**
 * A bone's place in the tree, written without its name: how far it sits from a
 * root, and how many children hang off it. `d1c3` is "one hop down, three
 * children".
 *
 * Nothing else in a bone's declaration is name-free AND structural. `x`, `y`,
 * `rotation`, `scale` are the setup pose, which this section does not compare
 * on either side of the split; `length` and `inherit` are compared by name
 * above and have no name-free counterpart, because there is no way to say
 * WHICH bone is missing its length without naming one.
 */
function boneShape(facts: BoneFacts, name: string): string {
  if (!facts.parent.has(name)) return UNDECLARED;
  return `d${facts.depths.get(name) ?? 0}c${facts.children.get(name) ?? 0}`;
}

function boneShapes(facts: BoneFacts): string[] {
  return facts.order.map((n) => boneShape(facts, n));
}

export function diffBones(c: Json, r: Json): DiffSection {
  const a = boneFacts(c);
  const b = boneFacts(r);
  const shared = a.order.filter((n) => b.parent.has(n));
  const max = Math.max(a.order.length, b.order.length);
  const aShapes = boneShapes(a);
  const bShapes = boneShapes(b);
  return sectionOf(
    'bones',
    [
      measure('bones.count', 'how many bones', Math.min(a.order.length, b.order.length), max),
      jaccard('bones.names', 'the bone names themselves', new Set(a.order), new Set(b.order)),
      agreement('bones.parent_by_name', 'each bone hangs off the same parent', a.parent, b.parent, (x, y) => x === y),
      measure(
        'bones.order',
        'the bones are declared in the same order',
        lcs(shared, b.order.filter((n) => a.parent.has(n))),
        max,
      ),
      agreement('bones.length_present', 'a setup `length` is present or absent alike', a.hasLength, b.hasLength, (x, y) => x === y),
      agreement('bones.inherit_present', 'a setup `inherit` is present or absent alike', a.hasInherit, b.hasInherit, (x, y) => x === y),
      histogram(
        'bones.depth_histogram',
        'NAME-AGNOSTIC: as many bones at each depth',
        counted([...a.depths.values()].map(String)),
        counted([...b.depths.values()].map(String)),
      ),
      histogram(
        'bones.degree_sequence',
        'NAME-AGNOSTIC: as many bones with each child count',
        counted([...a.children.values()].map(String)),
        counted([...b.children.values()].map(String)),
      ),
    ],
    // The tree compared as a tree — no name is consulted anywhere below.
    [
      measure('bones.agnostic.count', 'how many bones', Math.min(a.order.length, b.order.length), max),
      histogram(
        'bones.agnostic.depth_histogram',
        'as many bones at each depth',
        counted([...a.depths.values()].map(String)),
        counted([...b.depths.values()].map(String)),
      ),
      histogram(
        'bones.agnostic.degree_sequence',
        'as many bones with each child count',
        counted([...a.children.values()].map(String)),
        counted([...b.children.values()].map(String)),
      ),
      // Strictly stronger than the two above it, and it earns its place for
      // that reason: two trees can hold the same depths and the same child
      // counts while pairing them up differently — a deep leaf and a shallow
      // fork against a shallow leaf and a deep fork. This asks for the pair.
      histogram(
        'bones.agnostic.shape_histogram',
        'as many bones of each depth-and-child-count shape (`d1c3` = one hop down, three children)',
        counted(aShapes),
        counted(bShapes),
      ),
      orderShape(
        'bones.agnostic.order_shape',
        'the bones are declared in the same order of shapes',
        aShapes,
        bShapes,
      ),
    ],
  );
}

interface SlotFacts {
  order: string[];
  bone: Map<string, string | null>;
  attachment: Map<string, string | null>;
  blend: Map<string, string>;
  hasColor: Map<string, boolean>;
  /**
   * `<slot>` -> the TYPE of what it shows in setup: `region`, `mesh`, and so
   * on; `none` when the slot shows nothing; `absent` when it names an
   * attachment no skin carries. The type is name-free — it is *what kind of
   * thing is drawn here*, which survives every rename — while the attachment's
   * own name is compared by `slots.attachment` above.
   */
  setupType: Map<string, string>;
}

/** `<slot>/<attachment>` -> type, over every skin. */
function attachmentTypes(root: Json): Map<string, string> {
  const out = new Map<string, string>();
  for (const skin of objs(root.skins)) {
    if (!isObj(skin.attachments)) continue;
    for (const [slotName, slotMap] of Object.entries(skin.attachments)) {
      if (!isObj(slotMap)) continue;
      for (const [attName, att] of Object.entries(slotMap)) {
        if (!isObj(att)) continue;
        // First skin wins. Every skeleton on the ladder has exactly one skin
        // (`default`), and a per-skin type comparison would need a skin
        // correspondence, which is a naming question by another route.
        const key = JSON.stringify([slotName, attName]);
        if (!out.has(key)) out.set(key, str(att.type) ?? 'region');
      }
    }
  }
  return out;
}

function slotFacts(root: Json): SlotFacts {
  const order: string[] = [];
  const bone = new Map<string, string | null>();
  const attachment = new Map<string, string | null>();
  const blend = new Map<string, string>();
  const hasColor = new Map<string, boolean>();
  const setupType = new Map<string, string>();
  const types = attachmentTypes(root);
  for (const s of objs(root.slots)) {
    const name = str(s.name);
    if (name === null) continue;
    const setup = str(s.attachment);
    order.push(name);
    bone.set(name, str(s.bone));
    attachment.set(name, setup);
    blend.set(name, str(s.blend) ?? 'normal');
    hasColor.set(name, 'color' in s);
    setupType.set(name, setup === null ? 'none' : (types.get(JSON.stringify([name, setup])) ?? 'absent'));
  }
  return { order, bone, attachment, blend, hasColor, setupType };
}

/** What a slot is, written without a name: what it draws, on what shape of bone. */
function slotShapes(facts: SlotFacts, bones: BoneFacts): string[] {
  return facts.order.map((n) => `${facts.setupType.get(n) ?? 'none'}@${boneShape(bones, facts.bone.get(n) ?? '')}`);
}

export function diffSlots(c: Json, r: Json): DiffSection {
  const a = slotFacts(c);
  const b = slotFacts(r);
  const ab = boneFacts(c);
  const bb = boneFacts(r);
  const max = Math.max(a.order.length, b.order.length);
  const aShapes = slotShapes(a, ab);
  const bShapes = slotShapes(b, bb);
  const byPosition = (f: SlotFacts): Map<string, number> =>
    counted(f.order.map((n, i) => `${i}:${f.setupType.get(n) ?? 'none'}`));
  const boundTo = (f: SlotFacts, bones: BoneFacts): Map<string, number> =>
    counted(f.order.map((n) => boneShape(bones, f.bone.get(n) ?? '')));
  return sectionOf(
    'slots',
    [
      measure('slots.count', 'how many slots', Math.min(a.order.length, b.order.length), max),
      jaccard('slots.names', 'the slot names themselves', new Set(a.order), new Set(b.order)),
      measure(
        'slots.order',
        'the slots array IS the draw order, so its order is data',
        lcs(
          a.order.filter((n) => b.bone.has(n)),
          b.order.filter((n) => a.bone.has(n)),
        ),
        max,
      ),
      agreement('slots.bone', 'each slot is bound to the same bone', a.bone, b.bone, (x, y) => x === y),
      agreement('slots.attachment', 'each slot shows the same setup attachment', a.attachment, b.attachment, (x, y) => x === y),
      agreement('slots.blend', 'each slot uses the same blend mode', a.blend, b.blend, (x, y) => x === y),
      agreement('slots.color_present', 'a tint is present or absent alike', a.hasColor, b.hasColor, (x, y) => x === y),
    ],
    [
      measure('slots.agnostic.count', 'how many slots', Math.min(a.order.length, b.order.length), max),
      // Positional on purpose, and paired with the LCS measure below for the
      // same reason `slots.order` is paired with `slots.names`: this one says
      // "position 3 draws a mesh on both sides", the LCS one degrades smoothly
      // when a slot is inserted rather than counting every later slot wrong.
      histogram(
        'slots.agnostic.attachment_types_by_position',
        'the same kind of attachment sits at each position in the draw order',
        byPosition(a),
        byPosition(b),
      ),
      histogram(
        'slots.agnostic.bone_binding_shape',
        'as many slots hang off a bone of each shape (`?` = no such bone is declared)',
        boundTo(a, ab),
        boundTo(b, bb),
      ),
      orderShape(
        'slots.agnostic.order_shape',
        'the draw order is the same order of `<attachment type>@<bone shape>`',
        aShapes,
        bShapes,
      ),
    ],
  );
}
