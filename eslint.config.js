/**
 * Three named rules, on purpose.
 *
 * 1. `@typescript-eslint/no-explicit-any` — CLAUDE.md has said "no `any`, no
 *    `as any`, in `src/` or `cli.ts`" since this repository was split out; a
 *    rule that only a reader enforces is a convention, and this makes it a gate.
 * 2. `@typescript-eslint/no-unused-vars` — unused variables, imports and
 *    parameters (`_`-prefixed names and caught errors exempt), paired with
 *    TypeScript's `noUnusedLocals`/`noUnusedParameters` and `.githooks/pre-commit`
 *    so dead bindings are refused on staged files too, including outside
 *    `tsconfig.json`.
 * 3. `no-duplicate-imports` — one import statement per module specifier.
 *
 * It is deliberately not `typescript-eslint`'s recommended set. Only named
 * rules whose findings have been read and fixed across the tree belong here, so
 * `bun run lint` stays green rather than teaching everyone to run it with their
 * eyes closed. Add rules when somebody is prepared to fix what they find.
 *
 * `selftest.ts` is the one file that is *supposed* to write `any`: its mutants
 * forge malformed skeleton JSON on purpose, so it turns the rule off around the
 * mutant tables and back on after. Those `eslint-disable` comments have been in
 * the file since before there was an eslint to read them — this is what makes
 * them mean something, and what makes the scope of the exemption checkable
 * rather than a claim in a comment.
 */
import tseslint from 'typescript-eslint';

export default [
  {
    // `bench/runs/**` mirrors tsconfig.json's exclude (issue #201): committed run tooling is a frozen record, not part of the repo-wide gate.
    ignores: ['node_modules/**', 'examples/**', 'bench/reference/**', 'bench/runs/**'],
  },
  {
    files: ['**/*.{ts,js,mjs,cjs}'],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      'no-duplicate-imports': 'error',
    },
  },
];
