import { ORACLE_DEFAULT_DT, ORACLE_DEFAULT_SAMPLES, parseDt, type OracleOptions } from '../pose_oracle.ts';

/** The options both dumps are taken under: the oracle's defaults. */
export const GATE_OPTIONS: OracleOptions = { phase: 'grid', samples: ORACLE_DEFAULT_SAMPLES, skin: 'all', physics: 'none', dt: null };

/** The stepped run's options (issue #956): the same samples, `--physics step` at the oracle's default `--dt`. */
export const STEPPED_OPTIONS: OracleOptions = { ...GATE_OPTIONS, physics: 'step', dt: parseDt(ORACLE_DEFAULT_DT) };

/** The page UVs judge at tolerance 0 (issue #967). */
export const UV_TOL = { xy: 0, m: 0 };

/** Every tolerance of a `--raw` run: 0, in ulps (issue #966). */
export const RAW_TOLERANCE = { xy: 0, m: 0 } as const;

/** `options` under `--raw` (issue #966), or as they are. */
export function rawOptions(options: OracleOptions, raw: boolean): OracleOptions {
  return raw ? { ...options, raw: true } : options;
}
