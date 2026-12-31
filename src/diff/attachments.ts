import { arr, isObj, type Json, num, objs, str } from './json.ts';
import { agreement, counted, histogram, jaccard, measure, sectionOf } from './measures.ts';
import { wiringAgreement } from './references.ts';
import type { DiffMeasure, DiffSection } from './report-types.ts';

interface AttachmentFact {
  type: string;
  /** uv pairs, i.e. the real vertex count of a mesh. */
  vertices: number | null;
  triangles: number | null;
  weighted: boolean | null;
  hull: number | null;
  /**
   * Whether the mesh DECLARES an `edges` key at all — see
   * `attachments.mesh_edges` for why that is the granularity and not the list.
   */
  edgesPresent: boolean | null;
  /** `<width>x<height>` as stated, or `unstated` — see `attachments.region_size`. */
  size: string;
  /**
   * The name the runtime gives the attachment: its stated `name`, else its
   * placeholder key (`getValue(map, "name", placeholder)`, `SkeletonJson.js:526`)
   * — see `attachments.runtime_name`.
   */
  runtimeName: string;
  /**
   * Every name the attachment resolves, as `<field>:<name>` and sorted — see
   * `attachmentRefTokens` for which fields and why.
   */
  refs: string;
  /** The same tokens as a list, for the note that spells a disagreement out. */
  refList: string[];
}

/**
 * The names an attachment resolves (issue #1085): the atlas region a region or
 * a mesh draws, a clipping polygon's end slot, and the mesh a linked mesh takes
 * its geometry from — with the skin and slot it is found under, where stated.
 *
 * ⭐ The region is read as the runtime resolves it, `path`, else the stated
 * `name`, else the placeholder (SPEC_COVERAGE §1.5's three-level indirection),
 * for the reason `runtime_name` reads its name that way: a file that spells the
 * path out and one that leaves it to the parser name the same region, and a
 * measure that called those different would score every export against every
 * writer that states its paths. Every other field is a token only when the file
 * states it — absent is no token, never a default, as in `constraints.refs`.
 *
 * Measured on public builds through spine-core: a region's `path` moved to the
 * other eye of `spineboy-pro` changes 94 of its 99 sampled draws, its clipping
 * polygon's `end` moved six slots on changes the clipping of 9, and a linked
 * mesh on `gallery/nod` taking `ear_r` instead of `ear_l` as its source changes
 * all 18 of its sampled poses. `diff` compared none of the three, and two of them occur in
 * none of the twelve editor exports (a stated `path` and a linked mesh).
 */
function attachmentRefTokens(type: string, key: string, att: Json): string[] {
  const out: string[] = [];
  if (type === 'region' || type === 'mesh' || type === 'linkedmesh') out.push(`path:${str(att.path) ?? str(att.name) ?? key}`);
  for (const field of ['end', 'source', 'skin', 'slot'] as const) {
    const s = str(att[field]);
    if (s !== null) out.push(`${field}:${s}`);
  }
  return out.sort();
}

export function attachmentFacts(root: Json, side = 'skeleton'): { skins: Set<string>; byKey: Map<string, AttachmentFact> } {
  const skins = new Set<string>();
  const byKey = new Map<string, AttachmentFact>();
  for (const skin of objs(root.skins)) {
    const skinName = str(skin.name) ?? 'default';
    skins.add(skinName);
    if (!isObj(skin.attachments)) continue;
    for (const [slotName, slotMap] of Object.entries(skin.attachments)) {
      if (!isObj(slotMap)) continue;
      for (const [attName, att] of Object.entries(slotMap)) {
        if (!isObj(att)) continue;
        // The printable path is ambiguous when a slot or placeholder contains a slash.
        const key = JSON.stringify([skinName, slotName, attName]);
        const at = `${side} attachment ${key}`;
        const type = str(att.type) ?? 'region';
        const refList = attachmentRefTokens(type, attName, att);
        const width = num(att.width, `${at}.width`);
        const height = num(att.height, `${at}.height`);
        const uvs = arr(att.uvs);
        const verticesRun = arr(att.vertices);
        const vertexCount = uvs.length > 0 ? uvs.length / 2 : num(att.vertexCount, `${at}.vertexCount`);
        // Weighted versus unweighted carries no marker: the run is longer than
        // 2 numbers per vertex exactly when it holds bone/weight triples.
        const weighted =
          vertexCount === null || verticesRun.length === 0 ? null : verticesRun.length !== vertexCount * 2;
        byKey.set(key, {
          type,
          vertices: type === 'mesh' ? vertexCount : null,
          triangles: type === 'mesh' ? arr(att.triangles).length / 3 : null,
          weighted: type === 'mesh' ? weighted : null,
          hull: type === 'mesh' ? num(att.hull, `${at}.hull`) : null,
          // `'edges' in att` rather than a length test, so a mesh that declares
          // `"edges": []` reads as DECLARED. That is a different statement from
          // omitting the key — the parser stores it as a different thing — and
          // `bench/count_features.ts`'s `mesh_hasEdges` survey counts presence
          // the same way, so the corpus census and this measure agree on what
          // "has edges" means.
          edgesPresent: type === 'mesh' ? 'edges' in att : null,
          size: width !== null && height !== null ? `${width}x${height}` : 'unstated',
          runtimeName: str(att.name) ?? attName,
          refs: JSON.stringify(refList),
          refList,
        });
      }
    }
  }
  return { skins, byKey };
}

