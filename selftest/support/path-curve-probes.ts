/**
 * The knot-and-handle chain, in the runtime's order — `PathConstraint.js:275-288`.
 *
 * Restated here rather than imported because the compiler's copy is what is on
 * trial: a control that shared it would agree with the compiler about the one
 * thing it exists to check.
 */
function pathChainOf(points: number[], closed: boolean): number[] {
  if (!closed) return points.slice(2, points.length - 2);
  return [...points.slice(2), points[0], points[1], points[2], points[3]];
}

/**
 * `PathConstraint.js:289-324`, transcribed: the cumulative forward difference the
 * runtime measures a `constantSpeed` path with, four `Math.sqrt` terms per curve.
 *
 * Nothing about this is asserted on faith — `PS67` and `PS68` require it to
 * reproduce a real `PathConstraint.curves` array bit for bit on the runtime's own
 * posed chain before they read anything off it.
 */
function runtimeCurveLengths(chain: number[]): number[] {
  const out: number[] = [];
  let total = 0;
  for (let c = 0; c + 6 < chain.length - 1; c += 6) {
    const x1 = chain[c];
    const y1 = chain[c + 1];
    const cx1 = chain[c + 2];
    const cy1 = chain[c + 3];
    const cx2 = chain[c + 4];
    const cy2 = chain[c + 5];
    const x2 = chain[c + 6];
    const y2 = chain[c + 7];
    const tmpx = (x1 - cx1 * 2 + cx2) * 0.1875;
    const tmpy = (y1 - cy1 * 2 + cy2) * 0.1875;
    const dddfx = ((cx1 - cx2) * 3 - x1 + x2) * 0.09375;
    const dddfy = ((cy1 - cy2) * 3 - y1 + y2) * 0.09375;
    let ddfx = tmpx * 2 + dddfx;
    let ddfy = tmpy * 2 + dddfy;
    let dfx = (cx1 - x1) * 0.75 + tmpx + dddfx * 0.16666667;
    let dfy = (cy1 - y1) * 0.75 + tmpy + dddfy * 0.16666667;
    total += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx;
    dfy += ddfy;
    ddfx += dddfx;
    ddfy += dddfy;
    total += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx;
    dfy += ddfy;
    total += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx + dddfx;
    dfy += ddfy + dddfy;
    total += Math.sqrt(dfx * dfx + dfy * dfy);
    out.push(total);
  }
  return out;
}

export { pathChainOf, runtimeCurveLengths };
