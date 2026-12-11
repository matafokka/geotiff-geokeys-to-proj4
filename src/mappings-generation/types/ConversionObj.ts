import type { WithConversionMethod } from "@/mappings-generation/types/misc";

/**
 * Describes a conversion
 *
 * Exists only for special cases that must be processed on client side.
 */
export interface ConversionObj extends WithConversionMethod {
  /** Proj4 string */
  p: string;
}
