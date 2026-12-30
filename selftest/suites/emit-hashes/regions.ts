import { ROOT } from '../../support/root.ts';
import { join, dirname } from 'node:path';
import { writeFileSync, cpSync, readFileSync } from 'node:fs';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { galleryRecipe } from '../../../tools/emit_hashes.ts';
import { measureBuild, CeilingInputError, type RegionResolver } from '../../../tools/hull_ceiling.ts';
import { buildRecipes } from '../../../tools/core_gate.ts';

export function checkRegionNames(work: string, say: (...args: Parameters<typeof reportCase>) => void): void {
  // HUL04/HUL05 read gallery/nod, which carries three meshes: built once, then copied beside its `out` at the
  // same depth (its pages are named `../gallery/nod/parts/…` from there) and edited in the copy.
  const nodRecipe = galleryRecipe(ROOT, 'nod').recipe;
  const nodBuilt = buildRecipes([nodRecipe], join(work, 'hul04'), ROOT)[0];
  const nodCopy = (label: string, edit: (skeleton: { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> }, atlas: string[]) => void): string => {
    const dir = join(dirname(nodBuilt.out), label);
    cpSync(nodBuilt.out, dir, { recursive: true });
    const skeleton = JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8'));
    const atlas = readFileSync(join(dir, 'skeleton.atlas'), 'utf8').split('\n');
    edit(skeleton, atlas);
    writeFileSync(join(dir, 'skeleton.json'), JSON.stringify(skeleton));
    writeFileSync(join(dir, 'skeleton.atlas'), atlas.join('\n'));
    return dir;
  };
  const keyOnly: RegionResolver = (key) => ({ region: key, by: 'key' });
  /** The refusal a build gives under a reading, or '' when it measures. */
  const refusalOf = (dir: string, resolve: RegionResolver): string => {
    try {
      measureBuild(dir, { resolve });
      return '';
    } catch (err) {
      if (err instanceof CeilingInputError) return err.message;
      throw err;
    }
  };

  // --- HUL04: a mesh whose `name` is its region, past its key -------------
  {
    const probes: string[] = [];
    let said = '';
    try {
      if (nodBuilt.exits.some((e) => e !== 0)) probes.push(`gallery/nod exited ${JSON.stringify(nodBuilt.exits)}`);
      const honest = measureBuild(nodBuilt.out).measures.find((m) => m.kind === 'mesh');
      if (honest === undefined) throw new Error('gallery/nod built no mesh-kind region');
      const key = honest.name;
      const renamed = `dir/${key}`;
      const dir = nodCopy('out-hul04', (skeleton, atlas) => {
        for (const table of Object.values(skeleton.skins[0].attachments)) if (table[key] !== undefined) table[key].name = renamed;
        const at = atlas.indexOf(key);
        if (at < 0) throw new Error(`the atlas has no line "${key}"`);
        atlas[at] = renamed;
      });
      const m = measureBuild(dir).measures.find((x) => x.name === renamed);
      if (m === undefined) probes.push(`no region "${renamed}" was measured`);
      else {
        if (m.resolvedBy.join() !== 'name') probes.push(`"${renamed}" was reached by ${m.resolvedBy.join(', ')}, not by its name`);
        if (m.meshHull !== honest.meshHull || m.opaque !== honest.opaque) probes.push(`"${renamed}" reads hull ${m.meshHull} and opaque ${m.opaque}, not the ${honest.meshHull} and ${honest.opaque} of "${key}" before the rename`);
      }
      const planted = refusalOf(dir, keyOnly);
      if (!planted.includes(`samples region "${key}"`)) probes.push(`the key-only reading did not refuse by the key "${key}": ${JSON.stringify(planted)}`);
      said = `mesh "${key}" named "${renamed}" with the atlas region renamed to match: reached by ${m?.resolvedBy.join(', ')}, hull ${m?.meshHull} as before; the key-only reading: ${JSON.stringify(planted)}`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL04_A_MESH_NAMED_PAST_ITS_KEY_SAMPLES_THE_REGION_ITS_NAME_STATES',
      held,
      probeDetail(held, probes, said),
      'issue #1093: the instrument read a region by `path`, else the key, and refused two gate-green production rigs whose ' +
        'meshes state a `name` in a folder; the runtime reads `path`, else `name`, else the key, and so does ' +
        '`diff`\'s `attachments.refs` since #1094. gallery/nod rather than an editor export, because CI has no ' +
        '`examples/` and a control there would SKIP on every CI run',
    );
  }

  // --- HUL05: a linked mesh in a second skin, its key not its name -------
  {
    const probes: string[] = [];
    let said = '';
    try {
      const honest = measureBuild(nodBuilt.out).measures.find((m) => m.kind === 'mesh');
      if (honest === undefined) throw new Error('gallery/nod built no mesh-kind region');
      const source = honest.name;
      const slot = Object.entries(JSON.parse(readFileSync(join(nodBuilt.out, 'skeleton.json'), 'utf8')).skins[0].attachments as Record<string, Record<string, unknown>>).find(([, t]) => t[source] !== undefined)?.[0];
      if (slot === undefined) throw new Error(`no slot holds "${source}"`);
      const dir = nodCopy('out-hul05', (skeleton, atlas) => {
        skeleton.skins.push({ name: 'alt', attachments: { [slot]: { x: { type: 'linkedmesh', name: 'x_alt', source, skin: 'default' } } } });
        // A second page entry naming the same file, holding one region `x_alt` over the source's rectangle.
        const at = atlas.indexOf(source);
        const pageAt = atlas.lastIndexOf('', at) + 1;
        atlas.push('', ...atlas.slice(pageAt, at), 'x_alt', ...atlas.slice(at + 1, at + 4));
      });
      const measured = measureBuild(dir);
      const m = measured.measures.find((x) => x.name === 'x_alt');
      if (measured.attachments.linked !== 1) probes.push(`${measured.attachments.linked} linked mesh(es) counted, not 1`);
      if (m === undefined) probes.push('no region "x_alt" was measured');
      else {
        if (m.kind !== 'mesh' || m.resolvedBy.join() !== 'name') probes.push(`"x_alt" is ${m.kind}-kind reached by ${m.resolvedBy.join(', ')}, not mesh-kind by its name`);
        if (m.meshHull !== honest.meshHull) probes.push(`"x_alt" reads hull ${m.meshHull}, not its source "${source}"'s ${honest.meshHull}`);
      }
      const planted = refusalOf(dir, keyOnly);
      if (!planted.includes('samples region "x"')) probes.push(`the key-only reading did not refuse by the key "x": ${JSON.stringify(planted)}`);
      said = `a linked mesh keyed "x", named "x_alt", in skin "alt", sourcing "${source}" in skin "default": mesh-kind by ${m?.resolvedBy.join(', ')}, hull ${m?.meshHull} = its source's; the key-only reading: ${JSON.stringify(planted)}`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL05_A_LINKED_MESH_IN_A_SECOND_SKIN_SAMPLES_ITS_NAME_AND_TAKES_ITS_SOURCES_HULL',
      held,
      probeDetail(held, probes, said),
      'issue #1093: the second refused production row was a linked mesh keyed apart from its name in a second skin; the ' +
        'region is its own `name` and the geometry is the `source` in the skin `skin` names — the 4.3 fields, which ' +
        'the first version read as `parent` and would have folded into a "hulls differ" rectangle had the key resolved',
    );
  }
}
