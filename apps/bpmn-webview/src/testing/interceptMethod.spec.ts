import { describe, expect, it } from "vitest";

import { interceptMethod } from "./interceptMethod";

class Greeter {
    greet(): string {
        return "hello";
    }
}

describe("interceptMethod", () => {
    it("routes calls through the replacement until it is restored", () => {
        const greeter = new Greeter();
        const restore = interceptMethod(
            greeter,
            "greet",
            (greet) =>
                function (this: Greeter) {
                    return `${greet.call(this)}!`;
                },
        );

        expect(greeter.greet()).toBe("hello!");
        restore();
        expect(greeter.greet()).toBe("hello");
    });

    it("leaves no own property where the method was inherited", () => {
        const greeter = new Greeter();
        interceptMethod(greeter, "greet", () => () => "patched")();

        expect(Object.hasOwn(greeter, "greet")).toBe(false);
    });

    it("puts back an own method", () => {
        const ownGreet = () => "own";
        const greeter = Object.assign(new Greeter(), { greet: ownGreet });
        interceptMethod(greeter, "greet", () => () => "patched")();

        expect(greeter.greet).toBe(ownGreet);
    });
});
