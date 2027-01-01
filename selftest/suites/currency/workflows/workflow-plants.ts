import { raisedBy } from '../../../support/plant-faults.ts';

export function once(text: string, from: string, to: string): string | null {
  return text.includes(from) ? text.replace(from, to) : null;
}

export function runPlants(
  texts: Record<string, string>,
  standing: string[],
  plants: Array<{ what: string; edit: string | null | Record<string, string | null>; quiet?: boolean }>,
  check: (edited: Record<string, string>) => string[],
): { probes: string[]; cases: string[] } {
  const probes: string[] = [];
  const cases: string[] = [];
  for (const plant of plants) {
    const edits = typeof plant.edit === 'string' || plant.edit === null ? { 'release.yml': plant.edit } : plant.edit;
    if (Object.values(edits).some((text) => text === null)) {
      probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
      continue;
    }
    const raised = raisedBy(check({ ...texts, ...(edits as Record<string, string>) }), { was: standing });
    if (plant.quiet === true) {
      if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
      cases.push(`${plant.what} -> quiet`);
      continue;
    }
    if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
    cases.push(`${plant.what} -> ${raised.length}`);
  }
  return { probes, cases };
}
