import type { IconNode } from "./lucideIcons";

const SVG = "http://www.w3.org/2000/svg";

/** A Lucide icon as the islands draw it: 16px, stroke 2.5, in the current colour, named by its button. */
export function islandIcon(node: IconNode): SVGSVGElement {
    const icon = document.createElementNS(SVG, "svg");
    const attributes = {
        "width": "16",
        "height": "16",
        "viewBox": "0 0 24 24",
        "fill": "none",
        "stroke": "currentColor",
        "stroke-width": "2.5",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        "focusable": "false",
    };
    Object.entries(attributes).forEach(([name, value]) => icon.setAttribute(name, value));
    for (const [tag, childAttributes] of node) {
        const child = document.createElementNS(SVG, tag);
        Object.entries(childAttributes).forEach(([name, value]) => child.setAttribute(name, value));
        icon.append(child);
    }
    return icon;
}
