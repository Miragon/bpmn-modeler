/** The part of a `PEER_SIM_RESULT` the summary reads. */
export interface CrossingSimResult {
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
    };
    violations: readonly string[];
    undo: {
        importsPerMinute: number;
        undoClearsPerMinute: number;
        undoDepthAtEdit?: { p50: number; p90: number };
    };
}

export function readResults(dir: string): CrossingSimResult[];
export function summaryMarkdown(results: readonly CrossingSimResult[]): string;
