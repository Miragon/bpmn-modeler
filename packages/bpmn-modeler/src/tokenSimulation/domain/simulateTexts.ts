export const SIMULATE_TEXTS = {
    start: "Simulate",
    stop: "Stop",
    tooltip: "Token simulation",
    controls: "Simulation",
    play: "Start at the start event",
    pause: "Pause",
    resume: "Resume",
    reset: "Reset",
    speed: "Speed",
    log: "Simulation log",
    closeLog: "Close",
    emptyLog: "Nothing yet. ▶ starts at the start event.",
} as const;

/** Every key the Simulate island and the simulation's controls pass to translate(). */
export const SIMULATE_KEYS: readonly string[] = Object.values(SIMULATE_TEXTS);
