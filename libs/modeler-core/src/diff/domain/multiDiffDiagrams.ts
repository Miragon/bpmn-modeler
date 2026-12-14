import { uriDisplayName } from "../../kernel/domain/workspacePath";
import type { DiffFileExtension } from "./diffFileExtension";

/** The two versions of one file a multi-file diff compares, by URI. */
export interface ComparedVersions {
    readonly before: string;
    readonly after: string;
}

/** A changed diagram of a multi-file diff that the diagram diff of its format opens. */
export interface DiagramDiffChoice extends ComparedVersions {
    readonly extension: DiffFileExtension;
    readonly fileName: string;
}

/**
 * The diagrams of a multi-file diff (a commit or branch comparison) that a
 * diagram diff opens, since VS Code's multi diff editor renders every file as
 * text. Both versions must be diagrams of the format: a file renamed into one
 * has no diagram to compare it with.
 */
export function diagramDiffChoices(
    pairs: readonly ComparedVersions[],
    extensions: readonly DiffFileExtension[],
): DiagramDiffChoice[] {
    return pairs.flatMap(({ before, after }) => {
        const fileName = uriDisplayName(after);
        const extension = extensions.find(
            (candidate) =>
                fileName.endsWith(candidate) && uriDisplayName(before).endsWith(candidate),
        );
        return extension ? [{ before, after, extension, fileName }] : [];
    });
}
