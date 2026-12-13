import type CommandStack from "diagram-js/lib/command/CommandStack";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { undoHistoryResetText } from "@miragon/bpmn-modeler-editor-chrome";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    focusCanvasByClick,
    labelText,
    pressWithControl,
    requireElement,
    selectElement,
    typeIntoPropertiesField,
} from "../testing/editorGestures";
import { HostOwnHistory } from "../testing/hostOwnHistory";
import { peerRenames } from "../testing/peerChange";
import { nameIn, renameElement } from "../testing/peerEdits";
import { settle, SYNC_WAIT, untilSyncsSettle } from "../testing/syncTiming";
import { type BootWebviewOptions, WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * An undo or redo the page's own stack cannot take, after a rebuilt page or a
 * reopened tab, is taken in the host's history of the page's own edits: never
 * a peer's change, and with a word on why when there is nothing to take.
 */

interface LabelModeling {
    updateLabel(element: Shape, label: string): void;
}

const OWN = "Task_ShipOrder";
const PEER = "Task_CheckOrder";
const STEP_WAIT = { timeout: 3000, interval: 20 };

describe("the BPMN editor's own-edit history in the host", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    function live(): WebviewUnderTest {
        if (!webview) throw new Error("No webview is live");
        return webview;
    }

    async function boot(options: BootWebviewOptions = {}): Promise<WebviewUnderTest> {
        webview = await WebviewUnderTest.boot(bootstrap, options);
        return webview;
    }

    /** Opens the order process with a history the host keeps for it. */
    async function open(): Promise<HostOwnHistory> {
        const history = HostOwnHistory.startedAt(C7_ORDER_PROCESS_XML);
        await boot({ ownHistory: history });
        return history;
    }

    /** A rebuilt page, or a closed tab reopened: a new page on the host's document and history. */
    async function rebuild(history: HostOwnHistory, text = live().host.text): Promise<void> {
        const webviewState = live().host.getState();
        live().dispose();
        webview = undefined;
        await boot({ xml: text, ownHistory: history, webviewState });
    }

    async function renameOnCanvas(elementId: string, name: string): Promise<void> {
        const { host, surface } = live();
        const syncsBefore = host.syncs.length;
        const shape = surface.get<ElementRegistry>("elementRegistry").get(elementId);
        surface.get<LabelModeling>("modeling").updateLabel(shape as Shape, name);
        await vi.waitFor(() => expect(host.syncs.length).toBe(syncsBefore + 1), SYNC_WAIT);
    }

    function commandStack(): CommandStack {
        return live().surface.get<CommandStack>("commandStack");
    }

    async function pressRedo(): Promise<void> {
        await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    }

    async function shows(name: string): Promise<void> {
        await vi.waitFor(() => {
            expect(nameIn(live().host.text, OWN)).toBe(name);
            expect(labelText(OWN)).toBe(name);
        }, STEP_WAIT);
    }

    /** How often the page showed the hint, counted from now on. */
    function hintsShown(): { readonly texts: string[] } {
        const hint = requireElement<HTMLElement>(".undo-history-hint");
        const shown = { texts: [] as string[] };
        new MutationObserver(() => {
            if (!hint.hidden) shown.texts.push(hint.textContent ?? "");
        }).observe(hint, { childList: true });
        return shown;
    }

    it("takes back own edits after the page was rebuilt, and brings them back, without a hint", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await rebuild(history);
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");
        await shows("Pack order");
        await pressWithControl("z");
        await shows("Ship order");
        await pressRedo();
        await shows("Pack order");

        await untilSyncsSettle(live());
        expect(hints.texts).toEqual([]);
        expect(live().host.ownHistorySteps.map(({ outcome }) => outcome.kind)).toEqual([
            "write",
            "write",
            "write",
        ]);
        expect(live().unhandledPageErrors()).toEqual([]);
    });

    it("holds the page's edits while the host takes its step, and gives the canvas its keys back", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await rebuild(history);
        await focusCanvasByClick();
        live().host.setLatency({ webviewToHostMs: 150 });

        await pressWithControl("z");

        expect(document.body.inert).toBe(true);
        await shows("Ship order");
        await vi.waitFor(() => expect(document.body.inert).toBe(false), STEP_WAIT);
        expect(live().surface.get<{ isFocused(): boolean }>("canvas").isFocused()).toBe(true);
    });

    it("gives the canvas its keys back when the host has no step to take", async () => {
        await open();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(live().host.ownHistorySteps).toHaveLength(1), STEP_WAIT);
        await vi.waitFor(() => expect(document.body.inert).toBe(false), STEP_WAIT);
        expect(live().host.ownHistorySteps[0]?.outcome.kind).toBe("nothing");
        expect(live().surface.get<{ isFocused(): boolean }>("canvas").isFocused()).toBe(true);
    });

    it("takes a redo pressed while the host's step is on its way in the host's history, not on the page", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await rebuild(history);
        await renameOnCanvas(OWN, "Wrap order");
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Pack order");
        await untilSyncsSettle(live());
        live().host.setLatency({ webviewToHostMs: 150 });
        const syncsBefore = live().host.syncs.length;

        await pressWithControl("z");
        await pressRedo();

        await vi.waitFor(
            () =>
                expect(live().host.ownHistorySteps.map(({ step }) => step)).toEqual([
                    "undo",
                    "redo",
                ]),
            STEP_WAIT,
        );
        await shows("Pack order");
        await untilSyncsSettle(live());
        expect(live().host.syncs).toHaveLength(syncsBefore);
        expect(live().host.ownHistorySteps.map(({ outcome }) => outcome.kind)).toEqual([
            "write",
            "write",
        ]);
    });

    it("sends panel input still in its debounce before it asks the host, which then takes that input back", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await rebuild(history);
        await selectElement(OWN);
        await typeIntoPropertiesField("name", "Wrap order");

        live().host.takeHistoryStep("undo");

        await vi.waitFor(() => expect(live().host.ownHistorySteps).toHaveLength(1), STEP_WAIT);
        await shows("Pack order");
        await untilSyncsSettle(live());
        expect(live().host.syncs.at(-1)?.historyMoves).toEqual(["execute"]);
        expect(nameIn(live().host.text, OWN)).toBe("Pack order");
    });

    it("keeps the text from before panel input a save applied, so an undo after a reopen takes only that input back", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await selectElement(OWN);
        await typeIntoPropertiesField("name", "Wrap order");
        await live().host.saveFlush();
        await untilSyncsSettle(live());
        await rebuild(history);
        await focusCanvasByClick();

        await pressWithControl("z");

        await shows("Pack order");
    });

    it("goes below a page undo, not forward again, and redoes both texts", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Pack order");
        await untilSyncsSettle(live());
        await rebuild(history);
        await focusCanvasByClick();

        await pressWithControl("z");
        await shows("Ship order");
        await pressRedo();
        await shows("Pack order");
        await pressRedo();
        await shows("Wrap order");
    });

    it("ends three fast undos exactly at the opened text", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await rebuild(history);
        await focusCanvasByClick();

        await pressWithControl("z");
        await pressWithControl("z");
        await pressWithControl("z");

        await shows("Ship order");
        await untilSyncsSettle(live());
        expect(nameIn(live().host.text, OWN)).toBe("Ship order");
        expect(live().host.text).toBe(C7_ORDER_PROCESS_XML);
    });

    it("lets a page undo after a host step go on in the host's history", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await rebuild(history);
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Pack order");

        await renameOnCanvas(OWN, "Box order");
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Pack order");
        await pressWithControl("z");
        await shows("Ship order");
        await pressRedo();
        await pressRedo();
        await shows("Box order");
    });

    it("writes nothing over a peer's change and says why", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await rebuild(history);
        await peerRenames(live(), PEER, "Verify order");
        const syncsBefore = live().host.syncs.length;
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.texts).toHaveLength(1), STEP_WAIT);
        expect(hints.texts).toEqual([undoHistoryResetText("outsideChange")]);
        await untilSyncsSettle(live());
        expect(live().host.syncs).toHaveLength(syncsBefore);
        expect(nameIn(live().host.text, OWN)).toBe("Pack order");
        expect(nameIn(live().host.text, PEER)).toBe("Verify order");
    });

    it("keeps a peer's change that lands while the host's step is on its way", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await rebuild(history);
        const hints = hintsShown();
        await focusCanvasByClick();
        live().host.setLatency({ webviewToHostMs: 200 });

        await pressWithControl("z");
        live().host.peerWrite(renameElement(live().host.text, PEER, "Verify order"));

        await vi.waitFor(() => expect(hints.texts).toHaveLength(1), STEP_WAIT);
        expect(hints.texts).toEqual([undoHistoryResetText("outsideChange")]);
        await untilSyncsSettle(live());
        expect(nameIn(live().host.text, PEER)).toBe("Verify order");
        expect(nameIn(live().host.text, OWN)).toBe("Pack order");
        expect(labelText(PEER)).toBe("Verify order");
    });

    it("says the history went with the closed editor when the host lost it", async () => {
        const history = HostOwnHistory.startedAt(C7_ORDER_PROCESS_XML, "editorClosed");
        await boot({ ownHistory: history, webviewState: { hadUndoHistory: true } });
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");
        await vi.waitFor(() => expect(hints.texts).toHaveLength(1), STEP_WAIT);
        await pressWithControl("z");
        await settle();

        expect(hints.texts).toEqual([undoHistoryResetText("editorClosed")]);
    });

    it("tells why a rebuilt page has nothing to undo when the host has nothing either", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        expect(live().host.getState()?.hadUndoHistory).toBe(true);
        history.checkpoint(live().host.text);
        await rebuild(history);
        const hints = hintsShown();
        await focusCanvasByClick();

        await pressWithControl("z");

        await vi.waitFor(() => expect(hints.texts).toHaveLength(1), STEP_WAIT);
        expect(hints.texts).toEqual([undoHistoryResetText("pageReloaded")]);
    });

    it("says nothing about the rebuilt page once the host took a step", async () => {
        const history = await open();
        await renameOnCanvas(OWN, "Pack order");
        await renameOnCanvas(OWN, "Wrap order");
        await rebuild(history);
        const hints = hintsShown();
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Pack order");
        await pressWithControl("z");
        await shows("Ship order");

        await pressWithControl("z");
        await settle();
        await untilSyncsSettle(live());

        expect(hints.texts).toEqual([]);
        expect(commandStack().canUndo()).toBe(false);
    });

    it("sends each text with the command-stack moves that made it", async () => {
        await open();
        await renameOnCanvas(OWN, "Pack order");
        await focusCanvasByClick();
        await pressWithControl("z");
        await shows("Ship order");
        await untilSyncsSettle(live());

        expect(live().host.syncs.map((sync) => sync.historyMoves)).toEqual([["execute"], ["undo"]]);
    });

    it("sends no moves to a host that keeps no history", async () => {
        await boot();
        await renameOnCanvas(OWN, "Pack order");

        expect(live().host.syncs.map((sync) => sync.historyMoves)).toEqual([undefined]);
    });
});
