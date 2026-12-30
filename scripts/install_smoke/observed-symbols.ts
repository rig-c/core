/** What a symbol has to be when the install hands it over: callable, or present and not callable. */
type SymbolKind = 'function' | 'constant';

/**
 * Every symbol a dependant was observed importing, by the named entry it is
 * promised through (issue #1167). RELEASING.md *The import surface* states the
 * promise — renaming or removing a symbol listed here is a breaking change —
 * and this is the one place that list is kept, so the promise and the check
 * cannot drift apart: the probe imports each entry FROM THE INSTALL and reads
 * every value symbol as present, with the kind it has today.
 *
 * - `values` are held. A rename leaves the old name `undefined` on the module
 *   namespace, and the line names the entry and the symbol.
 * - `types` are recorded only. The separate type-check imports runtime-free
 *   entries for their side effects. It does not import individual type names.
 * - `needsRuntime` is whether importing the entry needs
 *   `@esotericsoftware/spine-core` installed beside the package (a
 *   devDependency since 2.0.0). With the runtime taken away again, the probe
 *   imports every entry: one marked `false` has to load, and one marked `true`
 *   has to refuse naming the runtime — so the sentence RELEASING.md states
 *   beside the entry is measured in both directions, not remembered.
 *
 * ⚠️ The list grows by observation only. A symbol nobody was seen using is not
 * promised, however public it looks. An exception is a symbol written
 * FOR a dependant under a contract it agreed in writing before it could import
 * it — `AGREED_IN_1224` — whose row says so in place of an observation.
 *
 * 🔸 **One row per entry and observation**, not one row per entry: a row's
 * `observed` is when and where ITS symbols were first seen, so a later
 * observation that adds symbols to an entry already listed is a second row for
 * that entry rather than an edit of the first — the first observation stays
 * the record of what was promised then. The probe reads every row and counts
 * entries, not rows, and an entry's rows have to agree on `needsRuntime`.
 */
interface ObservedEntry {
  /** The `exports` key, spelled as `NAMED_EXPORTS` spells it. */
  entry: string;
  /** Who was seen importing it, and the issue that recorded it. */
  observed: string;
  needsRuntime: boolean;
  values: Record<string, SymbolKind>;
  types: string[];
  /**
   * Set on an entry RELEASING.md *The import surface* marks experimental: its
   * symbols are read from the install like every other row's, so a break is
   * seen, but they are not promised until it stabilises, and the reason says
   * which issue will settle that.
   */
  experimental?: string;
}

const OBSERVED_IN_1167 = 'rig-parts 0.8.2, issue #1167';
/** The same dependant read again — every import of the package anywhere in its tree, `src/` and its dev files alike. */
const OBSERVED_IN_1212 = 'rig-parts 0.14.0, issue #1212';
/**
 * Promised before it could be observed: the mesh-quality operations the
 * dependant agreed to import through `rig-c/mesh` (docs/MESH_REDUCTION.md
 * P1, rig-parts#126) and that issue #1224 added. RELEASING.md *The import
 * surface* says why an agreed contract is the one exception to "observed".
 */
const AGREED_IN_1224 = 'rig-parts#126 agreed (docs/MESH_REDUCTION.md, P1), issue #1224';
/** The dependant's automatic mesh mode read (rig-parts c03dd8a, its PR #131): two types of the agreed row it uses that no row had recorded — found by rigc#1238 D1, recorded by #1241. */
const OBSERVED_IN_131 = 'rig-parts c03dd8a (its PR #131), issue #1241';
/**
 * The second agreed row: the motion comparison, which the same contract puts
 * on an entry of its own, `rig-c/meshcompare` (docs/MESH_REDUCTION.md P1
 * and P2 — the core is the only poser, so the entry needs nothing installed
 * beside the package), added by issue #1230. Its one function is also CALLED
 * from the install with the runtime taken away — `MESHCOMPARE_PROBE_SOURCE`,
 * the contract's `MQ45`.
 */
