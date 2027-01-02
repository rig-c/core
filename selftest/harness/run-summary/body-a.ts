import { RIG_MUTANTS } from '../../suites/rig-spec.ts';
import type { SummaryCount } from './preamble.ts';

export interface SummaryBodyAArgs {
  breaks: number;
  tolerances: number;
  motion: { cases: number; specs: number };
  meshRung: string;
}

export function summaryBodyPartA(n: SummaryCount, { breaks, tolerances, motion, meshRung }: SummaryBodyAArgs): string {
  return (
    `rigc selftest: green — ${breaks} deliberate breaks, each caught by its ` +
      `named assertion, + ${RIG_MUTANTS.length} broken rig specs the compiler refused by name, ` +
      `+ ${tolerances} legal edits the gate had to accept, + ${n('static-rig')} static-rig controls, ` +
      '+ ' + n('png-transparency') + ' PNG transparency controls (indexed, greyscale and truecolour art whose transparency lives in a tRNS ' +
      'chunk, a greyscale+alpha file, a genuinely opaque part the gate still refuses, and the wording of that ' +
      'refusal), + ' + n('png-deflate') + ' PNG-deflate controls (the carried module held to its recorded hash and its output to a named ' +
      "runtime's, input by input, with a moved byte and another level both refused, and no other deflate on a path that writes a PNG), " +
      '+ ' + n('slot-attribution') + ' slot-attribution ' +
      'controls (a blob one part dominates, and two parts that are two blobs), + ' + n('draw-order') + ' draw-order controls, ' +
      '+ ' + n('key-time') + ' key-time controls, + ' + n('event') + ' event controls (2 of them a spine-core round trip of the firings), ' +
      '+ ' + n('constraint-deform') + ' constraint- and deform-timeline controls (12 of them a spine-core round trip that reads the ik and ' +
      'transform mixes off the posed constraints, the world position of a deformed vertex, a weighted ' +
      "attachment's per-influence deform array, and every keyable property of a physics constraint — that last one " +
      'including the number the parser reads where a key omits its value, measured by deleting it rather than by ' +
      'reading a table — with the two sides of a TRIMMED deform run measured on the gate and ' +
      'on the compiler alike — a run that starts and ends mid-pair accepted and posed, the same run one float ' +
      'longer still refused by extent — and 2 of them the knee an ik ' +
      "timeline reverted: the rig's own `bendPositive` reaching a timeline that states none, and a timeline that " +
      'states one still overriding it, and 3 of them a keyed physics value the runtime cannot use: the bound '  +
      'refused at compile where a spec somebody wrote is the thing to change, the same bound named by A23 on a ' +
      'file rigc did not write — with its animation, constraint, key time, value and bound — and the compiler\'s ' +
      'reading of a keyed `mass` measured against what the runtime\'s own `set` writes into a pose, because the ' +
      'compiler links no runtime and a second reading of one number is what the shared table exists to remove. ' +
      'The ACCEPTED column is the load-bearing half: `mix` keyed to 0, an over-mix of 1.5, a negative wind and a ' +
      'zero inertia all still build, which is the corpus\'s own vocabulary — `sack-pro` keys mix to 0 on 24 of ' +
      'its 36 mix keys and wind negative on all 48 of its), ' +
      '+ ' + n('hold-curve') + ' hold-curve controls (a named easing on a hold emitted stepped with the same easing on the moving segment ' +
      'beside it still a bezier, a two-channel key holding on one channel only kept as a bezier and one holding on ' +
      'both rewritten, the hold read off the emitted six decimals, an rgba hold read off the emitted hex, an ik hold ' +
      'on the effective channels, a deform hold read off the expanded run so two spellings of one run are one ' +
      'geometry, a raw curve over a hold left verbatim, the named easing and an explicit stepped emitting one file, ' +
      'and the hold posed through spine-core identically whether stepped or linear), ' +
      '+ ' + n('path-slider') + ' path / slider / per-skin controls, with a spine-core round trip under them that reads the world position a ' +
      'path constraint puts a bone at, the arc lengths `PathConstraint` measures for ITSELF — its own four-sample ' +
      'forward difference per curve, reproduced bit for bit on the runtime\'s own chain and then required of the ' +
      'emitted file on an open path and a closed one, against a fixture large enough that a 4-chord sum rounds ' +
      'somewhere else in the emitted six decimals — the animation a slider applies, ' +
      'which bones a skin switches on, and what TWO sliders on one bone do to it: 7.50 or 18.75 or their sum ' +
      '26.25 degrees, decided only by which of them is later in the constraints array and whether that one is ' +
      'additive — the arithmetic A40 refuses on, with the three shapes it has to stay silent about beside it (a ' +
      'pair below full mix, a pair a skin switch keeps apart, and a pair on different properties) and the 360 ' +
      'wrap at BOTH ends, where a rotate slider reading a WORLD rotation can neither dip below 0 degrees nor run ' +
      'PAST 360 — one refusal each, with the frame each would otherwise pin to, asserted to stay two messages and ' +
      'not one, each ending on a consequence this repository COMPUTES rather than asserts (which interval of the ' +
      'animation the dial can reach at all, and what percentage of the circle is held on one frame, both read off ' +
      '[0, 360) met with the driving window the same message prints) — the two extremes of that clause required ' +
      "to print their own figures and none of the other's, and a LOOPING slider told about the wrap instead, " +
      'because `Math.max(0, time)` is what the other flag runs and asserting a clamp there would be the same ' +
      'defect one field over, plus the two edges that arithmetic has and an assertion did not — a circle wholly ' +
      'inside the window, where nothing is held and a 0.0% clause would be a vacuous number, and a window that ' +
      'misses the circle, where there is no reachable interval to print at all, plus a range further out than ONE ' +
      'TURN at each end, where the reading is the MODULO and a single subtraction names a value the reader cannot ' +
      'return — -140 degrees on the low side and 540, not even inside the circle, on the high one — measured ' +
      'against the times a dial at 220 and at 180 degrees actually drives the slider to, ' +
      'and beside them the shapes that must NOT be refused: the FULL TURN ending exactly on 360, whose ' +
      'only unreachable value is a supremum measured here to pose the skeleton within 4e-7 degrees of 0, and the ' +
      'same past-360 range under `local: true`, which is the repair the refusal names — with the line between them ' +
      'pinned by two rigs a thousandth of a degree apart, 360.000 green and 360.001 refused), ' +
      '+ ' + n('polygon') + ' bounding-box / clipping controls (2 of them a spine-core round trip of the polygon and its end slot), ' +
      '+ ' + n('contour-mesh') + ' contour-mesh and rig-spec-generator controls (a mesh traced off a part\'s own alpha that gates green, a ' +
      'triangulation with area, one winding and no over-shared edge — with a folded triangle the same check must ' +
      'reject, the emitted triangles rasterised back over the very PNG they were traced from to cover 99.5% of the ' +
      'art without reaching past the margin while a mesh that would clip it is refused by name, a spine-core round ' +
      'trip of the indices, the hull and the pin to the slot bone, the undeformed mesh drawn beside the plain ' +
      'region of the same part with the same part moved two pixels as the instrument\'s control, the no-manifest ' +
      'placement convention measured on a ring and a ribbon and on a moved slot bone, six ways to ask for an ' +
      'impossible mesh each refused by name, a DEPTH MAP put on the same mesh — a flat sheet landing its stated z on '
      + 'every vertex to 1e-4, a ramped one giving each vertex its own in the direction the sheet rises, `near: black` '
      + 'reading that same sheet as zScale minus the white reading, and eight ways a map can be silently wrong refused '
      + 'by name (the loudest being a sheet cut to the art, which covers NONE of a contour mesh vertices because they '
      + 'all sit on the silhouette and outside it) — every one of those readings RECOVERED from the emitted skeleton '
      + 'by inverting the turn rather than read off the report, a GRID generator for the lattice that was being written by '
      + 'hand — required to reproduce the shipped 5x5 portrait head EXACTLY (25 vertex pairs, 32 triangles, hull 16) from '
      + 'its five column positions alone, to load with its perimeter as the hull and its faces the right way out (an '
      + 'absolute winding check, because a uniformly inverted lattice is self-consistent and passed the well-formedness '
      + 'one), and eight ways to ask for a lattice that cannot exist refused by name; then the cross-check the depth map '
      + 'was built for — a mesh displacing VERTICES and interpolating against a model displacing every PIXEL by its own '
      + 'depth, over a dome at 18 degrees, converging 6.4141 -> 0.0926 px as the lattice goes 3x3 -> 33x33, while the '
      + 'SAME lattices reading a cylinder instead settle at 3.4 px and never move — and the reading that forces that '
      + 'framing, where at 3x3 the WRONG surface scores better than the right one, so no single density can tell them '
      + 'apart; and the SOFT REGION a physics constraint answers an impact over, carried to its own bone by a PAINTED '
      + 'mask — which it is because it was a depth threshold for one day and that conflated two properties of a '
      + 'drawing: the most prominent thing on a face is the nose, and a nose does not wobble. The weights are read back '
      + 'off the ARTIFACT, every vertex closing at 1 across at most the two declared bones with both ends measured (a '
      + 'mask that carried everything, or nothing, would still load and gate), six ways a soft region can move nothing '
      + 'refused by name, and the combination that used to be the limitation recorded here as a control (issue #389): '
      + 'ONE attachment carrying both a depth-driven turn key and a mask that hands its region to a physics-wobbled '
      + 'bone, where SF03 reads the blended vertices, the physics on the carrying bone and the turn run measured in '
      + 'INFLUENCES rather than in vertices off the artifact, so what it asserts is the combination rather than the '
      + 'absence of a refusal; and the TURN CEILING the compiler now reports BEFORE a key is '
      + 'written — the angle `tan t = A0/A_axis` at which this geometry on this sheet first reverses a triangle, per '
      + 'axis and per direction, held to 0.01 degrees against the angle A39 actually refuses at AND against the '
      + 'triangle A39 actually names, on all four ceilings because a y flip in the bind mapping leaves the yaw pair '
      + 'alone and swaps the pitch pair (2/4 red, and 0/4 for a position-scale error that had to be written specially '
      + 'because the first two mutants hid behind that one channel); a sheet with no gradient reporting NO ceiling '
      + 'rather than a large one; and the exact zero the arithmetic forces — a depth varying linearly along one axis '
      + 'cannot fold the other at ANY angle — with a dome beside it as the control that the null is the sheet and not '
      + 'the reader; then what that minimum alone CANNOT say (issue #412) — two sheets differing in one texel of '
      + '6,144, where the form-limited one puts its 1st percentile within 6% of its own ceiling and the '
      + 'texel-limited one puts it 10 to 15 times above a ceiling that collapsed, separated by a factor this '
      + 'asserts rather than eyeballs, while the SAME bad texel under a lattice whose bilinear taps never reach it '
      + 'moves nothing at all — identical degrees, percentile, population, triangle and depth step, bit for bit, '
      + 'with the dense pair beside it as the control that "identical" is not just a diagnostic ignoring its input; '
      + 'and the depth step in LEVELS, on a staircase placed at a stated number of levels per mesh cell, where the '
      + 'ceiling is atan(255·h/zScale) by arithmetic and not by measurement — two rungs rather than one, because at '
      + 'exactly one level the world step equals zScale/255 and a reader dividing them the wrong way round would '
      + 'still print 1.00, two traces of one PNG emitting the same bytes, an AUTHORED fan over a ' +
      'round part measured against the same art — 90% with its rim on the silhouette against 100% with the rim an ' +
      "octagon's apothem outside it, and nothing at all reported for a mesh that names no image — and a generator " +
      'under a rig that declares no budget refused by the field that fixes it), ' +
      '+ ' + n('segments-mesh') + ' segments-mesh controls (a plate of two islands under two bone chains, meshed by a ' +
      'lattice over its alpha and weighted by distance to the named segments, gating green under both profiles with ' +
      'A21 SKIPPING by name rather than passing; every weight read back off the artifact closing at one within the ' +
      "spec's maxBones on named bones only; the islands joined into one outline and the mesh posed through spine-core " +
      'onto its own art; each island owned by the chain it hangs under; two compiles byte-identical; `explain` printing ' +
      'the influence and lattice lines; and every way to ask for a segments mesh that cannot exist refused by name), ' +
      '+ ' + n('deform-winding') + ' deform-winding controls (a 5x5 grid turned by the closed form of docs/FACE.md §4.2 — inside its own fold ' +
      'angle it gates green, past that angle A39 names the animation, the key, the time and every reversed triangle ' +
      'with both its areas, and the eight it names span only the outermost column pair the formula picks out; the ' +
      'angle A39 first fires at, bisected, agrees with that formula to 0.0001°; a band INVERTED rather than folded ' +
      'must leave it silent, because a wrong projection with intact winding is only visible to `check`; the ' +
      'escape hatch both ways — a declared fold SKIPs rather than passes, while an exemption naming an undeclared ' +
      'slot, a slot with no mesh, or carrying no reason is refused by name; and the same fold with the mesh OFF ' +
      'THE SCREEN at the key that folds, which is how a face gets past its own turn ceiling — the slot faded to ' +
      'alpha exactly 0 or showing another attachment is measured, reported by name on the stats line and in the ' +
      'DEFORM block, and not gated, while the SAME fold at alpha 0.5 is still refused with the alpha in the ' +
      'message, and a slot exempt in one animation is still refused in another, because the exemption is a ' +
      'property of one key at one time and never of a slot, while a rig whose every key draws nothing SKIPs rather ' +
      'than reporting a pass over an empty measurement; then the times NO key lands on (issue #403), where the ' +
      'runtime interpolates and the survey used to look at nothing — the same fade landing ON the folding key ' +
      'instead of before it, which left 8 triangles reversed at alpha 0.20 and gated green, now refused at a time ' +
      'the closed form solved for rather than sampled, with DW06\'s own rig beside it still green AND saying on ' +
      'the stats line that the scan looked, because a green that could equally mean "nothing was checked" is the ' +
      'failure this whole file is built against; the fold that has no fade in it at all — a mirror with a POSITIVE ' +
      'determinant, so both keys keep their winding while the straight line the runtime takes to get there is ' +
      'inside out for a third of the way — refused at `det((1−p)·I + p·M)`\'s own root to six decimals; the reason ' +
      'that case is a mirror and not a turn, which is that a yaw leaves y alone and so cannot fold between two ' +
      'unfolded keys at ANY pair of angles; a STEPPED segment, which interpolates nothing and holds its key\'s ' +
      'geometry — no new geometry, and yet the hole again, because what it holds that geometry across is a ' +
      'stretch of time whose alpha is the next key\'s business; a BEZIER segment, where the fraction the refusal ' +
      'prints is checked against spine-core\'s own `getCurvePercent` at the time the refusal names, because the ' +
      'scan reads the runtime\'s protected curve storage to invert it; the cost, as a structural figure rather ' +
      'than a stopwatch — a span nothing folds in costs no posed measurement at all, and one that does costs one ' +
      'per predicted window; and the claim that makes an unweighted mesh cheap, that one bone matrix cancels out ' +
      'of the sign comparison, checked by swinging the slot bone 140° and scaling it 2.5x0.4 across the same spans ' +
      'and reading the same fold time back to the last bit; and the case found by reading the arithmetic rather ' +
      'than by a rig failing — a quadratic opens either way, so the wrong-signed set is BETWEEN its roots or ' +
      'OUTSIDE them, and a span that is inside out at both ends and correct in the middle is two windows whose ' +
      'merge would have put the probe in the one part of it that is fine; and then the FRAME all of that is posed ' +
      'in (issue #407), because an animation a SLIDER applies is never played on a track and posing it as though ' +
      'it were is a frame no playthrough contains — the dial picks the time, so a slider sitting at its neutral ' +
      "overwrote the very alpha-0 key the exemption above reads and refused a correct rig. The slider's mapping is " +
      'inverted from a non-degenerate `from`/`to`/`scale` — degenerate in any of the three and a dropped or ' +
      'mis-signed term would still land — and the two frames are then built out of spine-core BY THIS FILE and ' +
      'their slot alpha read off each, drawn in the old one and not in the new; the inversion is load-bearing ' +
      'rather than a hint, because a solve aimed at the TIME absorbs a wrong sign and poses the right frame off ' +
      'the wrong arithmetic (measured, it does), so it aims at the value and a bad inversion reports the key ' +
      'unreachable instead; the wrap that makes a key unreachable for real — `local: false` on rotate, whose ' +
      "reader's whole range is [0, 360), over a range that runs past 360, refused now in the rig spec (issue #417 " +
      'closed the end #405 left open) and reached here through the ARTIFACT, which is where one can still arrive ' +
      'from — named on the stats line with the time the runtime lands on and the spans it bounds left unscanned, ' +
      'while the rig as it is actually spelled carries no such line at all; the red the frame does NOT relieve, ' +
      'where a slider applying ' +
      'ANOTHER animation holds the slot opaque while this one really is on a track; and two sliders on one ' +
      'animation, which are two frames, where a fold only one dial can reach is still refused by name; and then ' +
      'WHICH dial that frame is on (issue #419), because the search for it stopped at the first field whose probe ' +
      'moved the reading and a world scale is `sqrt(a² + c²)`, which `rotation` moves by 4e-10 of float noise — so ' +
      'every world scaleX / scaleY / shearY slider was named `rotate` and then solved through a field it can ' +
      'barely move, out to 4.9e9. Three such sliders, one per captured reader, with mappings unlike each other in ' +
      'every term so no two of the nine dial values can be confused, each now named as the rig declares it; the ' +
      'six existing rotate reaches unchanged as the negative control, since a fix that traded one wrong answer ' +
      'for another would look identical from here; the bound that replaces the runaway, asserted with its number ' +
      'on a rig whose dial crosses ±2^24 mid-animation, so keys inside it are still measured and the one outside ' +
      'is named rather than printed; and the two shapes an ambiguous discovery has, both reached by turning the ' +
      "dial bone's parent in the emitted skeleton — at 45° local x and local y move a world x EXACTLY equally and " +
      "the artifact breaks the tie, at 90° local x does not move it at all and the two answers are printed side " +
      'by side, with the figures of each asserted absent from the other; and then the same finding reaching a ' +
      'BUILD (issue #427), which is the loop anybody actually runs and which saw none of it, as the span of the ' +
      'animation each answer can select and the key times only one of them reaches — reported and never refused, ' +
      'because the driven field is the largest response the probe found and its reach therefore contains the ' +
      "artifact's, so a disagreement cannot cost the survey a frame, while every frame it does pose was checked " +
      'against `SliderPose.time` by the runtime itself; both branches held apart, the 90° rig naming two key ' +
      "times no settable `knob.x` reaches and a rig at tan θ = twice the tool's own margin still disagreeing " +
      'while both answers select the whole animation, its printed response checked against cos θ; and the two ' +
      'silences that make those readings mean anything — an AGREED dial adding not one reading to a stats line ' +
      'that does carry its slider frame, and a TIE printed as a tie with no second reach, since the probe named ' +
      'no field there and the artifact broke it), ' +
      '+ ' + n('deform-transform') + ' deform-transform controls (a yaw STATED on the key emitting the same grid table this file transcribes ' +
      'from docs/FACE.md §1 byte for byte, the same model past the fold angle still firing A39, the other three ' +
      'closed forms — affine, wave and bend — evaluated against arithmetic derived here, and the five refusals that ' +
      'keep a model from becoming a second answer: a run beside it, a start index, a parameter that would evaluate ' +
      'a DIFFERENT model — a radius inside the part, a mirroring determinant, a bend that reads and displaces one ' +
      "axis — a weighted attachment whose weights do not close at 1, which is the one weighting the arithmetic " +
      'cannot place, whose array is measured in influences on both ' +
      'sides of the encoding: the compiler refuses a 12-number run on it and A35 fires on the same run reached ' +
      'through the artifact; and a model the GEOMETRY sampled to nothing — a wave whose every vertex lands on a ' +
      'zero crossing and a bend over a span the part barely enters, both of which stated a deformation, emitted a ' +
      'run of zeros and gated green, since A35 is right that the run fits and A39 is right that no triangle moved ' +
      '(issue #350) — held apart from the identity a key MEANS by the control beside it, where `degrees: 0`, a ' +
      'whole revolution, `amplitude: 0`, `amount: 0` and `scale: [1, 1]` each still compile to that same all-zero ' +
      'run; then the weighting that used to be refused outright and is not (issue #389) — a quad shared between a ' +
      'bone at the origin and one turned 60° off it, whose every vertex spine-core puts at its own setup WORLD ' +
      'position plus the displacement the affine states THERE, and whose displacement is then CARRIED by the same ' +
      'blend the vertex is when one of the two bones turns: unturned on the corner off it, turned by the measured ' +
      "angle on the corner fully on it, and the weighted mix of both on the two shared corners — with the gate's " +
      'own generosity shown red-first on the two mistakes the expansion invites, the displacement written into one ' +
      'influence instead of all and the displacement written with no bone inverse at all, neither of which any ' +
      'validator assertion can see because both are well-formed runs of the right length), ' +
      "+ " + n('weight-order') + " weight-order controls (issue #1407: a mesh whose vertices list two bones heaviest-first, the shape the " +
      'Spine editor refuses and spine-core reads, building every vertex in one ascending order in the file and the model ' +
      'document alike and the same bytes as the spec written ascending, its authored deform runs moved with their influences; ' +
      'a mesh already in one descending order written as stated; the spec\'s order written back into the artifact firing ' +
      'A52 by mesh, vertices and bones in the same words on both suppliers, and so do three vertices in a cycle with no pair ' +
      'reversed, which the editor refuses too; and a skeleton with nothing weighted a SKIP), ' +
      "+ " + n('deform-report') + " deform-report controls (`explain`'s DEFORM block read as a subprocess prints the area and stretch " +
      'extremes the closed form predicts — the column-spacing ratios of docs/FACE.md §4.2 for a yaw and `sx·sy` with ' +
      'its two scale factors for an affine, whose product is the area ratio — while its reversal and collapse counts ' +
      "and its per-animation sample totals are A39's own, on a folded build and again on the same fold DECLARED, " +
      'where the gate SKIPs and the report goes on printing; the one quantity #296 asked for that cannot exist, ' +
      'measured as a differential against a mesh turned inside out reporting the same coverage to six decimals; one ' +
      'block for a model and its transcription, which emit identical skeletons and must differ only on the line ' +
      'naming the model; and the band INVERTED rather than folded, which A39 is right to pass and the block prints ' +
      'as a ratio on the wrong side of the model, with no reference render), ' +
      "+ " + n('group-member') + " per-member group-value controls (five separate bone tracks, one group track carrying a `v` map and one " +
      'carrying a `derive` model all emitting ONE skeleton — the transcribed spellings holding a table this file ' +
      "derived from docs/FACE.md §3 and §5 — the foreshortening's on-axis pair coming out equal from the arithmetic " +
      'rather than from a group entry, `pitch` reading the other setup coordinate, `stagger` moving every key time ' +
      'and no value, and the refusals that keep a per-member value from being a silent wrong answer: a member the ' +
      'group names twice, a stranger and an omission in both the value map and the depth table, an empty group, a ' +
      'model and a map on one key, a map on a bone track, one depth for five members, a projection the kind has not ' +
      'got, members under two parents, a foreshortening behind the axis, a `carried` the closed form never reads, ' +
      "and a member turned edge-on — plus `explain`'s MEMBER block read as a subprocess, whose rows quote the " +
      'emitted values and the depths that produced them), ' +
      `+ ${n('mesh-rasteriser')} mesh-rasteriser controls${meshRung.startsWith(',') ? meshRung : ''}` +
      ', + ' + n('mesh-outline') + ' mesh-outline controls (issue #368 — the two fields an editor import reported LOST on every ' +
      'mesh rigc wrote: `hull`, which used to go out as 0, and `edges`, which used to not go out at all. The hull ' +
      "is derived from the triangles rather than stated — a 5x5 grid's is its perimeter, 2·(5+5)−4 of 25 vertices — " +
      'and Spine reads it as the FIRST `hull` entries in order, so the four ways a vertex list cannot supply one ' +
      'are each refused by name with the walk to write instead: a row-major grid that interleaves perimeter and ' +
      'interior, a two-column strip whose every vertex is on the outline and whose hull polygon would still ' +
      "self-intersect (the shape the editor's own repair produced), a stated hull the triangles contradict, and " +
      "triangles that do not tile ONE outline in both its spellings — a doubled interior triangle, which breaks " +
      "Euler's count while the boundary still closes, and a doubled boundary one, which leaves the count intact " +
      'and opens the loop. The edges are written in the export encoding, index times two, outline loop first and ' +
      "then every interior triangle edge, on the authored grid and on the generated ring, ribbon and contour " +
      'meshes against the hull each fixture states; a mesh with no size takes its PNG’s, a stated size wins, no ' +
      'size at all is refused, and an edge list somebody authored passes through verbatim rather than being ' +
      "rewritten, because a transcription of an export carries only the edges its author drew)" +
      ', + ' + n('mesh-quality') + ' mesh-quality controls (issue #1224 — the geometry rows of `mesh-quality-report/1` on ' +
      'generated PLACEHOLDER plates, every expected figure derived from the plate built: a mesh against its own hull ' +
      'deviating zero with its raster rows equal to the legacy fit, a vertex moved in failing coverage and undercut at a ' +
      'named pixel, one pushed out reading its displacement within one cell, a spanned hole counted and not overshoot, a ' +
      'diagonal pinch exposing both labelled fills with the legacy fit unchanged, a flipped triangle and a sliver held at ' +
      'the A39 band from both sides, an edge crossing a region and one in its graded band held to the smallest bound on ' +
      'them, the five states kept apart — undeclared out of every pass count, a domain under its sample floor not ' +
      'measurable, a source that is not one loop reporting no counts rather than zeros — each refusal reached by one ' +
      'input and named, the raster increment in the row\'s own unit, and the document byte-identical across key orders; ' +
      'and stage B2\'s reduceMesh — a reduction that removes vertices only while every declared bound holds and names the ' +
      'bound that stopped it, a refinement that inserts only inside a region and its band until L(R) holds, each passing ' +
      'with the other idle, a weight-jump edge kept through retriangulation, a deform run remapped across removal and ' +
      'reorder and refused under an insertion, shares under the weight grid dropped and counted, evidence at one ' +
      'threshold never read at another, and each termination reached by one input)' +
      ', + ' + n('mesh-compare') + ' mesh-compare controls (issue #1230 — stages C1 and C2, `compareMeshesInMotion` through rigc\'s ' +
      'core poser on strip rigs compiled here: a mesh against itself reading 0 at every frame and a hull vertex moved k px ' +
      'reading k, no motion leaving motion null and a required motion unaccepted, a verdict that differs between phases ' +
      'naming both frames, a changed bone field and a changed physics setting refused naming the path and both values, ' +
      'one reset for every candidate with a changed dt moving the rows only where physics drives them, a sample on a shared ' +
      'UV edge carried to one point and one under overlapping UV triangles refused, a scaled setup reported as two ' +
      'singular scales, a nonzero warm-up refused, a selection frame never held out; and since C2 two candidates dropping the same art ' +
      'agreeing yet failing coverage, a rigid single-bone motion reading 0 with no interior vertex and a multi-bone bend without one ' +
      'failing at the bend frame, a reference failing its own coverage refused as a reference, a domain under its sample floor ' +
      'not measurable with hull samples not raising it, a duplicate candidate id refused naming both, the sample domain and ' +
      'count stated and lowered by a removed sample, and an allowlisted difference compared with a permitted fold listed, not zeroed)' +
      ', + ' + n('error-attribution') + ' error-attribution controls (a motion-spec fault names the motion file, a JSON parse failure ' +
      'reports a line number, and a `setup` entry that is not an object refused by name in both its spellings — ' +
      'the `null` that used to crash and the bare attachment name that used to compile green and hide the slot — ' +
      'with the documented `{ "attachment": null }` still hiding it), ' +
      `+ ${motion.cases} motion-spec parse controls (issue #307 — the motion spec reached the compiler as a CAST, so 24 ` +
      'malformed shapes compiled GREEN and 9 more crashed with a raw TypeError that named neither input file; ' +
      "each is now refused by a message naming the file, the key path, what the value actually is and the " +
      'spelling that works, and the two the issue named are #293\'s own — the attachment name written where ' +
      'its wrapper belongs, on a slot with no attachments and on a slot the rig does not declare, which the ' +
      'emit-path guard could not reach. Plus the three controls that keep the gate honest: an animation ' +
      `with no \`loop\` hint still accepted, every one of the ${motion.specs} motion specs in this repository parsing ` +
      'clean, and the walk that finds them skipping the local-only `scratch/` area, dot-directories and a dangling ' +
      'symlink rather than dying on one), '
  );
}
