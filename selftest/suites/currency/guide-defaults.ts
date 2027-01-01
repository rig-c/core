import { EDITOR_NAME_FOLD, SPINE_VERSION, compile } from '../../../src/compile.ts';
import { ingest } from '../../../src/ingest.ts';
import { EDITOR_KEY_ORDER, PARSER_DEFAULTS, type ParserDefault } from '../../../src/keyorder.ts';
import { RIG_KEYS } from '../../../src/rig.ts';
import { refusalOf } from '../../support/build-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { type CurrencyContext } from './context.ts';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkGuideDefaults({ say, root }: CurrencyContext): void {
  // --- CUR87-CUR88: the defaults left out, as the docs state them (#716) ----
  //
  // `PARSER_DEFAULTS` is the one table and the guide prints it; the guide's
  // advice and INGEST.md's pass line are sentences about what `build` and
  // `ingest` do, so both are read against a build and an ingest, not a copy.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guideRaw = readFileSync(join(root, guidePath), 'utf8').split('\n');
    const HEAD = '| Kind | Left out when it is |';
    const spell = (rule: ParserDefault): string => {
      if (rule === null || typeof rule !== 'object') return JSON.stringify(rule);
      if ('field' in rule) return `\`${rule.field}\`'s${rule.only === undefined ? '' : `, only at ${JSON.stringify(rule.only)}`}`;
      return `the key before's, ${JSON.stringify(rule.first)} on key 0`;
    };
    const scanGuide = (lines: readonly string[]): string[] => {
      const at = lines.indexOf(HEAD);
      if (at < 0) return [`${guidePath} carries no table headed ${JSON.stringify(HEAD)}, so the defaults it teaches are unchecked`];
      const printed: Array<[string, string]> = [];
      for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) {
        const cells = lines[i].split('|').slice(1, -1).map((cell) => cell.trim());
        printed.push([/^`([^`]+)`$/.exec(cells[0] ?? '')?.[1] ?? `(unreadable row ${i + 1})`, cells[1] ?? '']);
      }
      const faults: string[] = [];
      for (const [kind, cell] of printed) {
        const row = PARSER_DEFAULTS[kind];
        const want = row === undefined ? '' : Object.entries(row).map(([field, rule]) => `\`${field}\` ${spell(rule)}`).join(' · ');
        if (row === undefined) faults.push(`${guidePath} prints a row for "${kind}", which the table does not have`);
        else if (cell !== want) faults.push(`${guidePath} prints "${kind}" as ${cell} and the table says ${want}`);
      }
      for (const kind of Object.keys(PARSER_DEFAULTS)) if (!printed.some(([k]) => k === kind)) faults.push(`${guidePath} prints no row for "${kind}"`);
      const inOrder = printed.map(([k]) => k).filter((k) => PARSER_DEFAULTS[k] !== undefined);
      const wantOrder = Object.keys(PARSER_DEFAULTS).filter((k) => inOrder.includes(k));
      if (inOrder.join(',') !== wantOrder.join(',')) faults.push(`${guidePath} prints the rows in another order than the table holds them`);
      return faults;
    };
    const standing = scanGuide(guideRaw);
    // The guide's advice, measured: the base probe rig states a bone at `x: 0,
    // y: 0`; the spec keeps both and the build leaves both out.
    const probe = writeProbeRig();
    const probeMotion = join(probe.dir, 'probe.motion.json');
    writeFileSync(probeMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const specBone = (JSON.parse(readFileSync(probe.rigPath, 'utf8')) as { bones: Array<Record<string, unknown>> }).bones.find((b) => b.name === 'block');
    const builtBone = (JSON.parse(compile({ rigPath: probe.rigPath, motionPath: probeMotion, outDir: probe.outDir, imagesDir: probe.dir }).skeletonText) as {
      bones: Array<Record<string, unknown>>;
    }).bones.find((b) => b.name === 'block');
    const advice = [
      ...(specBone?.x === 0 && specBone?.y === 0 ? [] : ['the probe rig states no bone at x: 0, y: 0, so the advice was not measured']),
      ...(builtBone !== undefined && !('x' in builtBone) && !('y' in builtBone)
        ? []
        : [`the probe's bone stated at x: 0, y: 0 is emitted ${JSON.stringify(builtBone)} — §10.5 says the file leaves both out`]),
      ...(guideRaw.some((line) => line.includes('in a rig spec is legitimate and stays in the spec — and the file leaves it out'))
        ? []
        : [`${guidePath} §10.5 no longer says a stated default stays in the spec and leaves the file, so this measures a sentence that is gone`]),
    ];
    const probes = [...standing, ...advice];
    const head = guideRaw.indexOf(HEAD);
    let note = '';
    if (head >= 0 && standing.length === 0) {
      const first = head + 2;
      const cells = guideRaw[first].split('|');
      const planted = guideRaw.map((line, i) => (i === first ? [...cells.slice(0, 2), ` ${cells[2].trim()} · \`planted\` 0 `, ...cells.slice(3)].join('|') : line));
      const raised = raisedBy(scanGuide(planted), { was: standing });
      if (raised.length !== 1) probes.push(`a key added to the first printed row raised ${raised.length} fault(s) and this control requires one`);
      else note = `a key added to the first printed row: "${raised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR87_THE_DEFAULTS_THE_GUIDE_SAYS_THE_FILE_LEAVES_OUT_ARE_THE_ONES_A_BUILD_LEAVES_OUT',
      held,
      probeDetail(
        held,
        probes,
        `${guidePath} prints ${Object.keys(PARSER_DEFAULTS).length} row(s), each the table's own in the table's ` +
          `order; §10.5's advice measured — a bone the spec states at x: 0, y: 0 is emitted with neither — and ${note}`,
      ),
      'the guide is what an agent reads to know which keys a rebuild will not carry, and §10.5 told it until #716 ' +
        'that rigc does the opposite of the exporter; a row or a sentence copied by hand is the one that is stale ' +
        'the day the table changes',
    );
  }
  {
    const ingestPath = 'docs/INGEST.md';
    const ingestText = readFileSync(join(root, ingestPath), 'utf8');
    const declared = EDITOR_KEY_ORDER.header.filter((k) => !(RIG_KEYS.RigSkeletonHeader as readonly string[]).includes(k));
    // What `ingest` says about each header key, off a header carrying every key
    // the editor writes — and what the rebuild then writes.
    const headerProbe = {
      skeleton: { hash: 'probe-hash', spine: SPINE_VERSION, x: -10, y: -10, width: 20, height: 20, images: './images/', audio: null },
      bones: [{ name: 'root' }],
      slots: [],
      skins: [{ name: 'default', attachments: {} }],
      animations: {},
    };
    const read = ingest(headerProbe, { name: 'header_probe', art: 'none', source: 'skeleton.json', version: '0' });
    const codeFor = new Map<string, string>();
    for (const f of read.findings) {
      const key = /^skeleton\.(\w+)$/.exec(f.where)?.[1];
      if (key !== undefined && (f.code === 'HEADER_BOOKKEEPING' || f.code === 'HEADER_REDERIVED')) codeFor.set(key, f.code);
    }
    const scanIngest = (text: string): string[] => {
      const faults: string[] = [];
      const pass = /\*\*The pass line of the byte round trip, stated once:\*\*([\s\S]*?)\n\n/.exec(text)?.[1] ?? null;
      if (pass === null) return [`${ingestPath} states no pass line of the byte round trip, so what it promises is unchecked`];
      const apart = /apart from ((?:`[^`]+`(?:,\s*|\s+and\s+)?)+)/.exec(pass.replace(/\s+/g, ' '))?.[1] ?? '';
      const named = [...apart.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      if (named.join(',') !== declared.join(',')) {
        faults.push(`${ingestPath}'s pass line is stated apart from ${named.join(', ') || 'nothing'}, and the declared exceptions are ${declared.join(', ')}`);
      }
      const lines = text.split('\n');
      const at = lines.indexOf('| Header key | Example, rebuild vs export | Why it is an exception |');
      const rows: Array<[string, string]> = [];
      for (let i = at + 2; at >= 0 && i < lines.length && lines[i].startsWith('|'); i++) {
        const cells = lines[i].split('|').slice(1, -1).map((cell) => cell.trim());
        rows.push([/^`([^`]+)`$/.exec(cells[0] ?? '')?.[1] ?? '', [...(cells[2] ?? '').matchAll(/`(HEADER_[A-Z_]+)`/g)].map((m) => m[1]).join(',')]);
      }
      if (at < 0) faults.push(`${ingestPath} carries no table of the declared exceptions`);
      else if (rows.map(([k]) => k).join(',') !== declared.join(',')) {
        faults.push(`${ingestPath}'s exceptions table lists ${rows.map(([k]) => k).join(', ')}, and the declared exceptions are ${declared.join(', ')}`);
      }
      for (const [key, code] of rows) {
        if (code !== (codeFor.get(key) ?? '')) faults.push(`${ingestPath} names ${code || 'no finding'} for \`${key}\`, and ingest reports ${codeFor.get(key) ?? 'none'}`);
      }
      return faults;
    };
    const standing = scanIngest(ingestText);
    // The rebuild side of the same sentence: every header key but the
    // declared ones comes back, `audio: null` included.
    const probeDir = mkdtempSync(join(harnessTemp(), 'rigc-header-probe-'));
    writeFileSync(join(probeDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
    writeFileSync(join(probeDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
    let rebuilt: Record<string, unknown> | null = null;
    const refused = refusalOf(() => {
      rebuilt = (JSON.parse(compile({ rigPath: join(probeDir, 'rig.json'), motionPath: join(probeDir, 'motion.json'), outDir: join(probeDir, 'B') }).skeletonText) as {
        skeleton: Record<string, unknown>;
      }).skeleton;
    });
    const header = headerProbe.skeleton as Record<string, unknown>;
    const back = rebuilt as Record<string, unknown> | null;
    // The box is not carried since issue #907: the rebuild computes the setup-pose bounding box (`headerBoundsOf`),
    // and `IG97` holds it to `getBounds` of the source — so the four box keys are left out of "comes back as stated".
    const computed = ['x', 'y', 'width', 'height'];
    const lost = back === null ? [] : Object.keys(header).filter((k) => !declared.includes(k) && !computed.includes(k) && JSON.stringify(back[k]) !== JSON.stringify(header[k]));
    const probes = [
      ...standing,
      ...(refused === null ? [] : [`the header probe's rebuild was refused: ${refused}`]),
      ...(codeFor.has('audio') ? [`ingest reports ${codeFor.get('audio')} for \`audio\`, which the rig spec carries`] : []),
      ...lost.map((k) => `the rebuild writes \`${k}\` as ${JSON.stringify(back?.[k])} where the source states ${JSON.stringify(header[k])}`),
    ];
    let note = '';
    if (standing.length === 0) {
      const passAt = ingestText.indexOf('**The pass line of the byte round trip, stated once:**');
      const planted =
        passAt < 0 ? ingestText : ingestText.slice(0, passAt) + ingestText.slice(passAt).replace(/apart from `hash` and\s+`spine`/, 'apart from `hash`, `audio` and `spine`');
      const raised = planted === ingestText ? [] : raisedBy(scanIngest(planted), { was: standing });
      if (raised.length !== 1) probes.push(`\`audio\` added back to the pass line raised ${raised.length} fault(s) and this control requires one`);
      else note = `\`audio\` added back to the pass line: "${raised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR88_INGESTS_PASS_LINE_NAMES_THE_DECLARED_EXCEPTIONS_AND_THE_FINDINGS_INGEST_PRINTS_FOR_THEM',
      held,
      probeDetail(
        held,
        probes,
        `${ingestPath}'s pass line is stated apart from ${declared.map((k) => `\`${k}\``).join(' and ')} — the ` +
          `header keys the editor writes and the rig spec has no field for — and its table names the finding ` +
          `ingest prints for each (${declared.map((k) => `${k} ${codeFor.get(k) ?? 'none'}`).join(', ')}); a header ` +
          `carrying every key the editor writes rebuilds with every other one as stated — and ${note}`,
      ),
      'the pass line is the promise #716 was opened to keep, and the reader who needs it is one comparing a ' +
        'rebuild with an export by hand: an exception the page names and the tools do not, or the reverse, is a ' +
        'difference that reader is told to ignore or told to chase for nothing',
    );
  }

  // --- CUR93-CUR94: §10.6b's two production-set sentences, held to the code (#791)
  //
  // The guide says where a mesh's `path`/`color` go and which characters the
  // comparator folds, and that both come from a production set rather than
  // from `examples/`. Neither is a table a control can re-derive from the
  // public tree, so each sentence is held to the code that implements it.
  {
    const guidePath = 'docs/AUTHORING.md';
    const generatorPath = 'src/compile/rig-mesh-generators.ts';
    const guideText = readFileSync(join(root, guidePath), 'utf8');
    const generatorText = readFileSync(join(root, generatorPath), 'utf8');
    const flat = (text: string): string => text.replace(/\s+/g, ' ');
    const sectionOf = (text: string): string | null => {
      // A ##### under §10.6 since issue #1397, which counts §<n>.<m> and §<n>.<m>.<k> and holds the written numbers to
      // the count: a lettered 10.6b is no count, so it sits below the levels that are addressed.
      const at = text.indexOf('\n##### 10.6b ');
      const ends = at < 0 ? [] : ['\n### ', '\n#### ', '\n##### '].map((mark) => text.indexOf(mark, at + 1)).filter((k) => k >= 0);
      const end = ends.length === 0 ? -1 : Math.min(...ends);
      return at < 0 ? null : text.slice(at, end < 0 ? undefined : end);
    };
    /** A doc comment's text with its ` * ` gutters taken off, flattened. */
    const commentAbove = (text: string, declaration: string): string | null => {
      const at = text.indexOf(declaration);
      if (at < 0) return null;
      const close = text.lastIndexOf('*/', at);
      const open = text.lastIndexOf('/**', close);
      if (close < 0 || open < 0 || text.slice(close + 2, at).trim() !== '') return null;
      return flat(text.slice(open + 3, close).replace(/^\s*\* ?/gm, ''));
    };

    // CUR93 — the mesh sentence, in the guide and above `meshTextureKeys`, and
    // the one mesh constructor writing the two keys right after `type`.
    //
    // ⚠️ Since issue #917 that constructor is `emitMesh` in `src/emit_spine.ts`:
    // `compile.ts` builds mesh RECORDS, whose key order is no byte, and the
    // emitter restates the order the six mesh literals here used to open with.
    // The scan read `: SpineMeshAttachment = {` literals in `compile.ts` until
    // then, and found none once the records moved — the plant is the scan's to
    // change, and it now reads the literal that owns the bytes.
    const MESH_SENTENCE = 'right after `type`, `path` before `color` — measured on a production set (#791), not on `examples/`';
    const emitPath = 'src/emit_spine.ts';
    const emitText = readFileSync(join(root, emitPath), 'utf8');
    const scanMesh = (guide: string, code: string, emitter: string): { faults: string[]; literals: number } => {
      const faults: string[] = [];
      const section = sectionOf(guide);
      if (section === null) faults.push(`${guidePath} has no §10.6b`);
      else if (!flat(section).includes(MESH_SENTENCE)) faults.push(`${guidePath} §10.6b does not say ${JSON.stringify(MESH_SENTENCE)}`);
      const comment = commentAbove(code, 'export function meshTextureKeys(');
      if (comment === null) faults.push(`${generatorPath} has no doc comment directly above \`export function meshTextureKeys(\``);
      else if (!comment.includes(MESH_SENTENCE)) faults.push(`${generatorPath}'s comment above \`meshTextureKeys\` does not say ${JSON.stringify(MESH_SENTENCE)}`);
      const lines = emitter.split('\n');
      let literals = 0;
      lines.forEach((line, i) => {
        if (line.trim() !== "type: 'mesh',") return;
        literals++;
        const next = lines.slice(i + 1, i + 3).map((l) => l.trim());
        if (!next[0].startsWith('...(mesh.path !== undefined') || !next[1].startsWith('...(mesh.color !== undefined')) {
          faults.push(`${emitPath}:${i + 1}: the mesh literal follows \`type\` with ${JSON.stringify(next.join(' '))} — \`path\` then \`color\` is the order §10.6b states`);
        }
      });
      return { faults, literals };
    };
    const meshScan = scanMesh(guideText, generatorText, emitText);
    const meshProbes = [
      ...meshScan.faults,
      ...floorProbes([[meshScan.literals, 1, `${meshScan.literals} mesh literal(s) found`]], 'so no constructor was read'),
    ];
    let meshNote = '';
    if (meshProbes.length === 0) {
      // Plant 1: the literal's `path` moved to its end. Plant 2: the guide's
      // sentence with the set it names exchanged.
      const lines = emitText.split('\n');
      const open = lines.findIndex((line) => line.trim() === "type: 'mesh',");
      const spread = lines[open + 1];
      const moved = [...lines.slice(0, open + 1), ...lines.slice(open + 2)];
      const close = moved.findIndex((line, i) => i > open && line.trim() === '};');
      moved.splice(close, 0, spread);
      const codeRaised = raisedBy(scanMesh(guideText, generatorText, moved.join('\n')).faults, { was: meshScan.faults });
      const guideRaised = raisedBy(scanMesh(guideText.replace('measured on a production set (#791), not on', 'measured on a public set (#791), not on'), generatorText, emitText).faults, {
        was: meshScan.faults,
      });
      if (codeRaised.length !== 1) meshProbes.push(`the mesh literal's \`path\` moved to its end raised ${codeRaised.length} fault(s) and this control requires one`);
      if (guideRaised.length !== 1) meshProbes.push(`the guide's set exchanged raised ${guideRaised.length} fault(s) and this control requires one`);
      if (codeRaised.length === 1 && guideRaised.length === 1) meshNote = `the literal's \`path\` moved last: "${codeRaised[0]}"; the guide's set exchanged: "${guideRaised[0]}"`;
    }
    const meshHeld = meshProbes.length === 0;
    say(
      'CUR93_THE_GUIDES_MESH_PATH_AND_COLOR_SENTENCE_IS_THE_CONSTRUCTORS_AND_EVERY_MESH_LITERAL_KEEPS_IT',
      meshHeld,
      probeDetail(
        meshHeld,
        meshProbes,
        `${guidePath} §10.6b and the comment above \`meshTextureKeys\` both say ${JSON.stringify(MESH_SENTENCE)}, and ` +
          `the ${meshScan.literals} mesh literal(s) in ${emitPath} follow \`type\` with \`path\` then \`color\` — and ${meshNote}`,
      ),
      'the position is a production measurement no row carries, so the constructor is the only place it lives — ' +
        '`emitMesh` since issue #917 moved the bytes to the Spine emitter: a mesh literal that writes the two keys ' +
        'anywhere else, or a guide that says they come from `examples/`, is the claim drifting from the one place it is kept',
    );

    // CUR94 — the fold's sentence: its name, and the code points it states.
    const orderPath = 'src/compile/editor-name-order.ts';
    const orderText = readFileSync(join(root, orderPath), 'utf8');
    const foldTokens = (table: ReadonlyArray<readonly [number, number, number]>): string[] =>
      table.flatMap(([first, last, to]) =>
        (last === first ? [first, to] : [first, last, to, to + last - first]).map((code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`),
      );
    const scanFold = (guide: string, code: string, table: ReadonlyArray<readonly [number, number, number]>): string[] => {
      const faults: string[] = [];
      const section = sectionOf(guide);
      const sentence = section === null ? null : (section.split('\n').find((line) => line.includes('`foldBeforeComparing`')) ?? null);
      if (sentence === null) faults.push(`${guidePath} §10.6b names no \`foldBeforeComparing\``);
      else {
        const stated = [...sentence.matchAll(/U\+[0-9A-F]{4}/g)].map((m) => m[0]);
        const want = foldTokens(table);
        if (stated.join(',') !== want.join(',')) faults.push(`${guidePath} §10.6b states the fold as ${stated.join(', ')} and \`EDITOR_NAME_FOLD\` holds ${want.join(', ')}`);
      }
      if (!/\nfunction foldBeforeComparing\(/.test(code)) faults.push(`${orderPath} declares no \`foldBeforeComparing\``);
      const readName = /\nfunction readName\([\s\S]*?\n\}/.exec(code)?.[0] ?? '';
      if (!readName.includes('foldBeforeComparing(')) faults.push(`${orderPath}'s \`readName\` does not call \`foldBeforeComparing\`, so the comparator compares unfolded`);
      return faults;
    };
    const foldStanding = scanFold(guideText, orderText, EDITOR_NAME_FOLD);
    const foldProbes = [...foldStanding, ...floorProbes([[EDITOR_NAME_FOLD.length, 1, `${EDITOR_NAME_FOLD.length} fold range(s)`]], 'so there is nothing to state')];
    let foldNote = '';
    if (foldProbes.length === 0) {
      const narrowed = EDITOR_NAME_FOLD.map(([first, last, to], i) => (i === EDITOR_NAME_FOLD.length - 1 ? ([first, last - 1, to] as const) : ([first, last, to] as const)));
      const tableRaised = raisedBy(scanFold(guideText, orderText, narrowed), { was: foldStanding });
      const unwired = raisedBy(scanFold(guideText, orderText.replace('foldUp(foldBeforeComparing(name))', 'foldUp(name)'), EDITOR_NAME_FOLD), { was: foldStanding });
      if (tableRaised.length !== 1) foldProbes.push(`the table's last range narrowed by one raised ${tableRaised.length} fault(s) and this control requires one`);
      if (unwired.length !== 1) foldProbes.push(`\`readName\` without the fold raised ${unwired.length} fault(s) and this control requires one`);
      if (tableRaised.length === 1 && unwired.length === 1) foldNote = `the last range narrowed: "${tableRaised[0]}"; the fold unwired: "${unwired[0]}"`;
    }
    const foldHeld = foldProbes.length === 0;
    say(
      'CUR94_THE_FOLD_THE_GUIDE_NAMES_IS_THE_ONE_THE_COMPARATOR_APPLIES',
      foldHeld,
      probeDetail(
        foldHeld,
        foldProbes,
        `${guidePath} §10.6b names \`foldBeforeComparing\` and states ${foldTokens(EDITOR_NAME_FOLD).join(', ')}, ` +
          `\`EDITOR_NAME_FOLD\`'s own ranges, and \`readName\` calls it — and ${foldNote}`,
      ),
      'the fold is measured on one production map and no public file can re-take it, so the guide\'s statement of ' +
        'which characters it covers is only as good as its agreement with the table the comparator reads',
    );
  }
}
