/** The engine reads a task's error definitions only while the task is external. */
export function losesErrorDefinitions(
    typeBefore: string | undefined,
    typeAfter: string | undefined,
): boolean {
    return typeBefore === "external" && typeAfter !== "external";
}
