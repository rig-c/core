import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { failRefusal, isRecord, own, readObject } from './input.ts';

export const REQUIRED_READER_PINS = {
  'pixi.js': '8.22.0',
  phaser: '3.90.0',
} as const;

/**
 * Verify that `package.json`, `bun.lock`, and `node_modules` under `packageRoot`
 * pin `pixi.js` to `"8.22.0"` and `phaser` to `"3.90.0"` with exact versions
 * (no caret/tilde ranges, no drift between manifest, lockfile, and installed package).
 */
export function verifyPinnedReaderPackages(packageRoot: string): {
  pixiBundlePath: string;
  phaserBundlePath: string;
} {
  const pkgJsonPath = join(packageRoot, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    failRefusal(`package.json not found at ${pkgJsonPath}`);
  }
  const pkgJson = readObject(pkgJsonPath);
  const dependencies = own(pkgJson, 'dependencies');
  const devDependencies = own(pkgJson, 'devDependencies');

  const lockPath = join(packageRoot, 'bun.lock');
  if (!existsSync(lockPath)) {
    failRefusal(`bun.lock not found at ${lockPath}`);
  }
  const lock = readObject(lockPath, Bun.JSONC.parse);
  const rootDevDependencies = own(own(own(lock, 'workspaces'), ''), 'devDependencies');
  const packages = own(lock, 'packages');

  if (dependencies !== undefined && !isRecord(dependencies)) {
    failRefusal(`${pkgJsonPath} dependencies is ${JSON.stringify(dependencies)}, required a dependency table`);
  }
  if (devDependencies !== undefined && !isRecord(devDependencies)) {
    failRefusal(`${pkgJsonPath} devDependencies is ${JSON.stringify(devDependencies)}, required a dependency table`);
  }
  for (const [pkg, requiredVersion] of Object.entries(REQUIRED_READER_PINS)) {
    if (dependencies !== undefined && Object.hasOwn(dependencies, pkg)) {
      failRefusal(
        `${pkgJsonPath} lists ${JSON.stringify(pkg)} under dependencies (${JSON.stringify(dependencies[pkg])}); reader packages must stay in devDependencies so the published package links zero runtime dependencies`,
      );
    }
    const foundSpec = own(devDependencies, pkg);
    if (foundSpec === undefined) {
      failRefusal(
        `${pkgJsonPath} devDependencies[${JSON.stringify(pkg)}] is missing (required exact pin ${JSON.stringify(requiredVersion)})`,
      );
    }
    if (typeof foundSpec !== 'string' || foundSpec !== requiredVersion) {
      failRefusal(
        `${pkgJsonPath} devDependencies[${JSON.stringify(pkg)}] is ${JSON.stringify(foundSpec)}, required exact pin ${JSON.stringify(requiredVersion)} (no range prefix or version drift)`,
      );
    }

    const lockSpec = own(rootDevDependencies, pkg);
    if (lockSpec !== requiredVersion) {
      failRefusal(
        `${lockPath} records ${JSON.stringify(pkg)} spec as ${JSON.stringify(lockSpec ?? null)}, required exact pin ${JSON.stringify(requiredVersion)}`,
      );
    }
    const lockPackage = own(packages, pkg);
    const resolution = Array.isArray(lockPackage) ? lockPackage[0] : undefined;
    const resolvedVersion = typeof resolution === 'string' && resolution.startsWith(`${pkg}@`)
      ? resolution.slice(pkg.length + 1)
      : null;
    if (resolvedVersion !== requiredVersion) {
      failRefusal(
        `${lockPath} resolves ${JSON.stringify(pkg)} to ${JSON.stringify(resolvedVersion)}, required ${JSON.stringify(requiredVersion)}`,
      );
    }

    // Verify installed node_modules/<pkg>/package.json version.
    const installedPkgPath = join(packageRoot, 'node_modules', pkg, 'package.json');
    if (!existsSync(installedPkgPath)) {
      failRefusal(`installed package metadata not found at ${installedPkgPath} (expected ${pkg}@${requiredVersion})`);
    }
    const installedVersion = own(readObject(installedPkgPath), 'version');
    if (installedVersion !== requiredVersion) {
      failRefusal(
        `${installedPkgPath} has version ${JSON.stringify(installedVersion)}, required exact pin ${JSON.stringify(requiredVersion)}`,
      );
    }
  }

  const pixiBundlePath = join(packageRoot, 'node_modules', 'pixi.js', 'dist', 'pixi.min.js');
  if (!existsSync(pixiBundlePath)) {
    failRefusal(`pixi.js browser bundle not found at ${pixiBundlePath}`);
  }
  const phaserBundlePath = join(packageRoot, 'node_modules', 'phaser', 'dist', 'phaser.js');
  if (!existsSync(phaserBundlePath)) {
    failRefusal(`phaser browser bundle not found at ${phaserBundlePath}`);
  }

  return { pixiBundlePath, phaserBundlePath };
}
