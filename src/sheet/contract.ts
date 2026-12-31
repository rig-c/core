import type { Plate } from '../../tools/plate.ts';
import { DEFAULT_PADDING, DEFAULT_PAGE_SIZE, type PageEdges } from '../atlas.ts';
import type { EnvironmentStep } from '../environment.ts';
import type { Frame, PinnedViewport, SlotSubset, Viewport, sidecarViewport } from '../render_shared.ts';

/** Supported `--sheet-format` values on `rigc render --sheet`. */
export const SHEET_FORMATS = ['json-hash'] as const;
export type SheetFormat = (typeof SHEET_FORMATS)[number];
export const DEFAULT_SHEET_FORMAT: SheetFormat = 'json-hash';

/** File names and format tags written by `rigc render --sheet`. */
export const SHEET_PAGE_STEM = 'sheet';
export const SHEET_MANIFEST_FILE = 'sheet-manifest.json';
export const SHEET_MANIFEST_SPEC = 'rigc-sheet/1';
export const SHEET_PAGE_SIZE = DEFAULT_PAGE_SIZE;
export const SHEET_PADDING = DEFAULT_PADDING;

/** Refusal of a `--sheet` invocation whose frame dimensions or flags cannot be packed. */
export class SheetUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetUsageError';
  }
}

/** Failure of the pre-write spritesheet self-check (`verifySheetPack`). */
export class SheetInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetInvariantError';
  }
}

/** One entry in a `sheet*.json` TexturePacker-style `frames` hash table. */
export interface SheetJsonFrameEntry {
  frame: { x: number; y: number; w: number; h: number };
  rotated: false;
  trimmed: boolean;
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
  anchor: { x: number; y: number };
}

/** Per-page `sheet*.json` document (`json-hash`), shared by PixiJS `Spritesheet` and Phaser 3 `JSONHash`. */
export interface SheetJsonHashDocument {
  frames: Record<string, SheetJsonFrameEntry>;
  animations: Record<string, string[]>;
  meta: {
    app: 'rig-c';
    format: 'RGBA8888';
    image: string;
    size: { w: number; h: number };
    scale: '1';
    related_multi_packs?: string[];
  };
}

/** Per-page summary in `sheet-manifest.json`. */
export interface SheetManifestPage {
  index: number;
  image: string;
  table: string;
  width: number;
  height: number;
  occupancy: number;
  frames: string[];
}

/** Per-frame record in `sheet-manifest.json`, ordered by chronological frame index `0..sampled - 1`. */
export interface SheetManifestFrame {
  index: number;
  key: string;
  time: number;
  page: number;
  image: string;
  table: string;
  empty: boolean;
  frame: { x: number; y: number; w: number; h: number };
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
  anchor: { x: number; y: number };
}

/** Source file identities recorded in `sheet-manifest.json` (`source`). */
export interface SheetManifestSource {
  skeleton: { file: string; sha256: string };
  model: { file: string; sha256: string } | null;
}

/** The per-set `sheet-manifest.json` (`rigc-sheet/1`) document. */
export interface SheetManifest {
  spec: typeof SHEET_MANIFEST_SPEC;
  format: SheetFormat;
  namespace: string;
  source: SheetManifestSource;
  animation: string | null;
  skin?: string;
  slots?: string[];
  hidden?: string[];
  environment?: EnvironmentStep[];
  /** The whole loops walked before the loop these frames record (`render --preroll`, issue #1684); absent without it. */
  preroll?: number;
  physicsMode?: 'off';
  pinned?: PinnedViewport;
  fps: number;
  duration: number;
  sampled: number;
  endpointPolicy: 'inclusive-grid';
  alphaMode: 'straight';
  filterPolicy: {
    recommended: 'linear';
    paddingPx: number;
    extrusion: 'clamp-edge';
  };
  pageEdges: PageEdges;
  pageSize: number;
  padding: number;
  sourceSize: { w: number; h: number };
  viewport: ReturnType<typeof sidecarViewport>;
  pivot: {
    world: [0, 0];
    canvasPx: { x: number; y: number };
    anchor: { x: number; y: number };
  };
  pages: SheetManifestPage[];
  frames: SheetManifestFrame[];
}

/** One packed page of a rendered set's spritesheet, ready to write after `verifySheetPack`. */
export interface SheetPackedPage {
  index: number;
  image: string;
  table: string;
  plate: Plate;
  json: SheetJsonHashDocument;
  jsonText: string;
  occupancy: number;
}

/** Complete in-memory result for one animation set's spritesheet export. */
export interface SheetSetPack {
  setName: string;
  namespace: string;
  format: SheetFormat;
  pageEdges: PageEdges;
  pages: SheetPackedPage[];
  manifest: SheetManifest;
  manifestText: string;
  untrimmedPlates: Plate[];
}

/** Options for building one animation set's spritesheet pack. */
export interface BuildSheetSetOptions {
  rigName: string;
  setName: string;
  animation: string | null;
  fps: number;
  maxSide: number;
  viewport: Viewport;
  frames: readonly Frame[];
  atlasPages: Map<string, Plate>;
  source?: SheetManifestSource;
  format?: SheetFormat;
  pageEdges?: PageEdges;
  skin?: string;
  subset?: SlotSubset;
  environment?: EnvironmentStep[];
  preroll?: number;
  physicsMode?: 'off';
  pinned?: PinnedViewport;
  /** For negative-control testing in `selftest.ts` only: reverse the input order handed to `packAtlas`. */
  reversePackInputs?: boolean;
}
