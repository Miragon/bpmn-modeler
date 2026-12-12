export type NoticeKind =
    "fileModifiedSince" | "ourDroppedEdit" | "designIq" | "selfCheck" | "other";

/** The text the soak shows itself to check that the notice detector sees toasts. */
export const SELF_CHECK_NOTICE = "real-chain soak: notice detector check";

// The subjects droppedEditNotice starts its sentences with.
const OUR_DROPPED_EDIT =
    /^(Your (last edit|label|input|drag)|Some (of your recent )?edits|An edit)\b.* in \S+/;

export function kindOfNotice(text: string): NoticeKind {
    if (text.startsWith(SELF_CHECK_NOTICE)) return "selfCheck";
    if (/The content of the file is newer/.test(text)) return "fileModifiedSince";
    if (OUR_DROPPED_EDIT.test(text)) return "ourDroppedEdit";
    if (/designIQ|Live Host/i.test(text)) return "designIq";
    return "other";
}

export function isOurDroppedEditNotice({ text }: { readonly text: string }): boolean {
    return kindOfNotice(text) === "ourDroppedEdit";
}
