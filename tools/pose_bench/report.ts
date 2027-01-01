import type { RigVsRigResult, SpineVsRigResult } from './runners.ts';
import { RIG_STAGES, type RigStage } from './stages.ts';

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

export function fmtUs(v: number): string {
  return `${v.toFixed(2)} µs`;
}

export function fmtSignedUs(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)} µs`;
}

export function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

export function formatRigVsRigMarkdown(res: RigVsRigResult): string {
  const lines: string[] = [];
  lines.push(`#### \`${res.skeleton}\` × \`${res.instances}\` (${res.frames} frames, \`--interleave ${res.interleave}\`, A = \`${res.armALabel}\`, B = \`${res.armBLabel}\`)`);
  lines.push('');
  lines.push(`| Stage | ${res.armALabel} p50 (p95) | ${res.armBLabel} p50 (p95) | Paired Δ p50 (p95) | Paired Δ mean (IQR) | Δ % (p50) | Alloc A → B (Δ B/frame) |`);
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const r of res.rows) {
    const isTotal = r.stage === 'total';
    const stageName = isTotal ? '**total**' : `\`${r.stage}\``;
    let allocCell = '—';
    if (res.allocA !== undefined && res.allocB !== undefined) {
      const aBytes = isTotal ? res.allocA.totalBytes : res.allocA.perStageBytes[r.stage as RigStage];
      const bBytes = isTotal ? res.allocB.totalBytes : res.allocB.perStageBytes[r.stage as RigStage];
      const dBytes = bBytes - aBytes;
      allocCell = `${aBytes} → ${bBytes} (${dBytes >= 0 ? '+' : ''}${dBytes} B)`;
    }
    lines.push(
      `| ${stageName} | ${fmtUs(r.armA.p50)} (${fmtUs(r.armA.p95)}) | ${fmtUs(r.armB.p50)} (${fmtUs(r.armB.p95)}) | ${fmtSignedUs(r.delta.p50)} (${fmtSignedUs(r.delta.p95)}) | ${fmtSignedUs(r.delta.mean)} (${fmtUs(r.delta.iqr)}) | ${fmtPct(r.pctP50)} | ${allocCell} |`,
    );
  }
  return lines.join('\n');
}

export function formatSpineVsRigMarkdown(res: SpineVsRigResult): string {
  const lines: string[] = [];
  lines.push(`#### \`${res.skeleton}\` × \`${res.instances}\` (${res.frames} frames, \`--interleave ${res.interleave}\`, A = \`spine-core 4.3.13\`, B = \`rig-c\`)`);
  lines.push('');
  lines.push('**`rig-c` 6-stage breakdown (per frame):**');
  lines.push('');
  lines.push('| Stage | `rig-c` p50 | `rig-c` p95 | `rig-c` IQR | Alloc (1× B/frame) |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const s of [...RIG_STAGES, 'total'] as const) {
    const st = res.rigStages[s];
    const label = s === 'total' ? '**total**' : `\`${s}\``;
    const alloc = res.allocRig === undefined ? '—' : `${s === 'total' ? res.allocRig.totalBytes : res.allocRig.perStageBytes[s]} B`;
    lines.push(`| ${label} | ${fmtUs(st.p50)} | ${fmtUs(st.p95)} | ${fmtUs(st.iqr)} | ${alloc} |`);
  }
  lines.push('');
  lines.push('**Paired stage-group comparison vs `spine-core 4.3.13` (per frame):**');
  lines.push('');
  lines.push('| Stage Group | `spine-core` p50 (p95) | `rig-c` p50 (p95) | Paired Δ (rig − spine) p50 (IQR) | Ratio (`rig / spine` p50) |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const r of res.mappedRows) {
    const label = r.stage === 'total' ? '**total**' : `\`${r.stage}\``;
    const ratio = r.armA.p50 === 0 ? '—' : `${(r.armB.p50 / r.armA.p50).toFixed(2)}×`;
    lines.push(
      `| ${label} | ${fmtUs(r.armA.p50)} (${fmtUs(r.armA.p95)}) | ${fmtUs(r.armB.p50)} (${fmtUs(r.armB.p95)}) | ${fmtSignedUs(r.delta.p50)} (${fmtUs(r.delta.iqr)}) | ${ratio} |`,
    );
  }
  return lines.join('\n');
}
