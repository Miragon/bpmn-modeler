import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    BpmnPluginsQuery,
    Command,
    ElementIdProposalsCommand,
    ElementIdProposalsQuery,
    ElementIdsAppliedCommand,
    GetBpmnFileCommand,
    OpenElementIdReviewCommand,
    SetClipboardCommand,
    SetTextClipboardCommand,
    UpdateLintResultsCommand,
} from "@miragon/bpmn-modeler-shared";

import { createTestHost } from "../../../../testing";
import { ElementIdReviewService } from "../../service/ElementIdReviewService";
import {
    answerWithoutPluginsHandler,
    elementIdProposalsHandler,
    elementIdsAppliedHandler,
    getBpmnlintConfigHandler,
    getBpmnModelerSettingHandler,
    getClipboardHandler,
    getElementTemplatesHandler,
    getTextClipboardHandler,
    openElementIdReviewHandler,
    resumeElementIdReviewHandler,
    setClipboardHandler,
    setTextClipboardHandler,
    updateLintResultsHandler,
} from "./bpmnMessageHandlers";

const EDITOR = "file:///work/diagram.bpmn";
// Commands the read-style handlers ignore; a typed placeholder keeps signatures honest.
const ANY: Command = { type: "Ignored" } as Command;

beforeEach(() => {
    vi.clearAllMocks();
});

describe("read-style handlers forward the editor id", () => {
    it("getElementTemplatesHandler → setElementTemplates", async () => {
        const svc = { setElementTemplates: vi.fn() };
        await getElementTemplatesHandler(svc as never)(ANY, EDITOR);
        expect(svc.setElementTemplates).toHaveBeenCalledWith(EDITOR);
    });

    it("getClipboardHandler → readClipboard", async () => {
        const svc = { readClipboard: vi.fn() };
        await getClipboardHandler(svc as never)(ANY, EDITOR);
        expect(svc.readClipboard).toHaveBeenCalledWith(EDITOR);
    });

    it("getTextClipboardHandler → readTextClipboard", async () => {
        const svc = { readTextClipboard: vi.fn() };
        await getTextClipboardHandler(svc as never)(ANY, EDITOR);
        expect(svc.readTextClipboard).toHaveBeenCalledWith(EDITOR);
    });
});

describe("getBpmnModelerSettingHandler", () => {
    it("broadcasts both settings and language", async () => {
        const broadcaster = { setSettings: vi.fn(), setLanguage: vi.fn() };

        await getBpmnModelerSettingHandler(broadcaster as never)(ANY, EDITOR);

        expect(broadcaster.setSettings).toHaveBeenCalledWith(EDITOR);
        expect(broadcaster.setLanguage).toHaveBeenCalledWith(EDITOR);
    });
});

describe("set-style handlers forward the command payload", () => {
    it("setClipboardHandler → writeClipboard(text)", async () => {
        const svc = { writeClipboard: vi.fn() };
        await setClipboardHandler(svc as never)(new SetClipboardCommand("payload"), EDITOR);
        expect(svc.writeClipboard).toHaveBeenCalledWith("payload");
    });

    it("setTextClipboardHandler → writeClipboard(text)", async () => {
        const svc = { writeClipboard: vi.fn() };
        await setTextClipboardHandler(svc as never)(new SetTextClipboardCommand("plain"), EDITOR);
        expect(svc.writeClipboard).toHaveBeenCalledWith("plain");
    });
});

describe("updateLintResultsHandler", () => {
    it("forwards the webview's in-page findings to applyWebviewLintResults", async () => {
        const lintSvc = { applyWebviewLintResults: vi.fn() };
        const results = {
            "label-required": [{ id: "Task_1", message: "needs a label", category: "warn" }],
        };
        const unresolved = ["some-plugin/some-rule"];

        await updateLintResultsHandler(lintSvc as never)(
            new UpdateLintResultsCommand(results, unresolved),
            EDITOR,
        );

        expect(lintSvc.applyWebviewLintResults).toHaveBeenCalledWith(
            EDITOR,
            results,
            unresolved,
            undefined,
        );
    });

    it("forwards the config token so the service can pair the run with its config version", async () => {
        const lintSvc = { applyWebviewLintResults: vi.fn() };
        const results = {};

        await updateLintResultsHandler(lintSvc as never)(
            new UpdateLintResultsCommand(results, [], "lint-cfg-7"),
            EDITOR,
        );

        expect(lintSvc.applyWebviewLintResults).toHaveBeenCalledWith(
            EDITOR,
            results,
            [],
            "lint-cfg-7",
        );
    });
});

