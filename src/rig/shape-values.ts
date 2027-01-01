import { CompileError } from '../errors.ts';
import { refuseNumbersTheFileCannotCarry, refuseValuesOfTheWrongType, refuseValuesOutsideTheirSet, type ShapeVisit } from '../keys.ts';
import { deformSliderCombinationProblem } from './invariants.ts';
import { isObj } from './object.ts';
import { RIG_ENUMS, RIG_KEYS, RIG_TYPES } from './schema.ts';
import { rigPlace, visitRigShapes } from './shapes.ts';

/** The five `kind` names a generator may carry, and the order `RIG_KEYS` takes them in. */
export const RIG_GENERATOR_KINDS = ['ring', 'ribbon', 'contour', 'grid', 'segments'] as const;

/** The generator `kind` names, and the shape each one's keys come from. */
const GENERATOR_SHAPE: Record<(typeof RIG_GENERATOR_KINDS)[number], keyof typeof RIG_KEYS> = {
  ring: 'RigRingGenerator',
  ribbon: 'RigRibbonGenerator',
  contour: 'RigContourGenerator',
  grid: 'RigGridGenerator',
  segments: 'RigSegmentsGenerator',
};

function checkRigSpecKeys(raw: Record<string, unknown>, where: string) {
  return visitRigShapes(raw, where, RIG_KEYS, (gen, who) => {
    const kind = RIG_GENERATOR_KINDS.find((k) => k === gen.kind);
    const genShape = kind === undefined ? undefined : GENERATOR_SHAPE[kind];
    // 🚨 An unknown `kind` used to be skipped here as "the mesh builder's
    // refusal", and the mesh builder had none: `buildGeneratedMesh` fell
    // through to the ring branch and threw a TypeError reading
    // `generator.size` (issue #900). `kind` chooses the row every other key
    // of the generator is checked against, so this dispatch is the one
    // place that can refuse it — before any of those keys is judged.
    if (genShape === undefined) {
      const stated = gen.kind === undefined ? 'absent' : (JSON.stringify(gen.kind) ?? String(gen.kind));
      throw new CompileError(
        `${where}: ${who} generator.kind is ${stated}; one of ${RIG_GENERATOR_KINDS.map((k) => JSON.stringify(k)).join(', ')} — ` +
          'the kind names the builder, and each builder reads its own keys, so nothing about the mesh can be checked or built without one', 'CE_RIG_GENERATOR_KIND',
      );
    }
    return genShape;
  });
}

export function checkRigShapeValues(raw: Record<string, unknown>, where: string): void {
  const visits = checkRigSpecKeys(raw, where);
  const place = rigPlace(raw);
  if (isObj(raw.invariants)) {
    const problem = deformSliderCombinationProblem(raw.invariants.deformSliderCombinations, 'invariants.deformSliderCombinations');
    if (problem !== undefined) throw new CompileError(`${where}: ${problem}`, 'CE_RIG_DEFORM_SLIDER_COMBINATIONS');
  }
  // Every value the scan admitted, against the type its key holds, before any
  // reader — here or in `compile` — has done arithmetic on it (issue #890).
  // ⚠️ It runs ahead of this function's own field checks on purpose: those read
  // values too, and a reader that meets a wrong type names the wrong fault —
  // `constraint.skin === true` reads `"skin": "true"` as a constraint that asks
  // for no skin. The price, measured, is three controls whose type half pinned an
  // older sentence (RF86, PS177, PS189); their other halves are unchanged.
  const shapeVisits: ShapeVisit[] = visits.map((v) => ({ node: v.node, shape: v.shape, name: (tail) => place([...v.path, ...tail]) }));
  refuseValuesOfTheWrongType(shapeVisits, RIG_TYPES, where);
  // A name outside an `enum` row's stated set (issue #900), after the type walk
  // and over the same visits: `boneIndexing: "foo"` built as the default and
  // `from.rotation: "foo"` as no rotation, both green. A row whose entry names
  // an owner is that reader's to refuse, in its own words.
  refuseValuesOutsideTheirSet(shapeVisits, RIG_TYPES, RIG_ENUMS, where);
  // After the key check, so a misspelled key is named as a misspelling before
  // its value is judged, and before every reader below, so no range rule or
  // derived number ever meets a value the file cannot carry (issue #881).
  if (isObj(raw.invariants) && raw.invariants.deformSliderCombinations !== undefined) {
    // The tuple values are pose inputs stored only in model metadata. Their
    // finite-number check above is independent of the Spine float32 grid.
    const { deformSliderCombinations: _combinations, ...invariants } = raw.invariants;
    refuseNumbersTheFileCannotCarry({ ...raw, invariants }, where, place);
  } else {
    refuseNumbersTheFileCannotCarry(raw, where, place);
  }
}
