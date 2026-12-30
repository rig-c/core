import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../support/root.ts';
import { probeDetail } from '../../support/report.ts';
import { EDITOR_DEFAULTS } from '../../../tools/editor_roundtrip.ts';
import { editorNamesInOrder } from '../../../src/compile.ts';
import { type RGBA } from '../../../tools/plate.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { runCli } from '../../support/run-cli.ts';
import { runRoundtrip } from './stubs.ts';
import { type Say, type prepareEditor } from './prepare-editor.ts';

export function storedTrips(say: Say, editorFixture: ReturnType<typeof prepareEditor>): void {
  const { root } = editorFixture;

  // --- the stored round trips this repository keeps as an oracle (issue #728) -
  //
  // 🔒 `fixtures/editor-order/probe{1..5}.{in,out}.json` is the only measurement
  // of the editor's name order in the tree, and it is a measurement rather than a
  // belief only while its PROVENANCE is readable. Both clauses below read it off
  // the files: the data version out of each half's own `skeleton.spine`, and the
  // hash the editor computes on export out of the `out` half, which the `in` half
  // does not carry because nothing but the editor writes it.
  {
    interface ProbeHalves {
      at: string;
      versions: string[];
      hashedOut: boolean;
      hashedIn: boolean;
      skins: number;
      animations: number;
    }
    const halvesOf: ProbeHalves[] = [];
    const readFaults: string[] = [];
    for (const which of [1, 2, 3, 4, 5]) {
      const at = `fixtures/editor-order/probe${which}`;
      try {
        const halves = (['in', 'out'] as const).map(
          (half) =>
            JSON.parse(readFileSync(join(ROOT, `${at}.${half}.json`), 'utf8')) as {
              skeleton: { spine?: string; hash?: string };
              skins: Array<{ name: string }>;
              animations: Record<string, unknown>;
            },
        );
        halvesOf.push({
          at,
          versions: halves.map((half) => String(half.skeleton.spine)),
          hashedIn: halves[0].skeleton.hash !== undefined,
          hashedOut: halves[1].skeleton.hash !== undefined,
          skins: halves[1].skins.length,
          animations: Object.keys(halves[1].animations).length,
        });
      } catch (err) {
        readFaults.push(`${at}: ${(err as Error).message}`);
      }
    }
    const versions = [...new Set(halvesOf.flatMap((probe) => probe.versions))];
    const provenance = [
      ...readFaults,
      ...halvesOf
        .filter((probe) => probe.versions[0] !== probe.versions[1])
        .map((probe) => `${probe.at} was given at ${probe.versions[0]} and came back at ${probe.versions[1]}`),
      ...halvesOf.filter((probe) => !probe.hashedOut).map((probe) => `${probe.at}.out.json carries no skeleton hash, so nothing in it says an editor wrote it`),
      ...halvesOf.filter((probe) => probe.hashedIn).map((probe) => `${probe.at}.in.json already carries a hash, so the hash says nothing about which half the editor wrote`),
      ...(versions.length === 1 ? [] : [`the probes name ${versions.length} data version(s) (${versions.join(', ')}) and the oracle has to be one editor`]),
      ...(halvesOf.length > 0 ? [] : ['no probe was read at all']),
      ...(halvesOf.every((probe) => probe.skins > 0 && probe.animations > 0)
        ? []
        : ['a probe came back with an empty collection, so one of its two lists measures nothing']),
    ];
    const provenanceHeld = provenance.length === 0;
    say(
      'ERT69_THE_STORED_ROUND_TRIPS_NAME_THEIR_OWN_EDITOR_VERSION_AND_CARRY_WHAT_ONLY_THE_EDITOR_WRITES',
      provenanceHeld,
      probeDetail(
        provenanceHeld,
        provenance,
        `${halvesOf.length} round trip(s) at data version ${versions.join(', ')} — read off each half's own ` +
          `\`skeleton.spine\` — returning ${halvesOf.reduce((sum, probe) => sum + probe.skins, 0)} skin name(s) and ` +
          `${halvesOf.reduce((sum, probe) => sum + probe.animations, 0)} animation name(s); every \`out\` half ` +
          'carries the skeleton hash the editor computes on export and no `in` half does',
        (count) => `${count} clause(s) of the oracle's provenance did not hold:`,
      ),
      'a fixture claiming to be an editor export is worth exactly what its provenance is worth, and "the version ' +
        'is 4.3.26" typed into a comment is worth nothing. Both halves of every probe state their own version, ' +
        'and the hash is the one field in the format that an authoring tool does not fill in',
    );

    // ⚠️ This machine may or may not have a licensed editor, and the claim must
    // not depend on which: the derivation reads the STORED outputs, so it runs
    // either way and is a PASS or a FAIL. There is no skip branch here on
    // purpose — a SKIP would be the one verdict that looks like agreement.
    const editorHere = EDITOR_DEFAULTS[process.platform] ?? '';
    const derived = halvesOf.map((probe) => {
      const text = readFileSync(join(ROOT, `${probe.at}.out.json`), 'utf8');
      const editor = (JSON.parse(text) as { skins: Array<{ name: string }> }).skins.map((skin) => skin.name);
      const again = ['default', ...editorNamesInOrder(editor.filter((name) => name !== 'default'), 'skins')];
      return { at: probe.at, held: JSON.stringify(again) === JSON.stringify(editor), got: again, editor };
    });
    const standingOffline = [
      ...readFaults,
      ...derived
        .filter((one) => !one.held)
        .map((one) => `${one.at}: re-sorting the editor's own skins gives [${one.got.join(', ')}] and the file says [${one.editor.join(', ')}]`),
      ...(derived.length > 0 ? [] : ['nothing was re-derived, so this case reports on no measurement at all']),
    ];
    const offlineHeld = standingOffline.length === 0;
    say(
      'ERT70_THE_ORDER_CLAIM_IS_RE_DERIVED_FROM_THE_STORED_OUTPUTS_WHETHER_OR_NOT_AN_EDITOR_IS_HERE',
      offlineHeld,
      probeDetail(
        offlineHeld,
        standingOffline,
        `${derived.length} stored output(s) re-sorted by the emitter's own comparator and returned unchanged, on a ` +
          `machine where ${existsSync(editorHere) ? `a licensed editor IS installed at ${editorHere}` : `no editor is installed at ${editorHere || 'any known path'}`} — ` +
          'the derivation read neither way',
        (count) => `${count} stored output(s) the emitted order does not return unchanged:`,
      ),
      'the rest of this suite is about a tool that needs the editor, and every case in it runs against a stub for ' +
        "that reason. This one is the opposite shape: the measurement is already taken and stored, so the claim " +
        'survives a machine with no Spine on it — and the case prints which machine it ran on rather than ' +
        'assuming. ⚠️ A SKIP here would report "not measured" on a fact that is measured and in the tree',
    );
  }

  // --- ERT71–ERT72: the two shapes #796 left for the editor to decide --------
  //
  // 🔬 Issue #541 read the editor's refusal of a four-skin rig as "several
  // attachments of one name" and #552 composed `<skin>/<placeholder>` for it;
  // #796 retired the composition on two measurements — a linked mesh resolves
  // its source by KEY (`PS175`), and a production rig of named skins sharing
  // placeholders imported with the composed names stripped. What neither
  // settles is #541's own fixture without the names, so these two rigs are built
  // here and handed to the licensed editor:
  //
  //   ERT71  four NAMED skins fill one placeholder, a differently shaped mesh in
  //          each, no `name` — #541's shape minus the default skin, which the
  //          compiler refuses on its own measurement (#567)
  //   ERT72  the production shape: two named skins, a mesh each under one
  //          placeholder, and a linked mesh per skin in a second slot whose
  //          source is its own skin's mesh, no `name`
  //
  // ⚠️ They run only against an editor NAMED in `RIGC_ERT_EDITOR`, never the
  // platform default, because a selftest on a machine that has Spine installed
  // must not start it unasked — the rest of this suite drives stubs for the same
  // reason. Unnamed, each is a SKIP that says so: nothing was measured, and a
  // PASS here would be the one verdict that looked like the editor agreeing. If
  // the editor refuses ERT71, the trigger is something other than "the same name
  // in two skins", and that is a card rather than a rule.
  {
    const namedEditor = process.env.RIGC_ERT_EDITOR ?? '';
    const shapeRoot = join(root, 'shapes');
    mkdirSync(shapeRoot, { recursive: true });
    for (const [file, colour] of [
      ['block.png', [40, 60, 90, 255]],
      ['panel.png', [90, 40, 60, 255]],
      ['plate.png', [30, 120, 40, 255]],
      ['echo.png', [180, 70, 50, 255]],
    ] as Array<[string, RGBA]>) {
      writeProbePng(join(shapeRoot, file), 12, 12, colour);
    }
    /** A quad mesh over one image, `shape` pulling one corner so the skins' meshes differ. */
    const shapedQuad = (image: string, shape: number): Record<string, unknown> => ({
      type: 'mesh',
      image,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      triangles: [0, 1, 2, 0, 2, 3],
      vertices: [0, 0, 12 + shape, 0, 12, 12 + shape, 0, 12],
      hull: 4,
    });
    const shapes: Array<{ code: string; name: string; slots: Array<Record<string, unknown>>; skins: Record<string, unknown>; asks: string }> = [
      {
        code: 'ERT71_FOUR_NAMED_SKINS_FILLING_ONE_PLACEHOLDER_WITH_NO_NAME_IMPORT_THROUGH_THE_EDITOR',
        name: 'four_skins_one_placeholder',
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'patch', bone: 'root', attachment: 'patch' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          north: { patch: { patch: shapedQuad('panel.png', 0) } },
          south: { patch: { patch: shapedQuad('plate.png', 2) } },
          east: { patch: { patch: shapedQuad('panel.png', 4) } },
          west: { patch: { patch: shapedQuad('plate.png', 6) } },
        },
        asks: "#541's four-skin shape with no composed names — whether the editor's refusal was ever about a name",
      },
      {
        code: 'ERT72_TWO_SKINS_SHARING_A_MESH_PLACEHOLDER_AND_LINKING_TO_IT_IMPORT_THROUGH_THE_EDITOR',
        name: 'two_skins_linked',
        // ⚠️ The default skin draws `block`, as ERT71's does, and that is not
        // decoration: the editor's export DROPS an empty default skin (measured
        // on 4.3.26 — three skins in, two out), and step 5 then renders a skin
        // the export no longer declares. A drawable default keeps this case on
        // the placeholder question.
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'panel', bone: 'root', attachment: 'panel' },
          { name: 'echo', bone: 'root', attachment: 'echo' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          base: {
            panel: { panel: shapedQuad('panel.png', 0) },
            echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
          },
          alt: {
            panel: { panel: shapedQuad('plate.png', 4) },
            echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'alt' } },
          },
        },
        asks: 'the production shape — same-named meshes and links across two named skins, each link bound by its skin',
      },
    ];
    for (const shape of shapes) {
      if (namedEditor === '' || !existsSync(namedEditor)) {
        console.log(
          `  SKIP  ${shape.code}  (${
            namedEditor === '' ? 'no editor is named in RIGC_ERT_EDITOR' : `RIGC_ERT_EDITOR names ${namedEditor}, and nothing is there`
          } — ${shape.asks} is a question only the licensed editor answers, and this run did not ask it)`,
        );
        continue;
      }
      const rigPath = join(shapeRoot, `${shape.name}.rig.json`);
      const motionPath = join(shapeRoot, `${shape.name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify({ spec: 'rigc-rig/1', name: shape.name, skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots: shape.slots, skins: shape.skins }, null, 2)}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: shape.name, cut: shape.name }, null, 2)}\n`);
      const buildDir = join(shapeRoot, shape.name, 'build');
      const built = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', shapeRoot, '--out', buildDir, '--copy-images']);
      const trip = built.status === 0 ? runRoundtrip(['--build', buildDir, '--out', join(shapeRoot, shape.name, 'roundtrip'), '--editor', namedEditor]) : null;
      const said = trip === null ? '' : `${trip.stdout}\n${trip.stderr}`.trim().split('\n').slice(-12).join(' | ');
      say(
        shape.code,
        built.status === 0 && trip !== null && trip.status === 0,
        built.status !== 0
          ? `the build was refused (exit ${String(built.status)}): ${(built.stderr || built.stdout).trim().split('\n').pop() ?? ''}`
          : `editor ${namedEditor}: round trip exit ${String(trip?.status)} — ${said}`,
        `${shape.asks}. Built by rigc with no \`name\` on any entry and handed to the editor named in RIGC_ERT_EDITOR; ` +
          'the tool quotes the editor\'s own words on a failed step, so a red line here carries the reason',
      );
    }
  }

  // --- ERT73–ERT74: which skins the editor keeps (issue #801) -----------------
  //
  // 🔬 4.3.26 exported a rig whose `default` skin was EMPTY with no `default` at
  // all (`skins` 3 → 2, found landing #796's ERT72). `compile` now writes a
  // `default` only when the spec has one, so the card's shape with the empty
  // default left out is a build the editor has nothing to drop from:
  //
  //   ERT73  two named skins and no `default` — the round trip must read
  //          `attachments.skins` 1.000 and name no lost skin
  //   ERT74  a NAMED skin that is empty, beside a drawable default and a filled
  //          named skin — the card's open question: does the editor drop an
  //          empty named skin too? Either answer is a measurement, so the case
  //          reads the export itself: PASS = kept, and the detail names the
  //          skins the export declared whichever way it went
  //
  // ⚠️ Gated behind RIGC_ERT_EDITOR exactly as ERT71–ERT72 are, and for the same
  // reason: a selftest must not start an installed editor unasked, so unnamed
  // each is a SKIP that says so, never a PASS.
  {
    const namedEditor = process.env.RIGC_ERT_EDITOR ?? '';
    const rosterRoot = join(root, 'rosters');
    mkdirSync(rosterRoot, { recursive: true });
    for (const [file, colour] of [
      ['block.png', [40, 60, 90, 255]],
      ['panel.png', [90, 40, 60, 255]],
      ['plate.png', [30, 120, 40, 255]],
    ] as Array<[string, RGBA]>) {
      writeProbePng(join(rosterRoot, file), 12, 12, colour);
    }
    const rosters: Array<{ code: string; name: string; slots: Array<Record<string, unknown>>; skins: Record<string, unknown>; asks: string; watched: string; passes: 'a clean trip' | 'the skin kept' }> = [
      {
        code: 'ERT73_A_RIG_WITH_NO_DEFAULT_SKIN_COMES_BACK_FROM_THE_EDITOR_WITH_THE_SKINS_IT_WENT_IN_WITH',
        name: 'no_default_skin',
        slots: [{ name: 'panel', bone: 'root', attachment: 'panel' }],
        skins: {
          base: { panel: { panel: { image: 'panel.png' } } },
          alt: { panel: { panel: { image: 'plate.png' } } },
        },
        asks: "the card's shape with the empty default left out — whether the round trip still moves the skins measure",
        watched: 'base',
        passes: 'a clean trip',
      },
      {
        code: 'ERT74_AN_EMPTY_NAMED_SKIN_IS_KEPT_BY_THE_EDITORS_EXPORT',
        name: 'empty_named_skin',
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'panel', bone: 'root', attachment: 'panel' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          dress: { panel: { panel: { image: 'panel.png' } } },
          bare: {},
        },
        asks: 'whether the editor drops an EMPTY named skin the way it drops an empty default',
        watched: 'bare',
        passes: 'the skin kept',
      },
    ];
    for (const shape of rosters) {
      if (namedEditor === '' || !existsSync(namedEditor)) {
        console.log(
          `  SKIP  ${shape.code}  (${
            namedEditor === '' ? 'no editor is named in RIGC_ERT_EDITOR' : `RIGC_ERT_EDITOR names ${namedEditor}, and nothing is there`
          } — ${shape.asks} is a question only the licensed editor answers, and this run did not ask it)`,
        );
        continue;
      }
      const rigPath = join(rosterRoot, `${shape.name}.rig.json`);
      const motionPath = join(rosterRoot, `${shape.name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify({ spec: 'rigc-rig/1', name: shape.name, skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots: shape.slots, skins: shape.skins }, null, 2)}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: shape.name, cut: shape.name }, null, 2)}\n`);
      const buildDir = join(rosterRoot, shape.name, 'build');
      const tripDir = join(rosterRoot, shape.name, 'roundtrip');
      const built = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', rosterRoot, '--out', buildDir, '--copy-images']);
      const trip = built.status === 0 ? runRoundtrip(['--build', buildDir, '--out', tripDir, '--editor', namedEditor]) : null;
      const said = trip === null ? '' : `${trip.stdout}\n${trip.stderr}`.trim().split('\n').slice(-12).join(' | ');
      // What each side declares, off the files — the build's and the one JSON
      // the editor wrote under `export/`, which is the measurement itself.
      const declared = (path: string): string[] | null =>
        existsSync(path) ? ((JSON.parse(readFileSync(path, 'utf8')) as { skins?: Array<{ name: string }> }).skins ?? []).map((s) => s.name) : null;
      const exportDir = join(tripDir, 'export');
      const exportFile = existsSync(exportDir) ? readdirSync(exportDir).find((f) => f.endsWith('.json')) : undefined;
      const buildSkins = declared(join(buildDir, 'skeleton.json'));
      const exportSkins = exportFile === undefined ? null : declared(join(exportDir, exportFile));
      const diffPath = join(tripDir, 'diff.json');
      const skinsMeasure = existsSync(diffPath)
        ? ((JSON.parse(readFileSync(diffPath, 'utf8')) as { sections?: Array<{ measures?: Array<{ id: string; matched: number; total: number; ratio: number }> }> }).sections ?? [])
            .flatMap((s) => s.measures ?? [])
            .find((m) => m.id === 'attachments.skins')
        : undefined;
      const rosterLine =
        `the build declares [${buildSkins?.join(', ') ?? '(no build)'}], the export declares ` +
        `[${exportSkins?.join(', ') ?? '(no export was written)'}], diff attachments.skins ` +
        `${skinsMeasure === undefined ? '(not measured)' : `${skinsMeasure.matched}/${skinsMeasure.total}`}`;
      const lostLine = trip !== null && trip.stdout.includes('lost by the export');
      const ok =
        shape.passes === 'a clean trip'
          ? trip !== null && trip.status === 0 && skinsMeasure?.ratio === 1 && !lostLine
          : exportSkins !== null && exportSkins.includes(shape.watched);
      say(
        shape.code,
        ok,
        built.status !== 0
          ? `the build was refused (exit ${String(built.status)}): ${(built.stderr || built.stdout).trim().split('\n').pop() ?? ''}`
          : `editor ${namedEditor}: round trip exit ${String(trip?.status)}; ${rosterLine}` +
              `${exportSkins !== null && !exportSkins.includes(shape.watched) ? ` — skin "${shape.watched}" did not come back` : ''}` +
              `${ok ? '' : ` — ${said}`}`,
        `${shape.asks}. Read off the export the editor wrote rather than off the tool's exit, so ERT74 is a measurement ` +
          'whichever way the editor answers: a FAIL there is the editor dropping the skin, named with the roster it did write',
      );
    }
  }
}
