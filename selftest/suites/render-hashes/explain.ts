import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deformBlockOf } from '../../../tools/survey_hashes.ts';
import type { Gallery } from './gallery.ts';
import { spineCoreImportNames, writeSpineCoreStub, runCliStubbed } from './runtime-stub.ts';

export function runExplain({ work, say, galleryBuilds }: Gallery): void {
  // --- RC15–RC16: `explain` on a rigc build reads and poses its deform survey without spine-core (issue #1019) --
  //
  // The survey `explain`'s DEFORM block prints was posed through the core since
  // #969 and still read the skeleton's structure through spine-core, so
  // `explain` on a rigc build died under RC11's stub at the parse. RC15 runs
  // `explain` on every gallery build under the same hook: exit 0 and the
  // unstubbed run's stdout, line for line, and `--poser core` alike; `--poser
  // spine` — the reader and poser the flag asks for — refused naming the
  // runtime as what it needs, in the sentence RC11 holds `render` to. ⚠️ No
  // `explain` input is an export: it compiles a rig spec, so what it surveys
  // always carries the model document, and the runtime's reasons are the flag
  // and a fallback the block names. RC16 plants three faults in copies of the
  // tree and reads RC15's own probes red on each.
  {
    const probes: string[] = [];
    type Step = 'rows' | 'core' | 'spine';
    const dir = join(work, 'rc15');
    mkdirSync(dir, { recursive: true });
    const names = spineCoreImportNames(ROOT);
    const stub = writeSpineCoreStub(dir, names);
    const rigs = galleryBuilds
      .map((b) => ({ name: b.name, rig: join(ROOT, b.name, 'rig.json'), motion: join(ROOT, b.name, 'motion.json') }))
      .filter((r) => existsSync(r.rig) && existsSync(r.motion));
    const args = (r: (typeof rigs)[number], out: string, extra: readonly string[] = []): string[] => ['explain', '--rig', r.rig, '--motion', r.motion, '--out', out, ...extra];
    const touched = (stderr: string): string =>
      /SPINE_CORE_LOADED: [A-Za-z]\w*(?:\.\w+)*(?: \(new\)|\(\))?/.exec(stderr)?.[0] ?? JSON.stringify(stderr.trim().split('\n')[0]?.slice(0, 200) ?? '');
    const NEEDS = 'a rigc build the core poses reads nothing through it';
    /** The unstubbed twin of each row's run, its out directory written as `<out>`. */
    const plain = new Map<string, { status: number | null; stdout: string }>();
    let blocks = 0;
    /** RC15's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readStubbed = (root: string, label: string, steps: ReadonlySet<Step>): string[] => {
      const out: string[] = [];
      if (rigs.length === 0) return ['no gallery rig to explain'];
      const twinOf = (r: (typeof rigs)[number]): { status: number | null; stdout: string } => {
        let twin = plain.get(r.name);
        if (twin === undefined) {
          const at = join(dir, `plain-${plain.size}`);
          const run = runCli(args(r, at));
          twin = { status: run.status, stdout: run.stdout.split(at).join('<out>') };
          plain.set(r.name, twin);
        }
        return twin;
      };
      const held = (r: (typeof rigs)[number], step: string, extra: readonly string[]): void => {
        const twin = twinOf(r);
        const at = join(dir, `${label}-${step}-${r.name.replace(/\W/g, '-')}`);
        const run = runCliStubbed(stub, root, args(r, at, extra));
        if (twin.status !== 0) out.push(`${label}: the unstubbed explain of ${r.name} exited ${twin.status}`);
        else if (run.status !== 0) out.push(`${label}: explain${extra.length > 0 ? ` ${extra.join(' ')}` : ''} of ${r.name} under the stub exited ${run.status} — ${touched(run.stderr)}`);
        else if (run.stdout.split(at).join('<out>') !== twin.stdout) out.push(`${label}: explain${extra.length > 0 ? ` ${extra.join(' ')}` : ''} of ${r.name} under the stub printed other lines than the unstubbed run`);
      };
      if (steps.has('rows')) for (const r of rigs) held(r, 'rows', []);
      // The flag's two readings, on the first row whose report carries a DEFORM block — measured off the unstubbed run.
      const deforming = rigs.find((r) => deformBlockOf(twinOf(r).stdout).length > 0);
      blocks = rigs.filter((r) => deformBlockOf(twinOf(r).stdout).length > 0).length;
      if (deforming === undefined) out.push(`${label}: no gallery rig's explain prints a DEFORM block, so the survey was not read`);
      else {
        if (steps.has('core')) held(deforming, 'core', ['--poser', 'core']);
        if (steps.has('spine')) {
          const run = runCliStubbed(stub, root, args(deforming, join(dir, `${label}-spine`), ['--poser', 'spine']));
          const said = run.stderr.trim().split('\n')[0] ?? '';
          const want = `rigc explain: the deform survey of ${deforming.rig} is posed through spine-core (--poser spine), and the runtime could not be used: SPINE_CORE_LOADED`;
          if (run.status !== 1 || !said.startsWith(want) || !said.includes(NEEDS)) out.push(`${label}: explain --poser spine under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime named as what --poser spine needs`);
        }
      }
      return out;
    };
    probes.push(...readStubbed(ROOT, 'tree', new Set<Step>(['rows', 'core', 'spine'])));
    const held = probes.length === 0;
    say(
      'RC15_EXPLAIN_ON_A_RIGC_BUILD_SURVEYS_ITS_DEFORM_KEYS_WITH_SPINE_CORE_STUBBED_AND_POSER_SPINE_IS_REFUSED_NAMING_THE_RUNTIME',
      held,
      probeDetail(
        held,
        probes,
        `every gallery rig (${rigs.length}, ${blocks} printing a DEFORM block) explained under a preload hook stubbing all ${names.length} spine-core name(s) the tree imports: ` +
          'exit 0 with the unstubbed run\'s lines, and --poser core alike on the first with a block; --poser spine there exits 1 naming the survey, the flag and the runtime as what it needs',
      ),
      'issue #1019: the deform survey was posed through the core and read the skeleton through spine-core, so `explain` of a rigc build still parsed the pair ' +
        'through the runtime at the survey\'s parse (RC11\'s census); only a run with the runtime made unusable shows what the command reaches',
    );

    // RC16 — each plant in its own copy of the tree (src/, cli.ts, package.json, the two tools src/ imports; node_modules linked, never written).
    const plantTree = (label: string, file: string, from: string, to: string): { root: string; occurrences: number } => {
      const root = join(work, `rc16-${label}`);
      mkdirSync(join(root, 'tools'), { recursive: true });
      cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
      for (const f of ['cli.ts', 'package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
      symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      const text = readFileSync(join(root, file), 'utf8');
      const occurrences = text.split(from).length - 1;
      writeFileSync(join(root, file), text.split(from).join(to));
      return { root, occurrences };
    };
    const plantProbes: string[] = [];
    const reds: string[] = [];
    const plants: Array<{ label: string; file: string; from: string; to: string; steps: Step[]; expect: string }> = [
      {
        label: 'slider-read',
        // Since issue #1052 the model path is `src/deformbuild.ts`'s and reaches spine-core's reader only through the seam, so the read is routed there.
        file: join('src', 'deformbuild.ts'),
        from: '    return surveyOfModel(doc, exempt);\n',
        to: "    spineSurveyFor(label, 'a planted structure read').throughSpine(label, 'a planted structure read', input, exempt);\n    return surveyOfModel(doc, exempt);\n",
        steps: ['rows'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'default-spine',
        file: join('src', 'cli', 'core_commands.ts'),
        from: "poser === undefined ? 'auto' :",
        to: "poser === undefined ? 'spine-core' :",
        steps: ['rows'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'no-sentence',
        file: join('src', 'deformmeasure.ts'),
        from: '    void TextureAtlas.prototype;\n',
        to: '',
        steps: ['spine'],
        expect: 'not the runtime named as what --poser spine needs',
      },
    ];
    for (const plant of plants) {
      const { root, occurrences } = plantTree(plant.label, plant.file, plant.from, plant.to);
      if (occurrences !== 1) {
        plantProbes.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
        continue;
      }
      const read = readStubbed(root, plant.label, new Set(plant.steps));
      if (read.length === 0) plantProbes.push(`the ${plant.label} plant (${plant.file}) left RC15's ${plant.steps.join(', ')} green`);
      else if (!read.some((p) => p.includes(plant.expect))) plantProbes.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
      else reds.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
    }
    const plantsHeld = plantProbes.length === 0 && reds.length === plants.length;
    say(
      'RC16_A_STRUCTURE_READ_ROUTED_THROUGH_SPINE_CORE_A_DEFAULT_THROUGH_IT_OR_A_MISSING_SENTENCE_TURNS_RC15_RED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `in copies of the tree: the survey's model path routed back through spine-core's reader in src/deformbuild.ts, explain's survey defaulted to spine-core in src/cli/core_commands.ts, ` +
          `and the runtime probe that names what --poser spine needs removed — RC15's probes red on each: ${reds.join('; ')}`,
      ),
      'RC15 reads green on a tree whose explain never touches the runtime and on a stub that touches nothing alike; the plants are what show the stub ' +
        'sees one structure read on the core path, a default that is not the core, and a refusal without its sentence',
    );
  }
}
