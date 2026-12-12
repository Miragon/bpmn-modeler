/** The edit a notice should name: its element by any name it had, and what was typed. */
export interface NamedEdit {
    readonly elementId: string;
    readonly nameBefore: string;
    readonly peersName: string;
    readonly typed: string;
}

export interface NoticeNaming {
    readonly namesElement: boolean;
    readonly by: "nameBefore" | "peersName" | "id" | null;
    readonly namesTypedText: boolean;
}

// droppedEditNotice's own shortening: a notice is read at a glance.
const MAX_SHOWN_LENGTH = 40;

/** A name or a typed text as the notice quotes it; `null` for a blank one. */
function quoted(text: string): string | null {
    const line = text.replace(/\s+/g, " ").trim();
    if (!line) return null;
    const cut = line.length > MAX_SHOWN_LENGTH ? `${line.slice(0, MAX_SHOWN_LENGTH - 1)}…` : line;
    return `"${cut}"`;
}

const quotes = (text: string, name: string) => {
    const shown = quoted(name);
    return shown !== null && text.includes(shown);
};

const namesId = (text: string, elementId: string) =>
    new RegExp(`(^|[^\\w-])${elementId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(
        text,
    );

/**
 * Whether a notice names the edit's element. The host names it by its name
 * before the edit; the page by the name it showed, which may be the peer's.
 */
export function noticeNamesEdit(text: string, edit: NamedEdit): NoticeNaming {
    const by = quotes(text, edit.nameBefore)
        ? "nameBefore"
        : quotes(text, edit.peersName)
          ? "peersName"
          : namesId(text, edit.elementId)
            ? "id"
            : null;
    return { namesElement: by !== null, by, namesTypedText: quotes(text, edit.typed) };
}
