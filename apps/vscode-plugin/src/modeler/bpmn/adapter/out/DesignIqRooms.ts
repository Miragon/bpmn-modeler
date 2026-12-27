import { extensions } from "vscode";

import { RoomPresence, RoomPresenceSource } from "@miragon/bpmn-modeler-core";

import type { DesignIqApiV1, DesignIqExports } from "./design-iq-api";

const DESIGN_IQ_EXTENSION_ID = "miragon-gmbh.design-iq";

/** The live rooms the designIQ extension holds, over the API it exports. */
export class DesignIqRooms implements RoomPresenceSource {
    async open(documentUri: string): Promise<RoomPresence | undefined> {
        try {
            const presence = (await designIqApi())?.presence(documentUri);
            return (
                presence && {
                    publish: (selection) => presence.publish(selection && { selection }),
                    onPeers: (listener) => {
                        presence.onPeers(listener);
                    },
                    dispose: () => presence.dispose(),
                }
            );
        } catch {
            return undefined;
        }
    }
}

/** None without the extension, when it fails to start, and in a version that exports no `v1`. */
async function designIqApi(): Promise<DesignIqApiV1 | undefined> {
    const designIq = extensions.getExtension<DesignIqExports | undefined>(DESIGN_IQ_EXTENSION_ID);
    if (!designIq) return undefined;
    const exported = designIq.isActive ? designIq.exports : await designIq.activate();
    return typeof exported?.v1?.presence === "function" ? exported.v1 : undefined;
}
