import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { linesBetween, type LogLine, parseVsCodeLog } from "../../domain/logLines";
import type { ClockSample } from "../../domain/pageClock";
import type { ListItemFieldState, PanelListItemField } from "../../domain/panelListItem";
import type { PeerChangeSighting, PeerChangeWatch } from "../../domain/peerShown";
import type { CanvasObservation, OverlayMarker, SeenNotice } from "../../domain/tryObservation";
import type { ChainObserver, RecorderEvents } from "../../port/ChainObserver";
import type { VsCodeSession } from "../../../smoke/vscodeSession";
import {
    armPeerChangeWatchInPage,
    canvasScaleInPage,
    drawnLabelInPage,
    isDragUnderWayInPage,
    pageNowInPage,
    PANEL_NAME_FIELD_ID,
    panelFieldValueInPage,
    panelListItemFieldInPage,
    peerChangeSightingInPage,
} from "./canvasPage";
import type { RecorderClient } from "./RecorderClient";

/* global document, window, MutationObserver, HTMLElement */

const NOTICES_TIMEOUT_MS = 5_000;

interface RecordedEvent {
    t: number;
    kind: "change" | "willSave" | "didSave";
    isDirty?: boolean;
    text?: string;
}

/** Reads VS Code through the smoke session, the recorder extension, our page and the log files. */
export class VsCodeChainObserver implements ChainObserver {
    private readonly timezoneOffset = new Date().getTimezoneOffset();

    constructor(
        private readonly session: VsCodeSession,
        private readonly recorder: RecorderClient,
        private readonly ourExtensionId: string,
    ) {}

    now(): number {
        return performance.timeOrigin + performance.now();
    }

    /**
     * Records each toast and dialog the moment it enters the workbench: VS
     * Code clears toasts on its own and shows at most three at a time.
     */
    async installNoticeRecorder(): Promise<void> {
        await this.session.page.evaluate(() => {
            const target = window as unknown as { __soakNotices?: { at: number; text: string }[] };
            if (target.__soakNotices) return;
            const notices: { at: number; text: string }[] = [];
            target.__soakNotices = notices;
            const seen = new WeakSet<Element>();
            const scan = () => {
                for (const element of document.querySelectorAll(
                    ".notification-list-item-message, .monaco-dialog-box .dialog-message-text",
                )) {
                    if (seen.has(element)) continue;
                    seen.add(element);
                    notices.push({
                        at: performance.timeOrigin + performance.now(),
                        text: (element.textContent ?? "").trim(),
                    });
                }
            };
            new MutationObserver(scan).observe(document.body, {
                subtree: true,
                childList: true,
                characterData: true,
            });
        });
    }

    /** Records uncaught errors and console errors of our page; once per page. */
    async instrumentPage(): Promise<void> {
        await this.session
            .webview()
            .locator("body")
            .evaluate(() => {
                const target = window as unknown as {
                    __soakErrors?: { at: number; text: string }[];
                };
                if (target.__soakErrors) return;
                const errors: { at: number; text: string }[] = [];
                target.__soakErrors = errors;
                const push = (text: string) =>
                    errors.push({
                        at: performance.timeOrigin + performance.now(),
                        text: text.slice(0, 600),
                    });
                window.addEventListener(
                    "error",
                    (event) => push(String(event.error?.stack ?? event.message)),
                    true,
                );
                window.addEventListener(
                    "unhandledrejection",
                    (event) => push(String(event.reason?.stack ?? event.reason)),
                    true,
                );
                const original = console.error.bind(console);
                console.error = (...args: unknown[]) => {
                    push(
                        args
                            .map((arg) => (arg instanceof Error ? arg.stack : String(arg)))
                            .join(" "),
                    );
                    original(...args);
                };
            });
    }

    async clearNotifications(): Promise<void> {
        await this.session.executeCommand("notifications.clearAll");
    }

    async documentState(): Promise<{ text: string; isDirty: boolean } | null> {
        const [document] =
            await this.recorder.call<{ text: string; isDirty: boolean }[]>("documents");
        return document ? { text: document.text, isDirty: document.isDirty } : null;
    }

