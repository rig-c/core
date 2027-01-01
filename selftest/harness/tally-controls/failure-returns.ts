import { returnedFaults, statedFailures, type SuiteBlock, type SuiteReads } from '../tally-cases.ts';
import { probeDetail } from '../../support/report.ts';
import { RunTally } from '../run-tally.ts';
import type { TallyReporter } from './gutter.ts';

export function checkFailureReturns(live: RunTally, say: TallyReporter): void {
  // --- TY15: what a suite RETURNED, against the FAIL lines it printed -------
  //
  // ⭐ A suite's returned failure count is an assertion about its own output,
  // and until issue #533 it was the one assertion in this file nothing checked.
  // The run's verdict is the sum of those numbers and the log is the other
  // record of the same fact; both were true statements about different things.
  // Planting `runMeshSuite`'s guard on the tree of #532 printed ONE `FAIL` line
  // under `rigc selftest: 4 control(s) failed` — three of the four invisible —
  // and `bad + 8` at the head of `runContourMeshSuite` had been standing for
  // thirty-three controls for as long as anybody had counted.
  //
  // 🚨 Driven through a REAL `RunTally` rather than over a table of synthetic
  // blocks, because a table cannot see the wiring: a `returnedFaults` reading
  // perfectly off a `fails` nothing fills, or off a `returned` nothing records,
  // is green under every plant a hand-built block can carry. The probe suite
  // below prints into the tally and nowhere else, so the run's own output does
  // not move.
  const driven = <T>(lines: readonly string[], back: T, reads: SuiteReads<T> = {}): SuiteBlock => {
    const wired = new RunTally();
    wired.of(
      'probe',
      () => {
        for (const line of lines) wired.observe(line);
        return back;
      },
      reads,
    );
    return wired.blocks[0];
  };
  const oneFail = ['  FAIL  PROBE_A_PLANTED_FAILURE: one line this probe really printed'];
  const twoFails = [...oneFail, '  FAIL  PROBE_A_SECOND_PLANTED_FAILURE: and a second'];
  const counted = driven(oneFail, 1);
  const agreed = returnedFaults([counted]);
  const silent = returnedFaults([driven(['  PASS  PROBE_A_GREEN_CASE'], 0)]);
  const over = returnedFaults([driven(oneFail, 9)]);
  const under = returnedFaults([driven(twoFails, 0)]);
  const liveReturns = returnedFaults(live.blocks);
  const ty15Probes = [
    ...(counted.fails === 1 && counted.returned === 1
      ? []
      : [
          `a probe that printed one FAIL line and handed back 1 was recorded as ${counted.fails} FAIL line(s) and ` +
            `${counted.returned ?? 'no'} failure(s), so nothing below reads what this tally actually wired`,
        ]),
    ...(agreed.length === 0 ? [] : [`a suite whose count matches its lines faulted: ${agreed.join('; ')}`]),
    ...(silent.length === 0 ? [] : [`a green suite that returned 0 and named nothing faulted: ${silent.join('; ')}`]),
    ...(over.length === 1 && over[0].includes('8 failure(s) this run counts and never named')
      ? []
      : [`handing back 9 over one FAIL line is not named by the amount it over-counts: ${over.join('; ') || 'nothing'}`]),
    ...(under.length === 1 && under[0].includes('2 FAIL line(s) this run printed and never counted')
      ? []
      : [`handing back 0 over two FAIL lines is not named by the amount it under-counts: ${under.join('; ') || 'nothing'}`]),
    ...(liveReturns.length === 0 ? [] : [`the suites THIS run has tallied so far do not reconcile: ${liveReturns.join('; ')}`]),
  ];
  const ty15Held = ty15Probes.length === 0;
  say(
    'TY15_WHAT_A_SUITE_RETURNED_IS_HELD_TO_THE_FAIL_LINES_IT_PRINTED',
    ty15Held,
    probeDetail(
      ty15Held,
      ty15Probes,
      `a probe driven through the tally printing ${counted.fails} FAIL line(s) and handing back ` +
        `${counted.returned ?? 'no'} faults in no way; the same probe handing back 9 faults once — ${over[0] ?? 'nothing'} — ` +
        `and one printing two FAIL lines while handing back 0 faults once — ${under[0] ?? 'nothing'} — while a green ` +
        `probe that named nothing faults in no way, and the ${live.blocks.length} suite(s) this run has tallied so ` +
        'far reconcile with their own logs',
    ),
    'both directions are live defects and they are different ones: a count ABOVE the lines is the `bad + N` shape, ' +
      'a number that bypasses the lines the whole tally is derived from (#451), and a count BELOW them is the early ' +
      'return that forgets to count at all — which prints its FAIL and exits 0. The green probe is the ' +
      'load-bearing negative: nearly every suite in this file returns 0 over no FAIL line, and a reconciliation ' +
      'that faulted on that would refuse every run this gate exists to let through',
  );

  // --- TY16: a return value that states no count at all ---------------------
  //
  // The half `TY15` cannot reach, and the only half of #533 that bites on a
  // GREEN run. Four suites here hand back a record rather than a number, and a
  // reader that silently answered 0 for them would reconcile perfectly against
  // a log they were never held to — the same defect as `bad + N`, wearing a
  // derivation. So an unreadable value is named, and the reader lives at the
  // call site beside the suite rather than in a table of suite names.
  const record = { failures: 1, cases: 12 };
  const unread = driven(oneFail, record);
  const readBack = driven(oneFail, record, { failures: (value) => value.failures });
  const unreadFaults = returnedFaults([unread]);
  const readFaults = returnedFaults([readBack]);
  const unstated = live.blocks.filter((one) => one.returned === null);
  const ty16Probes = [
    ...(statedFailures(4) === 4 && statedFailures(null) === 0 && statedFailures(record) === null
      ? []
      : [
          `a number, a null and a record state ${String(statedFailures(4))}, ${String(statedFailures(null))} and ` +
            `${String(statedFailures(record))}: a suite that did not run failed nothing, and a record states nothing`,
        ]),
    ...(unread.returned === null && unreadFaults.length === 1 && unreadFaults[0].includes('states no failure count')
      ? []
      : [`a suite handing back a record with no reader is not named: ${unreadFaults.join('; ') || 'nothing'}`]),
    ...(readBack.returned === 1 && readFaults.length === 0
      ? []
      : [
          `the same suite with a reader at its call site was read as ${readBack.returned ?? 'no'} failure(s) and ` +
            `faulted: ${readFaults.join('; ') || 'nothing'}`,
        ]),
    ...(unstated.length === 0
      ? []
      : [`${unstated.length} suite(s) this run wrapped state no count of their own: ${unstated.map((one) => one.key).join(', ')}`]),
  ];
  const ty16Held = ty16Probes.length === 0;
  say(
    'TY16_A_SUITE_WHOSE_VALUE_STATES_NO_COUNT_IS_NAMED_RATHER_THAN_READ_AS_ZERO',
    ty16Held,
    probeDetail(
      ty16Held,
      ty16Probes,
      `a probe handing back a record and no reader is named — ${unreadFaults[0] ?? 'nothing'} — while the same ` +
        `record read by a reader at the call site is ${readBack.returned ?? 'no'} failure(s) against its one FAIL ` +
        `line and faults in no way; and all ${live.blocks.length} suite(s) this run has tallied so far state a ` +
        'count of their own',
    ),
    'the live clause is the one that is not vacuous on a green run: everything else here reconciles zero against ' +
      'zero, while this asks whether the run can read what every suite it wrapped handed back — and a value it ' +
      'cannot read is a suite whose verdict goes into the total unchecked. The negative control is the reader ' +
      'itself: a floor that faulted on every record would refuse the four suites that legitimately carry one',
  );
}
