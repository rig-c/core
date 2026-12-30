import { reportCase } from '../support/report.ts';
import { currencyContext } from './currency/context.ts';
import { BUN_YAML } from './currency/yaml.ts';
import { entryPopulation } from './currency/population.ts';
import { gateStagelessSpecBackdrop } from './currency/backdrop.ts';
import { checkDocuments } from './currency/documents.ts';
import { checkTrackedFiles } from './currency/tracked-files.ts';
import { checkGallery } from './currency/gallery.ts';
import { checkPackageBoundaries } from './currency/package-boundaries.ts';
import { checkRegistry } from './currency/registry.ts';
import { checkWorkflows } from './currency/workflows.ts';
import { checkEntries } from './currency/entries.ts';
import { checkSourcePaths } from './currency/source-paths.ts';
import { checkGuideKeys } from './currency/guide-keys.ts';
import { checkGuideAttachments } from './currency/guide-attachments.ts';
import { checkGuideFormats } from './currency/guide-formats.ts';
import { checkGuideGeometry } from './currency/guide-geometry.ts';
import { checkGuideDefaults } from './currency/guide-defaults.ts';
import { checkGuideRules } from './currency/guide-rules.ts';
import { checkReleaseReceipts } from './currency/release-receipts.ts';
import { checkNovaUpload } from './currency/nova-upload.ts';

function runCurrencySuite(): number {
  console.log('\n── what a shipped or landing doc STATES about the tool (issue #360) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const context = currencyContext(say);
  checkDocuments(context);
  checkTrackedFiles(context);
  checkGallery(context);
  checkPackageBoundaries(context);
  checkRegistry(context);
  checkWorkflows(context);
  checkEntries(context);
  checkSourcePaths(context);
  checkGuideKeys(context);
  checkGuideAttachments(context);
  checkGuideFormats(context);
  checkGuideGeometry(context);
  checkGuideDefaults(context);
  checkGuideRules(context);
  checkReleaseReceipts(context);
  checkNovaUpload(context);
  return bad;
}

export { BUN_YAML, entryPopulation, gateStagelessSpecBackdrop, runCurrencySuite };
