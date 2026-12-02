export interface ClassImplementation {
    readonly path: string;
    readonly line: number;
    /** Unset for an anonymous class expression. */
    readonly className?: string;
    /** The files that declare its implemented interfaces; a global or unresolved one adds none. */
    readonly interfaceFiles: readonly string[];
    /** The files that build it with `new`; an anonymous class is built where it is declared, if at all. */
    readonly constructedIn: readonly string[];
    /** Per file declaring an implemented interface, the files with a parameter whose type names one or whose default value builds the class, whatever its type. */
    readonly receivedIn: readonly {
        readonly interfaceFile: string;
        readonly files: readonly string[];
    }[];
}
