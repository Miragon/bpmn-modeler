/** The edit a notice should name: its element by any name it had, and what was typed. */
export interface NamedEdit {
    readonly elementId: string;
    readonly nameBefore: string;
    readonly peersName: string;
    readonly typed: string;
}

/** Which of the element's names a notice named it by. */
export type NoticeNamer = "nameBefore" | "peersName" | "id";

export interface NoticeNaming {
    readonly namesElement: boolean;
    readonly by: NoticeNamer | null;
    readonly namesTypedText: boolean;
    /** It also names an element the edit did not change: it blames more than the edit. */
    readonly namesOtherElements: boolean;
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

// droppedEditNotice's element list: names in quotes, and "and 2 more" past three.
const QUOTED = /"[^"]*"/g;
const MORE_ELEMENTS = / and \d+ more\b/;

/**
 * Whether a notice quotes anything but the edit's names and its typed text.
 * An element without a name is listed by its id, unquoted, and not seen here.
 */
function namesOthers(text: string, edit: NamedEdit): boolean {
    const known = [edit.nameBefore, edit.peersName, edit.typed].map(quoted);
    const others = (text.match(QUOTED) ?? []).filter((shown) => !known.includes(shown));
    return others.length > 0 || MORE_ELEMENTS.test(text);
}

/**
 * Whether a notice names the edit's element. The host names it by its name
 * before the edit; the page by the name it showed, which may be the peer's.
 */
export function noticeNamesEdit(text: string, edit: NamedEdit): NoticeNaming {
    const by: NoticeNamer | null = quotes(text, edit.nameBefore)
        ? "nameBefore"
        : quotes(text, edit.peersName)
          ? "peersName"
          : namesId(text, edit.elementId)
            ? "id"
            : null;
    return {
        namesElement: by !== null,
        by,
        namesTypedText: quotes(text, edit.typed),
        namesOtherElements: namesOthers(text, edit),
    };
}
