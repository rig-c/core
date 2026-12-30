import { attachmentGeometry, sequenceBlockRefusal } from './attachment-data.ts';
import type { IngestOptions, Reports } from './contract.ts';
import { ATTACHMENT_TYPES, SKIN_LISTS } from './fields.ts';
import type { StageBoxRead } from './header.ts';
import { arr, nameOf, obj, objEntries, type JsonObject } from './json.ts';
import type { PhysicsOmission } from './physics.ts';

/**
 * The geometry keys a LINKED mesh may state and the parser never reads
 * (issue #710).
 *
 * `readAttachment` returns from the `source` branch at `SkeletonJson.js:586`,
 * before `map.uvs` is touched, so a link carrying any of these is a file that
 * says one mesh while every runtime draws its source's. The rig spec cannot hold
 * them either — `buildRigLinkedMesh` refuses geometry on a link by name — so a
 * rebuild that carried one would be a spec `build` refuses, and a rebuild that
 * dropped it in silence would be this module normalising somebody's file without
 * saying so.
 *
 * ⚠️ A second list beside `src/validate.ts`'s, deliberately: that module links
 * spine-core and this one must not, so importing it would pull the runtime into
 * every `ingest`. What holds the two equal is a RUN rather than a shared
 * constant — one forged skeleton through both, with the keys `A44` names and the
 * keys this finding names compared as sets.
 */
const LINKED_MESH_UNREAD_KEYS = ['uvs', 'triangles', 'vertices', 'hull', 'edges'];

export function ingestSkins(
  root: JsonObject,
  boneNames: readonly string[],
  opts: IngestOptions,
  stageBox: StageBoxRead | null,
  inert: ReadonlyMap<string, unknown>,
  omission: (name: string) => PhysicsOmission,
  report: Reports,
): JsonObject {
  const skins: JsonObject = {};
  for (const skin of arr(root.skins)) {
    const entry = obj(skin);
    const table: JsonObject = {};
    for (const [slot, placeholders] of objEntries(entry.attachments)) {
      const perSlot: JsonObject = {};
      for (const [placeholder, att] of Object.entries(placeholders)) {
        // The stage box is the rebuilt spec's `skeleton.stageBox`, which `build` writes from the stage — not an attachment to transcribe (issue #1168).
        if (stageBox !== null && nameOf(entry) === 'default' && slot === stageBox.slot && placeholder === stageBox.attachment) continue;
        perSlot[placeholder] = ingestAttachment(obj(att), placeholder, boneNames, opts, report, {
          where: `skin "${nameOf(entry)}" slot "${slot}" attachment "${placeholder}"`,
        });
      }
      if (stageBox !== null && nameOf(entry) === 'default' && slot === stageBox.slot) continue;
      table[slot] = perSlot;
    }
    const lists: JsonObject = {};
    let anyList = false;
    for (const list of SKIN_LISTS) {
      if (entry[list] !== undefined) {
        let members = entry[list];
        if (list === 'physics' && Array.isArray(members)) {
          const named = members.filter((member): member is string => typeof member === 'string' && inert.has(member));
          for (const member of named) omission(member).skins.push(nameOf(entry));
          members = members.filter((member) => !(typeof member === 'string' && inert.has(member)));
          // A list that named nothing BUT omitted constraints goes with them: an
          // empty list and an absent one read the same, and only one of them is
          // what the rebuild writes for a skin with no physics member.
          if (named.length > 0 && (members as unknown[]).length === 0) continue;
        }
        lists[list] = members;
        anyList = true;
      }
    }
    // The long form only where the skin activates something; otherwise the short
    // form, which is what every rig in this tree writes and what `splitRigSkin`
    // reads back as the bare attachment table.
    skins[nameOf(entry)] = anyList ? { ...lists, attachments: table } : table;
  }
  return skins;
}

/**
 * One attachment, by type. Inverts `buildRigAttachment`'s five branches.
 *
 * The types rigc does not emit are refused BY NAME rather than dropped, which is
 * the same reason `buildRigAttachment` refuses them: the parser's own behaviour
 * on a type it does not know is to return null and carry on, so a decompiler
 * that skipped one would hand back a spec that is quietly missing an attachment.
 */
