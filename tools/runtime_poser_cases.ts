/**
 * The runtime poser's controls (issue #1591): public, generated fixtures and
 * the gallery, every one compared with the oracle at tolerance 0 through
 * `tools/core_gate.ts`'s third dumper. Importing runs nothing; the selftest's
 * `runtime-poser` suite calls `runtimePoserCases`, and the allocation control
 * runs this file as a child process (`--alloc`, below).
 *
 * Implementation lives in acyclic sub-modules under `tools/runtime_poser_cases/`.
 */
export { populationProbe, probeModel, type ProbeSpec, type RuntimeCasesInput } from './runtime_poser_cases/probes.ts';
export { allocationPerFrame, stepAgainstTrack } from './runtime_poser_cases/helpers.ts';
export { runtimeAttachmentIdentityCase, runtimePoserCases } from './runtime_poser_cases/cases.ts';
import { allocChild } from './runtime_poser_cases/helpers.ts';

if (import.meta.main && process.argv[2] === '--alloc') process.exit(allocChild(process.argv.slice(3)));
