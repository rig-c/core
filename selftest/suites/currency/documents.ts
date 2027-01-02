import { type CurrencyContext } from './context.ts';
import { runCurrencyCur06AndCur09, runCurrencyDocChecks } from './documents/doc-checks.ts';
import { runCurrencyMathBan } from './documents/math-ban.ts';
import { runCurrencyRuntimeLinkers } from './documents/runtime-linkers.ts';

export { CURRENCY_EXPORTED_SYMBOLS, scanAssertionTallies, type CurrencyScan } from './documents/scanners.ts';

export function checkDocuments(ctx: CurrencyContext): void {
  const { marked, probeFaults } = runCurrencyDocChecks(ctx);
  runCurrencyRuntimeLinkers(ctx);
  runCurrencyMathBan(ctx);
  runCurrencyCur06AndCur09(ctx, marked, probeFaults);
}
