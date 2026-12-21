import { expect } from "vitest";

const SCALE = 4;
// Linear time grows by SCALE, quadratic by SCALE squared; the gap leaves room for noise.
const ALLOWED_GROWTH = SCALE * 2;
// Below this a run is too short to tell growth from timer noise, and no polynomial read is that fast.
const NOISE_FLOOR_MS = 50;

function bestOfThree(read: () => void): number {
    let best = Infinity;
    for (let run = 0; run < 3; run += 1) {
        const started = performance.now();
        read();
        best = Math.min(best, performance.now() - started);
    }
    return best;
}

// Instrumented by Stryker on a CI runner, beside other workers, six reads outlast the 5 s default.
export const LINEAR_TIME_TIMEOUT = { timeout: 60_000 };

/**
 * Expects `read` of an input `SCALE` times as long to take at most `ALLOWED_GROWTH` times as
 * long. A ratio, unlike a time limit, holds on a slow runner and under mutation testing.
 */
export function expectLinearTime(read: (repeat: number) => void, repeat: number): void {
    const short = bestOfThree(() => read(repeat));
    const long = bestOfThree(() => read(repeat * SCALE));

    expect(long).toBeLessThan(Math.max(short * ALLOWED_GROWTH, NOISE_FLOOR_MS));
}
