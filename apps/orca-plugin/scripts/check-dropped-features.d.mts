interface BundleOutput {
    type: string;
    moduleIds?: string[];
}

export function droppedFeatureModules(moduleIds: string[]): string[];

export function missingControls(moduleIds: string[]): string[];

export function droppedFeaturesCheck(): {
    name: string;
    generateBundle(
        this: { error(message: string): never },
        options: unknown,
        bundle: Record<string, BundleOutput>,
    ): void;
};
