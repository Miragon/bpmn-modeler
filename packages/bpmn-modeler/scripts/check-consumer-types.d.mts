import type { CompilerOptions } from "typescript";

export interface CheckConsumerTypesOptions {
    consumerDir: string;
    fixtures?: Record<string, string>;
}

export function checkConsumerTypes(options: CheckConsumerTypesOptions): {
    checkedFixtures: number;
};

export const STRICT_CONSUMER_OPTIONS: CompilerOptions;
