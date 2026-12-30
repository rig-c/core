import type { ChainFitPlacement, ChainFitReport } from './contract.ts';

function placementLine(p: ChainFitPlacement): string {
  return (
    `x=${p.x.toFixed(1).padStart(7)}  y=${p.y.toFixed(1).padStart(7)}  rot=${p.rotationDeg.toFixed(1).padStart(7)}°  ` +
    `scale=${p.scale.toFixed(3)}  residual=${p.residual.toFixed(4)}  visible=${(p.visibleShare * 100).toFixed(0).padStart(3)}%`
  );
}

export function formatLines(report: ChainFitReport, hingeClause: string): string[] {
  const bg = report.frame.background;
  const bgText =
    bg.kind === 'colour' && bg.colour !== null
      ? `rgb(${bg.colour.join(', ')}) over ${(bg.borderShare * 100).toFixed(0)}% of the border ring`
      : bg.kind === 'transparent'
        ? `transparency over ${(bg.borderShare * 100).toFixed(0)}% of the border ring`
        : 'UNKNOWN — the border ring has no dominant colour, so every pixel counts as material and the silhouette ' +
          'signal is gone; residuals here are colour agreement only';
  const lines = [
    `  ..    frame     ${report.frame.path}  (${report.frame.width}x${report.frame.height})`,
    `  ..    ground    ${bgText}`,
    `  ..    candidate ${report.candidate.skeleton}  (${report.candidate.bones} bones, ` +
      `${report.candidate.drawn} of ${report.candidate.slots} slots drawn)`,
    `  ..    parts     ${report.images}`,
    `  ..    anchor    ${report.anchor.source === 'pose' ? 'an internal `rigc pose` pass' : (report.anchor.path ?? '')} · ` +
      `${report.anchor.anchored.length} trusted (residual ≤ ${report.anchor.criterion.maxResidual}, ` +
      `unexplained ≤ ${report.anchor.criterion.maxUnexplained}, unambiguous)`,
    `  ..    inward    ${
      report.inward.determined.length === 0
        ? `nothing determined (needs ${report.inward.criterion.minDeterminants} anchored descendants on ` +
          `different sub-chains, ≥ ${report.inward.criterion.minLeverPx} px apart)`
        : `${report.inward.determined.length} bone(s) determined from anchored descendants: ` +
          report.inward.determined.join(', ')
    }`,
    `  ..    search    ${hingeClause} · stretch free from ` +
      `${report.search.stretch.freeFrom} · refuse below visible ${report.search.minVisible} or above residual ` +
      `${report.search.maxResidual} · ${report.search.passes} pass(es)`,
  ];
  const width = Math.max(8, ...report.parts.map((p) => p.part.length));
  for (const part of report.parts) {
    const label = part.part.padEnd(width);
    const pad = ' '.repeat(width);
    if (part.placement === null) {
      lines.push(`  REFUSE ${label}  ${part.refusal?.reason ?? 'unplaced'}: ${part.refusal?.detail ?? ''}`);
      continue;
    }
    const tag =
      part.refusal !== null
        ? 'REFUSE'
        : part.ambiguous
          ? 'AMBIG '
          : part.role === 'anchor'
            ? 'ANCHOR'
            : part.role === 'inward'
              ? 'INWARD'
              : 'CHAIN ';
    lines.push(`  ${tag} ${label}  ${placementLine(part.placement)}`);
    if (part.bone.inward !== null) {
      const inward = part.bone.inward;
      lines.push(
        `         ${pad}  bone ${part.bone.name} · DETERMINED from ${inward.determinants
          .map((d) => `${d.bone}@${d.leverPx}px`)
          .join(' + ')} · lever ${inward.leverPx} px · redundancy ${inward.redundancy} · disagreement ` +
          `${inward.disagreementPx === null ? 'n/a at redundancy 0' : `${inward.disagreementPx} px`}`,
      );
      for (const r of inward.rejected) lines.push(`         ${pad}  unusable determinant ${r.bone}: ${r.why}`);
    } else if (part.bone.anchoredToRole === 'inward') {
      lines.push(`         ${pad}  hangs off "${part.bone.anchoredTo}", which was determined inward`);
    }
    if (part.role === 'chain') {
      const hinge = part.placement.hingeDeg === null ? '—' : `${part.placement.hingeDeg.toFixed(2)}°`;
      const local = part.placement.localRotationDeg === null ? '—' : `${part.placement.localRotationDeg.toFixed(2)}°`;
      lines.push(
        `         ${pad}  bone ${part.bone.name} · depth ${part.bone.depth} from ${part.bone.anchoredTo ?? '?'} · ` +
          `hinge ${hinge} (local ${local} Spine)` +
          (part.bone.dof.stretch && part.placement.stretch !== null ? ` · stretch ${part.placement.stretch.toFixed(3)}` : '') +
          ` · ${part.placement.scoredPixels} px scored`,
      );
    }
    if (part.bone.carriedBones.length > 0) {
      lines.push(`         ${pad}  carried through un-fitted: ${part.bone.carriedBones.join(', ')}`);
    }
    part.alternates.forEach((alt, i) => {
      const hinge = alt.hingeDeg === null ? '—' : `${alt.hingeDeg.toFixed(2)}°`;
      lines.push(`         ${pad}  alt ${i + 2}: ${placementLine(alt)}  hinge ${hinge}`);
    });
    if (part.refusal !== null) lines.push(`         ${pad}  ${part.refusal.reason}: ${part.refusal.detail}`);
  }
  const read = report.parts.filter((p) => p.refusal === null).length;
  const bought = report.parts.filter(
    (p) => p.refusal === null && p.role === 'chain' && p.anchorVerdict?.eligible === false,
  ).length;
  const onInward = report.parts.filter(
    (p) => p.refusal === null && (p.role === 'inward' || p.bone.anchoredToRole === 'inward'),
  ).length;
  lines.push('');
  lines.push(
    `  ..    ${read} of ${report.parts.length} part(s) read; ${bought} of them the anchor pass refused and the chain bought` +
      (report.inward.determined.length === 0 ? '.' : `; ${onInward} of them rest on an inward determination.`),
  );
  lines.push('  ..    residuals are over VISIBLE pixels and are a trust signal, not a score — nothing here has a');
  lines.push('  ..    pass bar. Read every one next to its `visible` share, and remember the occlusion is the');
  lines.push("  ..    candidate's own: a wrong draw order masks the wrong pixels.");
  return lines;
}
