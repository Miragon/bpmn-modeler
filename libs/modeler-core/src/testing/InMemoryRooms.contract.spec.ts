import { InMemoryRooms } from "./InMemoryRooms";
import { describeRoomPresenceSourceContract } from "./roomPresenceSourceContract";

const ORDER = "designiq:/processes/order.bpmn";

describeRoomPresenceSourceContract("InMemoryRooms", () => {
    const rooms = new InMemoryRooms();
    return {
        source: rooms,
        documentUri: ORDER,
        setPeers: (peers) => rooms.setPeers(ORDER, peers),
        selectionsInRoom: () => rooms.selectionsIn(ORDER),
        setAvailable: (available) => (rooms.available = available),
    };
});
