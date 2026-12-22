/**
 * The eventBus event the kernel fires when it wrote an outside change into the
 * live diagram instead of importing the text, with that text as `xml`: the
 * objects of the elements stay, but for one the change replaced, and no
 * `diagram.clear`, `import.done` or `commandStack.changed` fires. A listener
 * that keeps something derived from the diagram on an import drops or renews
 * it here too.
 */
export const DIAGRAM_PATCHED = "diagram.patched";
