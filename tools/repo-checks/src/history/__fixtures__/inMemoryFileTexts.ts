import type { FileAtCommit } from "../domain/commitHistory";

/** A file without a given text reads as its own key, so no two commits hold the same text. */
export function fileTextOf(
    texts: Readonly<Record<string, string>>,
    { commit, path }: FileAtCommit,
): string {
    const key = `${commit}:${path}`;
    return texts[key] ?? key;
}
