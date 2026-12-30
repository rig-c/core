import { underSkin, type CompiledDocument } from '../../src/core/index.ts';
import { pathAttachmentRows, pathRows, type CorePathRecord } from '../../src/core/constraints_path.ts';
import { physicsRows, type CorePhysicsRecord } from '../../src/core/constraints_physics.ts';
import { noSkinView } from '../../src/render_core.ts';
import { type Num, type OraclePhysicsRow } from './document.ts';
import { ORACLE_NO_SKIN } from './sampling.ts';

/** How the core dumper turns the `--skin` option into the document it poses — `viewOf`, unless a control plants a misreading (issue #1051's `CO30`). */
export type SkinViewOf = (model: CompiledDocument, skin: string) => CompiledDocument;

/** The core's view of `model` under the `--skin` option: no skin set, every skin merged, or one by name (`underSkin`). */
export function viewOf(model: CompiledDocument, skin: string): CompiledDocument {
  return skin === ORACLE_NO_SKIN ? noSkinView(model) : underSkin(model, skin);
}

/** Both model-based dumpers copy these records in model order, before their independently posed rows. */
export function modelRosters(doc: CompiledDocument, round: (v: number) => Num) {
  return {
    bones: doc.bones.map((b) => b.name),
    slots: doc.slots.map((s): [string, string] => [s.name, s.bone]),
    skins: doc.skins.map((s) => s.name),
    constraints: doc.constraints.map((c): [string, string] => [c.kind, c.name]),
    physics: physicsRows(doc.constraints.flatMap((c) => (c.record?.kind === 'physics' ? [c.record as CorePhysicsRecord] : [])), round) as unknown as OraclePhysicsRow[],
    paths: pathRows(doc.constraints.flatMap((c) => (c.record?.kind === 'path' ? [c.record as CorePathRecord] : [])), round),
    pathAttachments: pathAttachmentRows(doc.skins, round),
  };
}
