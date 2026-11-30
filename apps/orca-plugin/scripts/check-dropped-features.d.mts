interface BundleOutput {
    type: string;
    moduleIds?: string[];
    source?: string | Uint8Array;
}

interface EmittedStylesheet {
    fileName: string;
    css: string;
}

export function droppedFeatureModules(moduleIds: string[]): string[];

export function missingControls(moduleIds: string[]): string[];

export function droppedFeatureStyles(stylesheets: EmittedStylesheet[]): string[];

export function missingStyleControls(cssTexts: string[]): string[];

export function droppedFeaturesCheck(): {
    name: string;
    generateBundle(
        this: { error(message: string): never },
        options: unknown,
        bundle: Record<string, BundleOutput>,
    ): void;
};
