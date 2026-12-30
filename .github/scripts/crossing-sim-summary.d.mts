import type { LabelTally } from "../../apps/bpmn-webview/src/testing/labelTally";
import type { PairLinesSummary } from "../../apps/bpmn-webview/src/testing/pairLines";
import type { PropertyTally } from "../../apps/bpmn-webview/src/testing/propertyOutcomes";
import type { Measured, Spread } from "../../apps/bpmn-webview/src/testing/runTiming";

/** The part of a timed run's `PEER_SIM_RESULT` the summary reads. */
export interface CrossingSimResult {
    kind?: undefined;
    config: string;
    seed: number;
    durationS: number;
    wallS: number;
    counts: {
        made: number;
        lost: number;
        sameLost: number;
        adjacentLost: number;
        differentLost: number;
        silentLost: number;
        coveredLost: number;
        phantom: number;
        partial: number;
        canvasDrift: number;
        labelsDisplaced?: number;
        labelsResized?: number;
        labelsUnmatched?: number;
        labelsMissing?: number;
        farLabels?: number;
    };
    violations: readonly string[];
    undo: {
        importsPerMinute: number;
        undoClearsPerMinute: number;
        undoDepthAtEdit?: { p50: number; p90: number };
    };
    /** How late the run played its edits. */
    loopDelayMs?: Spread;
    peerWritesCrossed?: Spread;
    acceptLatency?: Measured;
    /** The local edits the document kept that a text took off the canvas until a later one brought them back. */
    editsOffCanvas?: number;
    offCanvasMs?: Measured;
    /** From a peer's write to the page showing it. */
    peerShownMs?: Measured;
}

/** The part of a pairs model's `PEER_PAIRS_RESULT` the summary reads. */
export interface CrossingPairsResult {
    kind: "pairs";
    model: string;
    edits: number;
    labels: Record<string, LabelTally>;
    lines: PairLinesSummary;
    properties: Record<string, PropertyTally>;
    elementLabelsOff: number;
    violations: readonly string[];
}

/** The part of a fuzz seed's `CROSSING_FUZZ_RESULT` the summary reads. */
export interface CrossingFuzzResult {
    kind: "fuzz";
    seed: number;
    cases: number;
    labels: LabelTally;
    undocked: number;
    importWarnings: number;
    paths: Record<string, number>;
    elementLabels: LabelTally;
    elementLabelsOff: number;
    properties: Record<string, PropertyTally>;
    deleteModify: {
        same: { cases: number; written: number };
        linked: { cases: number; written: number };
    };
    violations: readonly string[];
}

/** The deletes against every edit, `CROSSING_FUZZ_DELETE_MODIFY`: the fuzz's counts without a seed. */
export interface CrossingDeleteModifyResult extends Omit<CrossingFuzzResult, "kind" | "seed"> {
    kind: "deleteModify";
}

/** Every pair of property edits of one element, `CROSSING_FUZZ_PROPERTY_EDITS`: the fuzz's counts without a seed. */
export interface CrossingPropertyEditsResult extends Omit<CrossingFuzzResult, "kind" | "seed"> {
    kind: "propertyEdits";
}

export type CrossingResult =
    | CrossingSimResult
    | CrossingPairsResult
    | CrossingFuzzResult
    | CrossingDeleteModifyResult
    | CrossingPropertyEditsResult;

export function readResults(dir: string): CrossingResult[];
export function summaryMarkdown(results: readonly CrossingResult[]): string;
