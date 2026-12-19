import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EMPTY_DMN_DIAGRAM } from "@miragon/bpmn-modeler-types";

import {
    hostNotification,
    keepAnswering,
    registerParams,
    settle,
    waitForFrame,
} from "./__fixtures__/bridgeHarness";
import { createBridge } from "./composition/bridge";

const DMN_XML = '<definitions id="first"/>';
const EDITED_DMN_XML = '<definitions id="edited"/>';

interface Frame {
    id?: number;
    method?: string;
    params?: {
        editorId?: string;
        content?: string;
        expectedDocumentRevision?: number;
        message?: {
            type: string;
            content?: string;
            documentRevision?: number;
            visible?: boolean;
            locale?: string;
            setting?: { colorTheme?: string };
        };
    };
}

describe("the bridge's DMN editor", () => {
    const roots: string[] = [];
    const stops: Array<() => void> = [];
    let root: string;
    let frames: Frame[];
    let registered: string[];
    let bridge: ReturnType<typeof createBridge>;

    beforeEach(async () => {
        root = await fs.mkdtemp(join(tmpdir(), "bridge-dmn-"));
        roots.push(root);
        frames = [];
        registered = [];
        bridge = createBridge((line) => frames.push(JSON.parse(line)));
    });

    afterEach(async () => {
        stops.splice(0).forEach((stop) => stop());
        // A BPMN session arms file watchers that only its dispose closes.
        for (const editorId of registered) {
            await bridge.rpc.handleLine(hostNotification("session/dispose", { editorId }));
        }
        bridge.dispose();
        await Promise.all(
            roots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
        );
    });

    const editorIdOf = (name: string) => `file://${join(root, name)}`;

    async function register(
        name: string,
        content: string,
        overrides: Parameters<typeof registerParams>[4] = {},
    ): Promise<string> {
        const editorId = editorIdOf(name);
        await bridge.rpc.handleLine(
            hostNotification(
                "session/register",
                registerParams(editorId, root, editorId.slice(7), content, {
                    kind: name.endsWith(".dmn") ? "dmn" : "bpmn",
                    ...overrides,
                }),
            ),
        );
        registered.push(editorId);
        return editorId;
    }

    const fromWebview = (editorId: string, message: object) =>
        bridge.rpc.handleLine(hostNotification("webview/message", { editorId, message }));

    const posted = (editorId: string, type: string) =>
        frames.filter(
            (frame) =>
                frame.method === "editor/postMessage" &&
                frame.params?.editorId === editorId &&
                frame.params.message?.type === type,
        );

    function answerDocumentRequests(): void {
        const handleLine = (line: string) => bridge.rpc.handleLine(line);
        stops.push(
            keepAnswering(handleLine, frames, "document/write", () => ({
                changed: true,
                accepted: true,
            })),
            keepAnswering(handleLine, frames, "document/save", () => ({ saved: true })),
        );
    }

    it("renders the file with the host's revision when the webview asks for it", async () => {
        const editorId = await register("decision.dmn", DMN_XML, { documentRevision: 4 });

        await fromWebview(editorId, { type: "GetDmnFileCommand" });

        const reply = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "DmnFileQuery",
        );
        expect(reply.params).toEqual({
            editorId,
            message: { type: "DmnFileQuery", content: DMN_XML, documentRevision: 4 },
        });
    });

    it("scaffolds an empty file through the host's document, then renders it", async () => {
        answerDocumentRequests();
        const editorId = await register("new.dmn", "");

        await fromWebview(editorId, { type: "GetDmnFileCommand" });

        const write = await waitForFrame(frames, (frame) => frame.method === "document/write");
        expect(write.params?.content).toBe(EMPTY_DMN_DIAGRAM);
        const save = await waitForFrame(frames, (frame) => frame.method === "document/save");
        const rendered = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "DmnFileQuery",
        );
        expect(rendered.params?.message?.content).toBe(EMPTY_DMN_DIAGRAM);
        expect(frames.indexOf(write)).toBeLessThan(frames.indexOf(save));
        expect(frames.indexOf(save)).toBeLessThan(frames.indexOf(rendered));
    });

    it("writes an edit of the webview back through the host's document", async () => {
        answerDocumentRequests();
        const editorId = await register("decision.dmn", DMN_XML, { documentRevision: 2 });

        await fromWebview(editorId, {
            type: "SyncDocumentCommand",
            content: EDITED_DMN_XML,
            documentRevision: 2,
        });

        const write = await waitForFrame(frames, (frame) => frame.method === "document/write");
        expect(write.params).toMatchObject({
            editorId,
            content: EDITED_DMN_XML,
            expectedDocumentRevision: 2,
        });
    });

    it("renders an outside change of the file at the host's new revision", async () => {
        const editorId = await register("decision.dmn", DMN_XML, { documentRevision: 1 });

        await bridge.rpc.handleLine(
            hostNotification("document/didChange", {
                editorId,
                content: EDITED_DMN_XML,
                documentRevision: 5,
            }),
        );

        const reply = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "DmnFileQuery",
        );
        expect(reply.params).toEqual({
            editorId,
            message: { type: "DmnFileQuery", content: EDITED_DMN_XML, documentRevision: 5 },
        });
    });

    it("sends the color theme and the language when the webview asks for its settings", async () => {
        const editorId = await register("decision.dmn", DMN_XML, {
            settings: { colorTheme: "light", language: "de" },
        });

        await fromWebview(editorId, { type: "GetDmnModelerSettingCommand" });

        await waitForFrame(frames, (frame) => frame.params?.message?.type === "LanguageQuery");
        expect(posted(editorId, "DmnModelerSettingQuery")).toHaveLength(1);
        expect(posted(editorId, "DmnModelerSettingQuery")[0].params?.message?.setting).toEqual({
            colorTheme: "light",
        });
        expect(posted(editorId, "LanguageQuery")[0].params?.message?.locale).toBe("de");
    });

    it("pushes a changed language to an open DMN editor", async () => {
        const editorId = await register("decision.dmn", DMN_XML, { settings: { language: "en" } });
        const before = frames.length;

        await bridge.rpc.handleLine(
            hostNotification("settings/didChange", { settings: { language: "fr" } }),
        );

        const language = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "LanguageQuery",
            { fromIndex: before },
        );
        expect(language.params).toEqual({
            editorId,
            message: { type: "LanguageQuery", locale: "fr" },
        });
    });

    it("opens the properties panel visible, since IntelliJ keeps no panel visibility", async () => {
        const editorId = await register("decision.dmn", DMN_XML);

        await fromWebview(editorId, { type: "GetPropertiesPanelStateCommand" });

        const reply = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "PropertiesPanelStateQuery",
        );
        expect(reply.params).toEqual({
            editorId,
            message: { type: "PropertiesPanelStateQuery", visible: true },
        });
    });

    it("keeps each editor on its own router", async () => {
        const dmnId = await register("decision.dmn", DMN_XML);
        const bpmnId = await register("order.bpmn", "<bpmn/>");

        await fromWebview(dmnId, { type: "GetBpmnFileCommand" });
        await fromWebview(bpmnId, { type: "GetDmnFileCommand" });
        await fromWebview(dmnId, { type: "GetDmnFileCommand" });
        await waitForFrame(frames, (frame) => frame.params?.message?.type === "DmnFileQuery");
        await settle();

        expect(posted(dmnId, "BpmnFileQuery")).toEqual([]);
        expect(posted(bpmnId, "DmnFileQuery")).toEqual([]);
        expect(posted(dmnId, "DmnFileQuery")).toHaveLength(1);
    });

    it("serves the new content when the host registers the same DMN session again", async () => {
        const editorId = await register("decision.dmn", DMN_XML, {
            sessionId: 3,
            documentRevision: 1,
        });
        await register("decision.dmn", EDITED_DMN_XML, { sessionId: 3, documentRevision: 2 });

        await fromWebview(editorId, { type: "GetDmnFileCommand" });

        const reply = await waitForFrame(
            frames,
            (frame) => frame.params?.message?.type === "DmnFileQuery",
        );
        expect(reply.params?.message).toEqual({
            type: "DmnFileQuery",
            content: EDITED_DMN_XML,
            documentRevision: 2,
        });
    });

    it("runs the editor of the new kind when a session registers again as another kind", async () => {
        const editorId = await register("decision.dmn", DMN_XML, { sessionId: 3 });
        await register("decision.dmn", "<bpmn/>", { sessionId: 3, kind: "bpmn" });

        await fromWebview(editorId, { type: "GetDmnFileCommand" });
        await fromWebview(editorId, { type: "GetBpmnFileCommand" });
        await waitForFrame(frames, (frame) => frame.params?.message?.type === "BpmnFileQuery");
        await settle();

        expect(posted(editorId, "DmnFileQuery")).toEqual([]);
        expect(posted(editorId, "BpmnFileQuery")).toHaveLength(1);
    });

    it("refuses a session of a kind it does not run and keeps nothing of it", async () => {
        const editorId = editorIdOf("form.dmn");
        const outsideChange = hostNotification("document/didChange", {
            editorId,
            content: EDITED_DMN_XML,
            documentRevision: 1,
        });

        await expect(
            bridge.rpc.handleLine(
                hostNotification("session/register", {
                    ...registerParams(editorId, root, editorId.slice(7), DMN_XML),
                    kind: "form",
                }),
            ),
        ).rejects.toThrow('session/register: unknown editor kind "form"');

        await expect(bridge.rpc.handleLine(outsideChange)).resolves.toBeUndefined();
        expect(frames).toEqual([]);
    });

    it("renders no more once the editor is disposed", async () => {
        const editorId = await register("decision.dmn", DMN_XML);
        await bridge.rpc.handleLine(hostNotification("session/dispose", { editorId }));

        await bridge.rpc.handleLine(
            hostNotification("document/didChange", {
                editorId,
                content: EDITED_DMN_XML,
                documentRevision: 1,
            }),
        );
        await settle();

        expect(posted(editorId, "DmnFileQuery")).toEqual([]);
    });
});
