export interface CheckModePureEntryOptions {
    distDir?: string;
}

export function checkModePureEntry(options?: CheckModePureEntryOptions): {
    staticChunkCount: number;
};
