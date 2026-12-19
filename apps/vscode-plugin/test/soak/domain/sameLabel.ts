/** The canvas and the label editor wrap a label into lines, so labels are compared without whitespace. */
export function sameLabel(
    label: string | null | undefined,
    other: string | null | undefined,
): boolean {
    const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "");
    return squash(label) === squash(other);
}