    async tabDirty(): Promise<boolean> {
        const tabs = await this.recorder.call<{ isDirty: boolean }[]>("designIqTabs");
        return tabs.some(({ isDirty }) => isDirty);
    }

    canvas(): Promise<CanvasObservation> {
        return this.inPage(() => {
            const container = document.querySelector(".djs-container");
            const box = container?.getBoundingClientRect();
            const editing = document.querySelector<HTMLElement>(".djs-direct-editing-parent");
            const overlays: OverlayMarker[] = [];
            if (document.querySelector(".djs-drag-group")) overlays.push("dragGroup");
            if (document.querySelector(".djs-dragging")) overlays.push("dragging");
            if ([...document.body.classList].some((name) => name.startsWith("djs-cursor"))) {
                overlays.push("cursor");
            }
            if (editing && editing.style.display !== "none") overlays.push("directEditing");
            if (document.querySelector('[data-surface-mode][aria-busy="true"]'))
                overlays.push("busySurface");
            if (document.querySelector("[data-read-only-shown]")) overlays.push("readOnlyBanner");
            return {
                shapes: document.querySelectorAll(".djs-container .djs-element.djs-shape").length,
                containerArea: box ? Math.round(box.width * box.height) : 0,
                overlays,
            };
        });
    }

    labelEditor(): Promise<{ open: boolean; text: string | null }> {
        return this.inPage(() => {
            const parent = document.querySelector<HTMLElement>(".djs-direct-editing-parent");
            const open = parent !== null && parent.style.display !== "none";
            return {
                open,
                text: open
                    ? (document.querySelector(".djs-direct-editing-content")?.textContent ?? null)
                    : null,
            };
        });
    }

    canvasScale(): Promise<number> {
        return this.inPage(canvasScaleInPage);
    }

    /** One evaluate per sample on the resolved frame: a locator's lookup would stamp the page's time late. */
    async pageClockSamples(count: number): Promise<ClockSample[]> {
        const body = await this.session.webview().locator("body").elementHandle({ timeout: 5_000 });
        const frame = await body.ownerFrame();
        await body.dispose();
        if (frame === null) return [];
        const samples: ClockSample[] = [];
        for (let index = 0; index < count; index++) {
            const sentAt = this.now();
            const pageAt = await frame.evaluate(pageNowInPage);
            samples.push({ sentAt, pageAt, receivedAt: this.now() });
        }
        return samples;
    }

    async workbenchClockSamples(count: number): Promise<ClockSample[]> {
        return this.clockSamples(count, () => this.session.page.evaluate(pageNowInPage));
    }

    /** The recorder runs in the extension host beside ours, whose log lines carry this clock. */
    async hostWallClockSamples(count: number): Promise<ClockSample[]> {
        return this.clockSamples(count, () => this.recorder.call<number>("clock"));
    }

    drawnLabel(elementId: string): Promise<string | null> {
        return this.session
            .webview()
            .locator("body")
            .evaluate(drawnLabelInPage, elementId, { timeout: 5_000 });
    }

    private async clockSamples(count: number, read: () => Promise<number>): Promise<ClockSample[]> {
        const samples: ClockSample[] = [];
        for (let index = 0; index < count; index++) {
            const sentAt = this.now();
            const pageAt = await read();
            samples.push({ sentAt, pageAt, receivedAt: this.now() });
        }
        return samples;
    }

    async armPeerChangeWatch(watch: PeerChangeWatch): Promise<void> {
        await this.session
            .webview()
            .locator("body")
            .evaluate(
                armPeerChangeWatchInPage,
                { watch, panelFieldId: PANEL_NAME_FIELD_ID },
                { timeout: 5_000 },
            );
    }

    peerChangeSighting(): Promise<PeerChangeSighting | null> {
        return this.inPage(peerChangeSightingInPage);
    }

    dragUnderWay(): Promise<boolean> {
        return this.inPage(isDragUnderWayInPage);
    }

