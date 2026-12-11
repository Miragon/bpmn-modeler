import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { OURS } from "./fixtureElements";

/** The peer empties the room, a drag is tried on the read-only canvas, the peer restores the text. */
export class PeerEmpties implements Scenario {
    readonly name = "peer-empties";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer } = context;
        const before = peer.text();
        const findings: string[] = [];
        peer.write("");
        const banner = await context.waitFor(
            async () => (await observer.readOnlyBanner()) !== null,
            5_000,
        );
        await context.settle();
        if (!banner) findings.push("no read-only banner while the room was empty");
        if ((await observer.canvas()).shapes === 0)
            findings.push("the canvas went blank while the room was empty");
        await gestures.drag(OURS, 40, 0);
        await context.settle();
        if (peer.text() !== "") findings.push("a drag on the emptied document reached the room");
        peer.write(before);
        const gone = await context.waitFor(
            async () => (await observer.readOnlyBanner()) === null,
            5_000,
        );
        if (!gone) findings.push("the read-only banner stayed after the text came back");
        return { peer: { landed: (room) => room === before }, findings };
    }
}
