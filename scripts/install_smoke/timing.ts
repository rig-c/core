type SmokePhase = 'pack' | 'install' | 'build';
export type TimePhase = <T>(phase: SmokePhase, step: string, body: () => T) => T;

/**
 * Diagnostics only: monotonic wall seconds, never added to notes, faults or artifacts.
 * Pack covers tarballFor (including plant/repack/proof, or copying registry bytes);
 * install/build cover only their labelled synchronous run calls, through output capture.
 * The intervals never nest. Shared tool installs belong to the case that first needs
 * them; cache hits add no install interval. Everything else in runCase is overhead,
 * including assertions, probes, type-checks, fixture work, rendering and case cleanup.
 * The case excludes temp-root creation, verdict printing, outer cleanup and registry wait.
 */
export function caseTiming(name: string): { phase: TimePhase; finish: () => void } {
  const started = performance.now();
  const seconds = { pack: 0, install: 0, build: 0 };
  console.log(`  START SMOKE_PHASE[${name}] overhead/case`);
  return {
    phase<T>(phase: SmokePhase, step: string, body: () => T): T {
      console.log(`  START SMOKE_PHASE[${name}] ${phase}/${step}`);
      const before = performance.now();
      try {
        return body();
      } finally {
        const elapsed = (performance.now() - before) / 1000;
        seconds[phase] += elapsed;
        // END means the call returned or threw, not that its assertions passed.
        console.log(`  END   SMOKE_PHASE[${name}] ${phase}/${step} ${elapsed.toFixed(6)}s; current=overhead`);
      }
    },
    finish(): void {
      const total = (performance.now() - started) / 1000;
      const overhead = total - seconds.pack - seconds.install - seconds.build;
      // Raw seconds retain precision for aggregation; only the live display is rounded.
      console.log(`  SMOKE_TIMING[${name}] ${JSON.stringify({ unit: 'seconds', ...seconds, overhead, total })}`);
    },
  };
}
