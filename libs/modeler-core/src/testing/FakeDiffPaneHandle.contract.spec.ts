import { describeDiffPaneContract } from "./diffPaneContract";
import { FakeDiffPaneHandle } from "./FakeDiffPaneHandle";
import { describePageVisibilityContract } from "./pageVisibilityContract";

describeDiffPaneContract("FakeDiffPaneHandle", (sides) => {
    const before = new FakeDiffPaneHandle(sides.before.uri, sides.before.text);
    const after = new FakeDiffPaneHandle(sides.after.uri, sides.after.text);
    return {
        before,
        after,
        receivedBy: (side) => (side === "before" ? before : after).posted,
        changeText: (side, text) => (side === "before" ? before : after).changeText(text),
    };
});

for (const keep of [true, false]) {
    describePageVisibilityContract(`FakeDiffPaneHandle's page, kept when hidden: ${keep}`, () => {
        const pane = new FakeDiffPaneHandle("file:///work/diagram.bpmn");
        return {
            report: pane.pageVisibility,
            keepsPageWhenHidden: keep,
            hideTab: () => pane.hidePage({ keep }),
            showTab: () => pane.showPage(),
        };
    });
}
