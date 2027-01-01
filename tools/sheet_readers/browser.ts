import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHarnessHtml } from './browser-harness.ts';
import type { LoadedSetPack } from './host-sheet.ts';
import { failRefusal } from './input.ts';

export function verifyBrowserExecutable(browserPath: string): string {
  if (!existsSync(browserPath)) {
    failRefusal(
      `Playwright Chromium browser not found at ${browserPath}\n` +
        `  Install Playwright Chromium or pass --browser /path/to/chrome`,
    );
  }
  const probe = Bun.spawnSync([browserPath, '--version'], {
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 15_000,
  });
  const out = Buffer.from(probe.stdout).toString('utf8').trim();
  const err = Buffer.from(probe.stderr).toString('utf8').trim();
  if (probe.exitCode !== 0 || out.length === 0) {
    const detail = [out, err].filter((s) => s.length > 0).join(' | ') || '(no output)';
    failRefusal(
      `browser executable ${browserPath} --version failed (exit ${String(probe.exitCode)}): ${detail}`,
    );
  }
  return out.split('\n')[0]!.trim();
}

interface ReaderSetReport {
  setIndex: number;
  namespace: string;
  pagesCount: number;
  framesCount: number;
  pixi: {
    version: string;
    alphaMode: string;
    linkedSheetsCount: number;
    relatedMultiPacks: string[];
    totalTexturesLoaded: number;
    trimmedFramesCount: number;
    emptyFramesCount: number;
    maxPivotDriftPx: number;
    chronologicalOrderHeld: boolean;
    multipageMembershipHeld: boolean;
    lightBgMaxChannelDelta: number;
    lightBgDiffPixels: number;
    darkBgMaxChannelDelta: number;
    darkBgDiffPixels: number;
    faults: string[];
  };
  phaser: {
    version: string;
    textureSourcesCount: number;
    totalFramesLoaded: number;
    trimmedFramesCount: number;
    emptyFramesCount: number;
    maxPivotDriftPx: number;
    chronologicalOrderHeld: boolean;
    multipageMembershipHeld: boolean;
    lightBgMaxChannelDelta: number;
    lightBgDiffPixels: number;
    darkBgMaxChannelDelta: number;
    darkBgDiffPixels: number;
    faults: string[];
  };
}

interface BrowserHarnessPayload {
  ok: boolean;
  error?: string;
  pixiVersion?: string;
  phaserVersion?: string;
  sets?: ReaderSetReport[];
}

export async function runBrowserHarness(
  browserPath: string,
  timeoutSec: number,
  loadedSets: readonly LoadedSetPack[],
  bundles: { pixiBundlePath: string; phaserBundlePath: string },
): Promise<BrowserHarnessPayload> {
  const { pixiBundlePath, phaserBundlePath } = bundles;
  let resolveReport!: (payload: BrowserHarnessPayload) => void;
  const reportPromise = new Promise<BrowserHarnessPayload>((r) => {
    resolveReport = r;
  });

  const harnessHtml = buildHarnessHtml(loadedSets.length);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req): Promise<Response> {
      const url = new URL(req.url);
      if (url.pathname === '/harness.html' || url.pathname === '/') {
        return new Response(harnessHtml, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      if (url.pathname === '/lib/pixi.min.js') {
        return new Response(Bun.file(pixiBundlePath), {
          headers: { 'content-type': 'application/javascript; charset=utf-8' },
        });
      }
      if (url.pathname === '/lib/phaser.js') {
        return new Response(Bun.file(phaserBundlePath), {
          headers: { 'content-type': 'application/javascript; charset=utf-8' },
        });
      }
      if (url.pathname === '/report' && req.method === 'POST') {
        const payload = (await req.json()) as BrowserHarnessPayload;
        resolveReport(payload);
        return new Response('ok');
      }
      const setMatch = /^\/sets\/(\d+)\/(.+)$/.exec(url.pathname);
      if (setMatch !== null) {
        const idx = Number(setMatch[1]);
        const rel = setMatch[2]!;
        const setPack = loadedSets[idx];
        if (setPack === undefined) return new Response('not found', { status: 404 });
        if (rel === 'ref-light.bin') {
          return new Response(setPack.lightRef, {
            headers: { 'content-type': 'application/octet-stream' },
          });
        }
        if (rel === 'ref-dark.bin') {
          return new Response(setPack.darkRef, {
            headers: { 'content-type': 'application/octet-stream' },
          });
        }
        if (rel.includes('..') || rel.includes('/')) {
          return new Response('forbidden', { status: 403 });
        }
        const filePath = join(setPack.setDir, rel);
        if (!existsSync(filePath)) return new Response('not found', { status: 404 });
        const contentType = rel.endsWith('.json')
          ? 'application/json; charset=utf-8'
          : rel.endsWith('.png')
            ? 'image/png'
            : 'application/octet-stream';
        return new Response(Bun.file(filePath), { headers: { 'content-type': contentType } });
      }
      return new Response('not found', { status: 404 });
    },
  });

  const userDataDir = mkdtempSync(join(tmpdir(), 'rigc-sheet-readers-profile-'));
  const proc = Bun.spawn(
    [
      browserPath,
      '--headless',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${server.port}/harness.html`,
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<BrowserHarnessPayload>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`headless browser timed out after ${timeoutSec}s`));
    }, timeoutSec * 1000);
  });

  let payload: BrowserHarnessPayload;
  try {
    payload = await Promise.race([reportPromise, timeoutPromise]);
  } catch (err) {
    try {
      proc.kill(9);
    } catch {}
    server.stop(true);
    rmSync(userDataDir, { recursive: true, force: true });
    failRefusal((err as Error).message);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  try {
    proc.kill(9);
  } catch {}
  await proc.exited.catch(() => {});
  server.stop(true);
  rmSync(userDataDir, { recursive: true, force: true });

  return payload;
}
