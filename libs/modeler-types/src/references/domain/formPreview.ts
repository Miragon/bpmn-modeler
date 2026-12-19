export const DEFAULT_FORM_PREVIEW_AUTOMATIC = true;

export type FormPreviewResult =
    | { kind: "loaded"; content: string }
    | { kind: "cancelled" }
    | {
          kind: "unavailable";
          reason: "noScope" | "notFound" | "ambiguous" | "unreadable" | "timeout";
      };

export interface PreviewRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface FormPreviewAnchor {
    task: PreviewRect;
    /** Allowed preview area in viewport coordinates. */
    canvas: PreviewRect;
    contextPad?: PreviewRect;
}
