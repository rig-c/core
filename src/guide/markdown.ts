import { GUIDE_BIN, GUIDE_FILE } from './contract.ts';

/** One heading outside a code fence: its level, its text, the line it is on (1-based) and its byte offset. */
export interface GuideHeading {
  level: number;
  title: string;
  line: number;
  offset: number;
}

const ENCODER = new TextEncoder();

/** A string's length in UTF-8 bytes — the size a reader's context pays for it. No `Buffer`: nothing here is Node's. */
function utf8Length(text: string): number {
  return ENCODER.encode(text).length;
}

/** A fenced block's opening, and the run of the same character that closes it. */
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Whether `line` closes the block `fence` opened: a run of the same character, at least as long, and nothing after it. */
export function closesFence(line: string, fence: string): boolean {
  const run = /^ {0,3}(`+|~+)\s*$/.exec(line);
  return run !== null && run[1][0] === fence[0] && run[1].length >= fence.length;
}

/**
 * Every heading of a markdown text that is a heading — a `#` line inside a
 * fenced block is a shell comment or an example, and AUTHORING carries
 * hundreds of them.
 */
export function guideHeadings(text: string): GuideHeading[] {
  const out: GuideHeading[] = [];
  let fence: string | null = null;
  let offset = 0;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const opens = FENCE.exec(line);
    if (opens !== null) {
      if (fence === null) fence = opens[1];
      else if (closesFence(line, fence)) fence = null;
    } else if (fence === null) {
      // Keep CRLF in the byte offsets while matching the heading text.
      const heading = /^(#{1,6}) (.*)\r?$/.exec(line);
      if (heading !== null) out.push({ level: heading[1].length, title: heading[2].trim(), line: i + 1, offset });
    }
    offset += utf8Length(line) + 1;
  }
  return out;
}

/** One addressable section: its address, its heading, and the byte and line span it covers. */
export interface GuideSection {
  /** `5` or `5.2` — what follows `§`. */
  address: string;
  heading: GuideHeading;
  /** Byte offsets into the text: the heading's line up to the next heading of its level or above. */
  start: number;
  end: number;
  /** Line numbers, 1-based and inclusive. */
  firstLine: number;
  lastLine: number;
}

/** The number a `## ` heading carries before its first `.` — `5` for `5. Reading a failure`. */
function chapterNumber(title: string): string | null {
  const m = /^(\d+)\. /.exec(title);
  return m === null ? null : m[1];
}

/**
 * Every section `§<n>` and `§<n>.<m>` addresses, in the order the text gives
 * them. `§<n>.<m>` is the m-th `###` under `## <n>.`, counted here.
 */
export function guideSections(text: string): GuideSection[] {
  const heads = guideHeadings(text);
  const total = utf8Length(text);
  const lineCount = text.split('\n').length;
  const span = (k: number): { start: number; end: number; firstLine: number; lastLine: number } => {
    const h = heads[k];
    const next = heads.slice(k + 1).find((x) => x.level <= h.level);
    return {
      start: h.offset,
      end: next === undefined ? total : next.offset,
      firstLine: h.line,
      lastLine: next === undefined ? lineCount : next.line - 1,
    };
  };
  const out: GuideSection[] = [];
  let chapter: string | null = null;
  let m = 0;
  let sub = 0;
  for (let k = 0; k < heads.length; k++) {
    const h = heads[k];
    if (h.level <= 2) {
      chapter = h.level === 2 ? chapterNumber(h.title) : null;
      m = 0;
      sub = 0;
      if (chapter !== null) out.push({ address: chapter, heading: h, ...span(k) });
    } else if (h.level === 3 && chapter !== null) {
      m++;
      sub = 0;
      out.push({ address: `${chapter}.${m}`, heading: h, ...span(k) });
    } else if (h.level === 4 && chapter !== null && m > 0) {
      // §<n>.<m>.<k>: the k-th #### under the m-th ### (HQ's ruling on rig-c/parts#343, S-A). A #### above the
      // chapter's first ### belongs to no ###, so nothing addresses it.
      sub++;
      out.push({ address: `${chapter}.${m}.${sub}`, heading: h, ...span(k) });
    }
  }
  return out;
}

/**
 * Every `###` and `####` whose written number is not the position it is counted
 * at — the guide writes `### 5.2 …` and `#### 4.5.1 …`, and `§5.2` is the second
 * `###` under `## 5.`, `§4.5.1` the first `####` under `§4.5`, so a heading
 * inserted, moved or misnumbered would make the printed number lie about what
 * `rigc guide` prints for it. Named by heading and line. A heading that writes
 * no number is counted and not checked; one that writes a number its counted
 * address is not — a lettered `10.6b`, a four-part `3.5.2.1` at `####` — is a
 * fault, because nothing could address it by it.
 */
export function numberingFaults(text: string, file: string = GUIDE_FILE): string[] {
  const faults: string[] = [];
  for (const section of guideSections(text)) {
    if (section.heading.level < 3) continue;
    const written = /^(\d+(?:\.\d+)*[a-z]?(?:\.\d+)*)\s/.exec(section.heading.title);
    if (written === null) continue;
    if (written[1] !== section.address) {
      const parts = section.address.split('.');
      const level = '#'.repeat(section.heading.level);
      const parent = section.heading.level === 3 ? `"## ${parts[0]}."` : `§${parts.slice(0, -1).join('.')}`;
      faults.push(
        `${file}:${section.heading.line} "${level} ${section.heading.title}" writes ${written[1]} and is the ` +
          `${ordinal(Number(parts[parts.length - 1]))} ${level} under ${parent}, so ${GUIDE_BIN} guide §${section.address} prints it — ` +
          `renumber it ${section.address}, or make it a ${level}# of the ${level} above it`,
      );
    }
  }
  return faults;
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}
