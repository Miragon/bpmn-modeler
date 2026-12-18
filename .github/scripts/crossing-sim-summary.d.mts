import type { LabelTally } from "../../apps/bpmn-webview/src/testing/labelTally";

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
}

/** The part of a pairs model's `PEER_PAIRS_RESULT` the summary reads. */
export interface CrossingPairsResult {
    kind: "pairs";
    model: string;
    edits: number;
    labels: Record<string, LabelTally>;
}

/** The part of a fuzz seed's `CROSSING_FUZZ_RESULT` the summary reads. */
export interface CrossingFuzzResult {
    kind: "fuzz";
    seed: number;
    cases: number;
    labels: LabelTally;
    undocked: number;
    importWarnings: number;
}

export type CrossingResult = CrossingSimResult | CrossingPairsResult | CrossingFuzzResult;

export function readResults(dir: string): CrossingResult[];
export function summaryMarkdown(results: readonly CrossingResult[]): string;