function attachmentLabel(key: string): string {
  const names: string[] = JSON.parse(key);
  return names.join('/');
}

export function diffAttachments(c: Json, r: Json): DiffSection {
  const a = attachmentFacts(c, 'candidate');
  const b = attachmentFacts(r, 'reference');
  const meshes = (m: Map<string, AttachmentFact>) => new Map([...m].filter(([, f]) => f.type === 'mesh'));
  const regions = (m: Map<string, AttachmentFact>) => new Map([...m].filter(([, f]) => f.type === 'region'));
  const am = meshes(a.byKey);
  const bm = meshes(b.byKey);
  const ar = regions(a.byKey);
  const br = regions(b.byKey);
  return sectionOf('attachments', [
    jaccard('attachments.skins', 'the skin names', a.skins, b.skins),
    measure(
      'attachments.count',
      'how many attachments',
      Math.min(a.byKey.size, b.byKey.size),
      Math.max(a.byKey.size, b.byKey.size),
    ),
    jaccard('attachments.names', 'skin/slot/attachment keys', new Set(a.byKey.keys()), new Set(b.byKey.keys())),
    histogram(
      'attachments.type_counts',
      'as many of each attachment type',
      counted([...a.byKey.values()].map((f) => f.type)),
      counted([...b.byKey.values()].map((f) => f.type)),
    ),
    agreement('attachments.mesh_vertices', 'each mesh has the same vertex count', am, bm, (x, y) => x.vertices === y.vertices),
    agreement('attachments.mesh_triangles', 'each mesh has the same triangle count', am, bm, (x, y) => x.triangles === y.triangles),
    agreement('attachments.mesh_weighted', 'each mesh is weighted, or is not, alike', am, bm, (x, y) => x.weighted === y.weighted),
    agreement('attachments.mesh_hull', 'each mesh declares the same hull length', am, bm, (x, y) => x.hull === y.hull),
    // Replaces `attachments.region_size_present` (issue #28), which asked
    // whether each region STATED a size and read near zero on every honest run.
    //
    // The issue's diagnosis was that Spine's exporter omits `width`/`height`
    // when they match the atlas region, so a rigc rig — which always states
    // them (AUTHORING R1/R5) — could never agree. That is not what the corpus
    // says: all twelve reference exports state a size on every one of their
    // regions, and no region omits either field — so there is nothing for an
    // atlas lookup to resolve and the `--atlas` plumbing the issue proposed
    // would be dead code against every rung on the ladder.
    //
    // ⛔ No count on that claim, deliberately, and this was the fourth copy of
    // the one issue #490 struck off `docs/LADDER.md`: nothing derives the
    // figure — not the plainest reading, every `region` attachment under
    // `skins` in the twelve `export/*.json` skeletons, and not counting by
    // skin, by slot, by attachment name, by atlas path or by atlas region. The
    // claim carries the argument without one, because it is universal and a
    // single counterexample refutes it: after `bun run fetch-examples`, read
    // the region attachments of those twelve files and check that each states
    // both `width` and `height`.
    //
    // What the measure actually reported was the naming gap, a third time. It
    // was keyed by `skin/slot/attachment`, so it could never exceed the name
    // overlap: rung 1 read `0/8` where `attachments.names` read `0/16`, and
    // `3/5` where three names matched. That is #21's defect in this section.
    //
    // So it is name-agnostic and numeric instead: do the two rigs agree about
    // how big their regions are? A rig that states a size a differently-named
    // rig also states now agrees, which is what a structural diff is for.
    histogram(
      'attachments.region_size',
      'NAME-AGNOSTIC: as many regions of each stated size (`unstated` is its own size)',
      counted([...ar.values()].map((f) => f.size)),
      counted([...br.values()].map((f) => f.size)),
    ),
    wiringAgreement(
      'attachments.refs',
      'each attachment resolves the same region, clipping end and linked-mesh source',
      a.byKey,
      b.byKey,
      (key) => `attachment ${JSON.stringify(attachmentLabel(key))}`,
      '`attachments.names`',
    ),
    wiringAgreement(
      'attachments.skin_members',
      'each skin activates the same skin-required bones and constraints',
      skinMembers(c),
      skinMembers(r),
      (skin) => `skin ${JSON.stringify(skin)}`,
      '`attachments.skins`',
    ),
  ],
  undefined,
  // ── reported (issue #46) ────────────────────────────────────────────────
  //
  // `docs/LADDER.md` gates rung 6 on three features — transform constraints,
  // weighted meshes from authored geometry, and mesh `edges` — and this section
  // measured nine things, none of which read the third. A candidate that
  // dropped one of the rung's own gating features scored a clean 1.000 for the
  // meshes it kept, which is the shape of a measurement that flatters whatever
  // is missing.
  //
  // ⭐ Present-vs-absent, and not the list. `edges` constrains triangulation in
  // the editor and has no runtime effect whatever — it draws no pixel — so two
  // candidates can carry different-but-equivalent lists and mean the same rig,
  // and index equality would score a correct rig below 1.000. `edges.length`
  // has the same defect in weaker form: `6-arcs`' `tail` declares 116 entries
  // and a mesh triangulated differently declares a different number while
  // being just as right. Present-vs-absent is the only distinction that is
  // unambiguous, and it is exactly the one that was invisible.
  //
  // 🚫 Reported rather than in the mean, and on principle rather than for
  // compatibility: `edges` is unobservable by construction under GATE.md's own
  // test — no reading of the frames could decide it, because no reading of the
  // frames can see it.
  [
    agreement(
      'attachments.mesh_edges',
      'each mesh declares an edge list, or declares none, alike',
      am,
      bm,
      (x, y) => x.edgesPresent === y.edgesPresent,
    ),
    // ── issue #796 ───────────────────────────────────────────────────────────
    //
    // The name the RUNTIME gives each attachment — `name` if stated, else the
    // placeholder key — agreed per skin/slot/placeholder. Every measure above is
    // keyed by the placeholder, so a rebuild that renamed every attachment while
    // keeping every key read 1.000 across this whole section: that is what a
    // rebuild did on two production rigs (a stated name respelled as `path`, and
    // `<skin>/<placeholder>` composed over a name the file never stated), and it
    // took a pose oracle comparing `slot.attachment.name` to see it.
    //
    // 🚫 Reported rather than in the mean, by the same test as `mesh_edges`: a
    // name draws no pixel, so no reading of the frames could decide it. It is
    // still a value a consumer reads — `slot.attachment.name` — which is why it
    // is measured at all.
    //
    // ⚠️ Over the keys BOTH sides hold, not over the larger roster, and that is
    // the one departure from `agreement` here. A key one side lacks is already
    // `attachments.names` and `attachments.count`; scored again here it would
    // move this measure on every rename of a key and every dropped attachment,
    // and "the same key answers to another name" — the only thing nothing else
    // reads — would be one term among many. The denominator this reports is the
    // number of keys compared, so a report over few shared keys says so.
    runtimeNames(a.byKey, b.byKey),
  ]);
}

