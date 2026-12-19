import type { LogLine } from "../domain/logLines";
import type { ClockSample } from "../domain/pageClock";
import type { ListItemFieldState, PanelListItemField } from "../domain/panelListItem";
import type { PeerChangeSighting, PeerChangeWatch } from "../domain/peerShown";
import type { CanvasObservation, SeenNotice } from "../domain/tryObservation";

/** A change of the designiq: document, as the extension host saw it. */
export interface DocumentChange {
    readonly at: number;
    readonly text: string;
}

export interface RecorderEvents {
    readonly changes: readonly DocumentChange[];
    readonly saves: number;
}

/** What the soak reads of VS Code, our page and the logs. */
export interface ChainObserver {
    now(): number;
    clearNotifications(): Promise<void>;
    /** The open designiq: document, or `null` when VS Code holds none. */
    documentState(): Promise<{ text: string; isDirty: boolean } | null>;
    tabDirty(): Promise<boolean>;
    canvas(): Promise<CanvasObservation>;
    /** The label editor, open or not, with its text. */
    labelEditor(): Promise<{ open: boolean; text: string | null }>;
    /** The canvas's zoom: screen pixels per diagram unit. */
    canvasScale(): Promise<number>;
    /** Round trips to our page's clock, to convert the times it stamps. */
    pageClockSamples(count: number): Promise<ClockSample[]>;
    /** Round trips to the workbench's clock, which stamps the notices. */
    workbenchClockSamples(count: number): Promise<ClockSample[]>;
    /** Round trips to the extension host's `Date.now()`, which stamps our log lines. */
    hostWallClockSamples(count: number): Promise<ClockSample[]>;
    /** Has our page stamp when it draws the watched change; replaces an earlier watch. */
    armPeerChangeWatch(watch: PeerChangeWatch): Promise<void>;
    /** What the armed watch saw so far, or `null`. */
    peerChangeSighting(): Promise<PeerChangeSighting | null>;
    /** Whether a drag of the canvas is under way. */
    dragUnderWay(): Promise<boolean>;
    panelNameValue(): Promise<string | null>;
    panelListItemField(field: PanelListItemField): Promise<ListItemFieldState>;
    /** The element's label as the canvas draws it, or `null` when none is drawn. */
    drawnLabel(elementId: string): Promise<string | null>;
    /** The read-only banner's text, or `null` when it does not show. */
    readOnlyBanner(): Promise<string | null>;
    /** The undo history hint's text while it shows, or `null`. */
    undoHistoryHint(): Promise<string | null>;
    /** Drains what the recorder extension collected since the last call. */
    takeRecorderEvents(): Promise<RecorderEvents>;
    notices(from: number): Promise<SeenNotice[]>;
    ourLog(from: number, to: number): Promise<LogLine[]>;
    rendererLog(from: number, to: number): Promise<LogLine[]>;
    pageErrors(from: number): Promise<string[]>;
    /** Grows whenever a log the soak reads gets a line. */
    logActivity(): Promise<number>;
}
