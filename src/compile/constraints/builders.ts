import { CompileError } from '../../errors.ts';
import { f32 } from '../../core/float32.ts';
import {
  RIG_FROM_PROPERTIES,
  RIG_PATH_POSITION_MODES,
  RIG_PATH_ROTATE_MODES,
  RIG_PATH_SPACING_MODES,
  RIG_SCALE_Y_MODES,
} from '../../rig.ts';
import type { ModelConstraint } from '../../model.ts';
import { constraintFields, type ConstraintContext, type RigConstraintInput } from './fields.ts';
import { checkSliderRange } from './slider-range.ts';

/** The six property names a transform constraint may map between (`:241`, `:521`). */
const TRANSFORM_PROPERTIES = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'];

/** Each builder receives the enum values for its kind from the rig dispatcher. */
export function constraintBuilders(spec: RigConstraintInput, ctx: ConstraintContext, where: string) {
  const { needBone, needEnum, needNumber, out, made, copy, boneList } = constraintFields(spec, ctx, where);

  function ik(scaleY: unknown): ModelConstraint {
    out.bones = boneList();
    out.target = needBone(spec.target, 'target');
    // `scaleY` is the `ScaleYMode` enum, not a number or a flag: the parser runs
    // it through `Utils.enumValue` (`:150`), which resolves an unknown name to
    // `undefined` and assigns it without a word. Out of `copy` for that reason —
    // see `RIG_SCALE_Y_MODES`.
    if (scaleY !== undefined) out.scaleY = needEnum(scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy(['mix', 'softness', 'bendPositive', 'compress', 'stretch', 'skin']);
    return made('ik');
  }
  function transform(): ModelConstraint {
    out.bones = boneList();
    out.source = needBone(spec.source, 'source');
    const properties = spec.properties as Record<string, { to?: Record<string, unknown> }> | undefined;
    for (const [from, entry] of Object.entries(properties ?? {})) {
      // The parser THROWS on a name outside the six, which is one of the few
      // places in this format that does not fail silently — but it throws at load
      // time, in the consumer's process, and that is late.
      if (!TRANSFORM_PROPERTIES.includes(from)) {
        throw new CompileError(`${where}: properties has "${from}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_PROPERTY_UNKNOWN');
      }
      for (const to of Object.keys(entry?.to ?? {})) {
        if (!TRANSFORM_PROPERTIES.includes(to)) {
          throw new CompileError(`${where}: properties.${from}.to has "${to}"; known: ${TRANSFORM_PROPERTIES.join(', ')}`, 'CE_COMPILE_TRANSFORM_TO_PROPERTY_UNKNOWN');
        }
      }
    }
    if (properties !== undefined) out.properties = properties;
    copy([
      'localSource',
      'localTarget',
      'additive',
      'clamp',
      'rotation',
      'x',
      'y',
      'scaleX',
      'scaleY',
      'shearY',
      'mixRotate',
      'mixX',
      'mixY',
      'mixScaleX',
      'mixScaleY',
      'mixShearY',
      'skin',
    ]);
    return made('transform');
  }
  function path(modes: Record<'positionMode' | 'spacingMode' | 'rotateMode', unknown>): ModelConstraint {
    out.bones = boneList();
    // The parser throws `Couldn't find slot X for path constraint Y` on a miss —
    // loud, but in the consumer's process. The silent half is the one below it.
    const slot = spec.slot;
    if (typeof slot !== 'string' || !ctx.slotNames.has(slot)) {
      throw new CompileError(`${where}: slot names ${JSON.stringify(slot)}, which the rig does not declare as a slot`, 'CE_COMPILE_CONSTRAINT_SLOT_UNKNOWN');
    }
    if (!ctx.pathSlots.has(slot)) {
      // `PathConstraint.update` opens with
      // `if (!(attachment instanceof PathAttachment)) return`, so a constraint
      // aimed at a slot that never shows a path does nothing whatsoever — no
      // error, no warning, and every mix in the file still says it is on.
      throw new CompileError(
        `${where}: slot "${slot}" has no path attachment in any skin, so the constraint has no curve to follow — ` +
          'PathConstraint.update returns immediately unless the slot\'s attachment is a path, which means this ' +
          'constraint would load, report every mix it was given, and move nothing. ' +
          'Give that slot an attachment with "type": "path".', 'CE_COMPILE_PATH_CONSTRAINT_SLOT_NO_PATH',
      );
    }
    out.slot = slot;
    for (const [field, allowed] of [
      ['positionMode', RIG_PATH_POSITION_MODES],
      ['spacingMode', RIG_PATH_SPACING_MODES],
      ['rotateMode', RIG_PATH_ROTATE_MODES],
    ] as const) {
      if (modes[field] !== undefined) out[field] = needEnum(modes[field], field, allowed);
    }
    for (const field of ['rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY'] as const) {
      if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
    }
    copy(['skin']);
    return made('path');
  }
  function slider(property: unknown): ModelConstraint {
    // ⭐ The one field in a rig spec that points at the MOTION spec. It is
    // resolved in a second pass over the constraints array once the animations
    // are read (`:495-507`) and a miss throws `Slider animation not found`, so
    // the refusal here is what turns that into a message naming both files.
    const animation = spec.animation;
    if (typeof animation !== 'string' || animation.length === 0) {
      throw new CompileError(
        `${where}: a slider needs an "animation" — the animation it applies. Without one the parser's second pass ` +
          'over the constraints array throws `Slider animation not found`.', 'CE_COMPILE_SLIDER_ANIMATION_MISSING',
      );
    }
    if (!ctx.animationNames.has(animation)) {
      const known = [...ctx.animationNames];
      throw new CompileError(
        `${where}: applies animation "${animation}", which the motion spec does not declare` +
          (known.length ? ` (it declares: ${known.join(', ')})` : ' (it declares none at all)'), 'CE_COMPILE_SLIDER_ANIMATION_UNKNOWN',
      );
    }
    // 🔁 The editor keeps a slider's animation by index and re-sorts the object
    // the file lists array-index names first in (issue #1040, measured).
    const repointed = ctx.sliderAnimationTheEditorRepoints(animation, [...ctx.animationNames]);
    if (repointed !== null) {
      const spelled = repointed.indexNames.map((name) => `"${name}"`).join(', ');
      throw new CompileError(
        `${where}: applies animation "${animation}", which the Spine file lists at index ${repointed.fileIndex} of ` +
          `its animations and the Spine editor sorts to index ${repointed.editorIndex} — so an editor import ` +
          `repoints this slider to "${repointed.becomes}", in a file that still parses and gates green. A JSON object ` +
          `lists every array-index key (${spelled} here) before the rest, the editor re-sorts the animations into its ` +
          'own order on import, and a slider holds its animation by index (measured on Spine 4.3.26; AUTHORING R10). ' +
          `Rename ${spelled} so no animation name is a plain non-negative integer — a prefix or a leading zero ` +
          `("a${repointed.indexNames[0]}", "0${repointed.indexNames[0]}") puts the file's order and the editor's in step.`, 'CE_COMPILE_SLIDER_ANIMATION_EDITOR_ORDER',
      );
    }
    out.animation = animation;
    for (const field of ['additive', 'loop'] as const) {
      if (spec[field] !== undefined) out[field] = spec[field];
    }
    if (spec.mix !== undefined) out.mix = f32(needNumber(spec.mix, 'mix'));
    // `bone` is the switch between the two models, so the fields of the model
    // that was NOT chosen are refused rather than emitted: the parser reads
    // `time` only in the `else` branch and the property fields only in the `if`,
    // so the losing half is data no runtime will ever look at.
    const timeSide = ['time'] as const;
    const boneSide = ['property', 'from', 'to', 'scale', 'max', 'local'] as const;
    if (spec.bone !== undefined) {
      out.bone = needBone(spec.bone, 'bone');
      if (typeof property !== 'string' || !RIG_FROM_PROPERTIES.includes(property as (typeof RIG_FROM_PROPERTIES)[number])) {
        throw new CompileError(
          `${where}: drives off bone "${String(spec.bone)}" but its property is ${JSON.stringify(property)}; ` +
            `known: ${RIG_FROM_PROPERTIES.join(', ')} (the parser throws on anything else)`, 'CE_COMPILE_SLIDER_BONE_PROPERTY_UNKNOWN',
        );
      }
      out.property = property;
      for (const field of ['from', 'to', 'scale', 'max'] as const) {
        if (spec[field] !== undefined) out[field] = f32(needNumber(spec[field], field));
      }
      if (spec.local !== undefined) out.local = spec.local;
      // A nonzero input can round to zero in the emitted mapping.
      if (out.scale === 0) {
        // time = to + (value - from) * 0, so the slider holds one frame forever.
        throw new CompileError(`${where}: scale is 0, so the bone's property cannot move the slider's time at all`, 'CE_COMPILE_SLIDER_SCALE_ZERO');
      }
      const fromValue = spec.from === undefined ? 0 : needNumber(spec.from, 'from');
      const toTime = spec.to === undefined ? 0 : needNumber(spec.to, 'to');
      const perUnit = spec.scale === undefined ? 1 : needNumber(spec.scale, 'scale');
      const duration = ctx.animationDurations.get(animation) ?? 0;
      checkSliderRange(spec, where, property, animation, duration, fromValue, toTime, perUnit);
      for (const field of timeSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares both a "bone" and "${field}". A slider with a bone takes its time from that bone's ` +
              `property; "${field}" is read only by the bone-less form (\`:361\`), so it would be dropped in silence.`, 'CE_COMPILE_SLIDER_BONELESS_FIELD_WITH_BONE',
          );
        }
      }
    } else {
      if (spec.time !== undefined) out.time = f32(needNumber(spec.time, 'time'));
      for (const field of boneSide) {
        if (spec[field] !== undefined) {
          throw new CompileError(
            `${where}: declares "${field}" but no "bone". Every one of ${boneSide.join('/')} is read only inside the ` +
              "parser's `if (boneName)` branch (`:350-360`), so it would be dropped in silence. Name the driving bone, " +
              'or key `slider.<name>.time` in the motion spec instead.', 'CE_COMPILE_SLIDER_BONE_FIELD_WITHOUT_BONE',
          );
        }
      }
    }
    copy(['skin']);
    return made('slider');
  }
  function physics(scaleY: unknown): ModelConstraint {
    out.bone = needBone(spec.bone, 'bone');
    // The same `ScaleYMode` enum an ik constraint carries, under the same key
    // and through the same silent `Utils.enumValue` (`:301`).
    if (scaleY !== undefined) out.scaleY = needEnum(scaleY, 'scaleY', RIG_SCALE_Y_MODES);
    copy([
      'x',
      'y',
      'rotate',
      'scaleX',
      'shearX',
      'limit',
      'fps',
      'inertia',
      'strength',
      'damping',
      'mass',
      'wind',
      'gravity',
      'mix',
      'inertiaGlobal',
      'strengthGlobal',
      'dampingGlobal',
      'massGlobal',
      'windGlobal',
      'gravityGlobal',
      'mixGlobal',
      'skin',
    ]);
    return made('physics');
  }
  return { ik, transform, path, slider, physics };
}