const AGREED_IN_1230 = 'rig-parts#126 agreed (docs/MESH_REDUCTION.md, P1 and P2), issue #1230';
/**
 * The third agreed row: the skinning residual's envelope helper, which the dependant asked to be rig-c's — "one
 * definition, under rig-c's controls, so parts and the measurement agree on what `linear` means" (rig-parts#126,
 * comment 6072801422, Q3; docs/MESH_REDUCTION.md §7) — and the types of the input it fills
 * (`MeshMeasureInput.skinning`), added by issue #1294 on `rig-c/mesh`, which the measurement already lives behind.
 */
const AGREED_IN_1294 = 'rig-parts#126 agreed (docs/MESH_REDUCTION.md §7, Q3), issue #1294';
/** The deflate the PNG writer uses, for the dependant that writes APNG with the same call and switches in a card of its own. */
const AGREED_IN_1860 = "agreed for parts' APNG writer, issue #1860";
/**
 * The poser a runtime-free web player links (issue #1275): rig-play poses
 * `skeleton.model.json` with rigc's own core and was seen importing these from
 * the core's files through the pattern courtesy, which promises nothing. The
 * entry re-exports them (`src/core/entry.ts`) and needs nothing installed
 * beside the package; phase three CALLS `readModel` and `poseRawSetup` from the
 * install, and bundles the entry for a browser (`CORE_PROBE_SOURCE`).
 */
const OBSERVED_IN_1275 = 'rig-play (the successor of spine-html), issue #1275';
/**
 * The live track (issue #1276): promised before it could be observed, as the
 * agreed rows above were — the rig-play 1.0 plan asked for it on the issue
 * (a player steps once per frame by a `dt` it does not know in advance), and
 * the player's own cards are filed on its repository. RELEASING.md *The import
 * surface* says why.
 */
const REQUESTED_IN_1276 = 'rig-play 1.0 plan, requested on issue #1276';
/**
 * The player's four shapes (issue #1336), requested in writing on the issue
 * before the player could call them — the row above's exception again: the
 * types of `TrackOptions.adjust` (piece (b), an option of `openTrack`, which
 * that row holds), and the live tracks over several animations, `openTracks`,
 * with the types of its options, its state and a track's current entry
 * (piece (a)). Issue #1344's entry alpha and additive blending are fields and
 * a method of those same types, so they ride on this row (RELEASING.md *The
 * import surface*).
 */
const REQUESTED_IN_1336 = 'rig-play player migration, requested on issue #1336';
/**
 * The render's physics clock on the core entry (issue #1396): the live tracks
 * take a `clock` option, and the player asked on the issue for the clock the
 * render steps with — `physicsClockStep` and `PHYSICS_CLOCK_LEAD` — to be
 * importable from `rig-c/core` before it could pass it (play#103). The
 * option is a field of `TrackOptions` and `TracksOptions`, which the rows
 * above already name; this row holds the two symbols.
 */
const REQUESTED_IN_1396 = 'rig-play fixed-step clock, requested on issue #1396';
/**
 * The world the physics answers (issue #1416): the live tracks take
 * `setEnvironment`, `physicsTranslate` and `physicsRotate` — methods of
 * `LiveTrack` and `LiveTracks`, which the rows above name — and the issue
 * asked for the environment as a type the consumer sets, so the type a
 * player builds one with is importable from `rig-c/core`. This row holds it.
 */
const REQUESTED_IN_1416 = 'the environment the physics answers, requested on issue #1416';
/** The additive context a local-adjust callback reads (issue #1540). */
const REQUESTED_IN_1540 = 'local-adjust evaluation context, requested on issue #1540';
/**
 * The poser's Bézier evaluation (issue #1417): rig-c/pose fits Bézier curves
 * to dense keys and holds each fit to a tolerance measured the way the poser
 * draws a curve — the ten-piece polyline, not the exact cubic — so it asked
 * for `bezierPolyline` and `BEZIER_PIECES` on `rig-c/core` rather than keep a
 * mirror of them. The entry re-exports the one function the poser calls
 * (`CA12` holds the identity); this row holds the two symbols.
 */
