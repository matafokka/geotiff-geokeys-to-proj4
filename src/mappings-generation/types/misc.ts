import type { WithId } from "@/shared/types/misc";

export interface WithEpsgId extends WithId<string | number> {}

export interface WithConversionMethod {
  /** Conversion method's EPSG code */
  m?: number;
}
