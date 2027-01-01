import { integerNamedBuilds } from '../../support/integer-name-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { editorNamesInOrder } from '../../../src/compile.ts';
import { readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { deformPosers, type DeformSurvey, surveyOfBuild, surveyOfModel } from '../../../src/deformmeasure.ts';
import { type SurveyStructure, type SurveyDeformTimeline, type SurveyAnimation, modelStructure } from '../../../src/deformstructure.ts';
import { canonicalJson, structureLines, structureCensus } from '../../../tools/survey_hashes.ts';
import { rmSync } from 'node:fs';
import { runFacadeControls } from './facades.ts';
import { type DmTexts, dmPair, dmRandomSpec } from './fixtures.ts';

export function runStructureControls(
  population: readonly { texts: DmTexts }[],
  gallery: readonly { name: string; texts: DmTexts }[],
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  // --- DM12: the survey's structure read off the model document is the runtime's, read for read, and the survey is one (issue #1019) --
  const structureRows: Array<{ name: string; texts: DmTexts; spine: DeformSurvey }> = [];
  const integerNamed = integerNamedBuilds();
  {
    const probes: string[] = [];
    // A second population: DM01's generator, with a linked mesh of each of two meshes filed under a slot of its own — one playing its
    // source's timelines, one doing so or not — so a deform reaches a slot besides the one it is filed under, which no corpus row carries.
    const rnd = seededRandom(101901);
    const linked: DmTexts[] = [];
    for (let i = 0; i < 20; i++) {
      const spec = dmRandomSpec(rnd, true);
      spec.slots.push({ name: 's4', bone: 'b3', attachment: 'x0' }, { name: 's5', bone: 'b1', attachment: 'x1' });
      spec.skins.default.s4 = { x0: { kind: 'linkedmesh', source: 'm0', from: 's0', timelines: true } };
      spec.skins.default.s5 = { x1: { kind: 'linkedmesh', source: 'm1', from: 's1', timelines: rnd() < 0.5 } };
      linked.push(dmPair(spec));
    }
    // Issue #1034's probe, its /3 document and the same taken back to /2: names a JSON object lists first, in the animations and
    // in the slots an animation's deform timelines are filed under, so a reader restating either order reads another survey.
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so issue #1034\'s probe was not built');
    else probes.push(...integerNamed.refused.map((why) => `issue #1034's probe: ${why}`));
    const rows = [
      ...population.map((p, i) => ({ name: `population rig ${i}`, texts: p.texts })),
      ...linked.map((texts, i) => ({ name: `linked rig ${i}`, texts })),
      ...gallery.map((g) => ({ name: g.name, texts: g.texts })),
      ...(integerNamed?.builds ?? []).flatMap((b) => [
        { name: `${b.name} /3`, texts: { skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, modelText: b.v3 } },
        { name: `${b.name} /2`, texts: { skeletonText: b.result.skeletonText, atlasText: b.result.atlasText, modelText: b.v2 } },
      ]),
    ];
    const verdict = structureLines(rows.map((r) => ({ name: r.name, census: structureCensus(r.texts) })));
    if (!verdict.exact) probes.push(...verdict.lines.filter((l) => l.startsWith('  OFF') || l.startsWith('  REFUSED')).slice(0, 4).map((l) => l.trim()));
    // Not vacuous: the reads the corpus leaves empty are carried here.
    let reaching = 0;
    let sliding = 0;
    let dressed = 0;
    for (const r of rows) {
      const { structure } = deformPosers(r.texts);
      if (structure.animations.some((a) => a.deforms.some((d) => d.mesh !== null && d.mesh.timelineSlots.some((i) => i !== d.slotIndex)))) reaching++;
      if (structure.sliders.length > 0) sliding++;
      if (structure.skins.length > 1) dressed++;
    }
    if (reaching === 0) probes.push('no row carries a mesh whose deform reaches another slot, so timelineSlots was compared on nothing');
    if (sliding === 0 || dressed === 0) probes.push(`${sliding} row(s) carry a slider and ${dressed} a second skin, so those reads were compared on nothing`);
    // The survey itself, read and posed each way.
    let same = 0;
    let keys = 0;
    for (const r of rows) {
      let spine: DeformSurvey;
      let model: DeformSurvey;
      try {
        spine = surveyOfBuild(r.texts, new Set(), 'spine-core');
        model = surveyOfBuild(r.texts, new Set(), 'model');
      } catch (err) {
        probes.push(`${r.name}: the survey threw — ${(err as Error).message.slice(0, 200)}`);
        continue;
      }
      structureRows.push({ name: r.name, texts: r.texts, spine });
      if (canonicalJson(spine) === canonicalJson(model)) same++;
      else if (probes.length < 6) probes.push(`${r.name}: the survey read off the model document is not spine-core's (${canonicalJson(model).length} and ${canonicalJson(spine).length} characters)`);
      keys += spine.keys.length;
    }
    const stated = verdict.lines.filter((l) => l.startsWith('  STATED')).map((l) => l.trim().replace(/^STATED {2}/, '').replace("the model's stated value is the runtime's on ", ''));
    const held = probes.length === 0;
    say(
      'DM12_THE_SURVEYS_STRUCTURE_READ_OFF_THE_MODEL_DOCUMENT_IS_SPINE_CORES_READ_FOR_READ_AND_THE_SURVEY_IS_ONE',
      held,
      probeDetail(
        held,
        probes,
        `${rows.length} rows — DM01's ${population.length} random rigs, ${linked.length} with linked meshes filed under slots of their own (${reaching} row(s) whose deform reaches another slot), the gallery's ${gallery.length}, issue #1034's ${2 * (integerNamed?.builds.length ?? 0)} (its probe's builds at /3 and at /2); ${sliding} carry a slider, ${dressed} a second skin: ` +
          `${verdict.lines[verdict.lines.length - 1].replace(/^STRUCTURE \(tolerance 0\) /, '')}; the model's stated value already the runtime's — ${stated.join(', ')} — and the rest derived; ` +
          `the DeformSurvey's canonical JSON identical read and posed through the model document and through spine-core on ${same} of ${rows.length} (${keys} keys)`,
      ),
      'issue #1019: the survey read the skeleton\'s structure through spine-core even when the core posed it; the model document states every source, and where its value is the one the runtime computed from (a key\'s run, a Bézier\'s handles, a float32 time, the file\'s animation order) the reader derives it — each derivation is held here read for read',
    );
  }

  // --- DM13: a misread of each class reaches the survey — a plant in the model's reader goes red on the rows that read it --
  {
    const probes: string[] = [];
    type Read = (doc: CompiledDocument) => SurveyStructure;
    const deforms = (s: SurveyStructure, f: (d: SurveyDeformTimeline, a: SurveyAnimation, i: number) => SurveyDeformTimeline): SurveyStructure => ({
      ...s,
      animations: s.animations.map((a) => ({ ...a, deforms: a.deforms.map((d, i) => f(d, a, i)) })),
    });
    // A deform timeline's identity in the document — its skin, slot and placeholder — which the reader walks in the file's order (issue #1034).
    const identityOf = (doc: CompiledDocument, d: SurveyDeformTimeline): string => `${d.placement().skin}/${doc.slots[d.slotIndex]?.name}/${d.placement().placeholder}`;
    const statedKeys = (doc: CompiledDocument, animation: string, d: SurveyDeformTimeline): Array<{ stated: number }> =>
      (doc.animations.find((a) => a.name === animation)?.timelines.attachments.find((t) => t.deform !== null && `${t.skin}/${t.slot}/${t.attachment}` === identityOf(doc, d))?.deform ?? []);
    /** Each animation's deform timelines as the document lists them: skin, slot, placeholder. */
    const documentDeformOrder = (doc: CompiledDocument, animation: string): string[] =>
      (doc.animations.find((a) => a.name === animation)?.timelines.attachments ?? []).filter((t) => t.deform !== null).map((t) => `${t.skin}/${t.slot}/${t.attachment}`);
    /** The rows a plant must turn red: `exact` — the plant changes a figure on every row reading it; otherwise only where a fold window was predicted, so red must be some of them and no other. */
    const plants: Array<{ label: string; read: Read; exact: boolean; reads: (r: (typeof structureRows)[number]) => boolean }> = [
      {
        label: 'the animations in the model document\'s order rather than the file\'s',
        read: (doc) => {
          const s = modelStructure(doc);
          const order = doc.animations.map((a) => a.name);
          return { ...s, animations: [...s.animations].sort((x, y) => order.indexOf(x.name) - order.indexOf(y.name)) };
        },
        exact: true,
        reads: (r) => {
          const seen = [...new Set(r.spine.keys.map((k) => k.animation))];
          const order = readModel(r.texts.modelText).animations.map((a) => a.name);
          return seen.join() !== [...seen].sort((x, y) => order.indexOf(x) - order.indexOf(y)).join();
        },
      },
      {
        label: 'the animations in the editor\'s comparator\'s order rather than the order the file keys them (issue #1034)',
        read: (doc) => {
          const s = modelStructure(doc);
          const order = editorNamesInOrder(doc.animations.map((a) => a.name), 'animations');
          return { ...s, animations: [...s.animations].sort((x, y) => order.indexOf(x.name) - order.indexOf(y.name)) };
        },
        exact: true,
        reads: (r) => {
          const seen = [...new Set(r.spine.keys.map((k) => k.animation))];
          const order = editorNamesInOrder(readModel(r.texts.modelText).animations.map((a) => a.name), 'animations');
          return seen.join('\u0000') !== [...seen].sort((x, y) => order.indexOf(x) - order.indexOf(y)).join('\u0000');
        },
      },
      {
        label: 'an animation\'s deform timelines in the model document\'s order rather than the order the file keys them (issue #1034)',
        read: (doc) => {
          const s = modelStructure(doc);
          return {
            ...s,
            animations: s.animations.map((a) => {
              const order = documentDeformOrder(doc, a.name);
              return { ...a, deforms: [...a.deforms].sort((x, y) => order.indexOf(identityOf(doc, x)) - order.indexOf(identityOf(doc, y))) };
            }),
          };
        },
        exact: true,
        reads: (r) => {
          const doc = readModel(r.texts.modelText);
          const seen = new Map<string, string[]>();
          for (const k of r.spine.keys) {
            const list = seen.get(k.animation) ?? [];
            const id = `${k.skin}/${k.slot}/${k.placeholder}`;
            if (!list.includes(id)) list.push(id);
            seen.set(k.animation, list);
          }
          return [...seen].some(([animation, ids]) => {
            const order = documentDeformOrder(doc, animation);
            return ids.join('\u0000') !== [...ids].sort((x, y) => order.indexOf(x) - order.indexOf(y)).join('\u0000');
          });
        },
      },
      {
        label: 'a key\'s time as the document states it rather than its float32',
        read: (doc) => deforms(modelStructure(doc), (d, a) => ({ ...d, frames: statedKeys(doc, a.name, d).map((k) => k.stated) })),
        exact: true,
        reads: (r) => {
          const doc = readModel(r.texts.modelText);
          return r.spine.keys.some((k) => {
            const t = doc.animations.find((a) => a.name === k.animation)?.timelines.attachments.find((x) => x.skin === k.skin && x.slot === k.slot && x.attachment === k.placeholder);
            return t?.deform?.[k.key] !== undefined && !Object.is(t.deform[k.key].stated, k.time);
          });
        },
      },
      {
        label: 'every curve read as linear',
        read: (doc) => deforms(modelStructure(doc), (d) => ({ ...d, curve: () => ({ kind: 'linear' }) })),
        exact: true,
        reads: (r) => r.spine.spans.some((s) => s.curve !== 'linear'),
      },
      {
        label: 'the skin a timeline is keyed under read as the default skin',
        read: (doc) => {
          const s = modelStructure(doc);
          const fallback = s.skins.find((k) => k.name === 'default') ?? null;
          return deforms(s, (d) => ({ ...d, placement: () => ({ ...d.placement(), skin: 'default', holder: fallback }) }));
        },
        exact: true,
        reads: (r) => r.spine.keys.some((k) => k.skin !== 'default'),
      },
      {
        label: 'a slider\'s from read as its to',
        read: (doc) => {
          const s = modelStructure(doc);
          return { ...s, sliders: s.sliders.map((x) => ({ ...x, from: x.to })) };
        },
        exact: true,
        reads: (r) => {
          const sliders = deformPosers({ ...r.texts }).model.sliders;
          return r.spine.keys.some((k) => k.reach.kind === 'slider' && sliders.some((x) => x.name === k.reach.slider && x.from !== x.to));
        },
      },
      {
        label: 'a deform\'s reach to other slots dropped',
        read: (doc) => deforms(modelStructure(doc), (d) => (d.mesh === null ? d : { ...d, mesh: { ...d.mesh, timelineSlots: [] } })),
        exact: false,
        // A key whose own slot draws nothing of the mesh and that is still gated: another slot the deform reaches draws it.
        reads: (r) => r.spine.keys.some((k) => k.draw.blank === null && k.draw.alpha === 0),
      },
      {
        label: 'a neighbouring key\'s vertex array',
        read: (doc) => deforms(modelStructure(doc), (d) => ({ ...d, vertices: (frame) => d.vertices(frame + 1) ?? d.vertices(frame - 1) })),
        exact: false,
        reads: (r) => r.spine.spans.length > 0,
      },
      {
        label: 'the visibility split reading no slot timeline',
        read: (doc) => {
          const s = modelStructure(doc);
          return { ...s, animations: s.animations.map((a) => ({ ...a, slotKeyTimes: () => [] })) };
        },
        exact: false,
        reads: (r) => r.spine.spanProbes > 0,
      },
    ];
    const verdicts: string[] = [];
    for (const plant of plants) {
      const red: string[] = [];
      const reading: string[] = [];
      for (const r of structureRows) {
        if (plant.reads(r)) reading.push(r.name);
        let planted: string;
        try {
          planted = canonicalJson(surveyOfModel(readModel(r.texts.modelText), new Set(), plant.read));
        } catch (err) {
          planted = `refused: ${(err as Error).message}`;
        }
        if (planted !== canonicalJson(r.spine)) red.push(r.name);
      }
      const extra = red.filter((n) => !reading.includes(n));
      const missed = reading.filter((n) => !red.includes(n));
      if (reading.length === 0) probes.push(`${plant.label}: no row reads it`);
      else if (red.length === 0) probes.push(`${plant.label}: green on every row, ${reading.length} of them reading it`);
      else if (extra.length > 0) probes.push(`${plant.label}: red on ${extra.length} row(s) that do not read it (${extra.slice(0, 3).join(', ')})`);
      else if (plant.exact && missed.length > 0) probes.push(`${plant.label}: green on ${missed.length} row(s) reading it (${missed.slice(0, 3).join(', ')})`);
      verdicts.push(`${plant.label} red on ${red.length} of the ${reading.length} row(s) reading it${plant.exact ? '' : ' (a fold window decides whether it moves a figure)'}`);
    }
    const held = probes.length === 0;
    say(
      'DM13_A_MISREAD_OF_EACH_STRUCTURE_READ_GOES_RED_ON_THE_ROWS_THAT_READ_IT_AND_NO_OTHER',
      held,
      probeDetail(held, probes, `over DM12's ${structureRows.length} rows, each plant in the model document's reader against the spine-core survey: ${verdicts.join('; ')}`),
      'issue #1019: DM12\'s identity is worth something only if the reader is what the survey read — a misread of each class moves the survey on the rows that read it, and on no other',
    );
  }

  for (const d of integerNamed?.dirs ?? []) rmSync(d, { recursive: true, force: true });
  runFacadeControls(say);
}
