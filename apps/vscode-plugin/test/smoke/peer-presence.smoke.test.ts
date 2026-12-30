import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FrameLocator } from "playwright-core";
import { describe, expect, it } from "vitest";

import { diagramRendered, settle } from "./support/modeler";
import { fixtures, smokeSuite } from "./support/smokeSuite";
import { designIqStateDirectory } from "./vscodeSession";

const DIAGRAM = "smoke.bpmn";
const AGENT = "AI · Claude Code";
const RECORD_ID = "agent-5f0c9b7e41d0a6c8";

const suite = smokeSuite({ name: "peer-presence", workspace: fixtures(DIAGRAM) });
const { vscode } = suite;

function recordPath(): string {
    return join(designIqStateDirectory(suite.rootDirectory()), "agents", `${RECORD_ID}.json`);
}

/** Records the agent on the diagram as designIQ local does: a new file moved over the old one. */
async function agentWorksOn(selection: string[], { forMs = 60_000 } = {}): Promise<void> {
    const path = recordPath();
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(
        `${path}.tmp`,
        JSON.stringify({
            version: 1,
            id: RECORD_ID,
            user: { name: AGENT, color: "#92610a", colorSlot: 0, kind: "agent" },
            files: [
                {
                    root: suite.file(),
                    path: DIAGRAM,
                    selection,
                    expiresAt: new Date(Date.now() + forMs).toISOString(),
                },
            ],
        }),
    );
    await rename(`${path}.tmp`, path);
}

function outlined(webview: FrameLocator): Promise<(string | null)[]> {
    return webview
        .locator(".peer-presence-outline")
        .evaluateAll((outlines) => outlines.map((outline) => outline.getAttribute("data-peer-on")));
}

function named(webview: FrameLocator, place: "name" | "list"): Promise<string[]> {
    return webview.locator(`.peer-presence-${place}`).allTextContents();
}

describe("an agent that works through designIQ local, in a real VS Code", () => {
    it("shows where the agent works, before and after it saves, until its session ends", async () => {
        const webview = await suite.open(DIAGRAM, diagramRendered);
        expect(await outlined(webview)).toEqual([]);

        await agentWorksOn(["Task_Check"]);
        await expect.poll(() => outlined(webview)).toEqual(["Task_Check"]);
        expect(await named(webview, "name")).toEqual([AGENT]);
        await settle(webview);
        await suite.screenshot("agent-edits");

        const text = await readFile(suite.file(DIAGRAM), "utf8");
        await writeFile(suite.file(DIAGRAM), text.replaceAll("End_Order", "End_Shipped"));
        await agentWorksOn(["Task_Check", "End_Shipped"]);
        await expect.poll(() => outlined(webview)).toEqual(["Task_Check", "End_Shipped"]);

        await rm(recordPath());
        await expect.poll(() => outlined(webview)).toEqual([]);
        expect((await vscode().tabsByGroup()).flat().map(({ isDirty }) => isDirty)).toEqual([
            false,
        ]);
    });

    it("names an agent that has only read the file, until its entry expires", async () => {
        await agentWorksOn([], { forMs: 15_000 });
        const webview = await suite.open(DIAGRAM, diagramRendered);

        await expect.poll(() => named(webview, "list")).toEqual([AGENT]);
        await expect.poll(() => named(webview, "list")).toEqual([]);
    });
});
