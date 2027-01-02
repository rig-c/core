import type { SummaryCount, SummaryPreamble } from './preamble.ts';

export interface SummaryBodyBArgs {
  preamble: SummaryPreamble;
  atlasReaderBad: number | null;
  emitHashesBad: number | null;
  renderHashesBad: number | null;
  modelBones: { gateHole: boolean };
  modelVertices: { gateHole: boolean };
  modelRecords: { gateHole: boolean };
  modelAnimations: { gateHole: boolean };
  modelDocumentRun: { gateHole: boolean };
  gallery: { examples: number };
  cuts: { cuts: number };
}

export function summaryBodyPartB(
  n: SummaryCount,
  {
    preamble: {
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
    },
    atlasReaderBad,
    emitHashesBad,
    renderHashesBad,
    modelBones,
    modelVertices,
    modelRecords,
    modelAnimations,
    modelDocumentRun,
    gallery,
    cuts,
  }: SummaryBodyBArgs,
): string {
  return (
      '+ ' + n('cli') + ' cli ergonomics controls (a scale key reporting its own x·y area factor beside the caveat that it is a reading and never a rule — the volume an animator asks about, which `explain` printed for the DEFORM spelling of squash and stretch and not for the scale spelling the guide recommends first — plus unknown command, bare invocation, `build --help`, `help <command>` as `<command> --help` on both entries, ' +
      '`--version`, `-v`, and the profile default in both directions — art only renderer policy objects to ' +
      'builds green with no flag and is refused by every rule under `--profile rig-play`, and the MESH report line ' +
      "quoting the rig's own triangle budget with the hole its outline encloses, or saying no budget is declared " +
      'while still reporting an authored coverage; plus the two halves of what the help says about a flag, held ' +
      'together by reading it rather than by naming one — every switch printed with no `<value>` column accepted ' +
      'bare, and every flag printed with one still refused when it is given none, which is the refusal that keeps ' +
      'the first from being satisfied by inferring switches from the next argument)' +
      `${launcher.startsWith(',') ? launcher : ''}` +
      roundtripRefusals +
      shippedDocs +
      skillSurface +
      currency +
      galleryTranscripts +
      docsTranscripts +
      docScripts +
      ', + ' + n('see-it') + ' see-it controls (a rig built from indexed+tRNS art and then RENDERED — issue #226 — its frame series, ' +
      'sidecar-declared frame size, motion between two of the frames, the decoder expanding palettes and greyscale ' +
      'to RGBA while still refusing a colour type that is not one, a preview embedding the skeleton, the atlas and ' +
      'one data URI per page under the names the player asks for, the player referenced rather than vendored, both ' +
      'commands in the help, and a misspelled --animation refused by name)' +
      ', + ' + n('geometry-export') + ' geometry-export controls (issue #864 — `render --geometry`, the numbers a frame ' +
      'set was drawn from: at a deform key\'s own time the export holds the vertices the deform survey posed, to two ' +
      'float32 half-ulps; the setup entry is the rest table bit for bit and every bone composes its parent\'s world ' +
      'with its own setup local; a region on a rotating bone is still in that bone\'s frame; two exports are byte-' +
      'identical and leave every other file a plain render writes unchanged; an unknown animation and a slot subset ' +
      'are refused by name with nothing written; the stretch formula AUTHORING §8 states, run off the parsed file ' +
      'alone, finds the triangle a closed form predicts and reads exactly 1 where nothing deforms; and a pose that is ' +
      'not finite is refused rather than written as null — and, since #873, refused by the framing as well, so plain ' +
      '`render`, `render --geometry`, `check` and the library export name one planted setup bone, one leaf beside ' +
      'finite bones and one key in the same sentence with nothing written, while a skeleton that draws nothing still ' +
      'says "posed no drawable attachment")' +
      ', + ' + n('parallax') + ' parallax geometry controls (issue #1662), + ' + n('extremes') + ' extremes controls (issue #1632: original vertex pairs, independent local channel extrema, alpha-aware diffs and native panels on both posers)' +
      ', + ' + n('pose') + ' pose controls (a rig rendered at a chosen scale and its placements read back out of the picture ' +
      'within a pixel, a degree and 8% — one PNG posed twice reported as TWO placements rather than picked ' +
      "between, a round part's rotation reported as free where nothing else is, a foreign part / a part the " +
      'canvas cannot hold / an all-transparent part each refused by their own reason, an occluded part whose ' +
      'residual rises while its placement does not move, a knocked-out ground read the same as a flat one, the ' +
      'declared scale window honoured in both directions, the command writing its JSON while a mistyped ' +
      'directory is refused by name, the same picture read twice reporting the same numbers rather than ' +
      'nearly the same ones — the objective divides since #306 — no polish ending on a worse residual than it ' +
      'started from, read through a trace that changes nothing it reports and whose coarse row is the field each seed was picked from, and the four floor-grid trials #865\'s ' +
      'finer grid lost to the refinement each placed at its truth — three polishes let out of a scale–position ' +
      'valley by a half-rung escape up, and a shin whose truth ranked past the old twelve read off its trace as ' +
      'carried to the answer — with the escaping trial read twice to the same bytes — and MOTION.md §6\'s ' +
      'stationary post, rebuilt from the page\'s own bytes, placed where the old search found it by the quarter-rung ' +
      'escape a half rung stepped over, read twice to the same bytes as well)' +
      ', + ' + n('pose-oracle') + ' pose-oracle controls (issue #909 — `tools/pose_oracle.ts`, the exam\'s pose oracle ' +
      'promoted into the tree as the document a second dumper has to be able to write: two dumps of one build equal to ' +
      'the byte under both physics modes, over every field the dump added; a dump against its twin IDENTICAL with exit ' +
      '0; one bone turned a degree in a copy of the build named first in every row by bone, animation and sample; a ' +
      'plant in each added field — a mesh vertex, the draw order, an event, a clip polygon and its end slot, a dark ' +
      'colour — named alone; the ill-conditioned rule reaching exactly the collapsed bone\'s subtree; six bad inputs ' +
      'refused with exit 2 and nothing written; stepped physics moving only what a physics constraint carries; and ' +
      'every public example\'s rigc rebuild posed against its export at the reading measured, with what the corpus ' +
      'cannot grade printed as a HOLE — or all of that last half a HOLE when the corpus is not fetched)' +
      ', + ' + n('local-adjust-context') + ' local-adjust context controls (issue #1540: current-entry time and identity after composition, unary compatibility and identical-history replay)' +
      ', + ' + n('core') + ' core controls (issue #925 — rigc\'s own core in `src/core/`, the second dumper of the pose ' +
      'oracle: `readModel` reading a built `rigc-compiled/1` document and refusing each plant by its path, two at ' +
      'once in one refusal; `dump --core` writing the setup bones twice to the byte, every block the core has not ' +
      'admitted `null` and named with its construct, a rig with a constraint left without setup bones naming its ' +
      'kinds, and bad inputs refused with exit 2; `compare` skipping by name a block one side leaves out, ' +
      'comparing nothing inside it and still naming a bone moved in a carried one, and refusing a block neither ' +
      'carries; the core importing nothing from the runtime and nothing impure, off the disk and through its value ' +
      'imports; and the gate\'s SKIP and REFUSED rows and the census held to a document counted by hand; then the ' +
      'equivalence, with the core\'s own evaluator: every recipe without a constraint posing its setup bones ' +
      'exactly as spine-core does, the rows with one skipped by construct, and what no row reaches printed as a ' +
      'HOLE; a hand-written probe posing all five inherit modes under turned, scaled, sheared and reflecting ' +
      'parents and the skin-required rule exactly as the runtime does; and one mode\'s sign flipped in a copy of ' +
      'the evaluator turning exactly the rows using it red; then the slots at the setup pose, issue #928: the reader ' +
      'holding colours, skins\' tables and sliders\' animations to what the writer writes and refusing every colour ' +
      'spelling whose reading is not a colour; every recipe posing its setup slots exactly as spine-core does, the ' +
      'ones with an ik, transform, path or physics constraint included, and a recipe whose slider keys a slot left ' +
      'out by name; a hand-written probe holding the skin rule, the names, the region paths and every byte of ' +
      'every channel to the runtime at tolerance zero; several skins on one placeholder shown to be the Spine ' +
      'file\'s order, which the model does not hold, and a disagreement left out by name; a slider shown to pose ' +
      'the slots its animation keys; and a channel misread and a wrong skin, each in a copy, turning exactly the ' +
      'rows using them red; then every drawn attachment\'s world vertices at the setup pose, issue #931: the reader ' +
      'holding every binding, link, clip end and region rectangle to what the writer writes; every recipe without ' +
      'a constraint posing its regions\' corners, its meshes\' vertices and its clipping polygons exactly as ' +
      'spine-core does, in its draw order, the skipped rows shown to move when posed off their hierarchy; a ' +
      'hand-written probe holding a mesh weighted over three sheared and reflecting bones, a trimmed region on a ' +
      'turned rectangle and a scaled page, a mirrored region, a sequence\'s setup frame, a linked mesh and both ' +
      'kinds of clip to the runtime at tolerance zero, with the double reading, the ignored trim and the first ' +
      'frame each named red and a null rectangle left out by name; and a scaled weight and rotated corners, each ' +
      'in a copy, turning exactly the rows using them red; then construct four, issue #936, every animation\'s bone and slot timelines at the ' +
      'oracle\'s sample times: the reader holding every key to the writer\'s channels and spellings and refusing ' +
      'what the runtime cannot apply; the Bézier shown to be the runtime\'s ten-piece polyline by forward ' +
      'differences over the numbers as stated, with every rejected reading held missing; the key search and each ' +
      'bone kind\'s rule, and each colour rule, read off spine-core\'s own dump and posed exactly; every bone and ' +
      'slot timeline kind on a hand-written probe at tolerance zero; every recipe\'s every animation posed exactly ' +
      'as spine-core does, on the grid and densely, the constrained rows\' bones skipped by construct and one of ' +
      'them shown to move; a handle moved, a sign flipped and the key search off by one each turning exactly the ' +
      'rows they move red; the sample blocks absent by name, matched by animation and timed by every timeline; ' +
      'the census held to a document counted by hand; and every kind and curve no row reaches a HOLE the probe ' +
      'covers; then construct five\'s first cut, issue #938, the update order and the ik and transform constraints: ' +
      'the reader holding each record and timeline to what the writer writes; the one- and two-bone solvers, the ' +
      'transform over every mapping and mode, the order over random rigs of several constraints and a world-space ' +
      'edit read back into local values each posed exactly as spine-core does at a ten-thousand-unit amplifier; the ' +
      'degenerate cases measured and an ik on the root refused where spine-core throws; the timelines at a sample ' +
      'time; every row declaring only ik and transform posed exactly on every block, the rest skipped naming the ' +
      'later kinds; a mix scaled, a bend flipped and two constraints swapped turning only rows using them red; ' +
      'every field no row reaches a HOLE a probe covers; and the census counted by hand)' +
      (emitHashesBad === null
        ? ''
        : ', + ' + n('emit-hashes') + ' emit-hashes controls (issue #914 — `tools/emit_hashes.ts`, the byte-identity ' +
          'instrument step 1 of #380 is gated by: two gallery rigs built twice through the CLI, at two work depths, ' +
          'hashing equal to the byte; one number moved in a spec copy named as the one recipe and the one file it ' +
          'changed; a refused build recorded as its exit code and named against its green twin; the tree\'s recipes ' +
          'covering every gallery rig and every fetched export with no finding; bad inputs refused with exit 2 ' +
          'and nothing written; and — issue #930 — the tracked gallery base byte-identical to what `base` writes on ' +
          'this tree, a hand-edited copy reading STALE, and a gallery build moved on purpose named by row, file and ' +
          'the one command that refreshes the base; and — issue #1093 — `tools/hull_ceiling.ts`, the polygon-packing ' +
          'ceiling: an opaque rectangle its own hull, contour and floor with one cleared texel separating the three, one ' +
          'opaque texel outside a hull separating the drawn floor from the raw count, and a transparent region named by ' +
          'page; a trimmed mesh hull read in the drawing and cut to the kept rectangle; a tracer that answers the ' +
          'rectangle named by region on a gallery rig; a mesh named past its key and a linked mesh in a second skin each ' +
          'reaching the region the runtime reaches, the key-only reading refused by name; one drawing at four turns ' +
          'reading the same in every column, its window equal to extractRegion\'s lift; and — issue #1157 — a region ' +
          'on a page with no alpha, and an `islands` and a `pinch` refusal on a page with alpha, each counted as its ' +
          'rectangle in the converted columns, the silhouette-for-refused arithmetic planted back read by its figure; ' +
          'and — issue #1140 — every tool that builds recipes, run by hand, removing the work directory it made on ' +
          'every exit path unless --keep-work)') +
      (renderHashesBad === null
        ? ''
        : ', + ' + n('render-hashes') + ' render-hashes controls (issue #965 — `tools/render_hashes.ts`, the render-identity ' +
          'instrument step 3 of #380 is gated by: two gallery rigs built and rendered twice, at two work depths, hashing ' +
          'equal to the byte over frames, sheets, geometry, the sidecar, the setup pose and the bone snapshots; one bone ' +
          'moved in a spec copy named as the one row; a refused build recorded unrendered and named against its green ' +
          'twin; bad inputs refused with exit 2 and nothing written; the tracked gallery base byte-identical to what ' +
          '`base` writes and holding PNG pixel hashes only; a gallery render moved on purpose named by row and the one ' +
          'command; a PNG re-encoded at another deflate level read as the same render while one moved channel is not; ' +
          'and — issue #1140 — a hand run removing the work directory it made on every exit path unless --keep-work)') +
      ', + ' + n('model-bones') + ' model-bones controls (issue #915 — the compiled model\'s first record: `emitBones` ' +
      'restating a bone with every key in the constructor\'s order, which the key-order pass cannot restore for a key its ' +
      'row does not list; a name alone emitting the name alone; the mode and the skin flag under the Spine spellings; a ' +
      'model chain and its emitted twin posing to the bit through every inherit mode; every compiled rig\'s bones being ' +
      'its model through the emitter, with its setup pose to the bit; `compile.ts` emitting the bones once and naming no ' +
      'Spine bone; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, two gallery rigs hashing identical to its rows)' +
      ', + ' + n('model-vertices') + ' model-vertices controls (issue #917 — mesh, path, bounding-box and clipping ' +
      'attachments as model records whose weighted vertices name their bone: the by-name binder through the emitter ' +
      'writing the removed index encoder\'s run number for number; a reversed bone order moving every emitted index and ' +
      'no binding; an unweighted run emitted verbatim at the uv count; an authored raw run decoded to names once and ' +
      'emitted as stated, with the runs the model cannot hold refused by name; each kind\'s keys in its builder\'s ' +
      'order, which the key-order pass cannot restore; the deform geometry and a path\'s measured lengths read off the ' +
      'model equal to the old decode of the file, to the bit; every compiled rig\'s attachments being its model through ' +
      'the emitter, with `compile.ts` binding by name; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every gallery rig hashing ' +
      'identical to its rows)' +
      ', + ' + n('model-records') + ' model-records controls (issue #919 — slots, region and linked-mesh attachments, skins, ' +
      'constraints and events as model records, the Spine emitter their one writer: each record kind\'s keys in its ' +
      'constructor\'s order, which the key-order pass cannot restore; a null setup attachment, a zero region placement, a ' +
      'link at the parser\'s defaults and a physics component at 0 or parameter at its default each held in the model ' +
      'and left out of the file by the emitter; the physics table and the rig writing two orders; `default` first and ' +
      'the editor\'s order over three named skins; every compiled rig\'s records being its model through the emitter, ' +
      'untouched by the passes; a draw-order offset and an `rgba2` key refused off the model in the words they were; ' +
      '`compile.ts` naming no Spine record type; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every recipe with its inputs ' +
      'here hashing identical to its rows)' +
      ', + ' + n('model-animations') + ' model-animations controls (issue #921 — the animations as model records, the Spine emitter ' +
      'their writer: the groups in `readAnimation`\'s order, each only when non-empty; a name set the editor could key two ' +
      'ways refused by the emitter in the words `compile` raises; the physics timeline that names no constraint written ' +
      'under the empty name where its track stands; an ik key holding the flags in effect and the file carrying the ' +
      'constraint\'s where the key is silent; a named easing over a hold held and written `stepped`; every key a fresh copy ' +
      'in its own order; every compiled rig\'s animations being its model through the emitter, untouched by the passes; ' +
      'draw-order moves held as stated and written in setup order; `compile.ts` naming no Spine animation type; the ' +
      'model in the spec\'s order and the file in the editor\'s; and, against the tracked gallery base or a fuller one `RIGC_EMIT_HASHES_BASE` names, every recipe with ' +
      'its inputs here hashing identical to its rows)' +
      ', + ' + n('chainfit') + ' chainfit controls (one skeleton rendered at two setups so every hinge is a subtraction: the chain ' +
      'composition reproducing the renderer to 0.001 px with one anchor and the hinge window shut, three parts ' +
      '`pose` declines — an arm across the trunk and one plate at two mirrored pivots — recovered inside a pixel ' +
      'and 3° with a fourth arriving two links out under a trunk-only anchor, every one of their residuals lower ' +
      'over the visible pixels than `pose`\'s over all of them, a part the trunk covers ranking the truth first or ' +
      'refusing by the visibility floor with the measured share in the message, `--hinge 12,12` pinning every ' +
      'chain answer to 12° and every scale to the anchor\'s — which no four-degree search could be — the same ' +
      'floor lifted by `--min-visible 0`, a frame with nothing in it refusing every part `no-anchor` by bone, a ' +
      'sheared bone / a mesh attachment / an unresolvable image each refused by their own reason and object, and ' +
      'the command writing its JSON while --anchor with --scale is refused as the contradiction it is; then the ' +
      'INWARD step on a THIRD frame of the same rig with the whole figure turned on `trunk` — because a bone at ' +
      'world rotation 0 cannot see a rotation-sign error in what places it — where two anchored children of a ' +
      'bone with no placed ancestor determine it to 0.00 px of the renderer\'s own answer and the outward walk ' +
      'then resumes through it, each part below saying truthfully whether its trunk was read or determined; a ' +
      'THIRD anchored child agreeing to 0 px and the same three with one displaced 4 px reporting 1.95 px of ' +
      'self-disagreement over a placement that moved 3.20 px, which is the field refusing to absorb an error big ' +
      'enough to move the answer; one anchor below a bone refused `no-bracket` while a limb with nothing anywhere ' +
      'keeps `no-anchor` in the same report, because the repair is different; an art-less bone between the two ' +
      'composed through and NAMED as carried, and the same bone with its scale left free rejecting that ' +
      'determinant by name instead; the lever floor refusing the same two anchors at `--inward-lever 1000` with ' +
      'the measured 27.3 px span in the message; and the whole step inert on the untilted frame, where the ' +
      'outward walk already answers)' +
      ', + ' + n('ballot') + ' ballot controls (two candidates embedded whole in one page, neutral A/B panes with both source paths ' +
      'in the manifest and nowhere else, a ballot id that derives from the candidate digests and changes when the ' +
      'panes swap, a winner and a tie each landing as a ledger line carrying the winning DIGEST and its coverage, ' +
      'four tampered results — a forged digest, a choice that is not on the ballot, a reason code contradicting the ' +
      'choice, and a duplicate — each refused by its own rule name with nothing appended, --again recording a ' +
      'deliberate re-vote as attempt 2, the candidate count bounded at both ends with a repeated --candidate ' +
      'elsewhere refused as the typo it is, an animation no candidate has refused by name, `vote` in the help, and ' +
      'the player referenced rather than vendored)' +
      ', + ' + n('copy-images') + ' copy-images controls (self-contained out dir, unchanged default, deterministic basename collision, ' +
      'skeleton.images pointing at --out itself under the flag and at the parts directory without it, the whole emit ' +
      'byte-identical from a second checkout location, a declared images path carried through and overridden only ' +
      'by the flag, an --atlas-in build naming the same parts directory as its loose twin, and parts in two ' +
      'directories writing no single path)' +
      ', + ' + n('bilinear-sampling') + ' bilinear-sampling controls (a transparent texel getting no vote in the colour with the straight ' +
      'average beside it as the red-first control, the alpha channel bit-identical over 4900 ragged taps and an ' +
      'opaque tap unchanged to the last bit, the #292 overlap rendered and re-rendered byte for byte, the same ' +
      'tap across a SILHOUETTE charging `pose`’s objective for coverage and no colour — #306, where the straight ' +
      'arithmetic charges 0.68 for a placement that disagrees with nothing — and the scan that keeps the straight ' +
      'tap a control by having no caller in `src/` at all)' +
      ', + ' + n('packer') + ' packer/importer controls (shared pages on power-of-two edges, or under --page-edges free on a smaller page ' +
        'within PK05\'s bound and refused by name when misspelled, every region a lossless copy, two ' +
      'packs byte-identical from shuffled input, the padding respected on every pair, a packed render that never ' +
      'reads a wrong texel with the gutterless case three orders of magnitude louder, an oversized part and a ' +
      'spill both named — each spilled page only as big as what is on it, cross-checked against the single-page ' +
      'path — where PK05\'s last bit is and is not (a packed REGION\'s sampling coordinate recovers exactly and ' +
      'a MESH\'s cannot, because spine-core stores mesh page UVs in float32), a packed atlas gating green under ' +
      'the RENDERER profile with the two ways a foreign tiling is refused by name and the opaque part on a ' +
      'shared page that A19 still has to name, ' +
      'the unpacked emit asserted as literal text, three refused flag pairs, and an importer ' +
      'that round-trips rigc\'s own pack, lands the runtime\'s UVs on the drawing, refuses a missing region, a ' +
      'size conflict, an absent page and a rectangle off its page, names the ATLAS rather than a file when an ' +
      "optional state is not in the pack, and divides an imported size by the page's `scale:` while leaving a pack " +
      'that declares none byte-identical to the loose build, ' +
      'plus the three that read a pack which TURNS a region — every rotation the runtime distinguishes lifting the ' +
      'drawing back byte for byte off a synthetic turned page, with no fixture part its own rotation; the authored ' +
      'mesh of issue #570 printing the loose build\'s fit figure at each of them while three packs whose `rotate:` ' +
      'line contradicts their own pixels print a different one; and a contour generator emitting a byte-identical ' +
      'skeleton whether it traced the loose PNG or the turned pack — and beside them the page RECTANGLE such a ' +
      'region occupies, which A06 has to print and A19 has to open: the same reading at both quarter turns, and ' +
      'every one of a page of solid parts still named at each rotation, where the transposition applied at 90 ' +
      'alone had A19 measuring two opaque rectangles green at 270; and — issue #1099 — `--pack-shape polygon`: two ' +
      'polygon packs byte-identical and none larger than the rect pack, every texel within a tap of what a region ' +
      'draws its own with a later-wins drawing named, a neighbour inside an understated hull and a padding-free ' +
      'footprint test each named by the geometric check the gate will make, a pack with no mesh footprint the rect ' +
      'pack byte for byte, the pack line ending in the shape under both, the flag refused by name, and the ' +
      'footprint set equal to the closed polygon on dyadic shapes and only ever grown elsewhere, and a polygon pack ' +
      'that spills writing no more pages than rect where a cell-area bound refused every width of its first page)' +
      ', + ' + n('repack') + ' repack controls (issue #1169 — `rigc repack`, a packed build repacked from its own output: a gallery ' +
      'rig repacked under its own settings comes back byte for byte, and under `--page-edges free --pack-shape polygon` keeps ' +
      'every texel each region owns and the skeleton\'s bytes, read back here off both page sets — with the whole-rectangle ' +
      'comparison shown to fail there, which is why the footprint is the comparison; a region moved one texel against the ' +
      'build\'s own document, a missing page, a region named twice, a page scale and premultiplied alpha each refused by name ' +
      'before a work directory exists; one texel flipped in a lifted part refused by check (a) on a green gate, and a ' +
      'skeleton the rebuild does not write byte for byte refused by check (b), neither writing anything; a build whose header ' +
      'is its stage — the shape written before 2.2.0 — refused naming every moved path and the flag, written under ' +
      '`--accept-skeleton-differences` with every path printed and the setup-pose box in its header, a region difference still ' +
      'refused under the flag, and the flag beside a skeleton that needs none saying it accepted nothing; regions laid turned ' +
      'and trimmed accepted and exact; the flags build --pack takes and no other; the second entry writing the same files; ' +
      'a build carrying a stage box repacked with `--stage-box` keeping its declared stage, without it keeping its skeleton while ' +
      'the stage line names the header box and the flag, and `--stage-box` on a slot that is not a box refused in ingest\'s words; ' +
      'issue #1339 — `--keep-pages`, the model document alone for the pages already in place: on two gallery rigs every input ' +
      'file the same bytes after and the document stating the atlas as it stands beside the skeleton on disk, its poses equal ' +
      'to build\'s document at tolerance 0 and render drawing build\'s pixels from the untouched pages; a renamed region, a ' +
      'skeleton the rebuild differs from, a line the document has no field for and an existing document refused by name; a ' +
      'turned region stated while a trim moves only the header box, which check (b) names; and a texel edited after the pack ' +
      'not seen, the limit the help states; ' +
      'and no rigc-* directory left in tmpdir() by any run, a red gate exiting from inside runBuild included)' +
      ', + ' + n('slider-reader') + ' slider-reader controls (the twelve-cell table in AUTHORING §3.5.2.1 re-measured through spine-core ' +
      'and compared to what the doc states, two-sided — nothing left a stated bound AND every stated end is ' +
      'reached, so neither a loosened nor a tightened cell survives — with the parse itself asserted first, the ' +
      'reader classes cross-checked by `instanceof` against what rigc\'s own `property` strings produced, the ' +
      'all-zero offsets array read off a live Slider, the eighteen unbounded ends made to run past ±1e6, the ' +
      'wrap shown to REACH 360 from a threshold bisected on `v + 360 === 360` and compared to the one the guide ' +
      'prints, the 5.3e-6° hole at 180 measured from both branches, the scale floor attained exactly by a ' +
      'degenerate bone with a negative scale reading positive, the same range compiling under `local: true` for ' +
      'all six properties while its `rotate` world twin is refused, and a constrained bone shown to read a ' +
      'decomposition rather than the number it was given)' +
      (atlasReaderBad === null
        ? '\n  ⚠️ The example corpus is absent, so the atlas READER was never compared against spine-core in this ' +
          'run — `src/atlas.ts` holds a second parser for the format and this run does not cover it.'
        : ', + ' + n('atlas-reader') + ' atlas-reader controls (every field of every corpus region against the runtime\'s own parse, ' +
          "every corpus region LIFTED to the texels `MeshAttachment.computeUVs` samples for it — the turned ones " +
          'included, each of which lifts differently when the turn is ignored — page-name rewriting that touches ' +
          'only the name lines, the two readers of `scale:` held to one answer, every descaled corpus region ' +
          'measured against the loose drawing beside it, and the page rectangle each region occupies read back ' +
          'off the extent the runtime samples for it — with the count of corpus regions this population is BLIND ' +
          'to, the ones packed at 270 whose drawing is square, printed beside it)') +
      generations +
      ingestRoundTrips +
      loopSeam +
      runTally +
      gateHelpers +
      corpus +
      (meshRung.startsWith(',') ? '' : meshRung) +
      (emitHashesBad === null ? '\n  ⚠️ Fewer than two gallery rigs, so no build was hashed across two runs (issue #914) in this run.' : '') +
      (renderHashesBad === null ? '\n  ⚠️ Fewer than two gallery rigs, so no render was hashed across two runs (issue #965) in this run.' : '') +
      (modelBones.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so byte identity against a base commit (issue #915) was not measured in this run.' : '') +
      (modelVertices.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the vertex attachments\' byte identity against a base commit (issue #917) was not measured in this run.' : '') +
      (modelRecords.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the structural records\' byte identity against a base commit (issue #919) was not measured in this run.' : '') +
      (modelAnimations.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so the animations\' byte identity against a base commit (issue #921) was not measured in this run.' : '') +
      (modelDocumentRun.gateHole ? '\n  ⚠️ Neither RIGC_EMIT_HASHES_BASE nor the tracked tools/emit_hashes.base.json gave a base hash document, so that the model document is the only difference from a base commit (issue #922) was not measured in this run.' : '') +
      (launcher.startsWith(',') ? '' : launcher) +
      (gallery.examples > 0
        ? `\n  + every one of the ${gallery.examples} gallery example(s) compiled twice — once, and once more for the determinism check over every file build writes — and gated green under BOTH profiles`
        : '\n  ⚠️ No gallery/ directory, so no complete rig over real art was compiled in this run.') +
      (cuts.cuts > 0 ? `\n  + the extra suite gated ${cuts.cuts} registered cut(s) green` : '') +
      "\n  Each suite's own positive control is printed by name in its section above."
  );
}
