import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FrameLocator } from "playwright-core";
import { describe, expect, it } from "vitest";

import { diagramRendered, selectElement, settle } from "./support/modeler";
import { fixtures, smokeSuite } from "./support/smokeSuite";
import { designIqStateDirectory } from "./vscodeSession";

const DIAGRAM = "smoke.bpmn";
const AGENT = "AI · Claude Code";
const RECORD_ID = "agent-5f0c9b7e41d0a6c8";

const suite = smokeSuite({
    name: "peer-presence",
    workspace: fixtures(DIAGRAM),
    extensions: ["design-iq-stub"],
    // Whether designIQ was started shows only in a window that restores no editor.
    freshProfile: true,
});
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

function named(webview: FrameLocator, place: "name" | "pointer-name" | "list"): Promise<string[]> {
    return webview.locator(`.peer-presence-${place}:visible`).allTextContents();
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

describe("the live room of a designIQ document, in a real VS Code", () => {
    const ROOM_DOCUMENT = "designiq:/smoke.bpmn";

    interface Room {
        /** The documents designIQ was asked about. */
        readonly asked: readonly string[];
        /** What the others see of our editors. */
        readonly shared: readonly {
            selection: string[];
            cursor: { x: number; y: number } | null;
        }[];
    }

    /** `undefined` as long as the designIQ extension has not started. */
    async function room(): Promise<Room | undefined> {
        const path = join(designIqStateDirectory(suite.rootDirectory()), "room.json");
        const text = await readFile(path, "utf8").catch(() => undefined);
        return text ? (JSON.parse(text) as Room) : undefined;
    }

    const shared = async () => (await room())?.shared.map(({ selection }) => selection);
    const pointers = async () => (await room())?.shared.map(({ cursor }) => cursor);

    async function openRoomDocument(): Promise<FrameLocator> {
        await vscode().executeCommand(
            "vscode.openWith",
            { $uri: ROOM_DOCUMENT },
            "bpmn-modeler.bpmn",
        );
        await expect
            .poll(() => diagramRendered(vscode().webview()).catch(() => false), {
                timeout: 30_000,
            })
            .toBe(true);
        return vscode().webview();
    }

    it("shows the others and shares selection and pointer as long as the diagram is in view", async () => {
        await suite.open(DIAGRAM, diagramRendered);
        expect(await room()).toBeUndefined();

        const webview = await openRoomDocument();
        await expect.poll(shared).toEqual([[]]);
        expect((await room())?.asked).toEqual([ROOM_DOCUMENT]);

        await vscode().executeCommand("designIqStub.setPeers", [
            {
                clientId: 1,
                user: { name: "Ada", color: "#0e7490", colorSlot: 1, kind: "human" },
                canvas: { cursor: { x: 300, y: 90 }, selection: ["Task_Check"] },
            },
            {
                clientId: 2,
                user: { name: "AI · Bo", color: "#b0207a", colorSlot: 4, kind: "agent" },
                canvas: { cursor: null, selection: ["End_Order"] },
            },
            {
                clientId: 3,
                user: { name: "Cy", color: "#29408b", colorSlot: 2, kind: "human" },
            },
        ]);
        await expect.poll(() => outlined(webview)).toEqual(["Task_Check", "End_Order"]);
        expect(await named(webview, "pointer-name")).toEqual(["Ada"]);
        expect(await named(webview, "name")).toEqual(["AI · Bo"]);
        expect(await named(webview, "list")).toEqual(["Cy"]);

        await selectElement(webview, "Start_Order");
        await expect.poll(shared).toEqual([["Start_Order"]]);
        // The click's place: the middle of the start event, in the diagram's own coordinates.
        await expect
            .poll(async () => (await pointers())?.map((at) => at && [at.x, at.y].map(Math.round)))
            .toEqual([[170, 120]]);
        await settle(webview);
        await suite.screenshot("room");

        // The focus leaves the diagram, which stays in view.
        await vscode().executeCommand("workbench.view.explorer");
        await vscode().executeCommand("workbench.action.focusSideBar");
        await settle(webview);
        expect(await shared()).toEqual([["Start_Order"]]);

        await vscode().executeCommand("workbench.action.previousEditor");
        await expect.poll(shared).toEqual([]);
        await vscode().executeCommand("workbench.action.nextEditor");
        await expect.poll(shared).toEqual([["Start_Order"]]);
        expect(await pointers()).toEqual([null]);

        await vscode().executeCommand("workbench.action.closeActiveEditor");
        await expect.poll(shared).toEqual([]);
        expect((await room())?.asked).toEqual([ROOM_DOCUMENT]);
    });
});
