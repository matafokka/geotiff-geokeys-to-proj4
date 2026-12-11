import type { SpecialCaseResolver } from "@/shared/special-cases/types";

/** Corrects proj4 parameters to support Polar Stereographic Variants B and C */
export const polarStereographicBC: SpecialCaseResolver<"NatOriginLatNorTrueScaleLatNotDefined"> = (projObj) => {
  if (projObj["+lat_0"] !== undefined) {
    return;
  }

  // If +lat_0 is not set, use North or South Pole by default.
  // Infer the Pole's hemisphere by the sign of latitude of true scale.
  // Since the projection covers only one hemisphere, this inference is correct.

  const latTs = parseFloat(projObj["+lat_ts"]!);

  if (isNaN(latTs)) {
    return "NatOriginLatNorTrueScaleLatNotDefined";
  }

  projObj["+lat_0"] = Math.sign(latTs) * 90 + "";
};
