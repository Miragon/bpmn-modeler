export type HostDocumentReceipt = "stale" | "initial" | "update";

/**
 * A webview session's view of the host document: which revision the host last
 * pushed, which one the modeler actually represents, whether the user edited it
 * since, and two counters that let work in flight tell whether a host push
 * arrived (`version`) or an import replaced the diagram (`importedSince`)
 * meanwhile.
 */
export class HostDocumentRevisions {
    private latestRevision = 0;
    private importedRevision = 0;
    private acceptedDocuments = 0;
    private imports = 0;
    private editedSinceImport = false;

    receive(revision: number): HostDocumentReceipt {
        if (revision < this.latestRevision) return "stale";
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

    startImport(_revision: number): void {}

    importFailed(): void {}

    get modelRevision(): number {
        return 0;
    }

    // An import a newer push overtook shows its own revision, not that push's.
    markImported(revision: number): void {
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
