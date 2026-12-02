---
name: tdd
description: Test-first workflow for new features, changed business rules and bug fixes in this repository. Use before writing production code for a feature or a fix: write the failing spec, give the rule one pure home, then make it pass.
---

# Test-first development

A rule written in more than one place drifts, and the drift becomes a bug.
Writing the spec first gives each rule one home and one pure test before any
code depends on it.

## When it applies

- A new feature, or a changed decision: a business rule, a state transition,
  a validation, a classification, what a host shows or stores.
- Every bug fix. The first commit reproduces the bug.

Exempt: bpmn-js/diagram-js wiring, DOM chrome and host-API glue (VS Code API,
JCEF, Kotlin UI). Cover those afterwards with the browser specs
(`*.browser.spec.ts`), the bridge black-box harness or the VS Code smoke test.
Pull any decision out of such code first (step 2 says how to spot one); the
decision itself is not exempt.

## 1. Red

1. Find the rule's home (see step 2) and search for copies of the rule
   elsewhere: other services, the other host, Kotlin, the webview, with the
   search of the
   [architecture-review](../architecture-review/SKILL.md#3-search-for-copies)
   skill. The spec targets the one home; the copies go in step 3.
   `corepack yarn fitness` lists, as `change-coupling`, file pairs that keep
   changing together without an import; a hidden pair naming your file is a
   candidate copy.
   `missed-partner` lists files the branch changed without their usual
   partner; a partner it names may hold a copy of the rule.
2. Write the spec first. For a bug, reproduce the report in the smallest setup
   that shows it.
3. Run only that spec: `corepack yarn test <path/to/file.spec.ts>`.
4. It must fail on its assertion, for the reason you expect. A missing module,
   an import error or a type error is not red yet: add the empty export or the
   signature and run it again.
5. Keep the failing output for the PR description.
6. For a bug, commit the spec on its own: `test(<scope>): reproduce …`.

## 2. Green: put the rule in its pure home

- Pure code in `libs/modeler-core/src/<feature>/domain/`, the workspace's pure
  core: decisions, state transitions, display logic, texts and message tables.
  It calls no port and holds no handle: no ports, fakes, timers or DOM, and it
  imports only pure modules. The protocol (`@miragon/bpmn-modeler-shared`)
  counts as pure; `@miragon/bpmn-modeler-editor-chrome`, `vscode`, DOM and Node
  host modules do not. `tools/repo-checks/src/architecture.spec.ts` enforces
  the role folders' import direction (the domain imports no `port/`),
  `libs/modeler-core/src/architecture.spec.ts` the pure imports. Where the BPMN element model
  and the document rules live: [architecture](../architecture/SKILL.md#place-the-change).
- Aggregates and value objects own their invariants: a factory that validates,
  no public mutation, derived state computed instead of stored.
- Return decisions as values, as discriminated unions such as
  `{ kind: "alreadyDeclared" } | { kind: "declared"; manifestText: string }`,
  and let the service act on them. The domain decides; it does not call out.
- No code outside a value's home decides on its raw data
  (`target.engine === "c7"`, `mode === "design"`); it asks the home, a
  capability or method named after the rule (for example `verifiesDeployments`,
  `surfaceModeSupports(mode, "elementTemplates")`), or looks the value up in a
  `Record`. Acting on an answer the home returned is fine.
  `miragon/no-guarded-value-comparison` enforces it for the types registered in
  `eslint.config.cjs`; nothing checks the rest. Before you write a condition
  outside a value's home, the exempt code above included, name the fact it
  decides and give the answer its home first, with a failing spec (step 1), as
  the [architecture](../architecture/SKILL.md#place-the-change) skill says.
- Rules that browser code and the core both apply live in `libs/modeler-types`
  (pure, protocol-free). Webview-only rules go into a pure reducer module next
  to the bootstrap, not into DOM handlers.
- Write the least code that makes the spec pass.

## Spec style

- Domain specs are table-driven (`it.each`) and assert values. No fakes, no
  `vi.mock`, no timers.
- One orchestration spec per use case through `createTestHost`
  (`libs/modeler-core/src/testing/`). Assert what the fakes hold, not which
  methods were called. No `as never` partial mocks; spy on a fake only to
  inject a failure or a hang.
- Bridge behaviour goes through the black-box harness
  (`apps/modeler-bridge/src/__fixtures__/bridgeHarness.ts`); Kotlin through
  JUnit in `apps/intellij-plugin/src/test/`.
- Name a test after the behaviour ("keeps unsaved edits when …"), not after
  the method.

## 3. Refactor

- Delete every copy of the rule found in step 1 and route its callers through
  the new home.
- Run the owning workspace's `test` (it enforces the coverage floor), its
  `typecheck` and `corepack yarn lint`. Run the bridge specs when a core change
  reaches the bridge, and `./gradlew test` for Kotlin.

## 4. Prove the spec bites

Run Stryker on the domain files you touched, from the owning workspace's
directory (paths relative to it):

```bash
cd libs/modeler-core
corepack yarn test:mutation --mutate src/<feature>/domain/<file>.ts
```

Kill each surviving mutant with a spec, or state in the PR why it is
equivalent. Outside `domain/`, break the key line by hand, watch a spec fail,
and revert. The weekly Mutation workflow stores the score of every domain
folder, and `corepack yarn fitness` reports it with its last runs as
`mutation-score`; there is no floor, so read the trend of the folder you touched.

## Pull request

The description shows the red output, the green run and the mutation result.
