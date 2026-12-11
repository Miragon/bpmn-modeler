import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
    hostNotification,
    hostReply,
    isStatusSlotUpdate,
    registerParams,
    settle,
    StatusSlotFrame,
    waitForFrame,
} from "./__fixtures__/bridgeHarness";
import { createBridge } from "./composition/bridge";
import { StatusBarUpdateParams } from "./protocol/domain/kernelProtocol";
import { Rpc } from "./transport/adapter/out/Rpc";

/** A non-empty Camunda-7 diagram: detectable platform + version, so `display` posts without prompting. */
const C7_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.20.0">
  <bpmn:process id="Process_1" isExecutable="true" />
</bpmn:definitions>`;

const C7_7_22_XML = C7_XML.replace(
    'modeler:executionPlatformVersion="7.20.0"',
    'modeler:executionPlatformVersion="7.22.0"',
);

/** C7 only through `xmlns:camunda`, as diagrams built with the Camunda model API often are. */
const C7_UNVERSIONED_XML = C7_XML.replace(
    ' modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.20.0"',
    "",
);

describe("bridge end-to-end (real core over a fake transport)", () => {
    const cleanups: Array<() => Promise<void> | void> = [];

    afterEach(async () => {
        for (const cleanup of cleanups.splice(0)) {
            await cleanup();
        }
    });

    /** Builds a bridge whose emitted frames are captured, over a fresh temp workspace. */
    async function setup(): Promise<{ rpc: Rpc; frames: any[]; root: string; bpmnPath: string }> {
        const root = await fs.mkdtemp(join(tmpdir(), "modeler-bridge-"));
        const bpmnPath = join(root, "process.bpmn");
        await fs.writeFile(bpmnPath, C7_XML, "utf8");

        const frames: any[] = [];
        const { rpc } = createBridge((line) => frames.push(JSON.parse(line)));

        cleanups.push(() => fs.rm(root, { recursive: true, force: true }));
        return { rpc, frames, root, bpmnPath };
    }

    it("registers a session and renders on GetBpmnFileCommand", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();

        // The render leg: GetBpmnFileCommand → core display() → editor/postMessage(BpmnFileQuery).
        const render = frames.find(
            (f) => f.method === "editor/postMessage" && f.params.message.type === "BpmnFileQuery",
        );
        expect(render).toBeDefined();
        expect(render.params.editorId).toBe(editorId);
        expect(render.params.message.engine).toBe("c7");

        // The status-bar leg: the version is *really* parsed from the XML, not hard-coded.
        const engine = frames.find(isStatusSlotUpdate("engineVersion"));
        expect(engine?.params).toEqual({
            slot: "engineVersion",
            view: {
                text: "Camunda 7 (7.20.0)",
                icon: "engine",
                tooltip: "Click to change engine version",
                tone: "neutral",
                action: "changeEngineVersion",
            },
        });

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("tells the editor that IntelliJ offers no mode switch", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();

        const render = frames.find(
            (f) => f.method === "editor/postMessage" && f.params.message.type === "BpmnFileQuery",
        );
        expect(render.params.message.modeSwitch).toBe(false);
    });

    it("preserves the host session and document revision across render traffic", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    sessionId: 17,
                    documentRevision: 4,
                }),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: {
                    editorId,
                    sessionId: 17,
                    message: { type: "GetBpmnFileCommand" },
                },
            }),
        );
        await settle();

        const render = frames.find(
            (frame) =>
                frame.method === "editor/postMessage" &&
                frame.params.message.type === "BpmnFileQuery",
        );
        expect(render.params.sessionId).toBe(17);
        expect(render.params.message.documentRevision).toBe(4);
    });

    it("does not let an older didChange replace the authoritative mirror", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    sessionId: 17,
                    documentRevision: 4,
                }),
            }),
        );
        frames.length = 0;
        await rpc.handleLine(
            JSON.stringify({
                method: "document/didChange",
                params: {
                    editorId,
                    sessionId: 17,
                    content: C7_XML.replace("Process_1", "Process_stale"),
                    documentRevision: 3,
                },
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: {
                    editorId,
                    sessionId: 17,
                    message: { type: "GetBpmnFileCommand" },
                },
            }),
        );
        await settle();

        const render = frames.find(
            (frame) =>
                frame.method === "editor/postMessage" &&
                frame.params.message.type === "BpmnFileQuery",
        );
        expect(render.params.message.content).toBe(C7_XML);
        expect(render.params.message.documentRevision).toBe(4);
    });

    it("neither asks again nor writes, and posts the emptied text, when the host fills and then empties a new diagram while the engine prompt is open", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        const isEnginePrompt = (frame: { method?: string; id?: number }) =>
            frame.method === "picker/show" && frame.id != null;
        const changeDocument = (content: string, documentRevision: number) =>
            rpc.handleLine(
                hostNotification("document/didChange", {
                    editorId,
                    sessionId: 1,
                    content,
                    documentRevision,
                }),
            );

        await rpc.handleLine(
            hostNotification(
                "session/register",
                registerParams(editorId, root, bpmnPath, "", { sessionId: 1, documentRevision: 0 }),
            ),
        );
        await rpc.handleLine(
            hostNotification("webview/message", {
                editorId,
                sessionId: 1,
                message: { type: "GetBpmnFileCommand" },
            }),
        );
        const firstPrompt = await waitForFrame(frames, isEnginePrompt);

        await changeDocument(C7_XML, 1);
        await changeDocument("", 2);
        await rpc.handleLine(hostReply(firstPrompt.id, { selected: [0] }));
        await settle();

        expect(frames.filter(isEnginePrompt)).toEqual([firstPrompt]);
        expect(frames.find((frame) => frame.method === "document/write")).toBeUndefined();
        const rendered = frames
            .filter(
                (frame) =>
                    frame.method === "editor/postMessage" &&
                    frame.params.message.type === "BpmnFileQuery",
            )
            .map((frame) => ({
                content: frame.params.message.content,
                documentRevision: frame.params.message.documentRevision,
            }));
        expect(rendered).toEqual([
            { content: C7_XML, documentRevision: 1 },
            { content: "", documentRevision: 2 },
        ]);
    });

    it("ignores stale same-uri traffic and disposal after replacement", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        const register = (sessionId: number) =>
            rpc.handleLine(
                JSON.stringify({
                    method: "session/register",
                    params: registerParams(editorId, root, bpmnPath, C7_XML, {
                        sessionId,
                        documentRevision: 0,
                    }),
                }),
            );
        await register(1);
        await register(2);
        frames.length = 0;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/dispose",
                params: { editorId, sessionId: 1 },
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: {
                    editorId,
                    sessionId: 1,
                    message: { type: "GetBpmnFileCommand" },
                },
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: {
                    editorId,
                    sessionId: 2,
                    message: { type: "GetBpmnFileCommand" },
                },
            }),
        );
        await settle();

        const renders = frames.filter(
            (frame) =>
                frame.method === "editor/postMessage" &&
                frame.params.message.type === "BpmnFileQuery",
        );
        expect(renders).toHaveLength(1);
        expect(renders[0].params.sessionId).toBe(2);
    });

    it("routes messages to the correct editor when several are open at once", async () => {
        const { rpc, frames, root } = await setup();
        const a = join(root, "a.bpmn");
        const b = join(root, "b.bpmn");
        await fs.writeFile(a, C7_XML, "utf8");
        await fs.writeFile(b, C7_XML, "utf8");
        const idA = `file://${a}`;
        const idB = `file://${b}`;

        for (const [id, path] of [
            [idA, a],
            [idB, b],
        ] as const) {
            await rpc.handleLine(
                JSON.stringify({
                    method: "session/register",
                    params: registerParams(id, root, path, C7_XML),
                }),
            );
            await rpc.handleLine(
                JSON.stringify({
                    method: "webview/message",
                    params: { editorId: id, message: { type: "GetBpmnFileCommand" } },
                }),
            );
        }
        await settle();

        const rendersFor = (id: string) =>
            frames.filter(
                (f) =>
                    f.method === "editor/postMessage" &&
                    f.params.message.type === "BpmnFileQuery" &&
                    f.params.editorId === id,
            );
        expect(rendersFor(idA)).toHaveLength(1);
        expect(rendersFor(idB)).toHaveLength(1);

        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idA } }),
        );
        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idB } }),
        );
    });

    it("issues a document/write request when the webview syncs the document", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        const writeResponder = vi.fn();

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML),
            }),
        );

        const edited = C7_XML.replace("Process_1", "Process_renamed");
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: {
                    editorId,
                    message: {
                        type: "SyncDocumentCommand",
                        content: edited,
                        documentRevision: 0,
                    },
                },
            }),
        );
        await settle();

        // The write leg routes back to the host as a request it must answer.
        const write = frames.find((f) => f.method === "document/write" && f.id != null);
        expect(write).toBeDefined();
        expect(write.params.editorId).toBe(editorId);
        expect(write.params.content).toContain("Process_renamed");
        expect(write.params.expectedDocumentRevision).toBe(0);
        writeResponder();

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
        expect(writeResponder).toHaveBeenCalled();
    });

    it("seeds host-pushed settings so GetBpmnModelerSettingCommand reflects them", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    settings: {
                        alignToOrigin: true,
                        colorTheme: "light",
                        favouriteBpmnElements: ["bpmn:UserTask"],
                        language: "de",
                    },
                }),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnModelerSettingCommand" } },
            }),
        );
        await settle();

        const setting = frames.find(
            (f) =>
                f.method === "editor/postMessage" &&
                f.params.message.type === "BpmnModelerSettingQuery",
        );
        expect(setting?.params.message.setting).toMatchObject({
            alignToOrigin: true,
            colorTheme: "light",
            favouriteBpmnElements: ["bpmn:UserTask"],
        });
        const language = frames.find(
            (f) => f.method === "editor/postMessage" && f.params.message.type === "LanguageQuery",
        );
        expect(language?.params.message.locale).toBe("de");

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("carries the registered language on the first render", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    settings: { language: "de" },
                }),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();

        const render = frames.find(
            (f) => f.method === "editor/postMessage" && f.params.message.type === "BpmnFileQuery",
        );
        expect(render?.params.message.locale).toBe("de");

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("re-pushes the language to a live editor on settings/didChange", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    settings: { language: "en" },
                }),
            }),
        );
        const before = frames.length;

        await rpc.handleLine(
            JSON.stringify({
                method: "settings/didChange",
                params: { settings: { language: "fr" } },
            }),
        );
        await settle();

        const language = frames
            .slice(before)
            .find(
                (f) =>
                    f.method === "editor/postMessage" && f.params.message.type === "LanguageQuery",
            );
        expect(language?.params.message.locale).toBe("fr");

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("reloads element templates from the new folder on a configFolder change", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;

        // A template only discoverable under the *new* config folder, proving the
        // reload re-reads the freshly configured directory rather than a cache.
        const templateDir = join(root, ".camunda-next", "element-templates");
        await fs.mkdir(templateDir, { recursive: true });
        await fs.writeFile(
            join(templateDir, "t.json"),
            JSON.stringify([{ name: "Next Template", id: "next", appliesTo: ["bpmn:Task"] }]),
            "utf8",
        );

        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, bpmnPath, C7_XML, {
                    settings: { configFolder: ".camunda" },
                }),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "settings/didChange",
                params: { settings: { configFolder: ".camunda-next" } },
            }),
        );

        // Only the post-change reload reads `.camunda-next`, so the "Next Template"
        // payload uniquely identifies the frame we are waiting for — no need to
        // slice by index or guess the settling time.
        const templates = await waitForFrame(
            frames,
            (f) =>
                f.method === "editor/postMessage" &&
                f.params.message.type === "ElementTemplatesQuery" &&
                f.params.message.elementTemplates?.some(
                    (t: { name?: string }) => t?.name === "Next Template",
                ),
            // The folder re-read takes an unbounded number of event-loop turns under load.
            { timeoutMs: 5000 },
        );
        expect(templates.params.message.elementTemplates).toContainEqual(
            expect.objectContaining({ name: "Next Template" }),
        );

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    /** Counts the render frames (BpmnFileQuery) emitted for a given editor so far. */
    function renders(frames: any[], editorId: string): any[] {
        return frames.filter(
            (f) =>
                f.method === "editor/postMessage" &&
                f.params.message.type === "BpmnFileQuery" &&
                f.params.editorId === editorId,
        );
    }

    /** Registers an editor and drives the initial GetBpmnFileCommand render. */
    async function open(
        rpc: Rpc,
        editorId: string,
        root: string,
        fsPath: string,
        content = C7_XML,
    ): Promise<void> {
        await rpc.handleLine(
            JSON.stringify({
                method: "session/register",
                params: registerParams(editorId, root, fsPath, content),
            }),
        );
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();
    }

    /** The host shows one engine item, so the last engine-slot update is what it shows now. */
    function shownEngineView(
        frames: readonly StatusSlotFrame[],
        fromIndex: number,
    ): StatusBarUpdateParams["view"] | undefined {
        const engineUpdates = frames.slice(fromIndex).filter(isStatusSlotUpdate("engineVersion"));
        return engineUpdates[engineUpdates.length - 1]?.params?.view;
    }

    async function openTwoEditors(
        rpc: Rpc,
        root: string,
        contentA = C7_XML,
        contentB = C7_7_22_XML,
    ): Promise<{ idA: string; idB: string }> {
        const a = join(root, "a.bpmn");
        const b = join(root, "b.bpmn");
        await fs.writeFile(a, contentA, "utf8");
        await fs.writeFile(b, contentB, "utf8");
        const idA = `file://${a}`;
        const idB = `file://${b}`;
        await open(rpc, idA, root, a, contentA);
        await open(rpc, idB, root, b, contentB);
        return { idA, idB };
    }

    async function setActive(rpc: Rpc, editorId: string): Promise<void> {
        await rpc.handleLine(JSON.stringify({ method: "session/setActive", params: { editorId } }));
        await settle();
    }

    async function dispose(rpc: Rpc, ...editorIds: string[]): Promise<void> {
        for (const editorId of editorIds) {
            await rpc.handleLine(
                JSON.stringify({ method: "session/dispose", params: { editorId } }),
            );
        }
        await settle();
    }

    it("keeps the engine version shown when focus returns to an earlier-opened editor", async () => {
        const { rpc, frames, root } = await setup();
        const { idA, idB } = await openTwoEditors(rpc, root);
        const fromIndex = frames.length;

        await setActive(rpc, idA);

        expect(shownEngineView(frames, fromIndex)).toMatchObject({ text: "Camunda 7 (7.20.0)" });

        await dispose(rpc, idA, idB);
    });

    it("hides the engine version when focus returns to an earlier diagram without a version", async () => {
        const { rpc, frames, root } = await setup();
        const { idA, idB } = await openTwoEditors(rpc, root, C7_UNVERSIONED_XML, C7_XML);
        const fromIndex = frames.length;

        await setActive(rpc, idA);

        expect(shownEngineView(frames, fromIndex)).toBeNull();

        await dispose(rpc, idA, idB);
    });

    it("keeps the engine version when a background editor closes", async () => {
        const { rpc, frames, root } = await setup();
        const { idA, idB } = await openTwoEditors(rpc, root);
        const fromIndex = frames.length;
        await setActive(rpc, idA);

        await dispose(rpc, idB);

        expect(shownEngineView(frames, fromIndex)).toMatchObject({ text: "Camunda 7 (7.20.0)" });

        await dispose(rpc, idA);
    });

    it("hides the engine version when the focused editor closes", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        await open(rpc, editorId, root, bpmnPath);
        const fromIndex = frames.length;

        await dispose(rpc, editorId);

        expect(shownEngineView(frames, fromIndex)).toBeNull();
    });

    it("re-renders the diagram on an external document/didChange", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        await open(rpc, editorId, root, bpmnPath);
        const before = renders(frames, editorId).length;

        // A genuine external edit (git revert, the plain-text tab) carries content
        // the bridge has never seen, so it must be pushed back to the webview.
        const external = C7_XML.replace("Process_1", "Process_externally_edited");
        await rpc.handleLine(
            JSON.stringify({
                method: "document/didChange",
                params: { editorId, content: external },
            }),
        );
        await settle();

        const after = renders(frames, editorId);
        expect(after).toHaveLength(before + 1);
        expect(after[after.length - 1].params.message.content).toContain(
            "Process_externally_edited",
        );

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("posts an emptied diagram at its revision, asks for no platform and writes nothing, then renders the next text", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        await open(rpc, editorId, root, bpmnPath);
        const fromIndex = frames.length;

        // Not awaited: a platform prompt would hold the handler until the host answers.
        void rpc.handleLine(
            JSON.stringify({
                method: "document/didChange",
                params: { editorId, content: "", documentRevision: 1 },
            }),
        );
        void rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();

        const sent = frames.slice(fromIndex);
        expect(sent.map((f) => f.method)).not.toContain("picker/show");
        expect(sent.map((f) => f.method)).not.toContain("document/write");
        expect(
            renders(sent, editorId).map((f) => ({
                content: f.params.message.content,
                documentRevision: f.params.message.documentRevision,
            })),
        ).toEqual([
            { content: "", documentRevision: 1 },
            { content: "", documentRevision: 1 },
        ]);

        await rpc.handleLine(
            JSON.stringify({
                method: "document/didChange",
                params: { editorId, content: C7_XML, documentRevision: 2 },
            }),
        );
        await settle();

        const afterRestore = renders(frames.slice(fromIndex), editorId);
        expect(afterRestore[afterRestore.length - 1]?.params.message).toMatchObject({
            content: C7_XML,
            documentRevision: 2,
        });

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("mirrors its own write from the reply without re-rendering", async () => {
        const { rpc, frames, root, bpmnPath } = await setup();
        const editorId = `file://${bpmnPath}`;
        await open(rpc, editorId, root, bpmnPath);
        const before = renders(frames, editorId).length;

        const edited = C7_XML.replace("Process_1", "Process_synced").replace(/\n/g, "\r\n");
        const hostContent = `${edited.replace(/\r\n/g, "\n")}\n`;
        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "SyncDocumentCommand", content: edited } },
            }),
        );
        await settle();
        const write = frames.find((f) => f.method === "document/write");
        expect(write).toBeDefined();
        expect(write.params).not.toHaveProperty("revision");

        // The host sends no document/didChange for this write; its reply carries
        // the normalised bytes the Document now holds.
        await rpc.handleLine(
            JSON.stringify({
                id: write.id,
                result: { changed: true, accepted: true, normalizedContent: hostContent },
            }),
        );
        await settle();

        expect(renders(frames, editorId)).toHaveLength(before);

        await rpc.handleLine(
            JSON.stringify({
                method: "webview/message",
                params: { editorId, message: { type: "GetBpmnFileCommand" } },
            }),
        );
        await settle();
        const currentRenders = renders(frames, editorId);
        expect(currentRenders[currentRenders.length - 1].params.message.content).toBe(hostContent);

        await rpc.handleLine(JSON.stringify({ method: "session/dispose", params: { editorId } }));
    });

    it("tracks the active editor without disturbing per-editor routing", async () => {
        const { rpc, frames, root } = await setup();
        const a = join(root, "a.bpmn");
        const b = join(root, "b.bpmn");
        await fs.writeFile(a, C7_XML, "utf8");
        await fs.writeFile(b, C7_XML, "utf8");
        const idA = `file://${a}`;
        const idB = `file://${b}`;
        await open(rpc, idA, root, a);
        await open(rpc, idB, root, b);

        // Focus moves back to A. The frame must be accepted, and an external edit
        // to A still re-renders A specifically — active tracking is orthogonal to
        // which editor a document change addresses.
        await rpc.handleLine(
            JSON.stringify({ method: "session/setActive", params: { editorId: idA } }),
        );
        const before = renders(frames, idA).length;
        await rpc.handleLine(
            JSON.stringify({
                method: "document/didChange",
                params: { editorId: idA, content: C7_XML.replace("Process_1", "Process_a_edited") },
            }),
        );
        await settle();

        expect(renders(frames, idA)).toHaveLength(before + 1);

        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idA } }),
        );
        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idB } }),
        );
    });

    it("tells only the active editor to take focus when its webview asks", async () => {
        const { rpc, frames, root } = await setup();
        const a = join(root, "a.bpmn");
        const b = join(root, "b.bpmn");
        await fs.writeFile(a, C7_XML, "utf8");
        await fs.writeFile(b, C7_XML, "utf8");
        const idA = `file://${a}`;
        const idB = `file://${b}`;
        await open(rpc, idA, root, a);
        await open(rpc, idB, root, b);
        await rpc.handleLine(
            JSON.stringify({ method: "session/setActive", params: { editorId: idA } }),
        );

        for (const editorId of [idA, idB]) {
            await rpc.handleLine(
                JSON.stringify({
                    method: "webview/message",
                    params: { editorId, message: { type: "RequestFocusCommand" } },
                }),
            );
        }
        await settle();

        const focusRequests = frames.filter(
            (f) => f.method === "editor/postMessage" && f.params.message.type === "TakeFocusQuery",
        );
        expect(focusRequests.map((f) => f.params.editorId)).toEqual([idA]);

        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idA } }),
        );
        await rpc.handleLine(
            JSON.stringify({ method: "session/dispose", params: { editorId: idB } }),
        );
    });
});
