import { readFileSync } from "node:fs";

import { nameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import type { LogLine } from "../../domain/logLines";
import type { CanvasObservation, SeenNotice } from "../../domain/tryObservation";
import type { CanvasGestures } from "../../port/CanvasGestures";
import type { ChainObserver, RecorderEvents } from "../../port/ChainObserver";
import type { ChainPeer } from "../../port/ChainPeer";
import type { TryVerdict } from "../../domain/tryClassification";
import { ScenarioRunner, type ScenarioRun } from "../ScenarioRunner";

export const FIXTURE = readFileSync(
    new URL("../../fixtures/processes/order.bpmn", import.meta.url),
    "utf8",
);

export function moved(text: string, elementId: string, dx: number, dy: number): string {
    const bounds = shapeBoundsIn(text, elementId);
    if (!bounds) throw new Error(`no bounds of ${elementId}`);
    return text.replace(
        new RegExp(`(bpmnElement="${elementId}"[^>]*>\\s*<dc:Bounds )x="[^"]+" y="[^"]+"`),
        `$1x="${bounds.x + dx}" y="${bounds.y + dy}"`,
    );
}

/** VS Code, designIQ and our editor as one in-memory chain: a write reaches the room and the document. */
export class FakeChain implements ChainPeer, CanvasGestures, ChainObserver {
    room = FIXTURE;
    document: { text: string; isDirty: boolean } | null = null;
    wedged = false;
    tabLeftDirty = false;
    opened = 0;
    connectionLossCount = 0;
    /** Replaces what the canvas shows until the next open. */
    canvasShown: CanvasObservation | null = null;
    rendererLines: LogLine[] = [];
    ourLines: LogLine[] = [];
    shownNotices: SeenNotice[] = [];
    /** Takes over a drag; the default moves the shape in the room. */
    onDrag: ((elementId: string, dx: number, dy: number) => Promise<{ made: boolean }>) | null =
        null;
    /** Rewrites what a write leaves in the room, as a participant reverting it would. */
    onWrite: ((text: string) => string) | null = null;
    onPress: ((key: string) => void) | null = null;
    /** What the undo history hint shows, or `null`. */
    undoHint: string | null = null;
    private changedAt = 0;

    // ChainPeer
    text(): string {
        return this.room;
    }
    write(text: string): number {
        this.room = this.onWrite ? this.onWrite(text) : text;
        if (this.document) this.document = { text: this.room, isDirty: false };
        this.changedAt = Date.now();
        return this.changedAt;
    }
    lastChangeAt(): number {
        return this.changedAt;
    }
    connectionLosses(): number {
        return this.connectionLossCount;
    }

    // CanvasGestures
    async closeEditors(): Promise<void> {
        this.document = null;
    }
    async openModel(): Promise<void> {
        this.opened += 1;
        this.tabLeftDirty = false;
        this.canvasShown = null;
        this.document = { text: this.room, isDirty: false };
    }
    async pressOn(): Promise<void> {
        return undefined;
    }
    async moveBy(): Promise<void> {
        return undefined;
    }
    async release(): Promise<void> {
        return undefined;
    }
    async drag(elementId: string, dx: number, dy: number): Promise<{ made: boolean }> {
        if (this.onDrag) return this.onDrag(elementId, dx, dy);
        if (!this.wedged) this.write(moved(this.room, elementId, dx, dy));
        return { made: true };
    }
    async clickElement(): Promise<void> {
        return undefined;
    }
    async doubleClickElement(): Promise<void> {
        return undefined;
    }
    async clickEmptyCanvas(): Promise<void> {
        return undefined;
    }
    async focusPanelName(): Promise<void> {
        return undefined;
    }
    async type(): Promise<void> {
        return undefined;
    }
    async press(key: string): Promise<void> {
        this.onPress?.(key);
    }

    // ChainObserver
    now(): number {
        return Date.now();
    }
    async clearNotifications(): Promise<void> {
        return undefined;
    }
    async documentState() {
        return this.document;
    }
    async tabDirty(): Promise<boolean> {
        return this.tabLeftDirty;
    }
    async canvas(): Promise<CanvasObservation> {
        return (
            this.canvasShown ?? { shapes: this.document ? 7 : 0, containerArea: 100, overlays: [] }
        );
    }
    async labelOnCanvas(elementId: string): Promise<string | null> {
        return nameIn(this.room, elementId);
    }
    async labelEditor() {
        return { open: false, text: null };
    }
    async dragUnderWay(): Promise<boolean> {
        return true;
    }
    async panelNameValue(): Promise<string | null> {
        return null;
    }
    async readOnlyBanner(): Promise<string | null> {
        return null;
    }
    async undoHistoryHint(): Promise<string | null> {
        return this.undoHint;
    }
    async takeRecorderEvents(): Promise<RecorderEvents> {
        return { changes: [], saves: 0 };
    }
    async notices(from: number): Promise<SeenNotice[]> {
        return this.shownNotices.filter(({ at }) => at >= from);
    }
    async ourLog(from: number, to: number): Promise<LogLine[]> {
        return this.ourLines.filter(({ at }) => at >= from && at <= to);
    }
    async rendererLog(from: number, to: number): Promise<LogLine[]> {
        return this.rendererLines.filter(({ at }) => at >= from && at <= to);
    }
    async pageErrors(): Promise<string[]> {
        return [];
    }
    async logActivity(): Promise<number> {
        return 0;
    }
}

export function runOn(chain: FakeChain, runs: ScenarioRun[]): Promise<TryVerdict[]> {
    const runner = new ScenarioRunner(
        { peer: chain, gestures: chain, observer: chain },
        {
            fixtureText: FIXTURE,
            settleQuietMs: 0,
            pollMs: 0,
            followUpWaitMs: 20,
            onTry: async () => undefined,
            log: () => undefined,
        },
    );
    return runner.run(runs);
}
