export interface WfStep {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  'continue-on-error'?: boolean;
}
export interface WfJob {
  if?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  'timeout-minutes'?: number;
  steps?: WfStep[];
}
export interface Workflow {
  on?: {
    push?: { tags?: string[]; branches?: string[] };
    workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> };
  };
  jobs?: Record<string, WfJob>;
}
