export type ChooserRequest = { kind: "open" } | { kind: "keep" } | { kind: "replace" };

export function chooserRequest(
    _openElementId: string | undefined,
    _requestedElementId: string,
): ChooserRequest {
    return { kind: "open" };
}
