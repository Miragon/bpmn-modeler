import { describe, expect, expectTypeOf, it } from "vitest";

import type { BpmnDesignerHandle } from "../../design/port/publicApi";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import type { BpmnViewerHandle } from "../../viewer/port/publicApi";
import type { ModeSession, ModeSessionOptions, SurfaceFactories, SurfaceHandle } from "./publicApi";
import type { SessionFactories, SessionOptions, SessionOver } from "./sessionSurfaces";

type PresetFactories = SessionFactories<BpmnViewerHandle, BpmnDesignerHandle, BpmnModelerHandle>;
type PresetOptions = SessionOptions<BpmnViewerHandle, BpmnDesignerHandle, BpmnModelerHandle>;

// The published /mode types stay as they are; the session runs on these generics.
describe("the session's generic surface types", () => {
    it("equal the published /mode types at the preset handles", () => {
        expectTypeOf<PresetFactories>().toEqualTypeOf<SurfaceFactories>();
        expectTypeOf<PresetOptions["surfaces"]>().toEqualTypeOf<ModeSessionOptions["surfaces"]>();
        expectTypeOf<PresetOptions["onSurfaceCreated"]>().toEqualTypeOf<
            ModeSessionOptions["onSurfaceCreated"]
        >();
        expectTypeOf<keyof PresetOptions>().toEqualTypeOf<keyof ModeSessionOptions>();
        expectTypeOf<PresetOptions>().toExtend<ModeSessionOptions>();
        expectTypeOf<ModeSessionOptions>().toExtend<PresetOptions>();
        expectTypeOf<SessionOver<SurfaceHandle>>().toEqualTypeOf<ModeSession>();
        expect(true).toBe(true);
    });
});
