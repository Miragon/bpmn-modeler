export interface FunctionBody {
    readonly name: string;
    readonly line: number;
    /** The nodes of the body; a type is not counted. */
    readonly nodes: number;
    /** The body's syntax with identifiers and literals erased; property names and types stay. */
    readonly shape: string;
    /** The functions around it by their index in the file's list, outermost first. */
    readonly enclosing: readonly number[];
}