const REQUESTED_IN_1417 = 'rig-c/pose curve fitting, requested on issue #1417';
/** The player's named setup geometry read, agreed on issue #1538. */
const REQUESTED_IN_1538 = 'rig-play named setup mesh read, requested on issue #1538';
/** The player's per-instance physics preview controls, agreed on issue #1541. */
const REQUESTED_IN_1541 = 'rig-play live named physics parameters, requested on issue #1541';
/** The in-place runtime poser, requested for play#200 on issue #1591 — experimental: read here, not promised. */
const REQUESTED_IN_1591 = 'rig-play in-place poser (play#200), requested on issue #1591';
/** The compiler's own lattice/reach preflight, agreed for parts#378 on core#1450. */
const AGREED_IN_1450 = 'parts#378 segments preflight, agreed on issue #1450';

export const OBSERVED_SYMBOLS: ObservedEntry[] = [
  // Consumer main audit before the 3.0 removals (issue #1668).
  {"entry": "./rig", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"RIG_BONE_INHERIT": "constant"}, "types": ["RigBoneInherit", "RigStop"]},
  {"entry": "./core", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"IRR_OFFSET": "constant", "RUNTIME_PI": "constant"}, "types": []},
  {"entry": "./render-shared", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {}, "types": ["GeometryFile"]},
  {"entry": "./deformgen", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"evaluateDeformTransform": "function"}, "types": ["DeformTransform"]},
  {"entry": "./environment", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"ENVIRONMENT_SPEC": "constant", "EnvironmentError": "function", "environmentResponse": "function", "readEnvironmentSchedule": "function"}, "types": []},
  {"entry": "./motion", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"parseMotionSpec": "function"}, "types": ["MotionSpec"]},
  {"entry": "./passthrough", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"DRAWN_ALPHA": "constant"}, "types": []},
  {"entry": "./stop", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"expandStops": "function"}, "types": []},
  {"entry": "./meshrasters", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"artRastersOf": "function", "stepRastersOf": "function"}, "types": []},
  {"entry": "./seam", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {"seamsOf": "function", "seamGridOf": "function"}, "types": ["SeamFile", "SeamGrid"]},
  {"entry": "./folds", "observed": "parts main, issue #1668", "needsRuntime": false, "values": {}, "types": ["FoldsFile"]},
  {"entry": "./model", "observed": "pose main test, issue #1668", "needsRuntime": false, "values": {"modelDocument": "function"}, "types": []},
  {"entry": "./tools/png_probe", "observed": "retained exact PNG helper, issue #1668", "needsRuntime": false, "values": {"decodePng": "function", "differs": "function"}, "types": []},

  {
    entry: './runtime', observed: REQUESTED_IN_1591, needsRuntime: false,
    experimental: 'stage 0 of issue #1591; not promised until the runtime poser stabilises',
    values: {
      compileRuntime: 'function', RuntimePose: 'function', RuntimeRefusal: 'function', RuntimeInputError: 'function',
      RUNTIME_FEATURES: 'constant', RUNTIME_STAGE: 'constant',
    },
    types: ['RuntimeModel', 'RuntimeOptions', 'RuntimeMissing', 'RuntimeFeature', 'RuntimeAnimation', 'RuntimeAttachment', 'RuntimeSlot'],
  },
  {
    entry: './render-shared', observed: 'parts#713 checked renderer reads, agreed on core#1561', needsRuntime: false,
    values: {
      loadCandidate: 'function', throughPoser: 'function', sampleAnimation: 'function', sampleSetupPose: 'function',
      pageFor: 'function', projector: 'function', rasterisePiece: 'function', renderFrame: 'function',
      CandidateAtlasError: 'function', CandidatePairError: 'function', PoserChoiceError: 'function',
      SlotSubsetError: 'function', SpineRuntimeError: 'function', CoreInputError: 'function',
    },
    types: ['Candidate', 'SkeletonFacts', 'PoserChoice', 'PoserName', 'MakeCorePoser', 'Poser', 'Posed', 'PoseSource',
      'PoseOptions', 'DrawOptions', 'SkinRoster', 'SlotSubset', 'Frame', 'BoneSnapshot', 'AttachmentPose', 'AttachmentRest',
      'Piece', 'PieceCommon', 'PieceTexture', 'UvWindow', 'Quad', 'Mesh', 'ClipSource', 'Viewport', 'EmitPixel',
      'Plate', 'RGBA', 'EnvironmentStep', 'EnvironmentChange'],
  },
  {
    entry: './mesh', observed: AGREED_IN_1450, needsRuntime: false,
    values: { buildSegmentsLattice: 'function', segmentDistance: 'function', influenceShares: 'function' },
    types: ['SegmentsLattice', 'SegmentsLatticeReport', 'EntrySegment', 'SegmentsInfluence', 'InfluenceShares'],
  },
  {
    entry: './plate',
    observed: OBSERVED_IN_1167,
    needsRuntime: false,
    values: { decodePng: 'function', encodePng: 'function', PNG_SIGNATURE: 'constant', pngChunk: 'function' },
    types: [],
  },
  { entry: './plate', observed: AGREED_IN_1860, needsRuntime: false, values: { deflate9: 'function' }, types: [] },
  { entry: './font5x7', observed: OBSERVED_IN_1167, needsRuntime: false, values: { drawText: 'function', GLYPH_H: 'constant' }, types: [] },
  {
    entry: './transform',
    observed: OBSERVED_IN_1167,
    needsRuntime: false,
    values: { computeWorldTransforms: 'function', cropToSpineY: 'function', toBoneLocal: 'function' },
    types: ['BoneTransform'],
  },
  {
    entry: './render',
    observed: OBSERVED_IN_1167,
    needsRuntime: true,
    values: { loadPosable: 'function', sampleAnimation: 'function', sampleSetupPose: 'function' },
    types: ['BoneSnapshot', 'Frame', 'Mesh'],
  },
  { entry: './png', observed: OBSERVED_IN_1167, needsRuntime: false, values: { assertPng: 'function' }, types: [] },
  { entry: './compile', observed: OBSERVED_IN_1167, needsRuntime: false, values: { headerBoxNumber: 'function' }, types: [] },
  {
    entry: './transform',
    observed: OBSERVED_IN_1212,
    needsRuntime: false,
    values: { computeExactFrameTransforms: 'function', normaliseDegrees: 'function', toWorld: 'function' },
    types: [],
  },
  {
    entry: './rig',
    observed: OBSERVED_IN_1212,
    needsRuntime: false,
    values: {
      parseRigSpec: 'function',
      splitRigSkin: 'function',
      RIG_SPEC_VERSION: 'constant',
      RIG_SKIN_CONSTRAINT_KEYS: 'constant',
      RIG_KEYS: 'constant',
    },
    types: ['RigSpec', 'RigBone', 'RigConstraint', 'RigSkin', 'RigSkinConstraintKey'],
  },
  {
    entry: './mesh',
    observed: OBSERVED_IN_1212,
    needsRuntime: false,
    values: {
      traceAlphaOutline: 'function',
      traceOutline: 'function',
      earClip: 'function',
      offsetPolygon: 'function',
      prunePolygon: 'function',
      simplifyClosedPolygon: 'function',
      signedArea: 'function',
      findSelfIntersection: 'function',
      checkHullOrder: 'function',
      measureAuthoredMeshFit: 'function',
      MeshError: 'function',
    },
    types: ['AlphaMask'],
  },
  { entry: './errors', observed: OBSERVED_IN_1212, needsRuntime: false, values: { CompileError: 'function' }, types: [] },
  {
    entry: './mesh',
    observed: AGREED_IN_1224,
    needsRuntime: false,
    values: { measureMeshQuality: 'function', writeMeshQualityReport: 'function', MeshReductionError: 'function', MESH_QUALITY_REPORT_SPEC: 'constant', reduceMesh: 'function' },
    types: [
      'MeshMeasureInput',
      'MeshQualityReport',
      'MeasureRow',
      'EvidenceSection',
      'CandidateReport',
      'EffectiveSettings',
      'MeshCounts',
      'Termination',
      'MeshReductionInput',
      'MeshReductionResult',
      'ReducedMesh',
      'ReductionChanges',
      'DeformTimelineInput',
      'DeformKeyInput',
    ],
  },
  {
    entry: './mesh',
    observed: OBSERVED_IN_131,
    needsRuntime: false,
    values: { reduceMesh: 'function' },
    types: ['SourceMesh', 'RefinementRegion'],
  },
  {
    entry: './mesh',
    observed: AGREED_IN_1294,
    needsRuntime: false,
    values: { skinningEnvelopeBone: 'function' },
    types: ['SkinningEnvelope', 'SkinningEnvelopeBone', 'SkinningResidualInput', 'SkinningDetail', 'SkinningEcho', 'BoneMotionRange', 'EnvelopeBoneRanges'],
  },
  {
    entry: './meshcompare',
    observed: AGREED_IN_1230,
    needsRuntime: false,
    values: { compareMeshesInMotion: 'function', uvCarriers: 'function' },
    types: ['MotionComparisonInput', 'BuiltCandidate', 'CompareAttachment'],
  },
  {
    entry: './meshcompare',
    observed: 'rig-c/parts#776 and rig-c/core#1595',
    needsRuntime: false,
    values: { prepareMotionReference: 'function', comparePreparedMotion: 'function' },
    types: ['MotionReferenceInput', 'PreparedMotionReference'],
  },
  {
    entry: './core',
    observed: OBSERVED_IN_1275,
    needsRuntime: false,
    values: {
      readModel: 'function',
      underSkin: 'function',
      underNoSkin: 'function',
      CoreInputError: 'function',
      CORE_DOCUMENT_SPEC: 'constant',
      CORE_DOCUMENT_SPECS: 'constant',
      CORE_BLEND_MODES: 'constant',
      activeBones: 'function',
      poseRawSetup: 'function',
      poseRawAnimation: 'function',
      poseRawAnimationEach: 'function',
      loopedTime: 'function',
      setupBounds: 'function',
      poseWalkSetup: 'function',
      poseLoopingWalk: 'function',
      documentPageLookup: 'function',
      drawnRegions: 'function',
      regionPageUvs: 'function',
      meshPageUvs: 'function',
      readUvSequences: 'function',
      clipThrough: 'function',
      clipShapeOf: 'function',
      convexWhy: 'function',
      REGION_UVS: 'constant',
      REGION_TRIANGLES: 'constant',
      eventsFired: 'function',
    },
    types: [
      'CompiledDocument',
      'RawPose',
      'RawBone',
      'RawDrawn',
      'RawClip',
      'RawClipped',
      'RawEvent',
      'RawReset',
      'WalkPose',
      'CoreSlotRow',
      'CoreBlendMode',
      'ClipShape',
      'ClipResult',
      'DrawnRegion',
      'UvPage',
      'UvRegion',
      'UvSource',
      'ModelPage',
      'ModelPageRegion',
    ],
  },
  { entry: './core', observed: REQUESTED_IN_1276, needsRuntime: false, values: { openTrack: 'function' }, types: ['LiveTrack', 'TrackOptions'] },
  { entry: './core', observed: REQUESTED_IN_1336, needsRuntime: false, values: { openTracks: 'function' }, types: ['LocalAdjust', 'AdjustableLocals', 'BoneLocals', 'LiveTracks', 'TracksOptions', 'MixOptions', 'QueueOptions', 'TrackEntryView'] },
  { entry: './core', observed: REQUESTED_IN_1396, needsRuntime: false, values: { physicsClockStep: 'function', PHYSICS_CLOCK_LEAD: 'constant' }, types: [] },
  { entry: './core', observed: REQUESTED_IN_1540, needsRuntime: false, values: {}, types: ['LocalAdjustContext'] },
  { entry: './core', observed: REQUESTED_IN_1416, needsRuntime: false, values: {}, types: ['PhysicsEnvironment'] },
  { entry: './core', observed: REQUESTED_IN_1417, needsRuntime: false, values: { bezierPolyline: 'function', BEZIER_PIECES: 'constant' }, types: [] },
  { entry: './core', observed: REQUESTED_IN_1538, needsRuntime: false, values: { readSetupMesh: 'function' }, types: ['SetupMesh', 'SetupMeshTarget'] },
  { entry: './core', observed: REQUESTED_IN_1541, needsRuntime: false, values: {}, types: ['PhysicsParameters', 'PhysicsParameterPatch', 'PhysicsParameterRead'] },
  { entry: './core', observed: 'rig-play scene camera float32 storage, issue #1795', needsRuntime: false, values: { f32: 'function' }, types: [] },
  { entry: './core', observed: 'rig-parts dial stretch geometry, issue #1799', needsRuntime: false, values: { poseSlider: 'function' }, types: [] },
];
