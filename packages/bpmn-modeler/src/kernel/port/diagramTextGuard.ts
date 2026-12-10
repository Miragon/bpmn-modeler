import type { DiagramTextVerdict } from "../domain/diagramTextVerdict";

/** A text parsed by the instance's own moddle; only the import it was parsed for reads it. */
export interface ParsedDiagram {
    readonly __parsedDiagram: never;
}

/**
 * Tells whether an instance can import a text, without touching its canvas.
 * A rejected verdict carries the error the import would have thrown.
 */
export interface DiagramTextGuard {
    inspect(xml: string): Promise<DiagramTextVerdict<ParsedDiagram>>;
}
