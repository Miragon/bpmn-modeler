/** What a template request does while at most one chooser may be open. */
export type ChooserRequest = { kind: "open" } | { kind: "keep" } | { kind: "replace" };

export function chooserRequest(
    openElementId: string | undefined,
    requestedElementId: string,
): ChooserRequest {
    if (openElementId === undefined) {
        return { kind: "open" };
    }
    return openElementId === requestedElementId ? { kind: "keep" } : { kind: "replace" };
}
