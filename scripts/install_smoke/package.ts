import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The repository this script packs — it is the subject, and nothing else reaches the fixture. */
export const ROOT = resolve(import.meta.dir, '../..');

/**
 * The name the package is published and installed under, read from the
 * `package.json` this tree packs and never written here: every bare specifier
 * the fixture and the probes import, the directory an install lands in and the
 * spec `--source registry` asks for are spelled from it. The package was
 * renamed once (issue #1258), and a literal here would have kept installing
 * one name while the tree packed the other.
 */
export const NAME = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name?: string }).name ?? '';
if (NAME === '') throw new Error(`install_smoke: ${join(ROOT, 'package.json')} declares no name, so there is no package to install`);

/**
 * The runtime, which the package declares as a devDependency only (issue
 * #1061): an install has none, and the launcher then runs `cli_core.ts`. The
 * smoke measures that install first, then adds the runtime beside it and
 * measures the same `rigc` running `cli.ts`, then takes it away again.
 */
export const RUNTIME = '@esotericsoftware/spine-core';
