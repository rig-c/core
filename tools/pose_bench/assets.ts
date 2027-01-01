import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { REPO_ROOT } from './paths.ts';
import type { SkeletonName } from './stages.ts';

// ---------------------------------------------------------------------------
// Asset resolution & automatic preparation (works locally and on `nova`)
// ---------------------------------------------------------------------------

interface SkeletonAssets {
  name: SkeletonName;
  modelText: string;
  parsedModel: unknown;
  spineJsonText: string;
  atlasText: string;
}

const RAW_SPINE_EXAMPLES = 'https://raw.githubusercontent.com/EsotericSoftware/spine-runtimes/4.3/examples';

async function fetchFileIfMissing(url: string, dest: string): Promise<void> {
  if (existsSync(dest)) return;
  mkdirSync(dirname(dest), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`failed to fetch ${url}: HTTP ${res.status}`);
  writeFileSync(dest, new Uint8Array(await res.arrayBuffer()));
}

export async function ensureBenchAssets(benchDir?: string): Promise<Record<SkeletonName, SkeletonAssets>> {
  const fallbackTmpDir = join(tmpdir(), 'rigc-pose-bench-assets');
  const candidates = [
    ...(benchDir === undefined ? [] : [resolve(benchDir)]),
    resolve(REPO_ROOT, '..', 'rig-adapters', 'public', 'bench'),
    resolve(REPO_ROOT, '..', '..', '..', 'rig-adapters', 'public', 'bench'),
    fallbackTmpDir,
  ];
  let chosenDir = candidates.find((dir) =>
    existsSync(join(dir, 'spineboy', 'skeleton.model.json')) &&
    existsSync(join(dir, 'raptor', 'skeleton.model.json')),
  );

  if (chosenDir === undefined) {
    chosenDir = fallbackTmpDir;
    for (const name of ['spineboy', 'raptor'] as const) {
      const workDir = join(chosenDir, '_src', name);
      const specDir = join(workDir, 'ingested');
      const outDir = join(chosenDir, name);
      mkdirSync(specDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });
      const jsonFile = `${name}-pro.json`;
      const atlasFile = `${name}.atlas`;
      const pngFile = `${name}.png`;
      await fetchFileIfMissing(`${RAW_SPINE_EXAMPLES}/${name}/export/${jsonFile}`, join(workDir, jsonFile));
      await fetchFileIfMissing(`${RAW_SPINE_EXAMPLES}/${name}/export/${atlasFile}`, join(workDir, atlasFile));
      await fetchFileIfMissing(`${RAW_SPINE_EXAMPLES}/${name}/export/${pngFile}`, join(workDir, pngFile));
      writeFileSync(join(outDir, jsonFile), readFileSync(join(workDir, jsonFile)));
      writeFileSync(join(outDir, atlasFile), readFileSync(join(workDir, atlasFile)));
      writeFileSync(join(outDir, pngFile), readFileSync(join(workDir, pngFile)));

      const ingest = spawnSync(
        process.execPath,
        [join(REPO_ROOT, 'cli.ts'), 'ingest', join(workDir, jsonFile), '--out', specDir, '--art', 'none'],
        { cwd: REPO_ROOT, encoding: 'utf8' },
      );
      if (ingest.status !== 0 && !existsSync(join(specDir, 'rig.json'))) {
        throw new Error(`ingest ${name} failed: ${ingest.stderr || ingest.stdout}`);
      }

      writeFileSync(join(outDir, 'rig.json'), readFileSync(join(specDir, 'rig.json')));
      writeFileSync(join(outDir, 'motion.json'), readFileSync(join(specDir, 'motion.json')));
      if (existsSync(join(specDir, 'findings.json'))) {
        writeFileSync(join(outDir, 'findings.json'), readFileSync(join(specDir, 'findings.json')));
      }

      const build = spawnSync(
        process.execPath,
        [
          join(REPO_ROOT, 'cli.ts'),
          'build',
          '--rig',
          'rig.json',
          '--motion',
          'motion.json',
          '--atlas-in',
          atlasFile,
          '--out',
          '.',
        ],
        { cwd: outDir, encoding: 'utf8' },
      );
      if (build.status !== 0) throw new Error(`build ${name} failed: ${build.stderr || build.stdout}`);
    }
  }

  const loadOne = (name: SkeletonName): SkeletonAssets => {
    const dir = join(chosenDir as string, name);
    const modelText = readFileSync(join(dir, 'skeleton.model.json'), 'utf8');
    const spineJsonText = readFileSync(join(dir, `${name}-pro.json`), 'utf8');
    const atlasText = readFileSync(join(dir, `${name}.atlas`), 'utf8');
    return {
      name,
      modelText,
      parsedModel: JSON.parse(modelText),
      spineJsonText,
      atlasText,
    };
  };

  return {
    spineboy: loadOne('spineboy'),
    raptor: loadOne('raptor'),
  };
}
