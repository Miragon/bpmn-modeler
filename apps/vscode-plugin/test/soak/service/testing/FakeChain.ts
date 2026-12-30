import { readFileSync } from "node:fs";

import { nameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import { FIXTURE_PROFILES, type FixtureElements } from "../../domain/fixtureCatalog";
import type { LogLine } from "../../domain/logLines";
import type { ListItemFieldState } from "../../domain/panelListItem";
import type { ClockSample } from "../../domain/pageClock";
import type { PeerChangeSighting, PeerChangeWatch } from "../../domain/peerShown";
import type { CanvasObservation, SeenNotice, TryObservation } from "../../domain/tryObservation";
import type { CanvasGestures } from "../../port/CanvasGestures";
import type { ChainObserver, RecorderEvents } from "../../port/ChainObserver";
import type { ChainPeer } from "../../port/ChainPeer";
import type { PeerLink } from "../../port/PeerLink";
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
export class FakeChain implements ChainPeer, PeerLink, CanvasGestures, ChainObserver {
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
    /** The canvas draws a watched peer change this long after the write; `null`: never. */
    peerShownDelayMs: number | null = 40;
    scale = 1;
    /** The panel's Name field; typing fills it, nothing commits it unless `onType` does. */
    panelValue: string | null = null;
    onType: ((text: string) => void) | null = null;
    /** The panel list item the last `focusPanelListItemField` opened; its field shows `panelValue`. */
    listItem: Omit<ListItemFieldState, "fieldValue"> = { listItemOpen: false, focus: "body" };
    readonly observations: TryObservation[] = [];
    /** The label editor shows the last typed text while this is set. */
    labelEditorOpen = false;
    /** Records each document change for the try's timeline, as the recorder extension does. */
    recordsChanges = false;
    /** What a held peer write becomes when the link resumes, as the room merges it. */
    onResume: ((peerText: string) => string) | null = null;
    /** Gestures, peer writes, holds and releases in the order they happened. */
    readonly events: string[] = [];
    private recorded: { at: number; text: string }[] = [];
    private heldPeerText: string | null = null;
    private linkHeld = false;
    private changedAt = 0;
    private watch: PeerChangeWatch | null = null;
    private lastTypedAt: number | null = null;
    private lastTyped: string | null = null;
    private held: { elementId: string; dx: number; dy: number } | null = null;

    // ChainPeer
    text(): string {
        return this.heldPeerText ?? this.room;
    }
    write(text: string): number {
        this.events.push(this.linkHeld ? "peer write (held)" : "peer write");
        if (this.linkHeld) {
            this.heldPeerText = text;
            return Date.now();
        }
        return this.change(this.onWrite ? this.onWrite(text) : text);
    }
    /** Our editor's own write: the document and the room take it whatever the peer's link does. */
    commitLocal(text: string): void {
        this.events.push("local write");
        this.change(text);
    }
    private change(text: string): number {
        this.room = text;
        if (this.document) this.document = { text: this.room, isDirty: false };
        this.changedAt = Date.now();
        if (this.recordsChanges) this.recorded.push({ at: this.changedAt, text });
        return this.changedAt;
    }
    lastChangeAt(): number {
        return this.changedAt;
    }
    connectionLosses(): number {
        return this.connectionLossCount;
    }

    // PeerLink
    hold(): void {
        this.events.push("hold");
        this.linkHeld = true;
    }
    resume(): void {
        this.events.push("resume");
        this.linkHeld = false;
        const held = this.heldPeerText;
        this.heldPeerText = null;
        if (held !== null) this.change(this.onResume ? this.onResume(held) : held);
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
    async reveal(): Promise<void> {
        return undefined;
    }
    async pressOn(elementId: string): Promise<void> {
        this.held = { elementId, dx: 0, dy: 0 };
    }
    async moveBy(dx: number, dy: number): Promise<void> {
        if (this.held) this.held = { ...this.held, dx: this.held.dx + dx, dy: this.held.dy + dy };
    }
    async release(): Promise<void> {
        const held = this.held;
        this.held = null;
        if (held && !this.wedged) this.write(moved(this.room, held.elementId, held.dx, held.dy));
    }
    async drag(elementId: string, dx: number, dy: number): Promise<{ made: boolean }> {
        if (this.onDrag) return this.onDrag(elementId, dx, dy);
        if (!this.wedged) this.write(moved(this.room, elementId, dx, dy));
        return { made: true };
    }
    async clickElement(): Promise<void> {
        return undefined;
    }
    async selectElements(elementIds: readonly string[]): Promise<void> {
        this.events.push(`select ${elementIds.join(", ")}`);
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
    async focusPanelListItemField(): Promise<void> {
        this.events.push("focus list item field");
        this.listItem = { listItemOpen: true, focus: "field" };
    }
    async type(text: string): Promise<void> {
        this.panelValue = text;
        this.lastTypedAt = this.now();
        this.lastTyped = text;
        this.onType?.(text);
    }
    async press(key: string): Promise<void> {
        this.events.push(key);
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
    async canvasScale(): Promise<number> {
        return this.scale;
    }
    async workbenchClockSamples(count: number): Promise<ClockSample[]> {
        return this.pageClockSamples(count);
    }
    async hostWallClockSamples(count: number): Promise<ClockSample[]> {
        return this.pageClockSamples(count);
    }
    async drawnLabel(elementId: string): Promise<string | null> {
        return nameIn(this.room, elementId);
    }
    async pageClockSamples(count: number): Promise<ClockSample[]> {
        return Array.from({ length: count }, () => {
            const now = this.now();
            return { sentAt: now, pageAt: now, receivedAt: now };
        });
    }
    async armPeerChangeWatch(watch: PeerChangeWatch): Promise<void> {
        this.watch = watch;
    }
    async peerChangeSighting(): Promise<PeerChangeSighting | null> {
        const watch = this.watch;
        if (
            !watch ||
            this.peerShownDelayMs === null ||
            nameIn(this.room, watch.elementId) !== watch.label
        ) {
            return null;
        }
        const drawnAt = this.changedAt + this.peerShownDelayMs;
        return {
            domAt: drawnAt,
            paintedAt: drawnAt,
            ...(watch.panel
                ? {
                      panelValue: this.panelValue,
                      oursLabel: nameIn(this.room, watch.panel.oursId),
                      lastPanelInputAt: this.lastTypedAt,
                      lastPanelInputValue: this.lastTyped,
                  }
                : {}),
        };
    }
    async labelEditor() {
        return this.labelEditorOpen
            ? { open: true, text: this.lastTyped }
            : { open: false, text: null };
    }
    async dragUnderWay(): Promise<boolean> {
        return true;
    }
    async panelNameValue(): Promise<string | null> {
        return this.panelValue;
    }
    async panelListItemField(): Promise<ListItemFieldState> {
        return { ...this.listItem, fieldValue: this.panelValue };
    }
    async readOnlyBanner(): Promise<string | null> {
        return null;
    }
    async undoHistoryHint(): Promise<string | null> {
        return this.undoHint;
    }
    async takeRecorderEvents(): Promise<RecorderEvents> {
        const changes = this.recorded;
        this.recorded = [];
        return { changes, saves: 0 };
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

export function runOn(
    chain: FakeChain,
    runs: ScenarioRun[],
    fixture: { readonly text: string; readonly elements: FixtureElements } = {
        text: FIXTURE,
        elements: FIXTURE_PROFILES.order.elements,
    },
): Promise<TryVerdict[]> {
    const runner = new ScenarioRunner(
        { peer: chain, peerLink: chain, gestures: chain, observer: chain },
        {
            fixtureText: fixture.text,
            fixture: fixture.elements,
            wideEdit: FIXTURE_PROFILES.order.wideEdit,
            peerShownWaitMs: 200,
            settleQuietMs: 0,
            pollMs: 0,
            followUpWaitMs: 20,
            onTry: async (observation) => {
                chain.observations.push(observation);
            },
            log: () => undefined,
        },
    );
    return runner.run(runs);
}
