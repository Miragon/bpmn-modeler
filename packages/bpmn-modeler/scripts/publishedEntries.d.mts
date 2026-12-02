export declare const PUBLISHED_ENTRIES: readonly string[];

export declare const PUBLISHED_STYLESHEETS: Readonly<Record<string, string>>;

export declare function distName(subpath: string): string;

export declare function sourcePath(subpath: string): string;

export declare function factoryFileOf(entry: string): string;

export declare function accessorFileOf(factoryFile: string): string;
