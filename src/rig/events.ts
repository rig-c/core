import { CompileError } from '../errors.ts';
import { isObj } from './object.ts';

export function checkEvents(raw: Record<string, unknown>, where: string): void {
  if (raw.events !== undefined) {
    if (!isObj(raw.events)) {
      throw new CompileError(
        `${where}: "events" is an object keyed by event name (\`{ "footstep": {} }\`), not an array — the format's own shape`, 'CE_RIG_EVENTS_TABLE',
      );
    }
    for (const [name, def] of Object.entries(raw.events)) {
      if (name.length === 0) throw new CompileError(`${where}: an event has an empty name`, 'CE_RIG_EVENT_NAME_EMPTY');
      if (!isObj(def)) {
        throw new CompileError(`${where}: event "${name}" must be an object of payload defaults (use {} for none)`, 'CE_RIG_EVENT_DEFAULTS_OBJECT');
      }
      for (const field of ['int', 'float', 'volume', 'balance'] as const) {
        const v = def[field];
        if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) {
          throw new CompileError(`${where}: event "${name}" has ${field} ${JSON.stringify(v)}, which is not a finite number`, 'CE_RIG_EVENT_NUMBER_FINITE');
        }
      }
      if (def.int !== undefined && !Number.isInteger(def.int)) {
        throw new CompileError(`${where}: event "${name}" has int ${JSON.stringify(def.int)}; the payload is an integer`, 'CE_RIG_EVENT_INT_WHOLE');
      }
      for (const field of ['string', 'audio'] as const) {
        if (def[field] !== undefined && typeof def[field] !== 'string') {
          throw new CompileError(`${where}: event "${name}" has ${field} ${JSON.stringify(def[field])}, which is not a string`, 'CE_RIG_EVENT_STRING_TYPE');
        }
      }
      // Both the defaults and later motion overrides depend on a truthy audioPath.
      // Reject an empty path here even when the motion supplies the first override.
      if (def.audio === '') {
        throw new CompileError(
          `${where}: event "${name}" has audio ""; give a non-empty audio path or omit "audio"`, 'CE_RIG_EVENT_AUDIO_REQUIRED',
        );
      }
      // Without an audio path they are dropped with no error, so a spec that
      // wrote them down would carry a number no runtime ever reads.
      for (const field of ['volume', 'balance'] as const) {
        if (def[field] !== undefined && def.audio === undefined) {
          throw new CompileError(
            `${where}: event "${name}" declares ${field} but no "audio"; the parser reads ${field} only when an audio path is set, so it would be dropped in silence`, 'CE_RIG_EVENT_AUDIO_REQUIRED',
          );
        }
      }
    }
  }
}
