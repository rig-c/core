import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { compileModel, CompileError } from '../../../src/compile.ts';
import { writeModelRecordsProbe } from '../../support/model-fixtures.ts';
import { probeDetail } from '../../support/report.ts';

export function checkAttachmentTargets(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { dirs, motionPath } = writeModelRecordsProbe();
  const problems: string[] = [];
  try {
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const rig = JSON.parse(readFileSync(dirs.rigPath, 'utf8')) as {
      slots: Array<{ name: string; bone: string; attachment?: string }>;
      skins: { default: Record<string, Record<string, Record<string, unknown>>> };
    };
    const compileWith = (timelines: Record<string, unknown>) => {
      motion.animations.keyed = { duration: 0, tracks: [], ...timelines };
      writeFileSync(motionPath, JSON.stringify(motion));
      return compileModel({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    };
    const keys = [{ t: 0 }];
    for (const [family, realSlot] of [['deform', 'meshslot'], ['sequence', 'seq']] as const) {
      for (const name of ['__proto__', 'constructor']) {
        for (const [slot, attachment, code, detail] of [
          [name, 'missing', 'CE_COMPILE_ATTACHMENT_TIMELINE_SLOT_EMPTY',
            `skin "default" gives slot "${name}" no attachments, and this rig does not declare that slot at all`],
          [realSlot, name, 'CE_COMPILE_ATTACHMENT_TIMELINE_ATTACHMENT_UNKNOWN',
            `slot "${realSlot}" in skin "default" has no attachment "${name}"`],
        ]) {
          try {
            compileWith({ [family]: [{ slot, attachment, keys }] });
            problems.push(`${family} ${slot}/${attachment}: accepted`);
          } catch (error) {
            const at = `animation "keyed" ${family} default/${slot}/${attachment}`;
            if (!(error instanceof CompileError) || error.code !== code || !error.message.includes(`${at}: ${detail}`)) {
              problems.push(`${family} ${slot}/${attachment}: expected ${code}, got ${error instanceof CompileError ? error.code : String(error)}`);
            }
          }
        }
      }
    }

    const skins = rig.skins.default;
    const targets = [
      { family: 'deform', slot: '__proto__', attachment: 'constructor', record: skins.meshslot.m },
      { family: 'sequence', slot: 'constructor', attachment: '__proto__', record: { ...skins.seq.glint_, path: 'glint_' } },
    ] as const;
    for (const { slot, attachment, record } of targets) {
      rig.slots.push({ name: slot, bone: 'root', attachment });
      Object.defineProperty(skins, slot, { value: { [attachment]: record }, enumerable: true });
    }
    writeFileSync(dirs.rigPath, JSON.stringify(rig));
    const { model } = compileWith(Object.fromEntries(targets.map(({ family, slot, attachment }) => [
      family, [{ slot, attachment, keys }],
    ])));
    const timelines = model.animations.get('keyed')?.attachments.get('default');
    for (const { family, slot, attachment } of targets) {
      if (timelines?.get(slot)?.get(attachment)?.[family]?.length !== 1) {
        problems.push(`${family} ${slot}/${attachment}: own target lost`);
      }
    }
  } catch (error) {
    problems.push(String(error));
  } finally {
    rmSync(dirs.dir, { recursive: true, force: true });
  }
  const held = problems.length === 0;
  say(
    'MA2020_ATTACHMENT_TIMELINES_REQUIRE_OWN_SLOT_AND_PLACEHOLDER_NAMES',
    held,
    probeDetail(held, problems, '8 missing slot or placeholder cases name the missing entry; the same spellings as own keys bind deform and sequence'),
    'The skin tables are ordinary objects, so inherited properties can look like emitted targets unless both lookups require own keys.',
  );
}
