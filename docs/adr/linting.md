# Linting

- Status: accepted
- Last reviewed: 2026-12-25

## Context

`corepack yarn lint` runs in the CI lint job and in the pre-push hook, over every script and
TypeScript file outside `docs/` and `resources/`. A linter that type-checks through the JavaScript compiler API takes
most of that time, so type-aware rules such as `no-floating-promises` stayed off, although an
unawaited promise is a lost error in the editor hosts. Coding agents write most changes, and an
inline disable comment is their shortest way past a finding.

## Contents

- [Oxlint](#oxlint)
- [Which rules](#which-rules)
- [Exceptions](#exceptions)
- [The repo's own rules](#the-repos-own-rules)
- [Every named rule is proven](#every-named-rule-is-proven)
- [Consequences](#consequences)

## Decision

### Oxlint

[Oxlint](https://oxc.rs/docs/guide/usage/linter.html) is the only linter, configured by one
[`.oxlintrc.json`](../../.oxlintrc.json) at the root. Its type-aware rules run in `tsgolint`, which
carries its own copy of the native TypeScript compiler, so linting needs none of the repo's
[TypeScript compilers](dependencies.md#typescript-compilers). Type awareness and "a warning fails"
are options in the config, not flags of the script, so lint-staged, the editor and the fixtures below
run the same lint. Prettier keeps formatting; no layout rule is on.

- **Nested configs are not used.** Oxlint does not merge one with the root, so a workspace's own file
  would drop the boundary rules. What differs per path is an override in the root config.
- **A later override replaces a rule's options**, it does not add to them. `BND-PROTOCOL-PRIVATE`
  therefore repeats the i18n patterns of `BND-PUBLIC-API-BARREL`.
- **Every linted source needs a type project**: the nearest `tsconfig.json` or a config it references
  has to include the file. Without one the path aliases do not resolve, so an import only an alias
  resolves is `any` and the type-aware rules pass it in silence. A workspace whose specs compile under
  other options is a solution file with `tsconfig.lib.json` (in an app `tsconfig.app.json`) and
  `tsconfig.spec.json`.
  [`lintTypeInformation.spec.ts`](../../tools/repo-checks/src/lintTypeInformation.spec.ts) fails
  otherwise. Most scripts and build configs outside `src/` and `test/` have no project and lose
  the types of such imports.

### Which rules

The `correctness` category, plus the rules of ESLint's and typescript-eslint's `recommended` sets that
Oxlint files elsewhere. `correctness` grows with an Oxlint update, which is wanted: its rules report
code that is wrong or useless, and the update's own PR fixes what they find. The `suspicious`,
`pedantic` and `style` categories stay off, because a rule that fires on correct code needs an
exception list ([when a fitness function blocks](architecture-enforcement.md#architecture-erosion)).
A `correctness` rule is switched off as a whole only where it reports the repo's normal form, with that
form named beside it in the config.

### Exceptions

An exception is an override in `.oxlintrc.json` with its reason, never a comment beside the code. The
config then lists every exception in one place, and a new or wider one shows in the diff of a file
reviewers know. Oxlint has a switch to ignore `eslint-disable` comments, which is set, but none for
`oxlint-disable`, and it also obeys a nested config, an `.eslintignore` and the file `--suppress-all`
writes. [`lintSuppressions.spec.ts`](../../tools/repo-checks/src/lintSuppressions.spec.ts) fails on each
of them. The cost: an exception covers a file, not a line. Where that is too wide, the code is changed
so the rule passes.

### The repo's own rules

- **Package boundaries** (`BND-PUBLIC-API-BARREL`, `BND-PROTOCOL-PRIVATE`) are `no-restricted-imports`
  overrides: they read one import statement, so an editor shows them while typing.
- **`miragon/no-inline-translate-text`** is a JS plugin
  ([source](../../tools/repo-checks/oxlint/miragonPlugin.mjs)), because Oxlint has no
  `no-restricted-syntax`. JS plugins are not under Oxlint's semantic versioning and get no type checker,
  so a rule goes there only when it reads the syntax of one file.
- A rule that needs types or several files is an
  [architecture test](architecture-enforcement.md#architecture-tests), as the
  [guarded values](architecture-enforcement.md#architecture-tests) are.

### Every named rule is proven

A lint rule can stop firing without a sign: a glob matches nothing after a move, an update renames an
option. [`lintRules.spec.ts`](../../tools/repo-checks/src/lintRules.spec.ts) lints one planted violation
per rule the config names and per exception with the real config, each at a path the override names. It
fails on a named rule without a case and on a glob that matches no linted file. The other `correctness`
rules are taken as Oxlint ships them. The violations are strings in a table, not files, because a file
that breaks a rule would itself need an exception.

**Alternatives rejected.** *ESLint with typescript-eslint* parses every file through the JavaScript
compiler and holds back the removal of the TypeScript 6 alias. *Both linters side by side*
(`eslint-plugin-oxlint`, with ESLint for the one typed rule) keeps the slow run and two configs for a
rule the architecture engine checks as well. *Biome* resolves types with its own inference, not the
compiler's. *A preset* of rules hides which ones apply; the config names them.

## Consequences

- Type-aware rules cover all sources, so an unawaited promise, an object printed as `[object Object]`
  and a pointless `await` fail the build.
- `unicorn/no-useless-spread` and `typescript/unbound-method` are off, so what they would catch is left
  to review. `no-unexpected-multiline` is left out because Prettier joins such lines visibly.
- `no-unused-vars` does not read declaration files, so an unused import or type there is left to review.
- `no-floating-promises` accepts `void` in front of a call, which says that nobody waits, not that the
  call cannot fail. Whether it can is for the review.
- The guarded-value check runs with the tests, not in the editor or in lint-staged.
- Oxlint and `oxlint-tsgolint` are released apart. The rule cases and the pinned versions are what makes
  a mismatch visible.
- The rules the config takes from Oxlint's `nursery` category (`no-undef`, `no-useless-assignment`) are
  unfinished by Oxlint's own standard; their cases show what they do report.