describe("a rejecting service promise propagates through the handler", () => {
    // The router awaits each handler and the session lifecycle logs a rejection —
    // but only if the handler returns/awaits the service promise.
    const boom = new Error("service failed");

    it("getElementTemplatesHandler rejects when setElementTemplates rejects", async () => {
        const svc = { setElementTemplates: vi.fn().mockRejectedValue(boom) };
        await expect(getElementTemplatesHandler(svc as never)(ANY, EDITOR)).rejects.toThrow(boom);
    });

    it("getBpmnlintConfigHandler rejects when answering the lint config request rejects", async () => {
        const svc = { answerLintConfigRequest: vi.fn().mockRejectedValue(boom) };
        await expect(getBpmnlintConfigHandler(svc as never)(ANY, EDITOR)).rejects.toThrow(boom);
    });

    it("getBpmnModelerSettingHandler rejects when setSettings rejects, still setting language", async () => {
        const broadcaster = {
            setSettings: vi.fn().mockRejectedValue(boom),
            setLanguage: vi.fn(),
        };

        await expect(
            getBpmnModelerSettingHandler(broadcaster as never)(ANY, EDITOR),
        ).rejects.toThrow(boom);
        // Language is posted before settings is awaited, so it still fires.
        expect(broadcaster.setLanguage).toHaveBeenCalledWith(EDITOR);
    });
});

describe("answerWithoutPluginsHandler", () => {
    it("answers with no plugins at once", async () => {
        const host = createTestHost();
        const editor = host.openEditor("/work/diagram.bpmn");

        await answerWithoutPluginsHandler(host.store)(ANY, editor.id);

        expect(editor.postedOfType<BpmnPluginsQuery>("BpmnPluginsQuery")).toEqual([
            new BpmnPluginsQuery([]),
        ]);
    });

    it("leaves an unloaded editor alone, which asks again once shown", async () => {
        const host = createTestHost();
        const editor = host.openEditor("/work/diagram.bpmn");
        editor.page = "unloaded";

        await expect(
            answerWithoutPluginsHandler(host.store)(ANY, editor.id),
        ).resolves.toBeUndefined();
        expect(editor.posted).toEqual([]);
    });
});

describe("the host's own element ID review", () => {
    function setUp() {
        const host = createTestHost();
        const editor = host.openEditor("/work/order.bpmn");
        const panel = { show: vi.fn(), close: vi.fn(), focus: vi.fn() };
        const service = new ElementIdReviewService(host.store, host.notifier, panel);
        return { editor, panel, service };
    }

    it("opens the review from the editor's own link and shows the rows it lists", async () => {
        const { editor, panel, service } = setUp();

        await openElementIdReviewHandler(service)(new OpenElementIdReviewCommand(), editor.id);
        await elementIdProposalsHandler(service)(
            new ElementIdProposalsCommand("listed", []),
            editor.id,
        );

        expect(editor.posted).toEqual([new ElementIdProposalsQuery(null)]);
        expect(panel.show).toHaveBeenCalledOnce();
    });

    it("asks a restarted page for the rows again and closes the panel once applied", async () => {
        const { editor, panel, service } = setUp();
        await service.generate(editor.id);
        await service.reportProposals(editor.id, new ElementIdProposalsCommand("listed", []));

        await resumeElementIdReviewHandler(service)(new GetBpmnFileCommand(), editor.id);
        await elementIdsAppliedHandler(service)(new ElementIdsAppliedCommand(), editor.id);

        expect(editor.posted.at(-1)).toEqual(new ElementIdProposalsQuery([]));
        expect(panel.close).toHaveBeenCalledOnce();
    });
});
