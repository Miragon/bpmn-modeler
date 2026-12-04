// WCAG contrast in a real browser: painting through a canvas normalises any CSS colour, `color(srgb …)`
// from `color-mix()` included, to sRGB channels.
export const WCAG_AA_NORMAL_TEXT_CONTRAST = 4.5;
export const WCAG_NON_TEXT_CONTRAST = 3;

export function toSrgbChannels(cssColor: string): [number, number, number] {
    const context = document.createElement("canvas").getContext("2d")!;
    context.fillStyle = cssColor;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return [red, green, blue];
}

function relativeLuminance(cssColor: string): number {
    const [red, green, blue] = toSrgbChannels(cssColor).map((channel) => {
        const normalised = channel / 255;
        return normalised <= 0.03928 ? normalised / 12.92 : ((normalised + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foreground: string, background: string): number {
    const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort(
        (a, b) => b - a,
    );
    return (lighter + 0.05) / (darker + 0.05);
}
