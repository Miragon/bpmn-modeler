export interface SourceFile {
    /** POSIX path relative to the tree root. */
    readonly path: string;
    readonly text: string;
}
