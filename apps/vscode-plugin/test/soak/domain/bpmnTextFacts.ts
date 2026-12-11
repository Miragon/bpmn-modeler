// Text readers over the soak's fixture as designIQ's room holds it: no
// escaping, `dc:`/`bpmndi:` prefixes, Bounds first in a shape. The fuller
// readers of apps/bpmn-webview/src/testing/peerEdits.ts sit in a module that
// imports bpmn-js, which cannot be loaded here.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function namePattern(elementId: string): RegExp {
    return new RegExp(`(id="${escaped(elementId)}"[^>]*?name=")([^"]*)(")`);
}

export function nameIn(text: string, elementId: string): string | null {
    return namePattern(elementId).exec(text)?.[2] ?? null;
}

export interface ShapeBounds {
    readonly x: number;
    readonly y: number;
}

export function shapeBoundsIn(text: string, elementId: string): ShapeBounds | null {
    const match = new RegExp(
        `bpmnElement="${escaped(elementId)}"[^>]*>\\s*<dc:Bounds x="([^"]+)" y="([^"]+)"`,
    ).exec(text);
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

export function shapeIdsIn(text: string): string[] {
    return [...text.matchAll(/<bpmndi:BPMNShape [^>]*bpmnElement="([^"]+)"/g)].map(
        (match) => match[1],
    );
}

/** A whole diagram: definitions with a diagram, closed. */
export function isDiagramText(text: string): boolean {
    return (
        /<bpmn:definitions[\s>]/.test(text) &&
        text.includes("<bpmndi:BPMNDiagram") &&
        text.trimEnd().endsWith("</bpmn:definitions>")
    );
}

export function renameIn(text: string, elementId: string, name: string): string {
    const pattern = namePattern(elementId);
    if (!pattern.test(text)) throw new Error(`the text holds no name of ${elementId}`);
    return text.replace(
        pattern,
        (_whole, head: string, _old: string, tail: string) => head + name + tail,
    );
}
