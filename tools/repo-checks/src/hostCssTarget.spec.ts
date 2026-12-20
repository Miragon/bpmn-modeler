import { readWorkspaces } from "@miragon/architecture-testing";
import { existsSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

import { HOST_CSS_TARGET, prefixedIsCopies } from "../../../vite.shared";
import { webviewAppsOf } from "./testing/hostBuilds";

const REPO_ROOT = normalize(join(__dirname, "../../.."));

function readRepoFile(path: string): string {
    return readFileSync(join(REPO_ROOT, path), "utf8");
}

const webviewConfigPaths = webviewAppsOf(readWorkspaces(REPO_ROOT), (dir) =>
    existsSync(join(REPO_ROOT, dir, "vite.config.mts"))
        ? { path: `${dir}/vite.config.mts`, text: readRepoFile(`${dir}/vite.config.mts`) }
        : undefined,
).map(({ dir }) => `${dir}/vite.config.mts`);

const HOST_RENDERED_CONFIGS = [...webviewConfigPaths, "apps/orca-plugin/vite.editor.mts"];

describe("the CSS target of a bundle a host renders", () => {
    it("is the Chromium that IntelliJ's since-build 242 runs JCEF on", () => {
        expect(readRepoFile("apps/intellij-plugin/build.gradle.kts")).toMatch(
            /^\s*sinceBuild = "242"$/m,
        );
        expect(HOST_CSS_TARGET).toBe("chrome122");
    });

    it.each(HOST_RENDERED_CONFIGS)("is the shared one in %s", (configPath) => {
        expect(readRepoFile(configPath)).toMatch(/^\s*cssTarget: HOST_CSS_TARGET,$/m);
    });
});

describe("the prefixed :is() copies a build emits", () => {
    it("are counted per stylesheet, as text or as bytes", () => {
        const css = ":-webkit-any(.a,.b) .c{fill:red}:is(.a,.b) .c{fill:red}";

        expect(
            prefixedIsCopies([
                { fileName: "index.css", source: `${css}${css}` },
                { fileName: "styles.css", source: new TextEncoder().encode(css) },
            ]),
        ).toEqual([
            { file: "index.css", copies: 2 },
            { file: "styles.css", copies: 1 },
        ]);
    });

    it("leave out a stylesheet with :is() alone and an asset that is no stylesheet", () => {
        expect(
            prefixedIsCopies([
                { fileName: "index.css", source: ":is(.a,.b) .c{fill:red}" },
                { fileName: "licenses/notes.txt", source: ":-webkit-any(" },
            ]),
        ).toEqual([]);
    });
});
