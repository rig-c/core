import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reportTagsNamedIn } from './prose.ts';
import { type Gallery } from './population.ts';

export function checkIndexTags(gallery: Gallery): void {
  const { galleryRoot, vocabulary, say, runCount } = gallery;

  // --- GT04: the vocabulary the gallery index NAMES, against the derived one --
  //
  // 🔒 `gallery/README.md` documents this convention, and documenting it means
  // writing the tag list down by hand while the scanner COLLECTS it from the
  // runs. That is this issue's own defect one turn later, in a file this suite
  // reads: the day `cli.ts` prints a new tag at the gutter the code learns it
  // and the paragraph does not. So the prose is derived too.
  //
  // The locator is a paragraph rather than a line, because the sentence wraps —
  // and it reports how many paragraphs it matched, because a locator that
  // silently matched none would compare an empty set against an empty set and
  // call the tree clean. Both directions are probed below: a tag the runs print
  // that the prose omits, a tag the prose names that no run prints, and the
  // reworded sentence that takes the locator to zero.
  {
    const index = existsSync(join(galleryRoot, 'README.md'))
      ? readFileSync(join(galleryRoot, 'README.md'), 'utf8')
      : '';
    const named = reportTagsNamedIn(index);
    const derived = [...vocabulary].sort();
    const disagree = (prose: string[], tags: string[]): string[] => [
      ...tags
        .filter((tag) => !prose.includes(tag))
        .map((tag) => `the runs print \`${tag}\` at the gutter and gallery/README.md does not name it`),
      ...prose
        .filter((tag) => !tags.includes(tag))
        .map((tag) => `gallery/README.md names \`${tag}\` as a report tag and no run prints one`),
    ];
    const faults = [
      ...(named.paragraphs === 1
        ? []
        : [`${named.paragraphs} paragraph(s) of gallery/README.md define a "report tag"; the locator needs exactly one`]),
      ...(named.tags.length >= 5 ? [] : [`the locator read ${named.tags.length} tag name(s) out of that paragraph`]),
      ...disagree(named.tags, derived),
    ];
    // A name nothing in the tree carries, so neither probe can pass by accident.
    const INVENTED = 'NOSUCHTAG';
    // ⚠️ Each probe asks whether the INJECTED name was faulted, not whether
    // anything was — issue #491, the same shape as the plant clauses two cases
    // up and a spelling neither of that sweep's rules reached, because the list
    // here is neither called `faults` nor produced by a rescan. A prose/runs
    // disagreement standing in the tree satisfies `length > 0` whatever the
    // injection did, so the red-first half of this case switches itself off on
    // exactly the run the case goes red. Measured with one invented tag added
    // to the prose side and the injected name replaced by one both sides
    // already carry: the absolute form left both probes silent, and this form
    // names both.
    const probes = [
      ...(disagree(named.tags, [...derived, INVENTED]).some((fault) => fault.includes(INVENTED))
        ? []
        : ['a tag the runs print and the prose omits was not faulted']),
      ...(disagree([...named.tags, INVENTED], derived).some((fault) => fault.includes(INVENTED))
        ? []
        : ['a tag the prose names and no run prints was not faulted']),
      ...(reportTagsNamedIn(index.replace(/report tag/gi, 'report label')).paragraphs === 0
        ? []
        : ['the locator still found its paragraph after the phrase it keys on was reworded away']),
    ];
    say(
      'GT04_THE_REPORT_TAGS_GALLERY_README_NAMES_ARE_THE_ONES_THE_RUNS_PRINT',
      faults.length === 0 && probes.length === 0 && derived.length > 0,
      faults.length === 0 && probes.length === 0
        ? `gallery/README.md's one "report tag" paragraph names ${named.tags.length} tag(s) — ` +
          `${named.tags.map((tag) => `\`${tag}\``).join(', ')} — and that is exactly the gutter vocabulary the ` +
          `${runCount} stated run(s) print; red-first both ways, plus the reworded sentence that takes the ` +
          'locator to zero paragraphs'
        : [...faults, ...probes].join('\n          '),
      'the paragraph that explains this gate would otherwise be the next thing it fails to cover: the scanner ' +
        'collects the vocabulary and the prose spells it out, so a new report tag teaches the code and leaves ' +
        'the documentation wrong. That is #360 exactly, one surface further in',
    );
  }
}
