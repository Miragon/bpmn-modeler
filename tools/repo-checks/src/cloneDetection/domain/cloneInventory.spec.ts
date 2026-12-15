import { describe, expect, it } from "vitest";

import { cloneSourcePaths } from "./cloneInventory";

describe("cloneSourcePaths", () => {
    it.each([
        { case: "a TypeScript file", path: "libs/core/src/domain/rule.ts", read: true },
        { case: "a JSX file", path: "libs/menu/src/adapter/in/Panel.tsx", read: true },
        { case: "a build script", path: "packages/modeler/scripts/strip.mjs", read: true },
        { case: "a script outside every workspace", path: ".github/scripts/plan.mjs", read: true },
        { case: "a spec", path: "libs/core/src/domain/rule.spec.ts", read: false },
        { case: "a spec's data", path: "libs/core/src/domain/rule.spec.data.ts", read: false },
        { case: "a fixture", path: "libs/core/src/__fixtures__/fake.ts", read: false },
        { case: "a file of a test folder", path: "apps/host/test/soak/harness.ts", read: false },
        { case: "a declaration file", path: "libs/core/src/types/moddle.d.ts", read: false },
        { case: "a build config", path: "libs/core/vite.config.mts", read: false },
        { case: "a manifest", path: "libs/core/package.json", read: false },
        { case: "a generated file", path: "libs/texts/src/languages/de.ts", read: false },
    ])("reads $case: $read", ({ path, read }) => {
        expect(cloneSourcePaths([path], ["libs/texts/src/languages/de.ts"])).toEqual(
            read ? [path] : [],
        );
    });
});