function ingestAttachment(
  att: JsonObject,
  placeholder: string,
  boneNames: readonly string[],
  opts: IngestOptions,
  report: Reports,
  at: { where: string },
): JsonObject {
  // `readAttachment` reads no `type` as `region` (`SkeletonJson:539`), and so
  // does `checkRigSpecKeys`. Both defaults are the parser's, not a guess.
  const type = att.type === undefined ? 'region' : String(att.type);
  const out: JsonObject = {};

  // A LINKED mesh, in either of the format's two spellings. The format decides
  // it — one branch of the reader for `mesh` and `linkedmesh`, and a truthy
  // `source` decides (`SkeletonJson.js:568-569`, `:582`) — so `type: "mesh"` carrying
  // `source` inverts to a link, and a `linkedmesh` with none does NOT: that map
  // is read as an ordinary mesh, whose `uvs` it does not have, and the parser
  // throws on it. Reading the second as a link would be this module inventing a
  // construct the file does not contain (issue #691).
  const linked = (type === 'mesh' || type === 'linkedmesh') && typeof att.source === 'string' && att.source.length > 0;

  // The three types the parser gives a texture `path` to — and reads a
  // `sequence` on. `readAttachment` reaches `getValue(map, "path", name)` in the
  // `region` branch (`SkeletonJson.js:529`) and in the shared `mesh`/`linkedmesh`
  // branch (`:560`); `boundingbox`, `path`, `point` and `clipping` are
  // constructed from the name alone and resolve no region at all.
  const resolvesRegion = linked || type === 'region' || type === 'mesh';

  /** The texture side, which the skeleton does not encode. Inverts `buildRigRegion`'s tail. */
  const carryArt = (): void => {
    if (att.path !== undefined) out.path = att.path;
    // `buildRigRegion` writes `path` when the image basename differs from the
    // name the attachment carries — its stated `name`, else the placeholder —
    // so naming the image after the region this attachment RESOLVES
    // (`path ?? name ?? placeholder`, the defaults the format's reader applies
    // at `SkeletonJson.js:526`, `:529`, `:560`) reproduces the same `path`
    // decision AND the same atlas region name.
    if (opts.art === 'loose') {
      const region = att.path ?? (typeof att.name === 'string' ? att.name : placeholder);
      out.image = `${String(region)}.png`;
    }
    if (att.width !== undefined) out.width = att.width;
    if (att.height !== undefined) out.height = att.height;
  };

  const geometry = (declaredPairs: number | undefined): void => {
    Object.assign(out, attachmentGeometry(att.vertices, declaredPairs, boneNames));
  };

  const vertexCount = typeof att.vertexCount === 'number' ? att.vertexCount : undefined;

  if (linked) {
    out.type = 'linkedmesh';
    carryArt();
    out.source = att.source;
    // Only what the file states. `slot`, `skin` and `timelines` each have a
    // parser default (this attachment's slot, the default skin, true), and
    // writing one the source omitted would be a rebuild that says more than the
    // file did — and `buildRigLinkedMesh` drops it again on the way back out.
    for (const field of ['slot', 'skin', 'timelines', 'color']) if (att[field] !== undefined) out[field] = att[field];
    const dropped = LINKED_MESH_UNREAD_KEYS.filter((field) => att[field] !== undefined);
    if (dropped.length > 0) {
      report.attachmentLinkGeometry(
        at.where,
        `the attachment is a LINKED mesh and states ${dropped.map((field) => `\`${field}\``).join(', ')}, which the ` +
          'parser reads with nothing at all: it returns from the `source` branch before `readVertices` ' +
          `(\`SkeletonJson.ts:582-586\`), so what this attachment draws is the geometry of ${JSON.stringify(att.source)}. ` +
          `The rebuild drops ${dropped.length === 1 ? 'it' : 'them'} — the rig spec refuses geometry on a link by name, ` +
          'and carrying it would write a spec `build` will not take. `A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN` ' +
          'is the same fact held against the source file',
      );
    }
  } else if (type === 'region') {
    carryArt();
    for (const field of ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'color']) {
      if (att[field] !== undefined) out[field] = att[field];
    }
  } else if (type === 'mesh') {
    out.type = 'mesh';
    carryArt();
    out.uvs = att.uvs;
    out.triangles = att.triangles;
    geometry(Array.isArray(att.uvs) ? att.uvs.length / 2 : undefined);
    // Carried rather than re-derived: `authoredHullAndEdges` takes an authored
    // pair as written and cross-checks `hull` against the triangles, so stating
    // both keeps the emitted arrays identical instead of equal-by-derivation.
    if (att.hull !== undefined) out.hull = att.hull;
    if (att.edges !== undefined) out.edges = att.edges;
    if (att.color !== undefined) out.color = att.color;
  } else if (type === 'boundingbox' || type === 'clipping') {
    out.type = type;
    out.vertexCount = att.vertexCount;
    geometry(vertexCount);
    if (att.color !== undefined) out.color = att.color;
    if (type === 'clipping') {
      for (const field of ['end', 'convex', 'inverse']) if (att[field] !== undefined) out[field] = att[field];
    }
  } else if (type === 'path') {
    out.type = 'path';
    out.vertexCount = att.vertexCount;
    geometry(vertexCount);
    for (const field of ['closed', 'constantSpeed', 'color']) if (att[field] !== undefined) out[field] = att[field];
    // Carried verbatim (issue #804), where until then it was dropped as `LOSS
    // PATH_LENGTHS` and re-measured. The editor measures it on the pose the
    // first update gives the path constraint — constraints applied — and rigc
    // does not pose, so the re-measure was a different number on every path a
    // constraint moves at rest, and on every weighted path over a scaled bone.
    if (att.lengths !== undefined) out.lengths = att.lengths;
  } else {
    report.attachmentType(
      type,
      at.where,
      `attachment type ${JSON.stringify(type)} is in the Spine 4.3 format and rigc does not emit it (it emits ` +
        `${ATTACHMENT_TYPES.join(', ')}; point is the one deferred type left — docs/SPEC_COVERAGE.md part 1-6 says ` +
        'what it would carry). The rebuild will not have this attachment',
    );
    return out;
  }

  // A numbered image series (issue #729). Carried as the file states it —
  // the four fields `readSequence` reads — wherever the rig spec can say it;
  // what is left for the blocker is a block the parser reads into a series
  // that is not the one written, or one on a kind the parser never reads it on.
  // `null` is the parser's own absent (`getValue(map, "sequence", null)`), so it
  // is read as no series rather than as a malformed one.
  if (att.sequence !== undefined && att.sequence !== null) {
    const refusal = resolvesRegion
      ? sequenceBlockRefusal(att.sequence)
      : `the attachment is a ${type}, and \`readAttachment\` reads a \`sequence\` only on a region or a mesh ` +
        '(`SkeletonJson.js:530`, `:561`) — the parser never read this one, and the rig spec refuses it there by name';
    if (refusal === null) {
      const seq = att.sequence as JsonObject;
      const carried: JsonObject = {};
      for (const field of ['count', 'start', 'digits', 'setup']) if (seq[field] !== undefined) carried[field] = seq[field];
      out.sequence = carried;
      // The frames ARE the art: `<path><number>` regions, which on the loose
      // route are PNGs of those names. A single `image` would name one region
      // the series does not have, and the rig spec refuses the pair.
      delete out.image;
    } else {
      report.attachmentSequence(
        at.where,
        `the attachment's \`sequence\` block is ${JSON.stringify(att.sequence)}: ${refusal}. The rebuild draws the ` +
          'single region this attachment names instead of a series',
      );
    }
  }
  // 🔑 The attachment's own `name`, carried VERBATIM wherever the source states
  // one — and nowhere else (issue #796). It is the runtime's `Attachment.name`
  // (`getValue(map, "name", placeholder)`, `SkeletonJson.js:526`) and, with no
  // `path`, the region the attachment draws; the rig spec has a field for it
  // and `compile` writes exactly what that field states, so nothing about it is
  // lost and nothing is re-derived. A name equal to its placeholder is carried
  // too: the source spelled it, and the rebuild is held to the source's text.
  // Put right after `type`, the order `RIG_KEYS` gives the field.
  if (att.name === undefined) return out;
  const { type: carriedType, ...rest } = out;
  return carriedType === undefined ? { name: att.name, ...rest } : { type: carriedType, name: att.name, ...rest };
}
