import { reportCase } from '../support/report.ts';
import { rmSync } from 'node:fs';
import { prepareEditor } from './editor-roundtrip/prepare-editor.ts';
import { trialDetection } from './editor-roundtrip/trial-detection.ts';
import { diagnostics } from './editor-roundtrip/diagnostics.ts';
import { buildInputs } from './editor-roundtrip/build-inputs.ts';
import { skeletonReader } from './editor-roundtrip/skeleton-reader.ts';
import { skinsAndDiff } from './editor-roundtrip/skins-and-diff.ts';
import { emptyRenders } from './editor-roundtrip/empty-renders.ts';
import { storedTrips } from './editor-roundtrip/stored-trips.ts';
import { convexFlags } from './editor-roundtrip/convex-flags.ts';

// ---------------------------------------------------------------------------
// the editor round trip's refusals — issue #410
// ---------------------------------------------------------------------------
//
// `tools/editor_roundtrip.ts` needs a LICENSED Spine editor and CI has none, so
// what is gated here is not the round trip — it is what the tool does when the
// editor is wrong. That is the whole half of the file a machine with no editor
// can answer for, and it was the unexercised half: the no-editor branch had
// never executed anywhere until 2026-09-05, because the tool was written on the
// machine that has the editor.
//
// ⛔ Nothing here needs an editor. Every case points the tool at a STUB written
// into a temp directory, so the question is whether the refusal fires and what
// it says, never whether any editor works. A control that needed an editor would
// report SKIP forever, which this file treats as worse than useless.
//
// ⭐ ERT05 is the load-bearing one and it is the only case that must NOT be
// refused. `--editor` exists precisely so a licensed editor at a nonstandard
// path can be used; a detector that refused on a hunch would lock out the one
// caller the flag was built for, and a suite made only of refusals would pass a
// tool that refuses everything.
//
// ⚠️ ERT02 and ERT03 also assert that the stub was never RUN. Running the trial
// is the hazard — `--version` on the 4.3.06 macOS trial printed its banner and
// then did not return, measured at a 20 s bound on 2026-09-05 — so "refused" and
// "refused before starting a process" are different claims and only the second
// one is worth anything.
// ---------------------------------------------------------------------------

function runEditorRoundtripSuite(): number {
  console.log('\n── editor_roundtrip refusals (subprocess: bun tools/editor_roundtrip.ts …) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const editorFixture = prepareEditor();
  trialDetection(say, editorFixture);
  const logChecks = diagnostics(say, editorFixture);
  buildInputs(say, editorFixture);
  skeletonReader(say, editorFixture, logChecks);
  skinsAndDiff(say, editorFixture);
  emptyRenders(say, editorFixture);
  storedTrips(say, editorFixture);
  convexFlags(say, editorFixture);
  const { root } = editorFixture;

  rmSync(root, { recursive: true, force: true });
  return bad;
}

export { runEditorRoundtripSuite };
