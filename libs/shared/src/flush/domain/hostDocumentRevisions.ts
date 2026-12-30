export type HostDocumentReceipt = "stale" | "initial" | "update";

/**
 * A webview session's view of the host document: which revision the host last
 * pushed, which one the modeler represents or is importing, whether the user
 * edited it since, and two counters that let work in flight tell whether a host
 * push arrived (`version`) or an import replaced the diagram (`importedSince`)
 * meanwhile.
 */
export class HostDocumentRevisions {
    private latestRevision = 0;
    private importedRevision = 0;
    private acceptedDocuments = 0;
    private imports = 0;
    private editedSinceImport = false;
    private importingRevision: number | undefined;
    private lastAttempt: number | undefined;

    /** A `repeated` document brings no text the page lacks, so it is no arrival for work in flight. */
    receive(revision: number, { repeated = false } = {}): HostDocumentReceipt {
        if (revision < this.latestRevision) return "stale";
        if (repeated) return "update";
        this.latestRevision = revision;
        this.acceptedDocuments++;
        return this.acceptedDocuments === 1 ? "initial" : "update";
    }

    get version(): number {
        return this.acceptedDocuments;
    }

    isCurrent(versionSnapshot: number): boolean {
        return versionSnapshot === this.acceptedDocuments;
    }

    markEdited(): void {
        this.editedSinceImport = true;
    }

    /** A modeler reports what an import changed from inside the import, before it ends. */
    startImport(revision: number): void {
        this.importingRevision = revision;
        this.lastAttempt = revision;
    }

    /** The revision of the newest import, whether it runs, ended or failed; `undefined` before one. */
    get attemptedRevision(): number | undefined {
        return this.lastAttempt;
    }

    importFailed(): void {
        this.importingRevision = undefined;
    }

    /** The revision the modeler's model stands on: the one an import brings while it runs. */
    get modelRevision(): number {
        return this.importingRevision ?? this.importedRevision;
    }

    // An import a newer push overtook shows its own revision, not that push's.
    markImported(revision: number): void {
        this.importingRevision = undefined;
        this.editedSinceImport = false;
        this.imports++;
        this.importedRevision = Math.max(this.importedRevision, revision);
    }

    get importCount(): number {
        return this.imports;
    }

    importedSince(importCountSnapshot: number): boolean {
        return this.imports !== importCountSnapshot;
    }

    /** Whether the modeler was edited since it last imported a host document. */
    get isEditedSinceImport(): boolean {
        return this.editedSinceImport;
    }

    get representedRevision(): number {
        return this.importedRevision;
    }
}
