import { pageFootprint } from '../../../src/atlas.ts';
import { buildAtlasText } from '../../../src/compile.ts';
import { COARSE_ROTATION_STEP, DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN, rotationLadder, searchRotationClause, windowEdgeNote } from '../../../src/pose.ts';
import { RIG_KEYS, RIG_SPEC_VERSION, parseRigSpec } from '../../../src/rig.ts';
import { linesOutsideFences } from '../../support/doc-text.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { turnedPack } from '../../support/packer-probe-art.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { MeshAttachment, TextureAtlas } from '@esotericsoftware/spine-core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function checkGuideAttachments({ say, root, docs }: CurrencyContext): void {
  // --- CUR42–CUR44: the guide's typed attachment tables, and the uv corner ---
  //
  // ⭐ **Why `CUR37` is not already doing this.** It reads a field table only
  // under a `####` heading, and §3.4's attachment tables sit under a `###` one —
  // measured on the branch point at 53 rows under 8 sections, not one of them
  // §3.4's. So the guide's oldest field tables have never been held by anything,
  // and an agent authoring from them was reading a list nothing checked. The
  // exam sitting that filed this reconstructed a clipping attachment out of two
  // refusal rows and a round-trip note because §3.4 named the type nowhere.
  //
  // 🔒 **And the hold here is tighter than `CUR37`'s, in the one way that
  // matters.** `CUR37` resolves a field against the union of every shape's keys,
  // so a field listed under the wrong type passes; the price of that is stated in
  // its own case, and it is the price of not keeping a heading-to-shape map by
  // hand. This keeps no map either — it asks the PARSER what it accepts for that
  // `type`, by handing it an attachment carrying a key no shape declares and
  // reading the `Known here:` list out of the refusal — so both directions are
  // exact: a key the parser grows without a row is a fault, and a row naming a
  // key the parser refuses is a fault.
  {
    const GUIDE = 'docs/AUTHORING.md';
    const guideDoc = docs.find((doc) => doc.path === GUIDE);
    const guideRaw: readonly string[] = guideDoc?.raw ?? [];
    /** A key no shape of either format declares, planted to make the parser list what it does declare. */
    const UNDECLARED = 'zzKeyNoShapeDeclares';

    /** Every backticked identifier in one table cell. */
    const identifiersIn = (cell: string): string[] =>
      [...cell.matchAll(/`([^`]+)`/g)].map((found) => found[1]).filter((word) => /^[A-Za-z_][A-Za-z\d_]*$/.test(word));

    /**
     * Every `| Field | Meaning |` table the guide attaches to an attachment
     * `"type"`, with the fields its FIRST column names.
     *
     * The anchor is the type spelled the way a spec spells it — `"type": "x"` in
     * a code span — and it is dropped again at the next heading, so a table under
     * a later section cannot inherit an anchor from an earlier one. Only the first
     * column is read: the second is prose and routinely spells another key.
     */
    const typedTables = (raw: readonly string[]): Array<{ type: string; at: number; fields: string[] }> => {
      const lines = linesOutsideFences(raw);
      const out: Array<{ type: string; at: number; fields: string[] }> = [];
      let anchor: { type: string; at: number } | null = null;
      for (const [i, line] of lines.entries()) {
        if (line === null) continue;
        if (/^#{1,6} /.test(line)) {
          anchor = null;
          continue;
        }
        // An anchor is a section's own intro line. The same spelling inside a
        // TABLE ROW is prose about a type — §5.1's refusal table carries one,
        // `give that slot a "type": "path" attachment` — and anchoring on it
        // would hand the next field table to whatever type that row named.
        const named = line.startsWith('|') ? null : /`"type": "([a-z]+)"`/.exec(line);
        if (named !== null) anchor = { type: named[1], at: i + 1 };
        if (!/^\| *Field *\|/.test(line) || anchor === null) continue;
        const fields: string[] = [];
        for (let at = i + 1; at < lines.length; at++) {
          const row = lines[at];
          if (row === null || !row.startsWith('|')) break;
          if (/^\| *-+/.test(row)) continue;
          fields.push(...identifiersIn(row.split('|')[1] ?? ''));
        }
        out.push({ type: anchor.type, at: anchor.at, fields });
        anchor = null;
      }
      return out;
    };

    /**
     * What the parser itself says it accepts on an attachment of this `type`,
     * read out of the refusal it raises over a key no shape declares.
     *
     * Asking the compiler rather than indexing a table is what makes this need no
     * type-to-shape map: the map is `src/rig.ts`'s own, and a `type` it stopped
     * recognising comes back `null` here rather than silently resolving elsewhere.
     */
    const acceptedFor = (type: string): string[] | null => {
      const probe = { spec: RIG_SPEC_VERSION, skins: { default: { s: { p: { type, [UNDECLARED]: 1 } } } } };
      try {
        parseRigSpec(probe, 'probe');
      } catch (error) {
        const said = error instanceof Error ? error.message : String(error);
        const found = /Known here: ([^.]+)\./.exec(said);
        if (found !== null) return found[1].split(', ');
      }
      return null;
    };

    /** The shapes that carry a polygon — the ones a `####` section has never documented. */
    const rigSets: Array<[string, readonly string[]]> = Object.entries(RIG_KEYS);
    const polygonShapes = rigSets.filter(([, keys]) => keys.includes('vertexCount'));
    const sameSet = (left: readonly string[], right: readonly string[]): boolean =>
      [...left].sort().join(',') === [...right].sort().join(',');

    /**
     * What one table and the parser disagree about, in both directions.
     * `accepted` is passed in so a plant can hand it a key set the parser does
     * not actually have, which is the second half of `CUR43`.
     */
    const disagreements = (
      table: { type: string; at: number; fields: string[] },
      accepted: readonly string[] | null,
    ): string[] => {
      if (accepted === null) {
        return [
          `${GUIDE} line ${table.at} gives a field table to \`"type": "${table.type}"\` and the parser named no ` +
            'key set for it at all — the type resolves to no shape, so every row of that table is unchecked',
        ];
      }
      const rows = new Set(table.fields);
      return [
        ...accepted
          .filter((key) => !rows.has(key))
          .map(
            (key) =>
              `\`${key}\` is a key the parser accepts on a "${table.type}" attachment and the table at ${GUIDE} ` +
              `line ${table.at} gives it no row — an affordance an author can only find by reading src/rig.ts`,
          ),
        ...table.fields
          .filter((field) => !accepted.includes(field))
          .map(
            (field) =>
              `the table at ${GUIDE} line ${table.at} lists \`${field}\` on a "${table.type}" attachment and the ` +
              'parser refuses it — an author who writes it gets `has a key this compiler does not read`, from the ' +
              'guide that told them to',
          ),
      ];
    };

    const tables = typedTables(guideRaw);
    const live = tables.map((table) => ({ table, accepted: acceptedFor(table.type) }));
    const unmatchedShapes = polygonShapes
      .filter(([, keys]) => !live.some(({ accepted }) => accepted !== null && sameSet(accepted, keys)))
      .map(([shape]) => shape);

    // --- CUR42: the typed tables against the keys the parser accepts ---------
    {
      const probes = [
        ...(guideDoc === undefined ? [`${GUIDE} is not one of the ${docs.length} document(s) this scan reads`] : []),
        ...floorProbes(
          [
            [tables.length, 1, `${tables.length} \`"type"\` field table(s) were read out of ${GUIDE}`],
            [tables.reduce((sum, table) => sum + table.fields.length, 0), 1, 'field row(s) across them'],
            [polygonShapes.length, 1, `${polygonShapes.length} shape(s) of RIG_KEYS carry a \`vertexCount\``],
          ],
          'a step that comes back empty makes this compare a complete set of tables against nothing',
        ),
        ...firstFew(
          live.flatMap(({ table, accepted }) => disagreements(table, accepted)),
          'disagreement(s)',
        ),
        ...unmatchedShapes.map(
          (shape) =>
            `${shape} carries a \`vertexCount\` and no \`"type"\` table in ${GUIDE} names the key set it declares — ` +
            'a polygon type the guide documents nowhere is exactly the hole this case was opened over',
        ),
      ];
      const held = probes.length === 0;
      say(
        'CUR42_EVERY_TYPED_ATTACHMENT_TABLE_NAMES_THE_KEYS_THAT_TYPE_ACCEPTS',
        held,
        probeDetail(
          held,
          probes,
          `${tables.length} table(s) — ${live
            .map(({ table, accepted }) => `${table.type} (${table.fields.length} row field(s), parser ${accepted?.length ?? 0})`)
            .join(', ')} — name exactly the keys the parser accepts for their own type, and each of the ` +
            `${polygonShapes.length} shape(s) carrying a \`vertexCount\` is the key set one of them states`,
        ),
        'the guide and the refusals are the whole interface an agent that cannot see the rig has, and a type the ' +
          'guide never names costs more than a missing field: the sitting that filed this reconstructed a clipping ' +
          "attachment out of two refusal rows and could not learn from anything shipped whether `convex` was read " +
          'on the way in, which space the vertices were in, or that `inverse` existed at all',
      );
    }

    // --- CUR43: the table reader and the comparison, planted both ways -------
    {
      const clean = live.flatMap(({ table, accepted }) => disagreements(table, accepted));
      // 🌱 The table both plants are aimed at, and what the parser says about its
      // own type. The empty stand-in is what a guide with no typed table at all
      // leaves, and the row below reports THAT rather than letting the two plants
      // pass over nothing. ⚠️ Both `raisedBy` calls are spelled at the binding
      // and not behind a `?:`, because `RB04` resolves the NAME to its
      // initializer — a ternary there reads as a fault list against a constant,
      // which is what this landing's first full run was red on.
      const aim = tables[0] ?? { type: '', at: 0, fields: [] };
      const aimAccepted = tables.length === 0 ? [] : acceptedFor(aim.type);
      const rowPlant = raisedBy(
        disagreements({ ...aim, fields: [...aim.fields, 'zzPlantedGuideField'] }, aimAccepted),
        { was: clean },
      );
      const keyPlant = raisedBy(disagreements(aim, [...(aimAccepted ?? []), 'zzPlantedParserKey']), { was: clean });
      const table = (anchor: string, cell: string): string =>
        `${anchor}\n\n| Field | Meaning |\n| --- | --- |\n| ${cell} | planted by this control |\n`;
      const readOf = (text: string): Array<{ type: string; at: number; fields: string[] }> =>
        typedTables(text.split('\n'));
      const fenced = '```\n' + table('`"type": "probe"`', '`zzFencedField`') + '```\n';
      const faults = [
        ...(tables.length === 0
          ? ['the guide gave up no `"type"` table at all, so both plants below had nothing to aim at']
          : []),
        ...(rowPlant.length === 0
          ? [
              'a field row planted into a copy of a table was not faulted as a key the parser refuses, so the ' +
                'guide could grow a row for a field that does not exist and this stays green',
            ]
          : []),
        ...(keyPlant.length === 0
          ? [
              'a key planted into a copy of the accepted set was not faulted as a row the guide lacks, so a shape ' +
                'could grow a field the tables never mention and this stays green',
            ]
          : []),
        ...(acceptedFor('zzNoSuchAttachmentType') === null
          ? []
          : ['a type no shape declares came back with a key set, so the parser is not what this reads the set from']),
        ...(readOf(fenced).length === 0
          ? []
          : ['a typed table inside a fence was read, so a transcript of the guide would be scanned as the guide']),
        ...(readOf(table('`"type": "probe"`', '`alpha` | `zzMeaningColumn`'))[0]?.fields.includes('zzMeaningColumn')
          ? ['the Meaning column was read as a field list, and it is prose that routinely spells another key']
          : []),
        ...(readOf(table('`"type": "probe"`', '`us` / `vs`'))[0]?.fields.join(',') === 'us,vs'
          ? []
          : ['a cell naming two fields was not read as two, and the guide writes several keys in one cell']),
        ...(readOf(`\`"type": "probe"\`\n\n#### a heading\n\n| Field | Meaning |\n| --- | --- |\n| \`alpha\` | x |\n`).length === 0
          ? []
          : ['a table separated from its anchor by a heading was still attributed to it, so an anchor leaks forward']),
        ...(readOf(`| a | \`"type": "probe"\` |\n\n| Field | Meaning |\n| --- | --- |\n| \`alpha\` | x |\n`).length === 0
          ? []
          : [
              'a type named inside a table ROW anchored the field table below it — §5.1 spells one in a refusal row, ' +
                'and reading that as a section intro hands the next field table to a type nobody documented there',
            ]),
        ...(readOf(table('`"type": "probe"`', '`alpha`'))[0]?.fields.includes('alpha')
          ? []
          : ['a one-field table this control wrote was not read at all, so every negative result above is vacuous']),
      ];
      const held = faults.length === 0;
      say(
        'CUR43_THE_TYPED_TABLE_READER_AND_THE_COMPARISON_FIRE_ON_EITHER_SIDE_GOING_WRONG',
        held,
        probeDetail(
          held,
          faults,
          'a row planted into a copy of a table is reported as a key the parser refuses and a key planted into a ' +
            'copy of the accepted set as a row the guide lacks; a type no shape declares yields no key set; and a ' +
            'one-field table is read while a table inside a fence, a key spelled in the Meaning column, a table a ' +
            'heading separates from its anchor and a type named inside a table row are each read in no way, a cell ' +
            'naming two fields as two',
        ),
        'both halves of `CUR42` fail silently on their own: a reader that stops matching the guide\'s tables ' +
          'compares an empty list against a full one and the floor is the only thing left, while a key set read ' +
          'from anywhere but the parser turns the case into two documents agreeing with each other',
      );
    }

    // --- CUR44: which corner of the region a mesh's `uvs` (0, 0) is ----------
    //
    // 🌱 The measurement is the runtime's own `MeshAttachment.computeUVs`, handed
    // the region rigc's own atlas writer produced, and the corner NAME is derived
    // from where it landed rather than chosen here: row 0 of a page is its top
    // row and column 0 its left one, which is what `tools/plate.ts` and
    // `src/render.ts` both read a PNG as. The guide's row then has to name that
    // corner and must not name either of the other two.
    {
      const width = 64;
      const height = 48;
      const atlasText = buildAtlasText([
        { region: 'probe', page: 'probe.png', absPath: '/probe.png', width, height, hasAlpha: true, isBase: true },
      ]);
      const region = new TextureAtlas(atlasText).findRegion('probe');
      const cornerAt = (u: number, v: number): string | null => {
        if (region === null) return null;
        const out = [0, 0];
        MeshAttachment.computeUVs(region, [u, v], out);
        const x = Math.min(Math.floor(out[0] * region.page.width), width - 1);
        const y = Math.min(Math.floor(out[1] * region.page.height), height - 1);
        return `${y === 0 ? 'top' : 'bottom'}-${x === 0 ? 'left' : 'right'}`;
      };
      const origin = cornerAt(0, 0);
      const opposite = cornerAt(1, 1);
      const acrossU = cornerAt(1, 0);
      const acrossV = cornerAt(0, 1);
      const corners = ['top', 'bottom'].flatMap((down) => ['left', 'right'].map((across) => `${down}-${across}`));
      const uvRows = guideRaw
        .map((line, i) => ({ line, at: i + 1 }))
        .filter(({ line }) => line.startsWith('|') && identifiersIn(line.split('|')[1] ?? '').join(',') === 'uvs');
      const named = uvRows.length === 1 ? corners.filter((corner) => uvRows[0].line.includes(corner)) : [];
      const wanted = origin === null || opposite === null ? [] : [origin, opposite];
      // 🌱 The same row with `top` and `bottom` exchanged, read back through the
      // same selector — the mistake this case is about, since y-up is what an
      // author brings to a uv from everywhere else in Spine.
      //
      // ⚠️ The DIAGONAL swap is deliberately not the plant: exchanging both words
      // of both corners maps {top-left, bottom-right} onto itself, so a control
      // that looked convinced by it would be reading nothing at all.
      const plantedRow =
        uvRows.length === 1
          ? uvRows[0].line.replace(/\b(top|bottom)-/g, (_whole: string, down: string) => `${down === 'top' ? 'bottom' : 'top'}-`)
          : '';
      const planted = corners.filter((corner) => plantedRow.includes(corner));
      const probes = [
        ...(region === null ? ['rigc\'s own atlas writer produced no region called "probe" to measure against'] : []),
        ...(uvRows.length === 1
          ? []
          : [
              `${GUIDE} carries ${uvRows.length} table row(s) whose field is \`uvs\`, and this reads the one that ` +
                'states the corner — with none there is no sentence to hold, and with several there is no telling ' +
                'which one an author would read',
            ]),
        ...(origin === acrossU || origin === acrossV
          ? [
              `\`u\` and \`v\` do not separate: (0, 0) landed ${String(origin)}, (1, 0) ${String(acrossU)} and ` +
                `(0, 1) ${String(acrossV)}, so one axis of this measurement is not being read at all`,
            ]
          : []),
        ...(uvRows.length === 1 && !sameSet(named, wanted)
          ? [
              `${GUIDE} line ${uvRows[0].at} is the \`uvs\` row and it names ${named.length === 0 ? 'no corner' : named.join(' and ')}; ` +
                `the runtime puts uv (0, 0) at the region's ${String(origin)} pixel and (1, 1) at its ` +
                `${String(opposite)} — a row that names another corner sends an author to the wrong end of the art, ` +
                'and one that names none leaves them to find it with an instrument',
            ]
          : []),
        ...(uvRows.length === 1 && plantedRow === uvRows[0].line
          ? ['exchanging `top` and `bottom` rewrote nothing in the `uvs` row, so the clause below measures nothing']
          : []),
        ...(uvRows.length === 1 && plantedRow !== uvRows[0].line && sameSet(planted, wanted)
          ? [
              `the \`uvs\` row with \`top\` and \`bottom\` exchanged names ${planted.join(' and ') || 'no corner'} and ` +
                'still satisfied this case, so the one word it exists to hold could be written either way and stay green',
            ]
          : []),
      ];
      const held = probes.length === 0;
      say(
        'CUR44_THE_GUIDE_NAMES_THE_CORNER_A_MESHS_UVS_START_FROM',
        held,
        probeDetail(
          held,
          probes,
          `\`MeshAttachment.computeUVs\`, over the region rigc's own atlas writer states for a ${width}x${height} ` +
            `page, puts uv (0, 0) at that region's ${String(origin)} pixel, (1, 0) at its ${String(acrossU)}, ` +
            `(0, 1) at its ${String(acrossV)} and (1, 1) at its ${String(opposite)}; ${GUIDE} line ` +
            `${uvRows[0]?.at ?? 0} names ${named.join(' and ')} and neither other corner, while the same row with ` +
            `\`top\` and \`bottom\` exchanged names ${planted.join(' and ')} and is refused`,
        ),
        'Spine\'s world is y up and a region\'s uvs are y down, so the guess an author makes here is a coin flip ' +
          'that a green build cannot settle: every assertion passes on a mesh whose art is upside down. The ' +
          'sitting that filed this assumed the top-left and confirmed it only through a coverage percentage on a ' +
          'part that happened not to be symmetric — an instrument standing in for a sentence',
      );
    }
  }

  // --- CUR45-CUR46: the turned-region paragraph, against the two routines it is
  // a reading of (issue #718) --------------------------------------------------
  //
  // ⭐ `docs/AUTHORING.md` §0.2 now tells an author holding only a pack what a
  // `rotate:` line means for the numbers beside it — which rectangle of the page
  // the region covers, and which way to turn that rectangle to get the drawing
  // back. Both halves are facts about somebody else's code, and prose about
  // somebody else's code is exactly the shape that goes stale without going red:
  // the paragraph it replaced said rigc "reads all of them", which is true of
  // rigc's instruments and answers neither question.
  //
  // 🔒 So neither word is read off the page and compared with a word written
  // here. The footprint half is derived from `pageFootprint`, which is what the
  // compiler, `A06`, `A19` and the renderer all call; the direction half from
  // `MeshAttachment.computeUVs` in the linked runtime, which is the one routine
  // there that states where a region's texels are for all four `degrees` —
  // `TextureAtlas`'s `u2`/`v2` transpose at one quarter turn and not the other
  // and would answer this wrongly at 270 (issue #579).
  //
  // ⚠️ The reader is the part that can go quiet, so it is the part that is
  // planted: a `rotate:` value is bound to the marker nearest before it IN ITS
  // OWN unit — a bullet or a paragraph — rather than anywhere on the page, which
  // is what keeps a mention in the prose above from binding a value it is not
  // about. Both plants are the section's own sentences with their two words
  // exchanged, which is `CUR34`'s bar: a control whose victim is invented proves
  // the form matches the control's imagination.
  {
    const GUIDE = 'docs/AUTHORING.md';
    const HEADING = '### 0.2 ';
    const guide = readFileSync(join(root, GUIDE), 'utf8');
    /**
     * One `###` section of a page, from its own heading to the next heading.
     *
     * ⚠️ Fenced blocks are held out of the search for that next heading, and
     * this file measured what leaving them in costs before it was written: every
     * transcript this guide quotes is commented with `#   ..`, which is a hash
     * and a space, so a reader of the raw lines ended §0.2 six lines in — at the
     * first quoted report line — and both cases below faulted on a section that
     * contained none of the sentences they exist to read.
     */
    const sectionOf = (text: string): string => {
      const lines = text.split('\n');
      const at = lines.findIndex((line) => line.startsWith(HEADING));
      if (at < 0) return '';
      let fenced = false;
      for (let i = at + 1; i < lines.length; i++) {
        if (lines[i].startsWith('```')) fenced = !fenced;
        else if (!fenced && /^#{1,3} /.test(lines[i])) return lines.slice(at, i).join('\n');
      }
      return lines.slice(at).join('\n');
    };
    /**
     * A section as the units a claim can live in: every bullet with the lines it
     * wraps onto, and every paragraph, whitespace collapsed to one space each.
     */
    const unitsOf = (section: string): string[] => {
      const units: string[] = [];
      let current = '';
      const flush = (): void => {
        if (current.trim() !== '') units.push(current.replace(/\s+/g, ' ').trim());
        current = '';
      };
      for (const line of section.split('\n')) {
        if (line.trim() === '') flush();
        else if (/^- /.test(line)) {
          flush();
          current = line;
        } else current = current === '' ? line : `${current} ${line}`;
      }
      flush();
      return units;
    };
    /**
     * What each `rotate: N` in the section is said about: the marker nearest
     * before it in its own unit, or nothing when its unit has none before it.
     * A value bound two ways is reported as both rather than as the last one.
     */
    const boundTo = (section: string, marker: RegExp): Map<number, string> => {
      const bound = new Map<number, string>();
      for (const unit of unitsOf(section)) {
        const markers = [...unit.matchAll(marker)].map((m) => ({ at: m.index ?? 0, word: m[0] }));
        if (markers.length === 0) continue;
        for (const token of unit.matchAll(/`rotate: (\d+)`/g)) {
          const before = markers.filter((m) => m.at < (token.index ?? 0));
          if (before.length === 0) continue;
          const word = before[before.length - 1].word;
          const turn = Number(token[1]);
          const already = bound.get(turn);
          bound.set(turn, already === undefined || already === word ? word : `${already} and ${word}`);
        }
      }
      return bound;
    };
    const DIRECTION = /\b(counter-)?clockwise\b/g;
    const SYMBOL = /`(?:w x h|h x w)`/g;
    const printed = (map: Map<number, string>): string =>
      [...map]
        .sort((a, b) => a[0] - b[0])
        .map(([turn, word]) => `rotate: ${turn} -> ${word}`)
        .join(', ') || '(nothing)';
    const apart = (said: Map<number, string>, measured: Map<number, string>, what: string): string[] => {
      const rows: string[] = [];
      for (const [turn, word] of measured) {
        const got = said.get(turn);
        if (got !== word) rows.push(`${GUIDE} §0.2 says ${what} at rotate: ${turn} is ${got ?? '(unsaid)'}, and it is ${word}`);
      }
      for (const [turn, word] of said) {
        if (!measured.has(turn)) rows.push(`${GUIDE} §0.2 states ${what} — ${word} — for rotate: ${turn}, which has none`);
      }
      return rows;
    };
    const section = sectionOf(guide);

    // The fixture: the probe rig's own parts, laid out by somebody else's packer
    // at each turn the runtime distinguishes. Nothing is fetched, so neither of
    // these two can HOLE.
    const dirs = writeProbeRig();
    const parts = ['block', 'marker'].map((region) => ({ region, absPath: join(dirs.dir, `${region}.png`) }));
    const CORNERS: Record<string, string> = {
      'top-left': 'no turn',
      'bottom-left': 'clockwise',
      'top-right': 'counter-clockwise',
      'bottom-right': 'half turn',
    };
    /**
     * Which way the rectangle ON THE PAGE has to be turned to become the
     * drawing, asked of the runtime: the corner of the footprint the drawing's
     * own top-left texel lands on names the turn, and nothing here says what it
     * should be.
     */
    const recoverBy = (degrees: number): string => {
      const pack = turnedPack(parts, degrees);
      const region = new TextureAtlas(readFileSync(pack.atlasPath, 'utf8')).regions.find(
        (r) => r.name.trim() === 'block',
      );
      if (region === undefined) return 'no such region';
      const foot = pageFootprint(region);
      const out = [0, 0];
      MeshAttachment.computeUVs(region, [0.5 / region.originalWidth, 0.5 / region.originalHeight], out);
      const px = Math.floor(out[0] * region.page.width);
      const py = Math.floor(out[1] * region.page.height);
      const side = px === region.x ? 'left' : px === region.x + foot.width - 1 ? 'right' : `x=${px}`;
      const row = py === region.y ? 'top' : py === region.y + foot.height - 1 ? 'bottom' : `y=${py}`;
      return CORNERS[`${row}-${side}`] ?? `${row}-${side}`;
    };
    const TURNS_STATED = [0, 90, 180, 270];
    const recovered = new Map(TURNS_STATED.map((degrees) => [degrees, recoverBy(degrees)]));
    const directionTruth = new Map(
      [...recovered].filter(([, word]) => word === 'clockwise' || word === 'counter-clockwise'),
    );

    // --- CUR45: the direction, against the runtime that owns the mapping -----
    {
      const faults: string[] = [];
      if (section === '') faults.push(`${GUIDE} has no section opening "${HEADING.trim()}", so nothing was read`);
      const said = boundTo(section, DIRECTION);
      faults.push(...apart(said, directionTruth, 'the turn that recovers the drawing'));
      // The plant: the section's own two words exchanged. A reader that bound a
      // value to whichever word is nearest ANYWHERE would still be green here,
      // because the exchange leaves the page carrying both words.
      const swapped = section.replace(DIRECTION, (_m, counter: string | undefined) =>
        counter === undefined ? 'counter-clockwise' : 'clockwise',
      );
      const swappedSaid = boundTo(swapped, DIRECTION);
      const swappedApart = apart(swappedSaid, directionTruth, 'the turn that recovers the drawing');
      if (swappedApart.length !== directionTruth.size) {
        faults.push(
          `§0.2 with its two direction words exchanged is faulted ${swappedApart.length} time(s) and this control ` +
            `requires ${directionTruth.size}, one per turn that has a direction — it read ${printed(swappedSaid)}`,
        );
      }
      // ...and the other side of the reader: a section naming no direction at
      // all must bind nothing, rather than reaching for the nearest word it can
      // find. Without this a reader that answered from the page's vocabulary
      // would pass both legs above.
      const silent = boundTo(section.replace(DIRECTION, 'a quarter turn'), DIRECTION);
      if (silent.size !== 0) faults.push(`§0.2 with no direction word left in it still bound ${printed(silent)}`);
      faults.push(
        ...floorProbes(
          [[directionTruth.size, 2, `${directionTruth.size} turn(s) were measured to have a direction`]],
          'a derivation that produced one direction or none would make the comparison above vacuous',
        ),
      );
      const held = faults.length === 0;
      say(
        'CUR45_THE_TURN_THE_GUIDE_NAMES_IS_THE_TURN_THE_RUNTIME_MAKES',
        held,
        probeDetail(
          held,
          faults,
          `the four turns recover the drawing by ${printed(recovered)}, measured on a packed fixture through ` +
            `\`MeshAttachment.computeUVs\`, and §0.2 names ${printed(boundTo(section, DIRECTION))}; the same ` +
            `section with its two words exchanged is faulted ${directionTruth.size} time(s), and with no ` +
            'direction word left in it binds nothing',
        ),
        'the direction is a fact about somebody else\'s code and the guide is the only place an author can read ' +
          'it. The 1.0 exam\'s first sitting derived it by cutting a page both ways and looking, after a ' +
          'composite drew the wrong glyphs in three of eleven places — each turned region\'s footprint happened ' +
          "to contain a neighbour's upright picture, so the wrong reading looked right. A sentence nothing " +
          'derives would put the next author in the same position while reading as though it were checked',
      );
    }

    // --- CUR46: the footprint, against the function every reader of it calls --
    {
      const PROBE = { width: 12, height: 8 };
      const symbolTruth = new Map(
        TURNS_STATED.map((degrees) => {
          const foot = pageFootprint({ ...PROBE, degrees });
          const same = foot.width === PROBE.width && foot.height === PROBE.height;
          return [degrees, same ? '`w x h`' : '`h x w`'] as const;
        }),
      );
      const faults: string[] = [];
      if (section === '') faults.push(`${GUIDE} has no section opening "${HEADING.trim()}", so nothing was read`);
      const said = boundTo(section, SYMBOL);
      faults.push(...apart(said, symbolTruth, 'the rectangle on the page'));
      const swapped = section.replace(SYMBOL, (m) => (m === '`w x h`' ? '`h x w`' : '`w x h`'));
      const swappedApart = apart(boundTo(swapped, SYMBOL), symbolTruth, 'the rectangle on the page');
      if (swappedApart.length !== symbolTruth.size) {
        faults.push(
          `§0.2 with its two footprint spellings exchanged is faulted ${swappedApart.length} time(s) and this ` +
            `control requires ${symbolTruth.size}, one per turn the section states`,
        );
      }
      // The quoted report line is the same claim in numbers, so it is read the
      // same way: `occupies` must be `pageFootprint`'s answer for the size and
      // the turn on its own line. (The size on the left is the untrimmed
      // drawing's, which is the region's own `bounds:` for the untrimmed region
      // this line quotes — a trimmed one would state a third pair and is not
      // what any line in this guide shows.)
      const quoted = [...section.matchAll(/(\d+)x(\d+) +<- .*?rotate (\d+), occupies (\d+)x(\d+)/g)];
      for (const line of quoted) {
        const [, w, h, degrees, fw, fh] = line;
        const foot = pageFootprint({ width: Number(w), height: Number(h), degrees: Number(degrees) });
        if (foot.width !== Number(fw) || foot.height !== Number(fh)) {
          faults.push(
            `${GUIDE} §0.2 quotes a ${w}x${h} region at rotate ${degrees} occupying ${fw}x${fh}, and ` +
              `\`pageFootprint\` makes it ${foot.width}x${foot.height}`,
          );
        }
      }
      faults.push(
        ...floorProbes(
          [
            [symbolTruth.size, 4, `${symbolTruth.size} turn(s) were derived`],
            [new Set(symbolTruth.values()).size, 2, `${new Set(symbolTruth.values()).size} distinct spelling(s) were derived`],
            [quoted.length, 1, `${quoted.length} report line(s) quoting a footprint were read`],
          ],
          'a derivation with one spelling in it, or a section quoting no line, would make this pass over nothing',
        ),
      );
      const held = faults.length === 0;
      say(
        'CUR46_THE_PAGE_RECTANGLE_THE_GUIDE_STATES_IS_PAGEFOOTPRINTS',
        held,
        probeDetail(
          held,
          faults,
          `\`pageFootprint\` makes a ${PROBE.width}x${PROBE.height} region ${printed(symbolTruth)} and §0.2 ` +
            `states ${printed(said)}; the same section with its two spellings exchanged is faulted ` +
            `${symbolTruth.size} time(s), and the ${quoted.length} quoted report line(s) carry the rectangle ` +
            'that function answers with',
        ),
        'this is the number the whole paragraph exists for, and it was derivable from `pageFootprint` for a month ' +
          'while no surface an author reads stated it. Deriving the PARTITION rather than the pair is what makes ' +
          'the case two-sided for free: the turns that transpose and the turns that do not are both read off the ' +
          'same function, so a guide that spelled either group the other way is faulted by name',
      );
    }
  }

  // --- CUR47/CUR48: the guide against the two sentences `pose` prints (#719) -
  //
  // ⭐ The same currency question as every case above, on a surface none of them
  // reaches: a message. `docs/AUTHORING.md` is the only interface an agent that
  // cannot see the rig has besides the messages themselves, so a page teaching a
  // sentence the tool no longer prints is worse than a page that never taught it
  // — the reader has been given a string to look for.
  //
  // 🔑 Neither figure below is typed here. The step comes off `rotationLadder`
  // run over the window the PAGE quotes, the ceiling off `COARSE_ROTATION_STEP`,
  // and the wall sentence out of `windowEdgeNote` over the two default scale
  // bounds — so the page is compared against what the module would produce
  // rather than against a copy of it made on the day it was written.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guideRaw = readFileSync(join(root, guidePath), 'utf8').split('\n');
    /** The page with its wrapping taken out, so a sentence that spans two lines is one string. */
    const flatten = (lines: readonly string[]): string => lines.join('\n').replace(/\s+/g, ' ');
    /** The page with one line rewritten — the plant shape every case in this suite uses. */
    const rewritten = (at: number, line: string): string[] => guideRaw.map((was, i) => (i === at ? line : was));
    const lineWith = (needle: string): number => guideRaw.findIndex((line) => line.includes(needle));

    // --- CUR47: the step the page quotes is the step the ladder produces -----
    {
      const CEILING = /The coarse step `(-?[\d.]+)°` is a \*\*ceiling\*\*/;
      const QUOTED = /`--rotation (-?[\d.]+),(-?[\d.]+)` prints `([^`]+)`/;
      const scanGuide = (lines: readonly string[]): string[] => {
        const faults: string[] = [];
        const text = flatten(lines);
        const ceiling = CEILING.exec(text);
        if (ceiling === null) {
          faults.push(`${guidePath} no longer calls the coarse rotation step a ceiling, so nothing here reads it`);
        } else if (Number(ceiling[1]) !== COARSE_ROTATION_STEP) {
          faults.push(
            `${guidePath} calls ${ceiling[1]}° the ceiling on the coarse rotation step and the module answers ` +
              `${COARSE_ROTATION_STEP}`,
          );
        }
        const quoted = QUOTED.exec(text);
        if (quoted === null) {
          faults.push(`${guidePath} quotes no \`search\` line for a named --rotation window, so the step it teaches is unchecked`);
        } else {
          const minDeg = Number(quoted[1]);
          const maxDeg = Number(quoted[2]);
          const degrees = rotationLadder(minDeg, maxDeg);
          const built = searchRotationClause({
            minDeg,
            maxDeg,
            stepDeg: degrees.length > 1 ? degrees[1] - degrees[0] : 0,
            steps: degrees.length,
            degrees,
          });
          if (quoted[3] !== built) {
            faults.push(
              `${guidePath} teaches ${JSON.stringify(quoted[3])} for --rotation ${minDeg},${maxDeg} and this build ` +
                `prints ${JSON.stringify(built)}`,
            );
          }
        }
        return faults;
      };
      const standing = scanGuide(guideRaw);
      const probes = [...standing];
      let note = '';
      const ceilingAt = lineWith('is a **ceiling**');
      const quotedAt = lineWith('` prints `rotation ');
      if (ceilingAt < 0 || quotedAt < 0) {
        probes.push(
          `${guidePath} carries the ceiling sentence on line ${ceilingAt + 1} and the quoted line on line ` +
            `${quotedAt + 1}, and a plant needs both`,
        );
      } else if (standing.length === 0) {
        const one = (what: string, at: number, line: string): void => {
          const raised = raisedBy(scanGuide(rewritten(at, line)), { was: standing });
          if (raised.length !== 1) {
            probes.push(
              `${what} was faulted ${raised.length} time(s) and this control requires one` +
                (raised.length === 0 ? '' : `: ${raised.join('; ')}`),
            );
          } else note = `${note}${note === '' ? '' : ' · '}${what}: "${raised[0]}"`;
        };
        one(
          'the ceiling raised by a degree',
          ceilingAt,
          guideRaw[ceilingAt].replace(`\`${COARSE_ROTATION_STEP}°\``, `\`${COARSE_ROTATION_STEP + 1}°\``),
        );
        one(
          'the quoted step replaced by the constant it is a ceiling on',
          quotedAt,
          guideRaw[quotedAt].replace(/of ([\d.]+)°`/, `of ${COARSE_ROTATION_STEP}°\``),
        );
      }
      const held = probes.length === 0;
      say(
        'CUR47_THE_ROTATION_STEP_THE_GUIDE_TEACHES_IS_THE_ONE_THE_LADDER_PRODUCES',
        held,
        probeDetail(
          held,
          probes,
          `${guidePath} calls ${COARSE_ROTATION_STEP}° a ceiling on the coarse step and quotes one window's ` +
            `\`search\` line, which this build reproduces angle for angle — and ${note}`,
        ),
        'the page taught `step 15°` for four weeks because the report printed it, over windows the ladder walked ' +
          'at ten and at thirteen and a third. A guide that quotes a message is a second copy of it, and the only ' +
          'copy that cannot drift is one built from the same function the message is',
      );
    }

    // --- CUR48: the wall sentence the guide teaches is the one emitted ------
    {
      const scanGuide = (lines: readonly string[]): string[] => {
        const wanted = windowEdgeNote(
          'scale',
          'floor',
          DEFAULT_SCALE_MIN.toFixed(3),
          `${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}`,
        );
        return flatten(lines).includes(wanted)
          ? []
          : [`${guidePath} does not carry the sentence a refusal at the default floor prints: ${JSON.stringify(wanted)}`];
      };
      const standing = scanGuide(guideRaw);
      const probes = [...standing];
      let note = '';
      const at = lineWith(`the floor of --scale ${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}`);
      if (at < 0) {
        probes.push(`${guidePath} states the sentence on no single line, so a plant has nothing to aim at`);
      } else if (standing.length === 0) {
        const one = (what: string, line: string): void => {
          const raised = raisedBy(scanGuide(rewritten(at, line)), { was: standing });
          if (raised.length !== 1) {
            probes.push(
              `${what} was faulted ${raised.length} time(s) and this control requires one` +
                (raised.length === 0 ? '' : `: ${raised.join('; ')}`),
            );
          } else note = `${note}${note === '' ? '' : ' · '}${what} is reported once`;
        };
        one('the wall named as the ceiling instead of the floor', guideRaw[at].replace('the floor of', 'the ceiling of'));
        one(
          'the scale a decimal place out',
          guideRaw[at].replace(`scale ${DEFAULT_SCALE_MIN.toFixed(3)}`, `scale ${(DEFAULT_SCALE_MIN + 0.001).toFixed(3)}`),
        );
        one('the claim made flat rather than conditional', guideRaw[at].replace('may lie below', 'lies below'));
      }
      const held = probes.length === 0;
      say(
        'CUR48_THE_WALL_SENTENCE_THE_GUIDE_TEACHES_IS_THE_ONE_A_REFUSAL_PRINTS',
        held,
        probeDetail(
          held,
          probes,
          `${guidePath} §11.4 carries the sentence \`windowEdgeNote\` builds for a refusal at the default scale ` +
            `floor, word for word, over the two bounds the module exports — and ${note}`,
        ),
        'the sentence is the remedy: an author who reads the refusal and the page has to find the same string in ' +
          'both, because what the page is teaching is which words to look for. A paraphrase here is the failure ' +
          'mode — it reads correct and sends nobody to the right line',
      );
    }
  }
}
