import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../../support/harness-temp.ts';

export function createProvenanceFixture(packageName: string) {
  const mock = mkdtempSync(join(harnessTemp(), 'rigc-provenance-'));
  const bin = join(mock, 'bin');
  mkdirSync(bin);
  const trace = join(mock, 'calls.txt');
  const checkedOut = '1'.repeat(40);
  const different = '2'.repeat(40);
  const bodies: Record<string, string> = {
    git:
      'printf "git %s\\n" "$*" >> "$MOCK_TRACE"\n' +
      'case "$*" in\n' +
      '  "rev-parse HEAD") printf "%s\\n" "$MOCK_HEAD";;\n' +
      '  "rev-parse --verify --quiet refs/tags/"*"^{commit}") [ "$MOCK_LOCAL_TAG_EXIT" = 0 ] || exit "$MOCK_LOCAL_TAG_EXIT"; printf "%s\\n" "$MOCK_LOCAL_TAG_SHA";;\n' +
      '  "rev-parse --verify --quiet refs/remotes/origin/main") [ "$MOCK_MAIN_EXIT" = 0 ] || exit "$MOCK_MAIN_EXIT"; printf "%s\\n" "$MOCK_MAIN_SHA";;\n' +
      '  "merge-base --is-ancestor "*" refs/remotes/origin/main") exit "$MOCK_ANCESTOR_EXIT";;\n' +
      '  "show "*":package.json") [ "$MOCK_SHOW_EXIT" = 0 ] || exit "$MOCK_SHOW_EXIT"; printf "%s\\n" "$MOCK_PKG_JSON";;\n' +
      '  *) exit 91;;\n' +
      'esac\n',
    gh: 'printf "gh %s\\n" "$*" >> "$MOCK_TRACE"\nif [ "$1" = api ]; then\n  case "$*" in "api repos/$REPO/commits/refs%2Ftags%2F$CUT_TAG --jq .sha") printf "%s\\n" "$MOCK_COMMIT";; "api repos/$REPO/commits/tags%2F$CUT_TAG --jq .sha") if [ "$MOCK_KIND" = tag ]; then printf "HTTP 422: No commit found for SHA: tags/%s\\n" "$CUT_TAG" >&2; exit 1; fi; printf "%s\\n" "$MOCK_COMMIT";; "api repos/$REPO/git/ref/tags/$CUT_TAG --jq .sha") if [ "$MOCK_KIND" = tag ]; then printf "%s\\n" "$MOCK_OBJECT"; else printf "%s\\n" "$MOCK_COMMIT"; fi;; *) exit 94;; esac\n  exit "$MOCK_API_EXIT"\nfi\nexit 95\n',
    npm: `printf "npm %s\\n" "$*" >> "$MOCK_TRACE"\nif [ "$1" = publish ]; then exit 0; fi\nif [ "$1" = pack ]; then printf "mock-canonical.tgz\\n"; exit 0; fi\n[ "$1" = view ] && [ "$3" = version ] || exit 92\ncase "$2" in ${packageName}@*) [ -n "$MOCK_SERVED" ] || exit 1; printf "%s\\n" "$MOCK_SERVED";; ${packageName}) printf "%s\\n" "$MOCK_LATEST";; *) exit 96;; esac\n`,
    bun: 'printf "bun %s\\n" "$*" >> "$MOCK_TRACE"\n[ "$1" = scripts/alias_tarball.ts ] && [ "$2" = pack ] || exit 93\nprintf "mock-alias.tgz\\n"\n',
  };
  for (const [name, body] of Object.entries(bodies)) {
    const file = join(bin, name);
    writeFileSync(file, `#!/bin/bash\nset -euo pipefail\n${body}`);
    chmodSync(file, 0o755);
  }
  // Distractor working-tree package.json: target.run must read $tag_sha:package.json via git show.
  writeFileSync(join(mock, 'package.json'), '{"name":"wrong-working-tree-package","version":"0.0.0-working-tree"}\n');
  // grep and the JS runtime execute only the extracted dispatch spelling/semver
  // logic. All service commands are stubs and the child inherits no credentials.
  symlinkSync('/usr/bin/grep', join(bin, 'grep'));
  symlinkSync(process.execPath, join(bin, 'node'));
  return { mock, bin, trace, checkedOut, different, packageName };
}
