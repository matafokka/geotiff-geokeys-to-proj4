import { polarStereographicC } from "@/shared/special-cases/polarStereographicC";
import { polarStereographicBC } from "@/shared/special-cases/polarStereographicBC";
import type { SpecialCaseResolver } from "@/shared/special-cases/types";

const resolvers = {
  9829: polarStereographicBC,
  9830: (...args) => polarStereographicBC(...args) || polarStereographicC(...args),
} as const satisfies Record<number, SpecialCaseResolver<string> | undefined>;

/**
 * Resolves special cases
 * @param projObj Proj4 parameters. This object will be modified.
 * @param method Transformation method
 * @returns Whether special cases were resolved successfully
 */
export function resolveSpecialCases(projObj: Record<string, string | undefined>, method: number | undefined) {
  return resolvers[method as keyof typeof resolvers]?.(projObj);
}

/**
 * Error occurred while resolving special cases
 */
export type SpecialCaseError = Exclude<ReturnType<typeof resolveSpecialCases>, void>;

/** @returns Whether given method depends on another user data and must be resolved at runtime */
export function isSpecialCaseMethod(method: number): method is keyof typeof resolvers {
  return method in resolvers;
}
