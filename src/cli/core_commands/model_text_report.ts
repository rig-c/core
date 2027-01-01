import type { validateEmittedText } from '../../assertions/emitted/index.ts';
import type { validateModel } from '../../assertions/model/index.ts';
import { reportLines } from '../../assertions/report.ts';

export function printCoreBuildReport(
  report: Parameters<typeof reportLines>[0],
  model: ReturnType<typeof validateModel>,
  text: ReturnType<typeof validateEmittedText>,
) {
  for (const line of reportLines(report)) console.log(line);
  console.log(
    `  ..    ${Object.entries(report.stats)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ')}`,
  );
  const ran = (r: { passed: string[]; failures: Array<{ assertion: string }>; skipped: Array<{ assertion: string }>; profileSkipped: Array<{ assertion: string }> }): number =>
    new Set([...r.passed, ...r.failures.map((f) => f.assertion), ...r.skipped.map((x) => x.assertion), ...r.profileSkipped.map((x) => x.assertion)]).size;
  const notRun = text.skipped.filter((x) => x.assertion === 'A00_ROUNDTRIP_PARSE').map((x) => x.assertion);
  // The line is spelled from the values the `--report` document carries as the gate's `here` (issue #1213).
  const here = { modelSide: ran(model), restated: ran(text) - notRun.length, notRun };
  console.log(
    `  ..    here: ${here.modelSide} rule(s) on the model side over the document, ${here.restated} of the round trip's own restated over the emitted text; ` +
      `not run: ${here.notRun.join(', ') || 'none'} — spine-core's parse, which only the entry that links spine-core runs, on build and validate: ` +
      `installed, the same \`rigc\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, \`bun cli.ts\``,
  );
  return here;
}