/**
 * What each skin activates (issue #1085): the `bones` and the per-kind
 * constraint lists a skin declares, as `<list>:<name>` tokens, sorted — a skin's
 * MEMBERSHIP, which is what decides whether a bone or constraint marked
 * `skin: true` is active under it.
 *
 * Measured on public builds through spine-core: a `gallery/look` bone made
 * skin-required and left out of the skin's `bones` moves every one of its 27
 * sampled poses, and `gallery/walk`'s `leg_b_ik` left out of the skin's `ik`
 * moves all 9. None of the twelve editor exports declares a membership list, so
 * every one of them reads `1/1` per skin here — two empty lists agree — which is
 * the comparison being made rather than an absence of one.
 */
function skinMembers(root: Json): Map<string, { refs: string; refList: string[] }> {
  const out = new Map<string, { refs: string; refList: string[] }>();
  for (const skin of objs(root.skins)) {
    const name = str(skin.name) ?? 'default';
    const refList: string[] = [];
    for (const list of ['bones', 'ik', 'transform', 'path', 'physics', 'slider'] as const) {
      for (const member of arr(skin[list])) {
        const s = str(member);
        if (s !== null) refList.push(`${list}:${s}`);
      }
    }
    refList.sort();
    out.set(name, { refs: JSON.stringify(refList), refList });
  }
  return out;
}

/**
 * `attachments.runtime_name`: of the skin/slot/placeholder keys both sides
 * hold, how many answer to the same runtime name — see the note at its call.
 */
function runtimeNames(a: Map<string, AttachmentFact>, b: Map<string, AttachmentFact>): DiffMeasure {
  let shared = 0;
  let agree = 0;
  const differ: string[] = [];
  for (const [key, fact] of a) {
    const other = b.get(key);
    if (other === undefined) continue;
    shared++;
    if (fact.runtimeName === other.runtimeName) agree++;
    else if (differ.length < 3) differ.push(`${attachmentLabel(key)} "${fact.runtimeName}" vs "${other.runtimeName}"`);
  }
  const missed = shared - agree;
  return measure(
    'attachments.runtime_name',
    'each attachment both sides hold answers to the same name at runtime (`name` if stated, else its placeholder)',
    agree,
    shared,
    shared === 0
      ? 'no skin/slot/placeholder key is on both sides, so no name was compared'
      : missed === 0
        ? undefined
        : `${missed} renamed: ${differ.join('; ')}${missed > differ.length ? `; …and ${missed - differ.length} more` : ''}`,
  );
}
