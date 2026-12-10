import type { DetectedEngine } from "./engine";

/** What a page built for one engine does with a text: keep its editor, read the text first, or switch. */
export type EngineSwitch = "keep" | "checkReadable" | "switch";

/**
 * An engine is read only from a text the editor can read: an unreadable one,
 * such as a text cut inside its start tag, names no engine.
 * @param textReadable Whether the live editor accepts the text; `undefined` before it was asked.
 */
export function engineSwitchFor(
    surfaceEngine: DetectedEngine,
    textEngine: DetectedEngine,
    textReadable?: boolean,
): EngineSwitch {
    if (textEngine === surfaceEngine) return "keep";
    if (textReadable === undefined) return "checkReadable";
    return textReadable ? "switch" : "keep";
}
