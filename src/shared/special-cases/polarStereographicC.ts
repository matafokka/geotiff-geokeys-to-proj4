import { parseFloatLoose } from "@/shared/utils/misc";

export type Method9830Error = "NotEnoughParametersForPolarStereographicC";

/** Corrects proj4 parameters to support Polar Stereographic (Variant C) */
export function polarStereographicC(projObj: Record<string, string | undefined>): Method9830Error | undefined {
  const a = parseFloat(projObj["+a"]!);
  const b = parseFloat(projObj["+b"]!);
  const lat0 = parseFloat(projObj["+lat_0"]!);
  const latTs = (parseFloat(projObj["+lat_ts"]!) * Math.PI) / 180;

  if (isNaN(a) || isNaN(b) || isNaN(lat0) || !isFinite(latTs)) {
    return "NotEnoughParametersForPolarStereographicC";
  }

  const e2 = 1 - (b * b) / (a * a);
  const rhoF = (a * Math.cos(latTs)) / Math.sqrt(1 - e2 * Math.sin(latTs) ** 2);
  let y0 = parseFloatLoose(projObj["+y_0"], 0);
  y0 = lat0 < 0 ? y0 - rhoF : y0 + rhoF;

  projObj["+y_0"] = y0 + "";
}
