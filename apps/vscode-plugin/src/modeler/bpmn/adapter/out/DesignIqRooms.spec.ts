import type { RoomPresenceSource } from "@miragon/bpmn-modeler-core";
import { describeRoomPresenceSourceContract } from "@miragon/bpmn-modeler-core/testing";
import { extensions } from "vscode";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { FakeDesignIq } from "../../../../__fixtures__/designIqFake";
import type { Peer } from "./design-iq-api";
import { DesignIqRooms } from "./DesignIqRooms";

vi.mock("vscode", () => ({ extensions: { getExtension: vi.fn() } }));

const ORDER = "designiq:/processes/order.bpmn";

const install = (extension: unknown): void => {
    vi.mocked(extensions.getExtension).mockImplementation(((id: string) =>
        id === "miragon-gmbh.design-iq" ? extension : undefined) as never);
};

afterEach(() => {
    vi.mocked(extensions.getExtension).mockReset();
});

describeRoomPresenceSourceContract("VS Code's DesignIqRooms", () => {
    const designIq = new FakeDesignIq();
    install(designIq);
    return {
        source: new DesignIqRooms(),
        documentUri: ORDER,
        setPeers: (peers) => designIq.room.setPeers(peers),
        selectionsInRoom: () => designIq.room.canvases().map(({ selection }) => selection),
        setAvailable: (available) => install(available ? designIq : undefined),
    };
});

describe("DesignIqRooms", () => {
    it("starts designIQ when it does not run yet, and only then", async () => {
        const designIq = new FakeDesignIq();
        install(designIq);

        await new DesignIqRooms().open(ORDER);
        await new DesignIqRooms().open(ORDER);

        expect(designIq.activations).toBe(1);
        expect(designIq.asked).toEqual([ORDER, ORDER]);
    });

    it.each<[what: string, extension: object]>([
        ["exports nothing", { isActive: true, exports: undefined }],
        ["knows no v1", { isActive: true, exports: { v2: {} } }],
        ["has a v1 without presence", { isActive: true, exports: { v1: {} } }],
        ["fails to start", { isActive: false, activate: () => Promise.reject(new Error("no")) }],
        ["has no such room", { isActive: true, exports: { v1: { presence: () => undefined } } }],
        [
            "breaks its promise and throws",
            {
                isActive: true,
                exports: {
                    v1: {
                        presence: () => {
                            throw new Error("broken");
                        },
                    },
                },
            },
        ],
    ])("finds no room where designIQ %s", async (_what, extension) => {
        install(extension);

        expect(await new DesignIqRooms().open(ORDER)).toBeUndefined();
    });

    it("shares no pointer and asks for none", async () => {
        const publish = vi.fn();
        const onPeers = vi.fn();
        const presence = { publish, onPeers, dispose: () => undefined };
        install({ isActive: true, exports: { v1: { presence: () => presence } } });

        const room = await new DesignIqRooms().open(ORDER);
        room?.publish(["Task_1"]);
        room?.onPeers(() => undefined);

        expect(publish.mock.calls).toEqual([[{ selection: ["Task_1"] }]]);
        expect(onPeers.mock.calls).toEqual([[expect.any(Function)]]);
    });

    it("passes designIQ's peers on in the shape the page reads", () => {
        type Listener = Parameters<
            NonNullable<Awaited<ReturnType<RoomPresenceSource["open"]>>>["onPeers"]
        >[0];
        expectTypeOf<Peer>().toEqualTypeOf<Parameters<Listener>[0][number]>();
    });
});
