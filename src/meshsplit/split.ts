import { formatWalk } from '../mesh.ts';
import { splitRigSkin, type RigSpec } from '../rig.ts';
import { isRecord, pieceSlotName, quoteList, shortList, SplitError, SPLIT_SPEC, type SplitPlant, type SplitRecord, type SplitRequest, type SplitResult } from './contract.ts';
import { readSource } from './input.ts';
import { orderPieces } from './topology.ts';
import { splitAttachments } from './attachments.ts';
import { splitDeform } from './deform.ts';
import { checkReferences, copySlots } from './slots.ts';

/**
 * The mesh attachments a build of `rig` (with no manifest beside it) counts
 * against `invariants.meshSlots`: every `type: "mesh"` in every skin that does
 * not borrow its geometry through `source` — a linked mesh is not counted — the
 * authored ones included, because a stated budget counts them. The selftest
 * holds this to the compile refusal's own count (SPL14).
 */
function budgetedMeshCount(rig: RigSpec): number {
  let count = 0;
  for (const [name, skin] of Object.entries(rig.skins ?? {})) {
    for (const map of Object.values(splitRigSkin(skin, `skin "${name}"`).attachments)) {
      for (const entry of Object.values(map)) {
        const att: unknown = entry;
        if (isRecord(att) && att.type === 'mesh' && att.source === undefined) count++;
      }
    }
  }
  return count;
}

/**
 * Propose the split of one authored mesh into its pieces.
 *
 * The specs are not edited: the proposal is built on copies. A mesh of one piece
 * answers `whole` with the line that says so; anything the split cannot carry
 * throws `SplitError` naming it.
 */
export function splitMesh(request: SplitRequest, plant: SplitPlant = {}): SplitResult {
  const rig = structuredClone(request.rig);
  const motion = structuredClone(request.motion);
  const source = readSource(rig, request);
  const { at, skinName, slotName, placeholder, vertexCount, triangles, pieces, orphans, declared } = source;
  if (pieces.length === 0) throw new SplitError(`${at} has no triangles`, 1);
  if (pieces.length === 1) {
    // A connected pinch or repeated index is not a valid one-piece mesh.
    orderPieces(pieces, triangles, at);
    return {
      kind: 'whole',
      line:
        `${at} is one piece — its ${triangles.length / 3} triangle(s) over ${vertexCount - orphans.length} vertices each reach every other through shared vertices` +
        `${orphans.length === 0 ? '' : ` (and ${orphans.length} vertex(es) no triangle names: ${shortList(orphans)})`}; nothing to split, and nothing written`,
    };
  }
  const names = pieces.map((_p, i) => pieceSlotName(slotName, i + 1));
  for (const name of names.slice(1)) {
    if (declared.has(name)) {
      throw new SplitError(`${at} is ${pieces.length} pieces, and piece ${names.indexOf(name) + 1}'s slot would be "${name}", which the rig spec already declares; rename that slot and split again`, 1);
    }
  }

  checkReferences(rig, motion, source);
  const { orders, hulls, renumbered } = orderPieces(pieces, triangles, at);
  const pieceOf = new Array<number>(vertexCount).fill(-1);
  orders.forEach((order, p) => {
    for (const v of order) pieceOf[v] = p;
  });
  const { pieceAttachments, droppedEdges } = splitAttachments(source, orders, pieceOf, plant);
  const deformLines = splitDeform(motion, source, names, orders, pieceOf, plant);
  const trackLines = copySlots(rig, motion, source, names, pieceAttachments);
  const folds = rig.invariants?.deformMayFold;
  if (request.images !== undefined) rig.images = request.images;

  // --- the record and the lines --------------------------------------------------------------------------------
  const record: SplitRecord = {
    spec: SPLIT_SPEC,
    skin: skinName,
    slot: slotName,
    attachment: placeholder,
    vertices: vertexCount,
    triangles: triangles.length / 3,
    pieces: pieces.map((piece, p) => ({
      slot: names[p],
      attachment: placeholder,
      vertices: orders[p],
      triangles: piece.triangles,
      hull: hulls[p],
      renumbered: renumbered[p],
    })),
    dropped: orphans,
  };
  const lines: string[] = [
    `mesh     ${at}: ${vertexCount} vertices, ${triangles.length / 3} triangles, ${pieces.length} pieces (triangles that share a vertex are one piece)`,
    ...pieces.map((piece, p) =>
      `piece ${p + 1}  slot "${names[p]}"${p === 0 ? ' (the original slot)' : ` (new, drawn after "${names[p - 1]}")`}: ${orders[p].length} vertices, ${piece.triangles.length} triangles, hull ${hulls[p]} — ` +
        (renumbered[p]
          ? `renumbered outline first, as the hull rule needs: piece vertex 0.. is original ${formatWalk(orders[p].slice(0, hulls[p]))}, then the interior ${shortList(orders[p].slice(hulls[p]))}`
          : `original order kept: ${shortList(orders[p])}`),
    ),
  ];
  // Interleaving: a later piece's triangle listed before an earlier piece's last one.
  for (let p = 1; p < pieces.length; p++) {
    const earlierLast = Math.max(...pieces.slice(0, p).map((q) => q.triangles[q.triangles.length - 1]));
    const first = pieces[p].triangles[0];
    if (first < earlierLast) {
      lines.push(
        `order    piece ${p + 1}'s triangle ${first} is listed before triangle ${earlierLast} of an earlier piece: the original drew their triangles interleaved, and the split draws each piece whole, after the one before it — where they overlap on screen, the stacking can differ`,
      );
      break;
    }
  }
  if (orphans.length > 0) lines.push(`dropped  ${orphans.length} vertex(es) no triangle names, ${shortList(orphans)}: no piece holds them and neither rig draws them`);
  if (droppedEdges.length > 0) {
    const shown = droppedEdges.length <= 12 ? droppedEdges.join(', ') : `${droppedEdges.slice(0, 12).join(', ')}, … ${droppedEdges.length - 12} more`;
    lines.push(`dropped  ${droppedEdges.length} stated edge(s) between vertices no triangle names, ${shown}: no piece holds them, so no piece's "edges" states them`);
  }
  lines.push(...deformLines, ...trackLines);
  if (folds?.some((entry) => entry.slot === slotName)) lines.push(`invariant invariants.deformMayFold names slot "${slotName}"; its entry is copied to ${quoteList(names.slice(1))}`);
  const budget = rig.invariants?.meshSlots;
  if (budget !== undefined) {
    // Counted over the proposal itself, the new slots' meshes included: the arithmetic the build's own refusal does.
    const total = budgetedMeshCount(rig);
    const head = `invariant invariants.meshSlots states ${budget}, and the split adds ${names.length - 1} mesh slot(s): the proposal's skins hold ${total} mesh attachment(s)`;
    lines.push(
      total > budget
        ? `${head}, ${total - budget} over the budget, so its build is refused at compile ("${total} mesh slot(s) emitted") unless the rig spec raises invariants.meshSlots by ${total - budget}, to ${total}; the split leaves the budget as the spec states it`
        : `${head}, within the budget; the split leaves it as the spec states it`,
    );
  }
  return { kind: 'split', rig, motion, record, lines };
}
