import { type CurrencyContext } from './context.ts';
import { checkFakeRegistry } from './registry/fake-registry.ts';
import { checkReleaseWorkflows } from './registry/workflow-checks.ts';

export function checkRegistry(ctx: CurrencyContext): void {
  const fake = checkFakeRegistry(ctx);
  checkReleaseWorkflows(ctx, fake);
}
