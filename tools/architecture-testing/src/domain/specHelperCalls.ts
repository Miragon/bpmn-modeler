export interface SpecHelperCalls {
    /** The spec, as a POSIX path relative to the tree root. */
    readonly path: string;
    /** The files of the tree that declare what the spec imports by name. */
    readonly importedFiles: readonly string[];
    /** The imported functions of the tree the spec calls as a statement of its top level. */
    readonly helpers: readonly { readonly file: string; readonly name: string }[];
}
