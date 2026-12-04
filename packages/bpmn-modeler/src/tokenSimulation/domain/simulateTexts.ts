export const SIMULATE_TEXTS = {
    start: "Simulate",
    stop: "Stop",
    tooltip: "Token simulation",
} as const;

/** Every key the Simulate island passes to translate(). */
export const SIMULATE_KEYS: readonly string[] = Object.values(SIMULATE_TEXTS);
