import { describe, expect, it } from "vitest";

import { callerFeature } from "./callerFeature";

describe("callerFeature", () => {
    it("carries the caller's modules and moddle extensions", () => {
        const module = { callerProbe: ["value", "caller"] };
        const acme = { prefix: "acme", uri: "http://acme.example/bpmn" };

        expect(callerFeature({ additionalModules: [module], moddleExtensions: { acme } })).toEqual({
            id: "caller",
            modules: [module],
            moddleExtensions: { acme },
        });
    });

    it("is an empty feature without either option", () => {
        expect(callerFeature({})).toEqual({ id: "caller", modules: [] });
    });
});
