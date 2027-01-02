import { probeDetail } from '../../../support/report.ts';
import { ROOT } from '../../../support/root.ts';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { parseAtlasText } from '../../../../src/atlas.ts';
import { FRAMES_SIDECAR } from '../../../../src/render.ts';
import type { Gallery } from '../gallery.ts';
import type { CoreIsolationContext } from './core-isolation.ts';
import type { SwappedBuildContext } from './swapped-build.ts';

export function runPairsAndJson(
  { work, say }: Gallery,
  { row, plantTree }: CoreIsolationContext,
  { base, donor, dirs, setupProbes, runAt, stacked }: SwappedBuildContext,
): void {
        // `bench` is `bench --bones` on the swapped skeleton and `benchJson` plain `bench` on the skeleton that is not JSON: both read on the tree only.
        type Step1042 = 'bonedist' | 'bench' | 'moved' | 'json' | 'benchJson';
        const movedRoot = join(base, 'rc20-moved');
        const moved = join(movedRoot, 'x', 'y');
        const notJson = join(base, 'rc20-json');
        const setup1042: string[] = [];
        let movedPage = '';
        if (row !== undefined) {
          rmSync(movedRoot, { recursive: true, force: true });
          mkdirSync(moved, { recursive: true });
          for (const name of ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE]) copyFileSync(join(row.out, name), join(moved, name));
          const first = parseAtlasText(readFileSync(join(row.out, 'skeleton.atlas'), 'utf8')).pages[0]?.name ?? '';
          movedPage = resolve(moved, first);
          if (first === '' || existsSync(movedPage)) setup1042.push(`${row.name}'s first page resolves from ${moved} (${movedPage}), so the moved build has no page missing`);
          rmSync(notJson, { recursive: true, force: true });
          mkdirSync(notJson, { recursive: true });
          copyFileSync(join(row.out, 'skeleton.atlas'), join(notJson, 'skeleton.atlas'));
          copyFileSync(join(row.out, MODEL_DOCUMENT_FILE), join(notJson, MODEL_DOCUMENT_FILE));
          writeFileSync(join(notJson, 'skeleton.json'), 'not json {\n');
        }
        /** RC20–RC22's probes over the tree at `root`, for the steps asked: empty is the tree green. */
        const read1042 = (root: string, label: string, steps: ReadonlySet<Step1042>): string[] => {
          const out: string[] = [...setupProbes, ...setup1042];
          if (row === undefined || donor === null || out.length > 0) return out;
          const frames = existsSync(join(base, 'ch01-frames', FRAMES_SIDECAR)) ? join(base, 'ch01-frames') : join(base, 'render');
          const at = (step: string): string => join(work, `rc20-${label}-${step}`);
          /** One refused run: exit 2, the first `rigc` line starting `want` and carrying every `parts` and none of `absent`, no stack, nothing at `wrote`. */
          const refused = (name: string, args: string[], wrote: string, want: string, parts: readonly string[], absent: readonly string[] = []): void => {
            const run = runAt(root, args);
            const said = run.stderr.trim().split('\n').find((l) => l.startsWith('rigc')) ?? run.stderr.trim().split('\n')[0] ?? '';
            const missing = parts.filter((p) => !said.includes(p));
            const present = absent.filter((p) => said.includes(p));
            if (run.status !== 2) out.push(`${label}: ${name} exited ${run.status}, not 2 — ${JSON.stringify(said.slice(0, 200))}`);
            else if (!said.startsWith(want)) out.push(`${label}: ${name} said ${JSON.stringify(said.slice(0, 260))}, not ${JSON.stringify(want.slice(0, 160))}…`);
            else if (missing.length > 0) out.push(`${label}: ${name}'s refusal does not carry ${missing.map((p) => JSON.stringify(p.slice(0, 80))).join(', ')}`);
            if (present.length > 0) out.push(`${label}: ${name} says ${present.map((p) => JSON.stringify(p)).join(', ')}`);
            if (stacked(run.stderr)) out.push(`${label}: ${name} printed a stack`);
            if (existsSync(wrote)) out.push(`${label}: ${name} wrote ${wrote}`);
          };
          const poses = (dir: string, side: 'candidate' | 'reference', cmd: string): string =>
            `rigc ${cmd}: ${join(dir, 'skeleton.json')} does not load against ${join(dir, 'skeleton.atlas')}: spine-core poses this pair (bonedist's ${side}: `;
          const runtime = `and could not resolve it — ${JSON.stringify(donor.says)}. `;
          if (steps.has('bonedist')) {
            refused(
              "bonedist of another build's skeleton.json as the candidate",
              ['bonedist', '--candidate', dirs.skeleton, '--reference', row.out, '--bones', 'identity', '--json', join(at('bd-candidate'), 'bonedist.json')],
              at('bd-candidate'),
              poses(dirs.skeleton, 'candidate', 'bonedist'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
            refused(
              'bonedist of an export beside an atlas it was not exported with as the reference',
              ['bonedist', '--candidate', row.out, '--reference', dirs.export, '--bones', 'identity', '--json', join(at('bd-reference'), 'bonedist.json')],
              at('bd-reference'),
              poses(dirs.export, 'reference', 'bonedist'),
              [runtime, 'The skeleton and the atlas are not one pair: '],
            );
            // The moved build measures what the build in place measures: the same report, its own paths aside.
            const inPlace = runAt(root, ['bonedist', '--candidate', row.out, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            const away = runAt(root, ['bonedist', '--candidate', moved, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            if (inPlace.status !== 0) out.push(`${label}: bonedist of ${row.name} against itself exited ${inPlace.status} — ${JSON.stringify(inPlace.stderr.trim().split('\n')[0] ?? '')}`);
            else if (away.status !== 0) out.push(`${label}: bonedist of a build moved away from its pages exited ${away.status}, not 0 — ${JSON.stringify(away.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`);
            else if (away.stdout.split(moved).join(row.out) !== inPlace.stdout) out.push(`${label}: bonedist of a build moved away from its pages printed another report than the build in place`);
          }
          if (steps.has('bench')) {
            refused(
              "bench --bones of another build's skeleton.json",
              ['bench', '3', '--candidate', dirs.skeleton, '--bones', 'identity', '--json', join(at('bench'), 'bench.json')],
              at('bench'),
              poses(dirs.skeleton, 'candidate', 'bench'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
          }
          if (steps.has('moved')) {
            const model = join(moved, MODEL_DOCUMENT_FILE);
            const away = 'so a build moved or copied away from the directory it was built in names pages that are not here — ';
            const core = (cmd: string): string =>
              `rigc ${cmd}: nothing at ${movedPage}: ${model} names it as a page, and the core draws this build from it. A page path is relative to the build's directory, ${away}`;
            refused('render of a build moved away from its pages', ['render', '--candidate', moved, '--out', at('moved-render')], at('moved-render'), core('render'), ['--copy-images'], ['is not one build']);
            refused(
              'check of a build moved away from its pages',
              ['check', '--candidate', moved, '--frames', frames, '--json', join(at('moved-check'), 'check.json')],
              at('moved-check'),
              core('check'),
              ['--copy-images'],
              ['is not one build'],
            );
            refused(
              'render --poser spine of a build moved away from its pages',
              ['render', '--candidate', moved, '--poser', 'spine', '--out', at('moved-spine')],
              at('moved-spine'),
              `rigc render: nothing at ${movedPage}: ${join(moved, 'skeleton.atlas')} names it as a page, and spine-core draws this pair through that atlas (--poser spine). A page path is relative to the atlas's own directory`,
              [`, ${away}`],
              ['is not one build'],
            );
          }
          if (steps.has('json')) {
            const want = `rigc: cannot read ${join(notJson, 'skeleton.json')}: `;
            const runs: Array<[string, string[], string]> = [
              ['render', ['render', '--candidate', notJson, '--out', at('json-render')], at('json-render')],
              ['check', ['check', '--candidate', notJson, '--frames', frames, '--json', join(at('json-check'), 'check.json')], at('json-check')],
              ['bonedist', ['bonedist', '--candidate', notJson, '--reference', row.out, '--bones', 'identity', '--json', join(at('json-bonedist'), 'bonedist.json')], at('json-bonedist')],
            ];
            if (steps.has('benchJson')) runs.push(['bench', ['bench', '3', '--candidate', notJson, '--json', join(at('json-bench'), 'bench.json')], at('json-bench')]);
            for (const [cmd, args, wrote] of runs) refused(`${cmd} of a skeleton.json that is not JSON`, args, wrote, want, ['(line 1, column 1)']);
          }
          return out;
        };
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['bonedist', 'bench']));
          const held = probes.length === 0;
          say(
            'RC20_BONEDIST_REFUSES_A_PAIR_IT_CANNOT_POSE_BY_NAME_ON_EITHER_SIDE_AND_MEASURES_A_BUILD_WHOSE_PAGES_ARE_ELSEWHERE',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'} with ${donor?.name ?? '(none)'}'s skeleton.json as bonedist's candidate, an export beside an atlas it was not exported with as its reference, and bench --bones on the first: ` +
                "exit 2 naming the side, both files, the runtime's words and whether the directory is one build — no stack, nothing written; " +
                `${row?.name ?? '(none)'} moved two directories down, where its pages do not resolve, measured by bonedist to the same report as in place`,
            ),
            'issue #1042: bonedist loaded both sides through the loader RC18 left unguarded, so the pair render refuses by name died there with the runtime\'s throw and a stack — ' +
              'and it read page images no figure of it samples, so a build whose pages are elsewhere died on an ENOENT for nothing it measures',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['moved']));
          const held = probes.length === 0;
          say(
            'RC21_A_BUILD_MOVED_AWAY_FROM_ITS_PAGES_IS_REFUSED_NAMING_THE_PAGE_ON_EITHER_POSER_AND_NOT_CALLED_ANOTHER_BUILDS',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'}'s three files two directories down: render and check name the first page that is not there, the model document that names it and the remedy, ` +
                'render --poser spine the atlas that names it — exit 2, no stack, nothing written, and neither says the directory is not one build',
            ),
            'issue #1042: the core read a moved build\'s pages with no check, so it died on readPlate\'s ENOENT and a stack; and the page refusal #1033 added called any directory with a model document ' +
              '"not one build", which under --poser spine — where the core was never asked — is false of a build moved whole',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['json', 'benchJson']));
          const held = probes.length === 0;
          say(
            'RC22_A_SKELETON_THAT_IS_NOT_JSON_IS_REFUSED_NAMING_THE_FILE_BY_RENDER_CHECK_BENCH_AND_BONEDIST',
            held,
            probeDetail(held, probes, 'render, check, bench and bonedist of a skeleton.json that is not JSON: exit 2, `rigc: cannot read <path>: …(line 1, column 1)`, no stack, nothing written'),
            'issue #1042: those four parsed the skeleton inside a loader and died on the SyntaxError and a stack, where diff, preview, vote and ingest already refused the same file by name',
          );
        }
        // RC23 — each guard planted out in its own copy of the tree (RC12's `plantTree`), read through RC20–RC22's probes. `bench` is read on the tree only, as RC19 reads it.
        {
          const plantProbes23: string[] = [];
          const reds23: string[] = [];
          const plants23: Array<{ label: string; file: string; from: string; to: string; steps: Step1042[]; expect: string }> = [
            {
              label: 'bonedist-catch',
              file: join('src', 'render.ts'),
              from: "(runtime) => pairRefusal(skeletonPath, paths, why, runtime, 'poses'));",
              to: '(runtime) => new Error(runtime));',
              steps: ['bonedist'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'bonedist-pages',
              file: join('src', 'render.ts'),
              from: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n',
              to: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n  loadPosable(skeletonPath, atlasPath, dirname(atlasPath));\n',
              steps: ['bonedist'],
              expect: 'exited 1, not 0',
            },
            {
              label: 'page-check',
              file: join('src', 'render_shared', 'candidate.ts'),
              from: '    if (!existsSync(path)) throw absent(resolve(path));\n',
              to: '    if (path === "planted") throw absent(resolve(path));\n',
              steps: ['moved'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'one-build-guess',
              file: join('src', 'render_shared', 'candidate.ts'),
              from: "refusedBuild: forced !== 'spine' }",
              to: 'refusedBuild: true }',
              steps: ['moved'],
              expect: 'says "is not one build"',
            },
            {
              label: 'json',
              file: join('src', 'cli', 'shared', 'build-files.ts'),
              from: '  parseJsonNamed(text, path);\n  return text;\n',
              to: '  return text;\n',
              steps: ['json'],
              expect: 'exited 1, not 2',
            },
          ];
          for (const plant of plants23) {
            const { root, occurrences } = plantTree(`rc23-${plant.label}`, plant.file, plant.from, plant.to);
            if (occurrences !== 1) {
              plantProbes23.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
              continue;
            }
            const read = read1042(root, plant.label, new Set(plant.steps));
            if (read.length === 0) plantProbes23.push(`the ${plant.label} plant (${plant.file}) left RC20–RC22's ${plant.steps.join(', ')} green`);
            else if (!read.some((p) => p.includes(plant.expect))) plantProbes23.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
            else reds23.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
          }
          const held23 = plantProbes23.length === 0 && reds23.length === plants23.length;
          say(
            'RC23_BONEDISTS_CATCH_OR_PAGE_FREE_LOAD_THE_PAGE_CHECK_THE_ONE_BUILD_CLAUSE_OR_THE_JSON_REFUSAL_PLANTED_OUT_TURNS_RC20_TO_RC22_RED',
            held23,
            probeDetail(
              held23,
              plantProbes23,
              "in copies of the tree: bonedist's refusal replaced by the runtime's own error, bonedist reading the page images again, the page check removed, " +
                `the "not one build" clause said whatever the poser, and the CLI's JSON refusal removed — RC20–RC22's probes red on each: ${reds23.join('; ')}`,
            ),
            'RC20–RC22 read refusals and a figure off the commands; the plants are what show it is each guard that makes them, and not something the commands happen to do',
          );
        }
}
