import { describe, expect, it, vi } from "vitest";

import { createInertLockGroup } from "@miragon/bpmn-modeler-editor-chrome";

import type { SurfaceHandle } from "../port/surface";
import { BpmnDocumentSession } from "../service/documentSession";
import { createHostElementIdReview } from "../service/hostElementIdReview";
import { PeerSnapshot } from "../service/peerSnapshot";
import { createLintBridge } from "../adapter/out/lintBridge";
import { createProtocolCapabilities } from "../adapter/out/protocolCapabilities";
import { resolveClipboard } from "../adapter/out/protocolClipboard";
import { createSurfaceRequests } from "../adapter/in/surfaceRequests";

// Spread into one session table, where TypeScript reports neither a type two
// groups both handle nor which of them wins.
function sessionHandlerGroups(): Record<string, object> {
    const host = { postMessage: vi.fn() };
    const getSurface = (): SurfaceHandle => {
        throw new Error("no surface in a key-set spec");
    };
    return {
        documentSession: new BpmnDocumentSession(host, {
            surface: {
                importDocument: vi.fn(),
                exportDocument: vi.fn(),
                afterSync: vi.fn(),
                hasPendingInput: vi.fn(),
                flushPendingInput: vi.fn(),
                refreshDiagram: vi.fn(),
                centerOnElement: vi.fn(),
                canRead: vi.fn(),
            },
            page: {
                cancelPendingSurfaceWork: vi.fn(),
                flushViewport: vi.fn(),
                destroySurface: vi.fn(),
                reloadPage: vi.fn(),
            },
            translator: { getLocale: vi.fn(), setLanguage: vi.fn() },
            pageInertLocks: createInertLockGroup(document.body),
        }).handlers,
        surfaceRequests: createSurfaceRequests(host, getSurface, {
            hostModelerState: {
                rememberSettings: vi.fn(),
                rememberOpenScripts: vi.fn(),
                rememberElementIdConvention: vi.fn(),
            },
            theme: { setMode: vi.fn() },
            replies: { elementTemplates: { done: vi.fn() }, settings: { done: vi.fn() } },
            setFormPreviewAutomatic: vi.fn(),
            loadElementIdConvention: vi.fn(),
        }).handlers,
        lintBridge: createLintBridge(
            host,
            { linting: undefined, onLintResults: undefined },
            getSurface,
        ).handlers,
        clipboard: resolveClipboard(undefined, { isDevelopment: false, host }).handlers,
        protocolCapabilities: createProtocolCapabilities(host, getSurface).handlers,
        elementIdReview: createHostElementIdReview(host, getSurface).handlers,
        peerSnapshot: new PeerSnapshot().handlers,
    };
}

describe("session handler groups", () => {
    it("leave each message type to a single group", () => {
        const groupsByType = new Map<string, string[]>();
        for (const [group, handlers] of Object.entries(sessionHandlerGroups())) {
            for (const type of Object.keys(handlers)) {
                groupsByType.set(type, [...(groupsByType.get(type) ?? []), group]);
            }
        }

        const sharedTypes = [...groupsByType].filter(([, groups]) => groups.length > 1);

        expect(sharedTypes).toEqual([]);
    });

    // A spread copies only own enumerable keys, so a group without them would vanish from the table.
    it.each(Object.entries(sessionHandlerGroups()))(
        "%s spreads its handlers as own keys",
        (_group, handlers) => {
            expect(Object.keys(handlers)).not.toEqual([]);
        },
    );
});
