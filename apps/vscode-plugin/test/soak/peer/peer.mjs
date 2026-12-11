// The scripted peer: a designIQ Live Host session that writes into the room
// with updateText, as designIQ's own clients do. The soak bundles it with
// esbuild from the designIQ state under test, so it speaks that state's protocol.
import { openLiveSession } from "@designiq/live-client";
import { updateText } from "@designiq/live-client/text";
import { performance } from "node:perf_hooks";

import WebSocket from "ws";

const now = () => performance.timeOrigin + performance.now();
const ORIGIN = { source: "real-chain-soak-peer" };

export async function openPeer(url, room, token) {
    const session = openLiveSession({
        url,
        room,
        token,
        WebSocketPolyfill: WebSocket,
        network: null,
    });
    await session.whenSynced(15_000);
    const ytext = session.content;
    let lastChangeAt = now();
    ytext.observe(() => {
        lastChangeAt = now();
    });
    let connectionLosses = 0;
    const lost = () => {
        connectionLosses += 1;
    };
    // Optional: a designIQ state without these hooks reports no loss.
    session.onDisconnect?.(lost);
    session.onDocClose?.(lost);
    return {
        text: () => ytext.toString(),
        write(next) {
            const at = now();
            updateText(ytext, next, ORIGIN);
            return at;
        },
        lastChangeAt: () => lastChangeAt,
        connectionLosses: () => connectionLosses,
        destroy: () => session.destroy(),
    };
}
