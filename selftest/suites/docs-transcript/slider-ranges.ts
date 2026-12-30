import { join } from 'node:path';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { galleryExampleNames } from '../../support/omission-builds.ts';
import { type CompileResult } from '../../../src/types.ts';
import { compile } from '../../../src/compile.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { type Say, type collectTranscripts } from './collect-transcripts.ts';

export function sliderRanges(say: Say, transcripts: ReturnType<typeof collectTranscripts>): void {
  const { root, treeFault, listed } = transcripts;

  // --- DQ05: the figures a page states BESIDE a gated transcript ------------
  //
  // 🚨 `docs/FACE.md` §8 states a slider's range in prose — a ceiling, a whole
  // degree, a seconds-per-degree and a duration — immediately beside a
  // transcript `DQ02` re-runs and compares line for line. The transcript is
  // gated and the four figures next to it were typed: this repository's own
  // `✅ applied` antipattern with a gate standing over it, filed on issue #399
  // rather than lost. Every one of them is derivable, and the page says so in
  // its own words: the ceiling is what `build` measures on that rig's depth
  // mesh, `max` is the largest whole degree strictly inside it, `from` is its
  // negative, and the animation runs `2 x max x scale`.
  //
  // 🔒 **The population is a rule and not a list**: a paragraph outside a fence
  // that quotes a slider constraint's `"from"`, `"max"` and `"scale"` inline.
  // A page that stops stating a range leaves the population, and so does one
  // that stops stating any figure this can compare — both report SKIP rather
  // than a pass, because a tree that improves must not go red and a gate with
  // nothing to measure must not print green.
  //
  // ⭐ **Which rig the paragraph is about is derived too.** The four quoted
  // fields have to name exactly one slider in one tracked gallery example, so a
  // paragraph quoting numbers no rig declares faults by name instead of being
  // compared against whatever happened to compile. The MESH is derived the same
  // way: the page's own ceiling figure has to be one a depth mesh of that rig
  // reports on both yaw ends, which is what makes the stated `±19.32°` the thing
  // under test rather than an input to it.
  //
  // ⚠️ **One correction to the shape #399 proposed.** It asks for
  // `max === Math.floor(ceiling)`, and the page's own rule is *the largest whole
  // degree strictly INSIDE the ceiling* — the two differ at a ceiling that lands
  // on a whole degree, where `floor` returns the ceiling itself and nothing is
  // strictly inside it. This derives the strict one and faults when the page's
  // `floor(…)` spelling stops agreeing with it, rather than gating the spelling
  // and inheriting its edge.
  interface RangeFigure {
    what: string;
    stated: string;
    derived: string;
  }
  interface RangeStatement {
    where: string;
    figures: RangeFigure[];
    faults: string[];
  }
  interface RangeScan {
    statements: RangeStatement[];
    /** Paragraphs that name a slider `max` and do NOT quote the whole constraint. */
    near: string[];
  }
  /** Fenced lines blanked, line numbering kept, so a paragraph still knows where it is. */
  const outsideFences = (text: string): string[] => {
    const lines = text.split('\n');
    let fenced = false;
    return lines.map((line) => {
      if (line.trimStart().startsWith('```')) {
        fenced = !fenced;
        return '';
      }
      return fenced ? '' : line;
    });
  };
  /** The four figures the prose states, each optional: a page may state fewer and must not state a wrong one. */
  const RANGE_FIGURES: ReadonlyArray<{ what: string; pattern: RegExp }> = [
    { what: 'the ceiling', pattern: /the ceiling is \*\*±([\d.]+)°\*\*/ },
    { what: 'the range', pattern: /the range is \*\*(-?[\d.]+)\*\*/ },
    { what: 'the seconds per degree', pattern: /\*\*([\d.]+) s per degree\*\*/ },
    { what: 'the duration', pattern: /= \*\*([\d.]+) s\*\*/ },
  ];
  const quotedField = (text: string, field: string): number | null => {
    const found = new RegExp(`"${field}":\\s*(-?[0-9.]+)`).exec(text);
    return found === null ? null : Number(found[1]);
  };
  /** The largest whole degree strictly inside a ceiling — the page's own rule, not `floor`. */
  const strictlyInside = (ceiling: number): number => (Number.isInteger(ceiling) ? ceiling - 1 : Math.floor(ceiling));
  /**
   * float64 noise over a derivation of two multiplications, which is what these
   * comparisons have to sit above.
   *
   * ⚠️ Not a tolerance chosen to make a case pass: `2 x 19 x 0.05` is
   * `1.9000000000000001` in binary floating point and a page that states `1.9`
   * states the right number. What a stale figure moves is a decimal digit, which
   * is fifteen orders of magnitude above this.
   */
  const rangeNoise = (value: number): number => Math.max(Math.abs(value), 1) * Number.EPSILON * 8;
  /** The same number without the binary tail, for a line a person reads. */
  const tidy = (value: number): string => String(Number(value.toPrecision(12)));

  const galleryDir = join(root, 'gallery');
  const gallerySliders: Array<{ example: string; rigPath: string; motionPath: string; slider: Record<string, unknown> }> = [];
  if (existsSync(galleryDir)) {
    for (const example of galleryExampleNames(galleryDir)) {
      const rigPath = join(galleryDir, example, 'rig.json');
      const spec = JSON.parse(readFileSync(rigPath, 'utf8')) as { constraints?: Array<Record<string, unknown>> };
      for (const constraint of spec.constraints ?? []) {
        if (constraint.type === 'slider') {
          gallerySliders.push({ example, rigPath, motionPath: join(galleryDir, example, 'motion.json'), slider: constraint });
        }
      }
    }
  }
  const rangeBuilds = new Map<string, CompileResult>();
  const buildOnce = (rigPath: string, motionPath: string): CompileResult => {
    const already = rangeBuilds.get(rigPath);
    if (already !== undefined) return already;
    const fresh = compile({ rigPath, motionPath, outDir: mkdtempSync(join(harnessTemp(), 'rigc-range-')) });
    rangeBuilds.set(rigPath, fresh);
    return fresh;
  };

  /** A paragraph naming a slider `max` at all, quoted or bare — the near-miss population. */
  const NAMES_A_MAX = /"?max"?:\s*-?[0-9.]+/;
  const RANGE_TOKENS = ['"from":', '"max":', '"scale":'];
  const scanSliderRanges = (pages: Map<string, string>): RangeScan => {
    const statements: RangeStatement[] = [];
    const near: string[] = [];
    for (const [file, text] of pages) {
      const lines = outsideFences(text);
      let start = 0;
      const paragraphs: Array<{ line: number; body: string }> = [];
      for (let i = 0; i <= lines.length; i++) {
        if (i === lines.length || lines[i].trim() === '') {
          if (i > start) paragraphs.push({ line: start + 1, body: lines.slice(start, i).join(' ') });
          start = i + 1;
        }
      }
      for (const paragraph of paragraphs) {
        const body = paragraph.body;
        const missing = RANGE_TOKENS.filter((token) => !body.includes(token));
        if (missing.length > 0) {
          // 🔒 Published rather than faulted, and `DQ01`'s reason: a partial scan
          // that says what it did not reach is not what this family refuses to
          // be — a silent one is. A second spelling of the same claim would need
          // its own phrase rules, which is the exception table this repository
          // has a judgment about, so it is named here instead of reached.
          if (NAMES_A_MAX.test(body)) {
            near.push(`${file}:${paragraph.line} names a slider max and quotes no ${missing.join(' / ')}, so it is not compared`);
          }
          continue;
        }
        const where = `${file}:${paragraph.line}`;
        const faults: string[] = [];
        const figures: RangeFigure[] = [];
        const quoted = {
          from: quotedField(body, 'from'),
          to: quotedField(body, 'to'),
          scale: quotedField(body, 'scale'),
          max: quotedField(body, 'max'),
        };
        if (quoted.from === null || quoted.to === null || quoted.scale === null || quoted.max === null) {
          faults.push(`${where}  quotes a slider constraint whose from/to/scale/max could not all be read from the paragraph`);
          statements.push({ where, figures, faults });
          continue;
        }
        const owners = gallerySliders.filter(
          (candidate) =>
            candidate.slider.from === quoted.from &&
            candidate.slider.to === quoted.to &&
            candidate.slider.scale === quoted.scale &&
            candidate.slider.max === quoted.max,
        );
        if (owners.length !== 1) {
          faults.push(
            `${where}  quotes "from": ${quoted.from}, "to": ${quoted.to}, "scale": ${quoted.scale}, "max": ${quoted.max}, ` +
              `and ${owners.length} slider(s) in the tracked gallery declare exactly that` +
              `${owners.length === 0 ? ' — the page states a constraint no example carries' : `: ${owners.map((o) => `${o.example}/${String(o.slider.name)}`).join(', ')}`}`,
          );
          statements.push({ where, figures, faults });
          continue;
        }
        const owner = owners[0];
        const built = buildOnce(owner.rigPath, owner.motionPath);
        const ceilings = built.meshes.flatMap((mesh) =>
          mesh.depth === undefined
            ? []
            : [{ slot: mesh.slot, positive: mesh.depth.ceiling.yaw.positive, negative: mesh.depth.ceiling.yaw.negative }],
        );
        const statedCeiling = RANGE_FIGURES[0].pattern.exec(body);
        let ceiling: number | null = null;
        if (statedCeiling !== null) {
          // The page's own precision decides the comparison: it states two
          // decimals, so two decimals of the measured ceiling is what has to
          // agree with it. Reading the precision off the figure is what keeps
          // this from being a rule about how a page must spell a number.
          const decimals = statedCeiling[1].split('.')[1]?.length ?? 0;
          const symmetric = ceilings.find(
            (entry) =>
              entry.positive !== null &&
              entry.negative !== null &&
              entry.positive.degrees.toFixed(decimals) === statedCeiling[1] &&
              entry.negative.degrees.toFixed(decimals) === statedCeiling[1],
          );
          if (symmetric === undefined) {
            faults.push(
              `${where}  states the ceiling as ±${statedCeiling[1]}°, and no depth mesh of ${owner.example} reports that ` +
                `on both yaw ends — ${ceilings.map((entry) => `${entry.slot} +${entry.positive?.degrees.toFixed(2) ?? 'none'} / -${entry.negative?.degrees.toFixed(2) ?? 'none'}`).join(', ') || 'the rig compiles no depth mesh at all'}`,
            );
          } else {
            ceiling = symmetric.positive!.degrees;
            figures.push({
              what: `${RANGE_FIGURES[0].what} (${owner.example} mesh "${symmetric.slot}")`,
              stated: `±${statedCeiling[1]}°`,
              derived: `±${ceiling.toFixed(5)}° measured, ±${ceiling.toFixed(decimals)}° at the page's own precision`,
            });
          }
        }
        if (ceiling !== null) {
          const inside = strictlyInside(ceiling);
          if (quoted.max !== inside) {
            faults.push(
              `${where}  quotes "max": ${quoted.max}, and the largest whole degree strictly inside the ${ceiling.toFixed(5)}° ` +
                `ceiling ${owner.example} measures is ${inside}`,
            );
          }
          if (Math.floor(ceiling) !== inside) {
            faults.push(
              `${where}  spells the rule \`floor(…)\` over a ceiling of exactly ${ceiling}°, where floor gives ${Math.floor(ceiling)} ` +
                `and the largest whole degree STRICTLY inside is ${inside} — the spelling and the rule beside it have parted`,
            );
          }
          if (quoted.from !== -quoted.max) {
            faults.push(`${where}  quotes "from": ${quoted.from} beside "max": ${quoted.max}, and the range the page derives is symmetric`);
          }
          figures.push({ what: 'the quoted "max"', stated: String(quoted.max), derived: String(inside) });
        }
        const derivedDuration = 2 * quoted.max * quoted.scale;
        const declared = built.declaredDurations[String(owner.slider.animation)];
        if (declared !== undefined && Math.abs(declared - derivedDuration) > rangeNoise(derivedDuration)) {
          faults.push(
            `${where}  derives a duration of 2 x ${quoted.max} x ${quoted.scale} = ${tidy(derivedDuration)}s, and animation ` +
              `"${String(owner.slider.animation)}" of ${owner.example} declares ${declared}s`,
          );
        }
        for (const rule of RANGE_FIGURES.slice(1)) {
          const found = rule.pattern.exec(body);
          if (found === null) continue;
          const derived =
            rule.what === 'the range' ? quoted.max : rule.what === 'the seconds per degree' ? quoted.scale : derivedDuration;
          if (Math.abs(Number(found[1]) - derived) > rangeNoise(derived)) {
            faults.push(`${where}  states ${rule.what} as ${found[1]}, and the rig it quotes derives ${tidy(derived)}`);
          }
          figures.push({ what: rule.what, stated: found[1], derived: tidy(derived) });
        }
        statements.push({ where, figures, faults });
      }
    }
    return { statements, near };
  };

  // ⚠️ EVERY tracked page, `gallery/` included — the suite's own `docs` map
  // drops those, and a path filter is not a rule. What decides membership here
  // has to be what a paragraph says, or a claim could move one directory and
  // leave the population without anything saying so.
  const rangePages = new Map<string, string>();
  if (treeFault === null) {
    for (const path of listed.stdout.toString('utf8').split('\u0000')) {
      if (path.endsWith('.md') && existsSync(join(root, path))) rangePages.set(path, readFileSync(join(root, path), 'utf8'));
    }
  }
  const rangeScan = scanSliderRanges(rangePages);
  const rangeStatements = rangeScan.statements;
  const rangeChecked = rangeStatements.reduce((n, statement) => n + statement.figures.length, 0);
  if (rangeStatements.length === 0 || rangeChecked === 0) {
    console.log(
      '  SKIP  DQ05_EVERY_FIGURE_A_PAGE_STATES_BESIDE_A_SLIDER_RANGE_IS_ONE_THE_RIG_IT_QUOTES_DERIVES  ' +
        `(over ${rangePages.size} tracked page(s), ${rangeStatements.length} paragraph(s) quote a slider constraint ` +
        `inline and ${rangeChecked} of their figures are ones this gate can derive, so it measured nothing` +
        `${rangeScan.near.length === 0 ? '' : `; ${rangeScan.near.length} paragraph(s) name a slider max and are not reached: ${rangeScan.near.join('; ')}`})`,
    );
  } else {
    // Red-first, `DQ03`'s shape and for `DQ03`'s reason: the plants edit the
    // page's own TEXT in memory rather than on disk, so the working copy is
    // never touched and the scanner is asked the question a stale page asks.
    // Five have to fault; the sixth has to fault NOTHING, because a paragraph
    // that stops quoting a constraint has left the population and a gate that
    // went red on that would go red exactly when a page improved.
    const bumpMatch = (text: string, pattern: RegExp): string | null => {
      const found = pattern.exec(text);
      if (found === null) return null;
      return (
        text.slice(0, found.index) +
        found[0].replace(found[1], String(Number(found[1]) + 1)) +
        text.slice(found.index + found[0].length)
      );
    };
    const rangePlants: Array<{ what: string; edit: (text: string) => string | null; faults: boolean }> = [
      ...RANGE_FIGURES.map((rule) => ({
        what: `${rule.what}, as the page states it, moved by one`,
        edit: (text: string): string | null => bumpMatch(text, rule.pattern),
        faults: true,
      })),
      {
        what: 'the `"max"` the paragraph quotes, moved by one',
        edit: (text: string): string | null => bumpMatch(text, /"max":\s*(-?[0-9.]+)/),
        faults: true,
      },
      {
        what: 'the `"scale"` key that makes the paragraph a range statement, removed',
        edit: (text: string): string | null => {
          const without = text.replace(/"scale":\s*-?[0-9.]+,\s*/, '');
          return without === text ? null : without;
        },
        faults: false,
      },
    ];
    const rangeRows: string[] = [];
    const rangeDrove: string[] = [];
    for (const statement of rangeStatements) {
      const file = statement.where.slice(0, statement.where.lastIndexOf(':'));
      const text = rangePages.get(file) ?? '';
      for (const plant of rangePlants) {
        const edited = plant.edit(text);
        if (edited === null) {
          rangeRows.push(`${statement.where}: ${plant.what} — the edit matched nothing, so this plant was never made`);
          continue;
        }
        const pages = new Map(rangePages);
        pages.set(file, edited);
        const after = scanSliderRanges(pages).statements.flatMap((entry) => entry.faults);
        if (plant.faults && after.length === 0) {
          rangeRows.push(`${statement.where}: ${plant.what} — the scan came back clean over the edited page`);
        }
        if (!plant.faults && after.length > 0) {
          rangeRows.push(
            `${statement.where}: ${plant.what} — the scan raised ${after.length} fault(s) over a page that simply ` +
              `stopped stating a range: ${after.join('; ')}`,
          );
        }
        rangeDrove.push(`${plant.what} -> ${after.length} fault(s)`);
      }
    }
    const rangeFaults = rangeStatements.flatMap((statement) => statement.faults);
    const rangeProbes = [...rangeFaults, ...rangeRows];
    const rangeHeld = rangeProbes.length === 0;
    say(
      'DQ05_EVERY_FIGURE_A_PAGE_STATES_BESIDE_A_SLIDER_RANGE_IS_ONE_THE_RIG_IT_QUOTES_DERIVES',
      rangeHeld,
      probeDetail(
        rangeHeld,
        rangeProbes,
        `${rangeStatements.length} paragraph(s) quote a slider constraint inline, over ${rangePages.size} tracked page(s) ` +
          `and ${gallerySliders.length} slider(s) the gallery declares; ${rangeChecked} figure(s) were derived and compared:\n          ` +
          rangeStatements
            .map(
              (statement) =>
                `${statement.where} — ${statement.figures.map((figure) => `${figure.what} ${figure.stated} (derived ${figure.derived})`).join(', ')}`,
            )
            .join('\n          ') +
          `\n          and each is driven: ${rangeDrove.join('; ')}` +
          (rangeScan.near.length === 0
            ? '\n          no other paragraph in the tree names a slider max, so nothing states this claim in a spelling ' +
              'the rule does not reach'
            : `\n          ⚠️ NOT REACHED — ${rangeScan.near.length} paragraph(s) state the same kind of claim in a ` +
              `spelling this rule does not compare, and this run did not check them: ${rangeScan.near.join('; ')}`),
        (count) => `${count} figure(s) or plant(s) did not answer:`,
      ),
      'the transcript beside this paragraph is machine-compared and the prose over it was typed, which is the exact ' +
        'pairing this repository has a settled judgment about — a checklist cannot catch a figure going stale, ' +
        'because the checklist is the thing that is wrong. Everything here is derived from two files nobody types: ' +
        'the ceiling `build` measures on the rig\'s own depth mesh, and the constraint that rig declares. ⚠️ The ' +
        'population rule is the care: it is what a paragraph QUOTES, so a page that stops making the claim leaves ' +
        'quietly and this SKIPs, and a page that keeps the claim over numbers no gallery rig declares is named ' +
        'rather than compared against whatever compiled. ⛔ What is deliberately NOT asserted is that any page ' +
        'still states a range at all — that clause would go red on the day the last hand-typed figure left the tree, ' +
        'which is the state this gate exists to reach',
    );
  }
}