    panelNameValue(): Promise<string | null> {
        return this.session
            .webview()
            .locator("body")
            .evaluate(panelFieldValueInPage, PANEL_NAME_FIELD_ID, { timeout: 5_000 });
    }

    panelListItemField(field: PanelListItemField): Promise<ListItemFieldState> {
        return this.session
            .webview()
            .locator("body")
            .evaluate(panelListItemFieldInPage, field, { timeout: 5_000 });
    }

    readOnlyBanner(): Promise<string | null> {
        return this.inPage(() =>
            document.querySelector("[data-read-only-shown]")
                ? (document.querySelector(".read-only-banner")?.textContent ?? "").trim()
                : null,
        );
    }

    undoHistoryHint(): Promise<string | null> {
        return this.inPage(() => {
            const hint = document.querySelector<HTMLElement>(".undo-history-hint[role='status']");
            return hint && !hint.hidden ? (hint.textContent ?? "") : null;
        }).catch(() => null);
    }

    async takeRecorderEvents(): Promise<RecorderEvents> {
        const events = await this.recorder.call<RecordedEvent[]>("events", { clear: true });
        return {
            changes: events
                .filter((event) => event.kind === "change")
                .map((event) => ({ at: event.t, text: event.text ?? "" })),
            saves: events.filter((event) => event.kind === "didSave").length,
        };
    }

    async notices(from: number): Promise<SeenNotice[]> {
        // page.evaluate takes no timeout, and a hung workbench would stall the run with no summary.
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, fail) => {
            timer = setTimeout(
                () =>
                    fail(new Error(`the workbench did not answer within ${NOTICES_TIMEOUT_MS} ms`)),
                NOTICES_TIMEOUT_MS,
            );
        });
        try {
            const notices = await Promise.race([
                this.session.page.evaluate(
                    () =>
                        (window as unknown as { __soakNotices?: SeenNotice[] }).__soakNotices ?? [],
                ),
                timeout,
            ]);
            return notices.filter(({ at }) => at >= from);
        } finally {
            clearTimeout(timer);
        }
    }

    async ourLog(from: number, to: number): Promise<LogLine[]> {
        return linesBetween(
            parseVsCodeLog(await this.session.extensionLog(), this.timezoneOffset),
            from,
            to,
        );
    }

    async rendererLog(from: number, to: number): Promise<LogLine[]> {
        const text = await readFile(await this.rendererLogPath(), "utf8").catch(() => "");
        return linesBetween(parseVsCodeLog(text, this.timezoneOffset), from, to);
    }

    async pageErrors(from: number): Promise<string[]> {
        const errors = await this.session
            .webview()
            .locator("body")
            .evaluate(
                () =>
                    (window as unknown as { __soakErrors?: { at: number; text: string }[] })
                        .__soakErrors ?? [],
                undefined,
                { timeout: 2_000 },
            )
            .catch(() => []);
        return errors.filter(({ at }) => at >= from).map(({ text }) => text);
    }

    async logActivity(): Promise<number> {
        const files = await readdir(this.session.logsDirectory, { recursive: true }).catch(
            (): string[] => [],
        );
        const watched = files.filter(
            (file) =>
                file.endsWith("renderer.log") || file.split(/[\\/]/).includes(this.ourExtensionId),
        );
        const sizes = await Promise.all(
            watched.map((file) =>
                stat(join(this.session.logsDirectory, file))
                    .then(({ size }) => size)
                    .catch(() => 0),
            ),
        );
        return sizes.reduce((total, size) => total + size, 0);
    }

    private async rendererLogPath(): Promise<string> {
        const sessions = (await readdir(this.session.logsDirectory)).sort();
        return join(
            this.session.logsDirectory,
            sessions[sessions.length - 1],
            "window1",
            "renderer.log",
        );
    }

    private inPage<Result>(read: () => Result): Promise<Result> {
        return this.session.webview().locator("body").evaluate(read, undefined, { timeout: 5_000 });
    }
}
