import {
  ATLAS_EDIT_TWIN,
  readFileSync,
  resolve,
  type Mutant,
  firstPageLine,
  atlasWithPagesOffDisk,
  notAPng,
  cutInsideFirstIdat,
  pngChunks,
  zeroDimension,
  brokenStream,
  streamInThreeIdats,
  unreadableFirstPartPage,
  firstPartPageAs,
  unreadableFirstPartPageHold,
  saidByA06,
  M12I_WRITTEN,
  coversTheStage,
  pagesOffDiskHold,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const atlasPageFileMutants: Mutant[] = [
  {
    name: 'M12_page_png_not_on_disk',
    origin: 'a shipped skeleton.atlas once declared a page that never existed on disk',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(firstPageLine(a.atlasText), '../nope_not_here.png') }),
    // The document's first page under the same name (issue #1025).
    twin: {
      forge: (doc) => {
        (doc as any).pages[0].name = '../nope_not_here.png';
      },
    },
  },
  // ─── a page file not on disk is named once, and read by nobody (issue #1055) ───
  //
  // M12's break, asked of the two rules that read a page's FILE beside the one
  // whose subject the file is. Until #1055 both walked past a page they could
  // not open and printed PASS. Now A17 names the file and is the report's
  // only red line about it; A06 and A19 SKIP, naming what they did not read.
  // The page is chosen structurally — the first block that does not hold the
  // stage-covering base plate, so A19 has a part on it to have not read.
  {
    name: 'M12b_one_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin:
      'issue #1055: with a page file missing, A06\'s size clause and A19 walked past it and printed PASS over a page ' +
      'neither had opened',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => {
      const base = coversTheStage(a.atlasText);
      let first = true;
      const off = atlasWithPagesOffDisk(a.atlasText, (block) => {
        if (!first || base(block)) return false;
        first = false;
        return true;
      });
      return { ...a, atlasText: off.atlasText };
    },
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `the size of 1 of the ${pages} page(s) the atlas declares was not measured — "${moved[0]}"`,
        `1 of the ${withParts} page(s) carrying a part were not read — "${moved[0]}"`,
      );
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12c_every_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin: 'issue #1055: with every page file missing, A19 printed PASS having read nothing at all',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: atlasWithPagesOffDisk(a.atlasText, () => true).atlasText }),
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `none of the ${pages} page file(s) the atlas declares is on disk`,
        `none of the ${withParts} page file(s) carrying a part is on disk`,
      );
    },
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page file on disk and not a PNG is named once, by A06 (issue #1064) ───
  //
  // #1055's rule, asked of the other way a page goes unread. The file is
  // there, so A17 passes; A06, whose subject the file's readability is, FAILs
  // naming it; and A19, which used to add a second FAIL about the same file
  // (#732's `not measured … belongs to A06`), SKIPs naming the page and
  // pointing at A06. The page is chosen as M12b's is — the first block that
  // does not hold the stage-covering base plate — so A19 has a part on it.
  {
    name: 'M12d_one_page_file_that_is_not_a_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a page whose file is text was named by A06\'s refusal and again by A19\'s "not measured" FAIL — ' +
      'two red lines about one file',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'text', notAPng).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'text'),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12e_one_page_file_that_is_a_truncated_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a PNG cut inside its pixel data was named by A06 ("is a truncated PNG") and again by A19 — the ' +
      'header intact, so the cut is the one the old length floor passed (#732)',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'cut', cutInsideFirstIdat).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'cut'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose IHDR states a dimension of 0 is unreadable, and A06's (issue #1073) ───
  //
  // `pngProblem` accepted it, so A06 printed its grid sentence over a ratio of
  // 0.0000 and A19 a "not measured" line once per region on the page. The
  // reader refuses it now, and the page takes #1064's route: one A06 line
  // naming the file and the dimension, A19 SKIPping over it.
  {
    name: 'M12f_one_page_file_whose_ihdr_width_is_0_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1073: a page whose IHDR stated a width of 0 was read as a PNG of the wrong size — A06\'s grid sentence ' +
      'at 0.0000 and A19\'s "not measured" once per region',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'w0', zeroDimension(0)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'w0'), report, ': its width is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12g_one_page_file_whose_ihdr_height_is_0_is_named_by_A06_alone_and_A19_skips',
    origin: 'issue #1073: the same with the height, the other field the format requires to be at least 1',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'h0', zeroDimension(1)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'h0'), report, ': its height is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose image data does not decode is A06's too (issue #1074) ───
  //
  // The chunk walk intact, the compressed stream broken past its first half.
  // A06 read the header only and PASSED; A19 alone named the file, as
  // `threw: cannot decode PNG …`. A06 now asks the decoder's refusing half and
  // names it in a sentence carrying the decoder's own words; A19 SKIPs.
  {
    name: 'M12h_one_page_file_whose_compressed_stream_is_broken_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1074: a page with an intact header over a broken zlib stream passed A06 and was named only by A19\'s ' +
      'thrown decode error — a stack message as the detail',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'zlib', brokenStream).atlasText }),
    holds: (report, broken) =>
      saidByA06(unreadableFirstPartPageHold(report, broken, 'zlib'), report, 'image data cannot be decoded: the decoder stops with "'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12i_a_page_whose_compressed_stream_is_cut_into_three_idat_chunks_is_accepted',
    origin:
      'issue #1074\'s tolerance: the stream is the concatenation of every IDAT, so the same image re-cut into three ' +
      'chunks is a legal file, and a stream check that inflated one chunk alone would refuse it',
    expect: null,
    mutate: (a, atlasDir) => {
      const { atlasText, moved } = firstPartPageAs(a, atlasDir, 'three_idats', streamInThreeIdats);
      M12I_WRITTEN.splice(0, M12I_WRITTEN.length, ...moved.map((name) => resolve(atlasDir, name)));
      return { ...a, atlasText };
    },
    holds: (report) => {
      const verdicts = ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A19_OVERLAY_PNGS_HAVE_ALPHA'].map((code) => [code.slice(0, 3), report.passed.includes(code)] as const);
      const idats = M12I_WRITTEN.map((path) => pngChunks(readFileSync(path)).filter((c) => c.type === 'IDAT').length);
      return {
        held: M12I_WRITTEN.length === 1 && idats.every((n) => n === 3) && verdicts.every(([, passed]) => passed),
        read: `${M12I_WRITTEN.length} page(s) re-cut, into [${idats.join(', ')}] IDAT chunk(s); ${verdicts.map(([code, passed]) => `${code} ${passed ? 'PASS' : 'not PASS'}`).join(', ')}`,
      };
    },
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
