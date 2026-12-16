import { DocumentRendering } from "../domain/documentRendering";
import { EditorSessionContext, EditorSessionParticipant } from "../domain/EditorSessionParticipant";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { RenderedDocumentService } from "./EditorDocumentSync";

/**
 * Owns a modeler editor's render lifecycle: registers the document session,
 * re-renders on a host change to this editor's document and when a page kept
 * hidden is shown after a render was sent to it marked hidden, and tears the
 * session down on close.
 */
export class DocumentRenderParticipant implements EditorSessionParticipant {
    /** @param fileExtension The editor's document type, e.g. `.bpmn`. */
    constructor(
        private readonly service: RenderedDocumentService,
        private readonly fileExtension: string,
        private readonly logger: LoggerPort,
    ) {}

    onResolve(session: EditorSessionContext): void {
        this.service.registerSession(session.editorId);

        session.onDocumentChange((event) => {
            // The host's change event is global: filter to this session's
            // document so an edit elsewhere never re-renders this editor.
            if (
                event.hasContentChanges() &&
                event.documentPath().toLowerCase().endsWith(this.fileExtension) &&
                session.editorId === event.documentUriString()
            ) {
                this.logger.logDebug(`Document changed -> display ${this.fileExtension}`);
                void this.service.display(session.editorId, true);
            }
        });

        // The revision already moved with the hidden render; the newest text goes out unmarked.
        session.onOwedPostDue("document", () => void this.service.display(session.editorId));

        session.onDispose(() => this.service.disposeSession(session.editorId));
    }
}

/**
 * Keeps a modeler's document session for a host that drives rendering itself:
 * it registers the session on open and drops it on close, and renders nothing
 * on a document change (see {@link DocumentRendering}).
 */
export class HostDrivenSessionParticipant implements EditorSessionParticipant {
    constructor(private readonly service: RenderedDocumentService) {}

    onResolve(session: EditorSessionContext): void {
        this.service.registerSession(session.editorId);
        session.onDispose(() => this.service.disposeSession(session.editorId));
    }
}

/** The participant that owns a modeler editor's render lifecycle for the way its host renders. */
export function renderParticipantFor(
    rendering: DocumentRendering,
    service: RenderedDocumentService,
    fileExtension: string,
    logger: LoggerPort,
): EditorSessionParticipant {
    return rendering === "on-host-document-change"
        ? new DocumentRenderParticipant(service, fileExtension, logger)
        : new HostDrivenSessionParticipant(service);
}
