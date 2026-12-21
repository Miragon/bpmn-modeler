# Mutation testing

- Status: accepted
- Last reviewed: 2026-12-21

## Context

Coverage shows which lines a spec executed, not whether it would notice them
change. [Stryker](https://stryker-mutator.io/) mutates `src/**/domain/**` in every
workspace whose `src/` holds such a folder, found by folder and never by a list
(`corepack yarn fitness mutation targets`). Services are left out on purpose: they
orchestrate ports over fakes, mutate slowly and mostly yield equivalent mutants.

## Decision

- The root [`stryker.config.mjs`](../../stryker.config.mjs) runs in the workspace
  that calls `corepack yarn test:mutation [--mutate <file>]`, with its own Vitest
  config (`vitest.unit.config.ts` beside one with a browser project), so a mutant only
  another workspace's spec kills counts as surviving. It mutates in place, as a sandbox
  copy cannot reach `../../vitest.shared`. Static mutants are ignored; the TypeScript
  checker stays off (TypeScript 6 compatibility is unproven).
- The [workflow](../../.github/workflows/mutation.yml) is report-only, not in `ci`,
  one job per workspace: a full run weekly and on demand on `main`, incremental runs
  on PRs and merges for the workspaces with a changed file, or all when a root file
  every run reads changes. A later merge replaces a pending run but cancels no running
  `main` one. A job out of its time budget warns, not fails. Each finished `main` job
  uploads its incremental file as an artifact for the next (a cache entry was evicted
  within hours).
- There are no floors (a number picked from a few runs, and Stryker has one global
  break threshold). The score per domain folder is a trend reported by the
  `mutation-score` fitness function: detected (Killed, Timeout) over detected plus
  undetected (Survived, NoCoverage), keyed by the folder's path. Only full runs on
  `main` are stored, on `fitness-history`; a job that fails or runs out of time costs
  only its own workspace the score. `bpmn-merge`'s full run is infeasible (over 18
  hours, estimated from 121 mutants): every run, PRs included, ends at the budget.

### Statistical specs

A statistical spec (seeded fuzz, a differential against a parser, a comparison over
many seeds) runs for every mutant it covers. The mutation run therefore takes at most
`STATISTICAL_SPEC_CASES` of its seeded cases, which the Stryker config sets, through
`statisticalCases(full)` in [`vitest.shared.ts`](../../vitest.shared.ts); every other
run takes all of them. A comparison that still separates at the small count stays; a
floor on a count over all cases runs only when the spec takes all of them
(`runsEveryStatisticalCase(full)`). Linear-time checks stay: a ratio of two timings of
the same instrumented code holds under the runners' load.
[`statisticalSpecCases.spec.ts`](../../tools/repo-checks/src/statisticalSpecCases.spec.ts)
fails on a unit spec of a mutated workspace with a `for` loop or an
`Array.from({ length })` over a fixed count of 100 or more that names a seed or a
random generator. It reads names, not types: a seeded generator is a plain
`() => number`, which no type tells apart from any other function.

- **Why:** one fuzz spec held most of `libs/shared`'s per-mutant test time, and pull
  request runs on `textMerge` ran out of their budget (#3247).
- **Alternative:** leaving statistical specs out of the mutation run lost 17 kills in
  `libs/shared` for little more time saved than the small count.
- **Cost:** a mutant only a rare seed kills survives the mutation run until a targeted
  spec kills it (nine in `libs/shared` at 50 cases; 100 cases kept five of them for
  about 7 % more time per mutant). The check misses a count imported from another
  module or computed by a call, a `while` loop, recursion, `it.each` over a fixture
  list and generators named otherwise.

## Consequences

The mutation run is one more workflow to keep green, with a job and an install per
workspace with a `domain/` folder (#2712); its score says little until rules move
there from services.
