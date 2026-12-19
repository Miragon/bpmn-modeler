import { describe, expect, it } from "vitest";

import { LanguageQuery } from "@miragon/bpmn-modeler-shared";

import { createTestHost } from "../../../testing";
import { BpmnSettingsBroadcaster } from "./BpmnSettingsBroadcaster";
import { BpmnSettingsParticipant } from "./BpmnSettingsParticipant";

describe("BpmnSettingsParticipant", () => {
    it("subscribes the broadcaster to the session's setting changes", async () => {
        const host = createTestHost();
        const broadcaster = new BpmnSettingsBroadcaster(host.store, host.settings, host.notifier);
        const editor = await host.openSession("/work/diagram.bpmn", [
            new BpmnSettingsParticipant(broadcaster),
        ]);

        host.settings.values.language = "de";
        editor.changeSetting("language");

        expect(editor.postedOfType<LanguageQuery>("LanguageQuery")).toEqual([
            new LanguageQuery("de"),
        ]);
    });

    // The page re-imports to draw a new language; a hidden frame may lay it out wrong.
    it("keeps a language change from a page kept hidden and sends the newest language once it is shown", async () => {
        const host = createTestHost();
        const broadcaster = new BpmnSettingsBroadcaster(host.store, host.settings, host.notifier);
        const editor = await host.openSession("/work/diagram.bpmn", [
            new BpmnSettingsParticipant(broadcaster),
        ]);
        editor.hidePage({ keep: true });

        host.settings.values.language = "de";
        editor.changeSetting("language");
        host.settings.values.language = "fr";
        editor.changeSetting("language");
        const whileHidden = editor.postedOfType<LanguageQuery>("LanguageQuery");
        editor.showPage();

        expect(whileHidden).toEqual([]);
        expect(editor.postedOfType<LanguageQuery>("LanguageQuery")).toEqual([
            new LanguageQuery("fr"),
        ]);
    });
});
