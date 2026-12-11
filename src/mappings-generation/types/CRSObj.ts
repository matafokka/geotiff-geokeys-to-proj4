export interface CRSObj {
  /** Proj4 string */
  p: string;

  /** X multiplier */
  x?: number;

  /** Y multiplier */
  y?: number;

  /** Z multiplier */
  z?: number;

  /** Transformation method */
  m?: number;
}
