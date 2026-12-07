// The scripted second client: a designIQ Live Host session (openLiveSession)
// that writes into the room with updateText, as designIQ's own clients do.
// Bundled from a designIQ checkout so the container's Node 22 can run it:
//   NODE_PATH=$DESIGNIQ_DIR/apps/vscode/node_modules \
//   $DESIGNIQ_DIR/apps/vscode/node_modules/.bin/esbuild peer/peer.mjs --bundle \
//     --platform=node --format=esm --target=node22 --outfile=$REALCHAIN_DIR/peer.bundle.mjs \
//     --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
import { openLiveSession } from "@designiq/live-client";
import { updateText } from "@designiq/live-client/text";
import WebSocket from "ws";

const now = () => performance.timeOrigin + performance.now();
const ORIGIN = { source: "spike-peer" };

export async function openPeer(url, room, token = "spike-peer") {
    const session = openLiveSession({
        url,
        room,
        token,
        WebSocketPolyfill: WebSocket,
        network: null,
    });
    await session.whenSynced(15_000);
    const ytext = session.content;
    const changes = [];
    ytext.observe((_event, transaction) => {
        changes.push({ t: now(), local: transaction.origin === ORIGIN, length: ytext.length });
    });
    return {
        text: () => ytext.toString(),
        /** Writes `next` as designIQ's clients do (line-diff hunks); returns the write time. */
        write(next) {
            const at = now();
            updateText(ytext, next, ORIGIN);
            return at;
        },
        changes,
        destroy: () => session.destroy(),
    };
}
