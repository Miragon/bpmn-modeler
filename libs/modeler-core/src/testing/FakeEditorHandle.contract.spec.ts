import { ModelerSettingsSnapshot, settingKeyOf } from "../kernel/domain/modelerSettings";
import { describeEditorHandleContract } from "./editorHandleContract";
import { DocumentChangeStream, FakeEditorHandle } from "./FakeEditorHandle";
import { describePageVisibilityContract } from "./pageVisibilityContract";

describeEditorHandleContract("FakeEditorHandle", ({ fileName, content }) => {
    // Both documents share one change stream, as VS Code's global change event does.
    const documentChanges = new DocumentChangeStream();
    const handle = new FakeEditorHandle(`/work/${fileName}`, { content, documentChanges });
    const otherHandle = new FakeEditorHandle("/work/other.bpmn", { content, documentChanges });
    return {
        handle,
        sendFromWebview: (message) => handle.receive(message),
        receivedByWebview: () => handle.posted,
        focus: () => handle.becomeActive(),
        blur: () => handle.loseFocus(),
        editElsewhere: (edited) => handle.changeDocument(edited),
        editElsewhereBeforeTheWriteLands: (edited) => {
            handle.changeDuringWrite = () => {
                handle.changeDuringWrite = undefined;
                return edited;
            };
        },
        editAnotherDocument: (edited) => otherHandle.changeDocument(edited),
        changeSettings: (values) =>
            handle.changeSetting(
                ...Object.keys(values).map((key) =>
                    settingKeyOf(key as keyof ModelerSettingsSnapshot),
                ),
            ),
        refuseWrites: () => {
            handle.refusesWrites = true;
        },
        refuseSaves: () => {
            handle.refusesSaves = true;
        },
        close: () => handle.dispose(),
        hideWebview: () => handle.hidePage({ keep: false }),
        hideWebviewKeepingPage: () => handle.hidePage({ keep: true }),
        showWebview: () => handle.showPage(),
    };
});

for (const keep of [true, false]) {
    describePageVisibilityContract(`FakeEditorHandle's page, kept when hidden: ${keep}`, () => {
        const handle = new FakeEditorHandle("/work/diagram.bpmn");
        return {
            report: handle.pageVisibility,
            keepsPageWhenHidden: keep,
            hideTab: () => handle.hidePage({ keep }),
            showTab: () => handle.showPage(),
            ...(keep && { parkTab: () => void handle.park?.() }),
        };
    });
}
