import { readYaml } from '../yaml.ts';

interface GraphStep {
  name?: string;
  id?: string;
  run?: string;
  uses?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
}

export interface GraphJob {
  needs?: string | string[];
  if?: string;
  uses?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
  permissions?: Record<string, string> | string;
  outputs?: Record<string, string>;
  steps?: GraphStep[];
}

export interface GraphWorkflow {
  on?: Record<string, unknown>;
  env?: Record<string, string>;
  permissions?: Record<string, string> | string;
  jobs?: Record<string, GraphJob>;
}

export interface ShardedGate {
  SHARDS_FILE: string;
  SHARDS_USES: string;
  TALLY_ARTIFACT: string;
}

export function parseAll(texts: Record<string, string>, faults: string[]): Record<string, GraphWorkflow> | null {
  const parsed: Record<string, GraphWorkflow> = {};
  for (const [file, text] of Object.entries(texts)) {
    try {
      parsed[file] = readYaml(text) as GraphWorkflow;
    } catch (error) {
      faults.push(`${file} does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return faults.length > 0 ? null : parsed;
}

export function needsOf(job: GraphJob): string[] {
  return job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs];
}

export function runLines(step: GraphStep): string[] {
  return (step.run ?? '').split('\n').map((line) => line.trim());
}

/** The terms of a condition joined by `op` at its top level, `${{ }}` and whitespace normalised; null when it also joins by the other operator. */
export function termsOf(condition: string | undefined, op: '&&' | '||'): string[] | null {
  const bare = (condition ?? '').trim().replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '').replace(/\s+/g, ' ');
  if (bare.includes(op === '&&' ? '||' : '&&')) return null;
  return bare.split(op).map((term) => term.trim());
}
