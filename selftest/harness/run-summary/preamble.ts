import { BUN_YAML } from '../../suites/currency.ts';

export type SummaryCount = (key: string) => number;

export interface SummaryPreambleArgs {
  diffBad: number | null;
  checkBad: number | null;
  boneDistBad: number | null;
  meshRungBad: number | null;
  meshCheckBad: number | null;
  launcherBad: number | null;
  docsQuotes: { holes: number };
}

export function buildSummaryPreamble(
  n: SummaryCount,
  {
    diffBad,
    checkBad,
    boneDistBad,
    meshRungBad,
    meshCheckBad,
    launcherBad,
    docsQuotes,
  }: SummaryPreambleArgs,
) {
  const corpus =
    diffBad === null || checkBad === null || boneDistBad === null
      ? '\n  ⚠️ The example corpus is absent, so the ' +
        [diffBad === null ? 'diff' : null, boneDistBad === null ? 'bonedist' : null, checkBad === null ? 'check' : null]
          .filter(Boolean)
          .join(', ') +
        ' self-checks did NOT run — this run does not cover them. `bun run fetch-examples` gets them.'
      : `, + ${n('diff/identity')} diff identity controls (name-matched, name-agnostic and reported, over a ` +
        'mesh-free fixture, a mesh-carrying one, a slider probe built from gallery/look and spineboy-pro)' +
        `, + ${n('diff/measure')} diff measure controls, ` +
        '+ ' + n('check') + ' check controls (frames-only reads, a faithful ' +
        'transcription, a time-reversed one, a framing invariant to transparent margins, a scale difference ' +
        "the framing names, the frames' own box used when the candidate lands in it and refused when it does " +
        "not, one offset shot that must not move another shot's numbers, one bloated sprite that must " +
        'lower the union mean, raise the figure over the reference’s own pixels, and be named as overdraw, ' +
        'one offset bone CHAIN that must be blamed while its neighbour and a faithful build stay on the floor, ' +
        'a constant framing pixel that must be taken out of the figure on a displaced silhouette and ' +
        'invented on neither a faithful nor a bodily moved one, a defect between two committed stills that ' +
        'must be loud on the contact sheet holding the frames between them while a sheet that is not a grid of ' +
        "those frames is refused by name, a silhouette spread that must NOT cost the frames' own box while a rig " +
        'at other units and a rig somewhere else still do, a rotated and trimmed repack of the same texels that ' +
        'must leave every world vertex where it was and every graded figure to the decimal — where loading it as ' +
        "the candidate's own atlas moves them by 234 MAE — and the texture resampling attributed under a bound the " +
        "decomposition obeys as arithmetic, with the candidate's own atlas reporting a floor of exactly nothing)" +
        // Not conditional on `boneDistBad`: reaching here already required all
        // three suites to have run, so the empty arm was unreachable (#374).
        `, + ${n('bonedist')} stage-3 bonedist controls (one file against itself at exactly zero, a translated ` +
        'leaf bone that moves position and nothing else, the same bone turned 30° that reads 30° and moves the ' +
        'matrix but not the scale, and a renamed bone that is named as unmatched under `identity` and returns to ' +
        'exactly zero under a supplied correspondence)';
  const generations =
    ', + ' + n('generation') + ' generation controls (issue #706 item 1 — which Spine generation a `skeleton.spine` ' +
    'string names, which is one question asked in two places: `A16` decides whether an emitted file is on the 4.3 ' +
    'line, and `ingest` decides whether it can honestly claim to have read a file somebody else wrote. Two regexes ' +
    'would answer it two ways, so there is one reader and these are its controls: the nine strings shipped data ' +
    'actually carries, each named as the generation whose runtime loads it; ten strings no generation matches, ' +
    'every one of them null rather than the nearest, which is the rule a catalog broke by rounding 19 files ' +
    'labelled 3.8.99 up to the runtime that posed them as NaN; the down-exports read as their LEADING token rather ' +
    'than the editor that wrote them, with the chains that do not descend refused; `A16`\'s verdict and its ' +
    'sentence measured through a real gate rather than through the function that now produces them; and the set ' +
    'that assertion accepted BEFORE any of this, held against the regex it used to be — the last copy of which ' +
    'lives in this file for exactly that comparison, because a control reading the accepted set out of the thing ' +
    'it checks would agree with it whatever it said)';
  const ingestRoundTrips =
    ', + ' + n('ingest') + ' ingest round-trip controls (issue #569 — the only gate here that compares an emitted file ' +
    'against a file rigc did not write: every rig this run builds is decompiled back into a rig spec and a motion ' +
    'spec and rebuilt, and the result has to be the skeleton it was read from, byte for byte. Twice per rig, ' +
    'because the two rebuilds are different code paths — through the pack the first build emitted, where the ' +
    'atlas comes back identical for free and the texture side is never touched; and through loose PNGs found by ' +
    'the name the decompiler derived for each attachment, where the atlas is rebuilt and the `path`/`image` ' +
    'inversion either lands on the right region or quietly does not. The atlas is held to a MULTISET of region ' +
    'blocks rather than to bytes, and the weakening is measured rather than assumed: the page ORDER is in no ' +
    'field of the skeleton, and the rebuilds that come back permuted are the positive control for saying so. ' +
    'Then the coverage question a list kept by hand cannot answer — every construct `src/ingest.ts` has a branch ' +
    'for, against the census of what the run actually built, which is why a coverage probe carries the bounding ' +
    'box, clipping polygon, transform constraint, second skin, drawOrder, events, shear and physics/slider/path-' +
    'mix timelines the tree\'s own rigs reach none of. Two mutants — a bone field dropped, a timeline family ' +
    'dropped — each with its own mutation count beside it, because a plant with nothing to delete passes while ' +
    'checking nothing, and the `inherit` this suite was first asked to drop is exactly that plant on this tree. ' +
    'Then the two values that are not in a skeleton at all: the stage, refused by name without one and recorded ' +
    'as a JUDGEMENT with one, three-sided so that accepting the caller\'s number silently is the state that ' +
    'fails; and the duration, checked against the largest key time in the source, beside the one number rigc ' +
    're-measures on purpose (`lengths`, #560) reported on a path rig and on no other. Then the physics group ' +
    'both ways, because the motion spec gained six of its timelines here (#593): every one the coverage probe ' +
    'keys comes back as a track carrying its own numbers and rebuilds byte for byte, the one public export that ' +
    'keys them ingests with no blocker at all — a HOLE rather than a pass when the corpus is not on disk — and a ' +
    'timeline name the PARSER itself falls through is still refused by name, which is what keeps the branch that ' +
    'is left from being one nobody has seen work. Ten constructs the spec ' +
    'format cannot hold planted into a correct skeleton and each required back as a named blocker, with the ' +
    'unplanted run as the other side. And the note, which is the one statement no gate can check for you — it ' +
    'says DECOMPILED, names its source and version, matches no clock, and two ingests of one skeleton are ' +
    'byte-identical. Last, the images directory a decompiled spec can carry itself (#595): a spec that carries ' +
    'it rebuilds with no --images on the command line and is byte-identical to the rebuild that was given one — ' +
    'an equality rather than a green build, because a path spelled at the wrong directory would build too — with ' +
    'the field-absent trip beside it refused by name at the spec\'s own directory, and the CLI half measured ' +
    'through a real invocation: the directory it was handed is where the written field resolves, `--art none` ' +
    'plus `--images` is refused rather than ignored, and the build hint it prints stops asking for the flag it ' +
    'just made unnecessary)';
  const loopSeam =
    ', + ' + n('loop-seam') + ' loop-seam controls (issue #337 — the four rows of that issue’s own table, two of which land on ' +
    'the duration and two of which do not; the landing rates named as the multiples of the duration’s reduced ' +
    'denominator rather than searched for; every loop-seam invocation the gallery READMEs ship being a ' +
    'measurement the tool will actually take, which is the case that would have caught the defect; and — ' +
    'issue #336 — the long pixel side of a frame set being the `--max` it was rendered at, which is what lets ' +
    'the report name the scale a reading is relative to instead of leaving it out)';
  const runTally =
    ', + ' + n('run-tally') + ' run-tally controls (issue #439 — this summary counting itself, since every number ' +
    'in it used to be written out twice, once as a floor and once as prose, and both spellings of one suite were ' +
    'stale at the same time and disagreed with each other. The counts are now taken off the case lines the suites ' +
    'print, so a suite that gains a case needs no edit here; the scanner is held two-sidedly against the lines ' +
    '`reportCase` actually emits and against every gutter word THIS run printed, because a scan that stops ' +
    'recognising a case line takes the whole count down without going red. Then the floor, one per suite and never ' +
    'on their sum: a suite that ran and measured nothing is named even when the total GREW around it, case lines ' +
    'printed outside every wrapped suite are named, a block over two sections or none is named, a suite that ' +
    'skipped in silence is named, and a summary asking for a suite this run does not have — or for one that ' +
    'measured nothing — is refused rather than answered with whatever the last edit left behind. Then the two ' +
    'issue #453 left standing. A suite may now be stated in PHASES, counted off the same case lines, and the ' +
    'phases of a suite are required to add up to the suite: two derived halves that do not are two hand-written ' +
    'numbers wearing a derivation, which is worse than the number they replaced. And the figure the scan above ' +
    'cannot see at all — one held in a constant, which reaches a clause opening through an interpolation and is ' +
    'therefore shaped exactly like a number the run produced — is refused by reading who else in this file reads ' +
    'that constant, a table and a mention in prose deliberately not counting as readers. Then the assertion issue ' +
    '#533 found underneath all of them: what a suite RETURNED, held to the FAIL lines it printed. The verdict this ' +
    'run exits on is the sum of those numbers and nothing had ever made the two records meet, so a guard handing ' +
    'back a hand-kept count for the controls it was skipping claimed failures the log never named — driven here ' +
    'both ways, over-counting and under-counting, through a real tally rather than over a table of blocks, since a ' +
    'table cannot see whether the wiring fills either number; and beside it the half that bites on a green run, ' +
    'where a suite whose value states no count at all is named rather than read as zero)';
  const gateHelpers =
    ', + ' + n('setup-mesh') + ' named setup mesh read controls (issue #1538)' +
    ', + ' + n('physics-parameters') + ' live named physics parameter override controls (issue #1541)' +
    ', + ' + n('runtime-poser') + ' runtime poser controls (issue #1591 — the in-place poser against the oracle at tolerance 0 on the gallery and a seeded population, a planted perturbation, a wrong-index binding and an omitted deform each caught, no allocation per frame, every refusal named)' +
    ', + ' + n('sheet') + ' sprite-sheet export controls (issue #1560)' +
    ', + ' + n('gate-helper') + ' controls over the helpers the gates themselves call (issue #499 — the guard ' +
    'inside the helper a control hands its verdict and its probe list to: a FALSE verdict over an EMPTY list is ' +
    'the signature of a detail derived from something other than the verdict, and the helper prints that by name ' +
    'instead of the clean sentence. The branch was exercised by two mutants while it was being written and by ' +
    'nothing that ran, which is this repository’s own definition of not a gate. Beside it the two cases that make ' +
    'asserting it mean anything — a non-empty list printing its rows, with the header only when a caller gives ' +
    'one, and an empty list under a TRUE verdict printing the clean sentence unchanged, header or no header — ' +
    'because a guard that fired on everything would be the same emptiness as one that fires on nothing. Then ' +
    'issue #506: what a plant RAISED as against what was already standing, the two marks measured against the ' +
    'four situations the plant clauses in this file present — subtraction exact in place and blind to a fault ' +
    'that only moved, attribution blind to a fault already standing at the same name, both of them satisfied ' +
    'separately over one plant that raised nothing at all — and a sweep of this file\'s own source, read as code, ' +
    'refusing every plant-miss row decided by comparing a fault list against a number)';
  const meshRung =
    meshRungBad === null
      ? '\n  ⚠️ `examples/6-arcs` is absent, so the mesh path was never drawn on real geometry in this run.'
      : `, + ${n('mesh-rung')} rung-6 mesh render${
          meshCheckBad === null ? '' : ', + ' + n('mesh-check') + ' rung-6 fidelity controls (4 mesh, 3 per-frame change)'
        }`;
  const launcher =
    launcherBad === null
      ? '\n  ⚠️ No `node` binary was found on PATH, so the packaged bin/rigc.cjs launcher (issue #220) was not ' +
        'exercised in this run.'
      : ', + ' + n('bin-launcher') + ' bin-launcher controls (`--version` and an unknown command match direct invocation, the exact ' +
        'message printed when Bun is missing from PATH, and a refusal run under Bun — 1.2.0\'s `spawnSync` included — arriving as the CLI\'s own exit 2)';
  const roundtripRefusals =
    ', + ' + n('editor-roundtrip') + ' editor-roundtrip refusal controls (issue #410 — the half of `tools/editor_roundtrip.ts` a machine ' +
    'with no editor can answer for, which is the half that had never run: a missing editor refused by the path ' +
    'it looked at, the Spine TRIAL refused by all three names on disk — its executable, its bundle and the ' +
    "CFBundleName that bundle declares — and by that declaration ALONE when both names are innocent, neither " +
    'stub having been started, because the trial does not fail cleanly but hangs; the trial refused again on a ' +
    'path with nothing in it by the banner it prints about itself, which is the only signal a platform whose ' +
    'trial layout nobody here has seen would have; and — the case the other five are worthless without — an ' +
    'ordinary editor at an unfamiliar path NOT refused, run, and failing on what it actually did wrong, because ' +
    '`--editor` exists for that caller and a suite of nothing but refusals would pass a tool that refuses ' +
    'everything. Then the clause both messages were missing: `--exported`, the measurement that needs no editor, ' +
    'named in the two refusals printed at exactly the moment somebody needs it. And, over that same route, the ' +
    'measuring half itself on a rig with nothing to draw (issue #621): a boundingbox-only build round-tripped ' +
    'whole, where both sides refuse and step 5 quotes each renderer and reports a SKIP by name rather than a bare ' +
    'exit code; the same refusal on ONE side only, which is the loss the trip exists to find and stays red; and ' +
    'a skin the export does not declare, whose two children exit on the same code as the refusal and carry none ' +
    'of its words, so the code alone can never be the signal. And what step 0 keeps of the editor\'s ' +
    '`--version` (issue #1077): the one `Spine <x.y.z>` line, in the report and the log, and none of the lines ' +
    'around it — the measured shape puts the licensee\'s name and e-mail in the tail the tool used to print — ' +
    'with the absence of that line named rather than filled with the tail; and what a failed import or export ' +
    'quotes of the editor (issue #1082): every line it printed, in order, except the licence line — one line on ' +
    'the measured failure, three in `--version`\'s shape, and never the error lines straight after it — whose ' +
    'place is named; and a build whose `skeleton.json` is not one JSON object (issue #1090) — not JSON, empty, ' +
    'a directory, `[]`, `null`, or a field the images check walks of the wrong kind — refused by its path and ' +
    'what was found there before the editor starts and with no stack, held against the bare parse planted back ' +
    'into a copy of the tool, and a skeleton `rigc build` wrote still reaching the editor; and the build\'s atlas ' +
    'and an `--exported` file read before the editor as well (issue #1107) — no atlas, an atlas that is a ' +
    'directory, a page named by path, an `--exported` file that is not one JSON object — each refused by name ' +
    'before the stub starts, held against the late reads planted back, and a readable pair still reaching the ' +
    'editor and, as `--exported`, step 6 on the very bytes it holds)';
  const shippedDocs =
    ", + " + n('shipped-doc') + " shipped-doc link controls (issue #333 — every relative link in every `.md` the `files` allowlist " +
    'ships, plus the README npm forces in beside it, resolving to a path that ALSO ships: the class found three ' +
    'times before anything checked for it, where the repository is the one place a link into `bench/`, `gallery/` ' +
    'or `selftest.ts` still works and `node_modules/rig-c/` is where it does not. Markdown links, reference ' +
    "definitions and inline HTML `src`/`href` all read — the README's images are HTML — with the shipped set " +
    'expanded from `files` rather than guessed, and the whole derivation asserted first, because a link regex ' +
    'that matched nothing would otherwise report a clean tree)';
  const currency =
    ', + ' + n('currency') + ' currency controls (issue #360 — every tally, gate version, `Worked case` cell, assertion name and ' +
    'installed path a SHIPPED or LANDING doc states about the tool, derived from the tool rather than listed ' +
    'beside it: the registry and profile counts off `src/validate.ts`, the renderer / archetype split and the ' +
    'roster BY NAME off a live `validate()` report whose own floor is that it reached every assertion, the ' +
    'current gate off `docs/GATE.md`\'s header, a worked case off the gallery\'s motion specs, and the installed ' +
    'paths off `files`. Fenced and inline code are not prose — with one named exception, the summary line ' +
    '`reportLines` itself formats, which is where a stale roster was quoted back at the reader — a document ' +
    'whose statements are a dated snapshot declares it in its header and drops out, and the scanner is held ' +
    'against the eleven rows this gate was built from, each required to fault in its stale spelling and to come ' +
    'back clean in its repaired one. Then the same defect on two surfaces no gate reached: the files CLAUDE.md ' +
    'ALLOWS to link spine-core against the files that do — a rule whose own sentence says an unnamed exception ' +
    'is how a rule erodes, and which had eroded that way (#379), red-first on a planted value import in ' +
    '`src/compile.ts` (the negative clause nothing had ever asserted), on a name left behind after its file ' +
    'stops linking, and green on a TYPE-only import, which compiles to nothing and cannot pose anything; and ' +
    "the profile counts in the CLI's own help (#373), which said 20 / 36 / 14 while the tool ran 25 / 40 / 15 " +
    'and are now compared against a LIVE report\'s own PROF lines rather than against the counting function the ' +
    'help itself calls, red-first both on the stale literals replanted and on a reworded line the pattern stops ' +
    'matching, because a scan that goes silent is the one failure a tally gate cannot afford. Then the two ' +
    'enumerations of a derived set that no gate reached at all: every index table in the tree against the gallery ' +
    'the run compiles — set equality in both directions plus the count word in the heading over it, after the front ' +
    'page indexed one example short and left the only `slider` rig unnamed (#520) — with the constraint kinds a rig ' +
    'declares held to the `Stars` cell beside it, one direction only and the measurement for why in the case\'s own ' +
    'words; and the modules `src/` reaches outside itself against `CLAUDE.md`\'s bullet, whose verdict is ' +
    'deliberately NOT the equality above, because a doctrine naming every `files` entry is the defect rather than ' +
    'the repair (#524, #516) — carrying the clause nothing had ever checked, that `files` ships every module ' +
    '`src/` reaches. Then the post-publish confirmation (#563), which is the same question about a surface that ' +
    'had none: the wait that used to sit in a `release.yml` `run:` body, where nothing could ever fire it, driven ' +
    'here against fake registries on `PATH` — one serving nothing, one serving the version and unable to hand ' +
    'over its tarball — because a version the registry has not finished processing says nothing about the ' +
    'package and must not leave the red a broken artifact leaves; and the workflow and RELEASING.md held to what ' +
    'those two runs printed, the publish job read structurally rather than by step name, so a dispatched re-run ' +
    'of a confirmation cannot reach it)' +
    // issue #1482: on a Bun with no `Bun.YAML` the workflow-reading controls each printed a SKIP and a HOLE, and the
    // summary repeats it — they are not among the figure above and were not checked.
    (BUN_YAML === null
      ? `\n  ⚠️ Bun.YAML is absent on Bun ${Bun.version}: every currency control that reads the workflows as YAML ` +
        'was reported as a SKIP and a HOLE by name rather than checked. A Bun that has Bun.YAML checks them.'
      : '');
  const skillSurface =
    ', + ' + n('agent-skill') + ' agent-skill controls (issue #366 — the surface an agent discovers rigc through: every `skills/*/SKILL.md` ' +
    'carrying the frontmatter the Agent Skills specification requires (a `name` equal to its directory, a ' +
    '`description` inside its bound, the block opened on line 1 and closed), every relative link in a skill and every ' +
    'path in `.claude-plugin/plugin.json` and `marketplace.json` resolving to something in the repository, and the two ' +
    "manifests naming one plugin whose entry skill exists and whose `version`, if one is ever written, is `package.json`'s; " +
    'the derivation asserted first, and the same reader held against three planted surfaces that have to fault in ' +
    'every way it knows and one clean surface that has to fault in none)';
  const galleryTranscripts =
    ", + " + n('gallery-transcript') + " gallery-transcript controls (issue #415 — the currency gate on the surface this project's audience " +
    'actually reads: every fenced block a `gallery/*/README.md` QUOTES the tool as printing, held to a contiguous ' +
    'run of the output of a command that README states. The blocks are found by the two things a rigc report ' +
    'names a record with — the tag at its own gutter, and, for the sections that are a tree rather than a gutter, ' +
    'the field a record head names itself with, which is an interior node of that tree and never one of its ' +
    'figures (issue #422). Both vocabularies are collected from the runs rather than listed here; the pool is the ' +
    'commands each README names, one subprocess each, because those lines come out of `cli.ts` and reading them ' +
    'out of the library instead would be the report agreeing with the report — which is exactly what #412 changed ' +
    'and nothing noticed, twice in one night. The derivation is asserted first, since a renamed tag would take ' +
    'every block anchored on it out of the scan at once and leave a clean tree; a block no run can reproduce ' +
    'declares itself with a reason and is reported so the declared set cannot grow quietly; and the scanner is ' +
    'planted on every block it verifies — a figure bumped, an interior line dropped, a suffix appended, a ' +
    'reproducing block declared away, a declaration with no reason — each required to fault. And the last ' +
    'control is that gate turned on its own documentation: the paragraph in `gallery/README.md` that names ' +
    'the tag vocabulary is compared against the vocabulary the runs actually print, red-first in both ' +
    'directions and on the reworded sentence that would take its locator silently to zero. Issue #429 added ' +
    'the half none of that reached — a quoted REFUSAL, which has no gutter tag to anchor on and is printed by ' +
    'no command a README states, because making one needs a spec authored to be refused. Such a block states ' +
    'the edit instead, in a grammar with no path and no shell in it: one gallery example, one of its two spec ' +
    'files, one literal replace-all, `build`. The comparison is UNWRAPPED, because rigc prints a refusal on ' +
    'one line and every README wraps it differently, and it is equality rather than prefix so that an ' +
    'abridged quote faults. The vocabulary a refusal announces itself with is derived from those runs too — ' +
    'the error head at column 0, and the gutter tags a refusal run prints that no green run does — so a block ' +
    'that opens on one and carries no recipe is a fault rather than an escape)';
  const docsTranscripts =
    ', + ' + n('docs-transcript') + ' docs-transcript controls (issue #468 — the same question one surface over, on ' +
    'the pages an agent is sent to before it has seen a rig. The population is every plain fenced block of a ' +
    'tracked markdown file outside `gallery/`, anchored by the same two rules and through the same functions, ' +
    'plus the two structures that carry no data — a section rule and a report header — and a block that opens ' +
    'the way only rigc\'s output opens is COUNTED by that shape even where nothing anchors it, so no transcript ' +
    'leaves the population in silence (issue #887); the pool is every rigc invocation each page states in a ' +
    'fence that carries an info string, with `--out` redirected into the round and nothing else touched — except ' +
    'on a page with a `setup` fence, whose four permitted statements the runner executes itself, in an overlay ' +
    'of the round\'s own that its invocations then run in, and whose printed paths compare under one ' +
    'token-leading `…/`. What each block gets is one of four things that never ' +
    'share a bucket — verified, declared, a HOLE, or unreachable WITH ITS REASON PRINTED — because the ruling ' +
    'this card was reopened to reverse was a classification that read "currently failing" as "not reachable". ' +
    'The coverage is the finding and it is published rather than implied: a fraction of what `docs/` fences is ' +
    'reachable, and the floor states how big that fraction is. Issue #482 then closed the rule this gate had to ' +
    'open without: the four blocks that opened on a line a real run prints and then diverged — an abridged ' +
    '`MEMBER` record, an abridged `deform` rollup, four verdict lines assembled from two runs and an invented ' +
    'FAIL, and the same `MEMBER` record with its derivation cut — now declare it in a line that RENDERS, so ' +
    "GT02's rule crosses: anchored, COMPARED and diverging with nothing declared is a fault. The scope is the " +
    'measurement, not the wording — a block whose own first line no run prints was never compared against ' +
    'anything, and a rule reaching those would open by demanding a repair of every illustration in the guide, ' +
    'so one value decides both the printed reason and the fault and a plant that sends a first line adrift has ' +
    'to stay silent. ⚠️ What the counted floor is still the only witness of is that silence: a block whose ' +
    'anchor drifts leaves the verified set with nothing laid against it. Every verified block is planted on ' +
    'three ways to make it stale — each of which must also FAULT where it left the first line alone — plus two ' +
    'that would turn the declaration marker into a bypass, and every declared block has its declaration taken ' +
    'off and must go red by name. The landed run records under `bench/runs/` are excluded by one rendered ' +
    'marker line in that directory\'s own README, in the family the tree already has three of, and it is held ' +
    'two-sidedly: a marker with no reason, one below its header, and one over a subtree holding no anchored ' +
    'block each fault, while taking it off has to bring back exactly what it sealed and fault nothing)' +
    (docsQuotes.holes === 0
      ? ''
      : `\n  ⚠️ ${docsQuotes.holes} anchored block(s) in the tracked docs were reported as a HOLE rather than ` +
        'checked, because the commands their pages state read material this repository fetches rather than ' +
        'tracking. `bun run fetch-examples` gets it.');
  const docScripts =
    ', + ' + n('doc-script') + ' doc-script controls (issue #477 — the two gates above read what a page QUOTES and ' +
    'what a page SAYS ABOUT the tool; this one RUNS what a page states. `docs/FACE.md` §9.2 ships two `bun -e` ' +
    'scripts that write a variant motion spec, and one of them stopped writing an inverted band the day #375 ' +
    'renumbered the mesh, staying green for a week because a `vertices` run is positional and scattered shifts ' +
    'are a legal deform. The population is derived from `git ls-files` down to a script whose fence also states ' +
    'the rigc command that reads its product, and every script that falls out of that carries the reason — ' +
    'material the repository does not have, no product under a name the page spells, no command beside it — ' +
    'because a population this thin, with only a few of its scripts runnable, has to be visible rather than ' +
    'implied — the counts are the run\'s own and are printed beside it (issue #634). ' +
    'The claim is a VERDICT and never a figure: a fence labels a script `(a)`, a table on the page opens a ' +
    "column on `(a)`, and a row naming one assertion states that assertion's verdict in it, which is compared " +
    "against the run's own gutter line — with the tool's emit rule under it, read off the exit status and the " +
    '`--out` together so "refused, and nothing written" is measured rather than repeated. The derivation is ' +
    'asserted first, since five separate steps stand between a document and a claim and any one of them ' +
    'emptying would leave a clean tree; and the runner is planted on every script it verifies — each verdict ' +
    "flipped, each script's write dropped, and the products rotated so each build reads what its neighbour " +
    "wrote — while taking a script's LABEL off must fault NOTHING and drop it silently, which is the one the " +
    'floor exists for. Issue #479 adds the half that comparison cannot reach: a verdict claim is falsifiable only ' +
    "where a page's verdict differs from the build a script would produce doing nothing, so a script that goes " +
    'QUIET is caught and one that stays GREEN while doing something else is not. Every script whose PRODUCT is a ' +
    '`vertices` run — a property of the artifact, so the population is derived rather than picked out of the ' +
    'comment that states it — is run again against a rig renumbered every way `checkHullOrder` leaves open, which ' +
    'is the dihedral maps of the outline walk times any permutation of the interior that rule says nothing about, ' +
    'each one re-asked of that rule and rebuilt green through the command its own page states. The two sides are ' +
    'measured together: the script must write the same geometry after un-permuting while the run it wrote has ' +
    'visibly moved at its own positions, and a product replayed at fixed positions whatever the rig says must ' +
    'fault under every one of them)';

  return {
    corpus,
    generations,
    ingestRoundTrips,
    loopSeam,
    runTally,
    gateHelpers,
    meshRung,
    launcher,
    roundtripRefusals,
    shippedDocs,
    currency,
    skillSurface,
    galleryTranscripts,
    docsTranscripts,
    docScripts,
  };
}

export type SummaryPreamble = ReturnType<typeof buildSummaryPreamble>;
