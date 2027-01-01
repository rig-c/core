import { probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { MeshError } from '../../../src/mesh.ts';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript-api';
import { compile, CompileError } from '../../../src/compile.ts';
import { TransformError } from '../../../src/transform.ts';
import { DepthError } from '../../../src/depth.ts';
import { compileErrorLine, guideAnswer, guidePointer, guideSections, type GuideRow, type GuideTexts } from '../../../src/guide.ts';
import { NotImplementedError } from '../../../src/errors.ts';
import { type CompileGuideCensus, compileGuideCensus } from './compile-census.ts';
import { guideRowFaults, caught } from './ledger.ts';

/** Pipe cells, preserving escaped pipe characters inside message text. */
function compileGuideCells(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}
function compileGuideReadable(text: string): string {
  return text.replace(/\\([|`\\])/g, '$1')
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, value: string) => String.fromCodePoint(value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : parseInt(value, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/<br\s*\/?\s*>/g, '\n');
}
function compileMessageFaults(census: CompileGuideCensus, rows: readonly GuideRow[]): string[] {
  const faults = [...census.faults];
  for (const site of census.sites) {
    if (site.code === null) continue;
    const row = rows.find((row) => row.rule === site.code);
    if (row === undefined) continue; // The equality gate owns a missing row, by code.
    const cells = compileGuideCells(row.text);
    const text = compileGuideReadable(cells[1] ?? '');
    for (const chunk of site.chunks) if (!text.includes(chunk)) faults.push(`${site.file}:${site.line} ${site.code}: guide message cell ${row.file}:${row.line} omits fixed message text ${JSON.stringify(chunk)}`);
  }
  return faults;
}

function compileSliceBytes(text: string, address: string): number | null {
  const answer = guideAnswer(`§${address}`, { guide: text, elsewhere: {} });
  return answer.ok ? new TextEncoder().encode(answer.lines.map((line) => `${line}\n`).join('')).length : null;
}
function compileSliceFaults(text: string): string[] {
  const sections = guideSections(text);
  const slices = sections.filter((s) => s.address === '5.1' || (s.address.startsWith('5.1.') && s.heading.level === 4));
  const faults = slices.some((s) => s.heading.level === 4) ? [] : ['§5.1 has no addressable #### slices'];
  if (!slices.some((s) => s.address === '5.1')) faults.push('§5.1: guide has no compile-error parent section');
  for (const slice of slices) {
    const bytes = compileSliceBytes(text, slice.address);
    if (bytes === null) faults.push(`§${slice.address}: guide refuses its counted slice`);
    else if (bytes > 30000) faults.push(`§${slice.address}: ${bytes} printed UTF-8 bytes exceeds 30000`);
  }
  return faults;
}

export function runCompileControls(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  texts: GuideTexts,
  rows: readonly GuideRow[],
  rules: ReadonlyMap<string, string>,
  compileSources: readonly { path: string; text: string }[],
  compileCensus: CompileGuideCensus,
): void {
  // GD08 — every site carries a literal code; only the source-checked motion relay may inherit one.
  {
    const probes = [...compileCensus.faults];
    const cases: string[] = [];
    const first = compileCensus.sites.find((site) => site.code !== null && site.codeStart !== null && site.codeEnd !== null);
    if (first === undefined) probes.push('no coded constructor to plant on');
    else {
      const source = compileSources.find((s) => s.path === first.file)!;
      const bare = source.text.slice(0, first.codeStart!) + 'undefined' + source.text.slice(first.codeEnd!);
      const planted = compileGuideCensus(compileSources.map((s) => s.path === source.path ? { ...s, text: bare } : s));
      caught('constructor code removed', planted.faults, `${first.file}:${first.line}`, cases, probes);
      const row = rows.find((row) => row.rule === first.code);
      if (row === undefined) probes.push(`${first.code} has no row to plant on`);
      else {
        caught('compile row removed', guideRowFaults(rules, rows.filter((r) => r !== row)), first.code!, cases, probes);
        const phantom = { ...row, rule: 'CE_PHANTOM_PLANTED_BY_GD08' };
        caught('unemittable compile row added', guideRowFaults(rules, [...rows, phantom]), phantom.rule, cases, probes);
        caught('compile row duplicated', guideRowFaults(rules, [...rows, row]), first.code!, cases, probes);
      }
    }
    say('GD08_EVERY_COMPILE_CONSTRUCTOR_NAMES_ITS_ONE_EMITTABLE_CODE', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${compileCensus.sites.length} source sites, ${compileCensus.sites.filter((site) => site.relay).length} verified relay; ${cases.join('; ')}`),
      'issue #1399: constructor coverage is source-derived; a missing code names file:line, missing/phantom/double rows name the code');
  }

  // GD09 — literal chunks are read from expressions and their prose-producing helpers, never from a mirror table.
  {
    const live = compileMessageFaults(compileCensus, rows);
    const probes = [...live];
    const cases: string[] = [];
    const first = compileCensus.sites.find((site) => site.code !== null && site.chunks.some((chunk) => /[A-Za-z]/.test(chunk)));
    if (first === undefined) probes.push('no fixed-message source site to plant on');
    else {
      const source = compileSources.find((s) => s.path === first.file)!;
      const tree = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true);
      let ctor: ts.NewExpression | undefined;
      const find = (node: ts.Node): void => { if (ts.isNewExpression(node) && node.getStart(tree) === first.start) ctor = node; ts.forEachChild(node, find); };
      find(tree);
      const expression = ctor?.arguments?.[0];
      if (expression === undefined) probes.push(`${first.code}: constructor expression disappeared`);
      else {
        const changed = source.text.slice(0, expression.getStart(tree)) + `('GD09_PLANTED_SOURCE_TEXT ' + (${expression.getText(tree)}))` + source.text.slice(expression.end);
        const census = compileGuideCensus(compileSources.map((s) => s.path === source.path ? { ...s, text: changed } : s));
        caught('fixed source text changed', compileMessageFaults(census, rows), `${first.code}:`, cases, probes);
      }
      const chunk = first.chunks.find((chunk) => /[A-Za-z]/.test(chunk))!;
      const altered = rows.map((row) => row.rule === first.code ? { ...row, text: row.text.replaceAll(chunk, 'GD09_PLANTED_ROW_TEXT') } : row);
      caught('fixed row text changed', compileMessageFaults(compileCensus, altered), `${first.code}:`, cases, probes);
    }
    // A new phrase in the shared motion hint is visible only after traversing its callers.
    const motion = compileSources.find((s) => s.path === 'src/motion.ts');
    if (motion === undefined) probes.push('src/motion.ts absent for helper plant');
    else {
      const changed = motion.text.replace('a named easing is FOUR finite numbers', 'GD09_PLANTED_HELPER_TEXT a named easing is FOUR finite numbers');
      if (changed === motion.text) probes.push('the motion hint to plant on was not found');
      else caught('helper hint changed upstream of refuse', compileMessageFaults(compileGuideCensus(compileSources.map((s) => s === motion ? { ...s, text: changed } : s)), rows), 'CE_MOTION_FIELD_SHAPE:', cases, probes);
    }
    if (first?.code !== null && first !== undefined) {
      const code = first.code;
      const local = { path: 'src/gd-local-prose.ts', text: `import { CompileError } from './errors.ts'; function refusal() { const name = 'GD09_LOCAL_PROSE'; throw new CompileError('prefix ' + name, '${code}'); }` };
      caught('authored local prose behind a data-shaped binding name', compileMessageFaults(compileGuideCensus([...compileSources, local]), rows), 'GD09_LOCAL_PROSE', cases, probes);
      const provider = { path: 'src/gd-imported-prose.ts', text: "export const OWN_PROSE = 'GD09_IMPORTED_ALIAS_PROSE';" };
      const alias = { path: 'src/gd-alias-prose.ts', text: `import { CompileError } from './errors.ts'; import { OWN_PROSE as hint } from './gd-imported-prose.ts'; throw new CompileError('prefix ' + hint, '${code}');` };
      caught('prose imported by alias from its actual module', compileMessageFaults(compileGuideCensus([...compileSources, provider, alias]), rows), 'GD09_IMPORTED_ALIAS_PROSE', cases, probes);
      const row = rows.find((row) => row.rule === code);
      if (row) {
        const cells = compileGuideCells(row.text);
        const moved = { ...row, text: `| ${cells[0]} | unrelated replacement | ${cells[2]}<br>${cells[1]} |` };
        caught('message text moved entirely into the remedy', compileMessageFaults(compileCensus, rows.map((candidate) => candidate === row ? moved : candidate)), `${code}:`, cases, probes);
      }
    }
    if (first?.code !== null && first !== undefined) {
      const code = first.code;
      const provider = { path: 'src/gd-provenance-a.ts', text: 'export function helper(hint: string): string { return hint; }' };
      const otherProvider = { path: 'src/gd-provenance-b.ts', text: 'export function helper(hint: string): string { return hint; }' };
      const consumer = { path: 'src/gd-provenance-consumer.ts', text: `import { CompileError } from './errors.ts'; import { helper } from './gd-provenance-a.ts'; throw new CompileError(helper('GD09_REAL_MODULE_PROSE'), '${code}');` };
      const otherConsumer = { path: 'src/gd-provenance-other.ts', text: "import { helper } from './gd-provenance-b.ts'; const text = helper('GD09_UNRELATED_MODULE_PROSE');" };
      const nested = { path: 'src/gd-provenance-nested.ts', text: `import { CompileError } from './errors.ts'; function prose() { function ignored() { const hint = 'GD09_UNCALLED_NESTED_PROSE'; return hint; } return 'GD09_REAL_LEXICAL_PROSE'; } throw new CompileError(prose(), '${code}');` };
      const domains = { path: 'src/gd-provenance-domain.ts', text: `import { CompileError } from './errors.ts'; type Value = 'rgba' | 'attachment'; const DOMAIN: Record<string, Value> = { colour: 'rgba', other: 'attachment' }; function consume(input: {value: string}) { const shape = DOMAIN[input.value]; throw new CompileError('prefix ' + shape, '${code}'); }` };
      const census = compileGuideCensus([...compileSources, provider, otherProvider, consumer, otherConsumer, nested, domains]);
      const moduleSite = census.sites.find((site) => site.file === consumer.path);
      const nestedSite = census.sites.find((site) => site.file === nested.path);
      const valueSite = census.sites.find((site) => site.file === domains.path);
      if (!moduleSite?.chunks.includes('GD09_REAL_MODULE_PROSE') || moduleSite.chunks.includes('GD09_UNRELATED_MODULE_PROSE')) probes.push('same-name helper parameters leaked callsites from an unrelated imported module');
      if (!nestedSite?.chunks.includes('GD09_REAL_LEXICAL_PROSE') || nestedSite.chunks.includes('GD09_UNCALLED_NESTED_PROSE')) probes.push('uncalled nested local return leaked into the outer helper output');
      if (valueSite === undefined || valueSite.chunks.includes('attachment') || valueSite.chunks.includes('rgba')) probes.push('typed finite lookup values were expanded as fixed prose');
      caught('actual imported prose still needs its row text', compileMessageFaults(census, rows), 'GD09_REAL_MODULE_PROSE', cases, probes);
      caught('actual lexical helper prose still needs its row text', compileMessageFaults(census, rows), 'GD09_REAL_LEXICAL_PROSE', cases, probes);
      cases.push('unrelated module callsites and uncalled nested bindings omitted; finite typed lookup values remain data holes');
    }
    const enumCode = compileCensus.sites.find((site) => site.code === 'CE_COMPILE_COLOUR_CHANNEL_COUNT');
    if (enumCode === undefined || enumCode.chunks.includes('attachment') || compileCensus.sites.some((site) => site.code === 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE' && site.chunks.includes('attachment'))) probes.push('typed colour value domain was expanded into unreachable attachment prose');
    else cases.push('SlotColourShape parameter remains a data value hole; attachment is absent from its fixed prose');
    const tickSite = compileCensus.sites.find((site) => site.code !== null && site.chunks.some((chunk) => chunk.includes('`')));
    if (tickSite) {
      const row = rows.find((row) => row.rule === tickSite.code)!;
      const encoded = { ...row, text: row.text.replaceAll('`', '&#96;') };
      const encodedFaults = compileMessageFaults({ sites: [tickSite], faults: [] }, [encoded]);
      if (encodedFaults.length) probes.push(`numeric backtick entity changes correct fixed text: ${encodedFaults.join('; ')}`);
      else cases.push(`${tickSite.code}: numeric backtick entities preserve the quoted message`);
      const wrong = { ...encoded, text: encoded.text.replaceAll('&#96;', '&#39;') };
      caught('numeric entity changed to another literal character', compileMessageFaults({ sites: [tickSite], faults: [] }, [wrong]), `${tickSite.code}:`, cases, probes);
    } else probes.push('no backtick-bearing message for numeric-entity control');
    if (compileGuideReadable('&#96;setup&#x60;') !== '`setup`') probes.push('numeric HTML entities do not decode to literal backticks');
    say('GD09_EVERY_FIXED_COMPILE_MESSAGE_CHUNK_IS_IN_ITS_CODE_ROW', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${compileCensus.sites.length} sites traced, ${compileCensus.sites.reduce((n, site) => n + site.chunks.length, 0)} fixed chunks; ${cases.join('; ')}`),
      'issue #1399: a prose factory, conditional alternative or caught upstream error is part of the displayed message; runtime names and numbers remain value holes');
  }

  // GD10 — every positional compile-error slice fits the agreed decimal byte cap.
  {
    const live = compileSliceFaults(texts.guide);
    const probes = [...live];
    const slices = guideSections(texts.guide).filter((s) => s.address.startsWith('5.1.') && s.heading.level === 4);
    console.log(`COMPILE_GUIDE_SLICE §5.1 ${compileSliceBytes(texts.guide, '5.1')} printed bytes (limit 30000)`);
    for (const slice of slices) console.log(`COMPILE_GUIDE_SLICE §${slice.address} ${compileSliceBytes(texts.guide, slice.address)} printed bytes (limit 30000)`);
    const cases: string[] = [];
    const first = slices[0];
    if (first === undefined) probes.push('no compile #### slice for the oversize plant');
    else {
      const parent = guideSections(texts.guide).find((s) => s.address === '5.1');
      if (parent === undefined) probes.push('no compile parent for the oversized-introduction plant');
      else {
        const parentLines = texts.guide.split('\n');
        parentLines.splice(parent.firstLine, 0, '한'.repeat(10001));
        caught('oversized parent introduction', compileSliceFaults(parentLines.join('\n')), '§5.1:', cases, probes);
      }
      const lines = texts.guide.split('\n');
      lines.splice(first.firstLine, 0, 'x'.repeat(30001));
      caught('oversized compile slice', compileSliceFaults(lines.join('\n')), `§${first.address}:`, cases, probes);
      const boundary = texts.guide.split('\n');
      boundary.splice(first.firstLine, 0, 'x'.repeat(29990 - (first.end - first.start) - 1));
      const near = boundary.join('\n');
      const raw = guideSections(near).find((section) => section.address === first.address)!;
      if (raw.end - raw.start !== 29990) probes.push(`near-boundary raw slice was ${raw.end - raw.start}, expected 29990`);
      caught('raw slice within cap but printed header exceeds it', compileSliceFaults(near), `§${first.address}:`, cases, probes);
    }
    say('GD10_EVERY_COMPILE_SLICE_IS_AT_MOST_30000_UTF8_BYTES', probes.length === 0,
      probeDetail(probes.length === 0, probes, `the §5.1 parent index and ${slices.length} positional slices, every byte size printed; ${cases.join('; ')}`),
      'issues #1399 and #1447: the default compile-parent index and each group from the sole AUTHORING ledger fit the actual printed UTF-8 cap, including headers');
  }

  // GD11 — a coded error remains the same error family, and motion prefixing retains its code and message.
  {
    const probes: string[] = [];
    const empty = new CompileError();
    const cause = new Error('cause');
    const caused = new CompileError('legacy cause', { cause });
    const codedCause = new CompileError('coded cause', 'CE_RIG_NAME_REQUIRED', { cause });
    if (empty.message !== '' || Object.hasOwn(empty, 'code')) probes.push('no-argument native Error behavior changed');
    if (caused.cause !== cause || Object.hasOwn(caused, 'code') || caused.message !== 'legacy cause') probes.push('legacy ErrorOptions/cause behavior changed');
    if (codedCause.cause !== cause || codedCause.code !== 'CE_RIG_NAME_REQUIRED') probes.push('coded error lost native ErrorOptions/cause');
    const legacy = new CompileError('legacy message');
    const coded = new CompileError('coded message', 'CE_RIG_NAME_REQUIRED');
    const deferred = new NotImplementedError('deferred message', 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED');
    if (!(deferred instanceof NotImplementedError) || !(deferred instanceof CompileError) || deferred.message !== 'deferred message' || deferred.code !== 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED') probes.push('NotImplementedError changed identity, code or message');
    if (Object.hasOwn(legacy, 'code') || Object.hasOwn(legacy, 'droppedStates')) probes.push('legacy CompileError acquired an own undefined field');
    if (!(coded instanceof Error) || !(coded instanceof CompileError) || coded.message !== 'coded message' || coded.code !== 'CE_RIG_NAME_REQUIRED') probes.push('coded CompileError changed identity or message');
    const dirs = writeProbeRig();
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, JSON.stringify({ ...STATIC_MOTION, archetype: 'other' }));
    let refusal: CompileError | null = null;
    try { compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }); }
    catch (err) { if (err instanceof CompileError) refusal = err; else probes.push(`motion mismatch threw ${String(err)}`); }
    const expectedCode = 'CE_COMPILE_MOTION_ARCHETYPE_MISMATCH';
    const originalMessage = `motion spec names archetype "other" but the rig spec at ${dirs.rigPath} is called "static_probe"`;
    if (refusal === null || refusal.code !== expectedCode || refusal.message !== `${motionPath}: ${originalMessage}`) probes.push(`motion relay did not retain original code/message/prefix: ${refusal?.code}: ${refusal?.message}`);
    else {
      const line = compileErrorLine(refusal.message, refusal.code);
      if (line !== `rigc compile error: ${refusal.message}${guidePointer(refusal.code!)}`) probes.push('compile pointer changed the original message');
      if (!guideAnswer(refusal.code!, texts).ok) probes.push(`${refusal.code} pointer does not resolve`);
    }
    // Execute the exact caught-error blocks on the real upstream error classes.
    // These private wrappers cannot be imported; compiling their source is the instrument,
    // rather than a duplicate hand-written implementation of their catch/rethrow behavior.
    for (const want of [
      { file: 'src/compile/rig-mesh-generators.ts', code: 'CE_COMPILE_RING_RIBBON_GENERATOR_INVALID', error: new MeshError('ribbon needs at least 3 rows, got 2'), prefix: 'probe: ' },
      { file: 'src/compile/rig-mesh-generators.ts', code: 'CE_COMPILE_DEPTH_TONE_SCALE_INVALID', error: new DepthError('probe: depth tone "gamma" is 0; a gamma at or below 0 maps every level to the same nearness'), prefix: '' },
      { file: 'src/compile/build-model.ts', code: 'CE_COMPILE_SETUP_TRANSFORM_INVALID', error: new TransformError('bone "child" names parent "absent", which is not declared before it'), prefix: '' },
    ]) {
      const source = compileSources.find((s) => s.path === want.file);
      if (!source) { probes.push(`${want.code}: missing ${want.file}`); continue; }
      const compileTree = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true);
      let block: ts.Block | undefined;
      const scan = (node: ts.Node): void => {
        if (ts.isNewExpression(node) && node.arguments?.[1] && ts.isStringLiteral(node.arguments[1]) && node.arguments[1].text === want.code) {
          let at: ts.Node | undefined = node;
          while (at && !ts.isCatchClause(at)) at = at.parent;
          if (at && ts.isCatchClause(at)) block = at.block;
        }
        ts.forEachChild(node, scan);
      };
      scan(compileTree);
      if (block === undefined) { probes.push(`${want.code}: caught-error block absent`); continue; }
      const harness = ts.transpileModule(`const run = (err: unknown, where: string) => { try { throw err; } catch (err) ${block.getText(compileTree)} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
      const factory = new Function('CompileError', 'MeshError', 'DepthError', 'TransformError', `${harness}\nreturn run;`) as (a: typeof CompileError, b: typeof MeshError, c: typeof DepthError, d: typeof TransformError) => (err: Error, where: string) => never;
      let wrapped: CompileError | null = null;
      try { factory(CompileError, MeshError, DepthError, TransformError)(want.error, 'probe'); }
      catch (err) { if (err instanceof CompileError) wrapped = err; else probes.push(`${want.code}: wrapper threw ${String(err)}`); }
      if (wrapped === null || wrapped.code !== want.code || wrapped.message !== want.prefix + want.error.message) probes.push(`${want.code}: wrapper lost code or original message: ${wrapped?.code}: ${wrapped?.message}`);
      else if (!guideAnswer(wrapped.code!, texts).ok || compileErrorLine(wrapped.message, wrapped.code) !== `rigc compile error: ${wrapped.message}${guidePointer(want.code)}`) probes.push(`${want.code}: wrapper pointer failed`);
    }
    rmSync(dirs.dir, { recursive: true, force: true });
    say('GD11_COMPILE_CODES_ARE_ADDITIVE_AND_SURVIVE_THE_MOTION_SOURCE_RELAY', probes.length === 0,
      probeDetail(probes.length === 0, probes, `legacy own fields absent, class identity and messages retained; motion refusal ${refusal?.code} retains its source prefix and resolves`),
      'issue #1399: code metadata may change the pointer only; messages, legacy library errors and inherited CompileError semantics stay compatible');
  }
}
