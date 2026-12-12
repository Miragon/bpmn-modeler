/** Times are kept and printed to a tenth of a millisecond: finer is clock noise. */
export function toTenthMs(ms: number): number {
    return Math.round(ms * 10) / 10;
}

export function msText(ms: number | null): string {
    return ms === null ? "-" : `${toTenthMs(ms)} ms`;
}
