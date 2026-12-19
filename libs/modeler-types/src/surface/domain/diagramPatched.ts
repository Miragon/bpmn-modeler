/**
 * The eventBus event the kernel fires when it wrote an outside change into the
 * live diagram instead of importing the text, with that text as `xml`: the
 * element objects stay and no `diagram.clear` or `import.done` fires. A
 * listener that keeps something derived from the diagram's geometry drops or
 * renews it.
 */
export const DIAGRAM_PATCHED = "diagram.patched";
