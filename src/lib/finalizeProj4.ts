import type { ConversionErrors } from "@/lib/types/ConversionErrors";
import { resolveSpecialCases } from "@/shared/special-cases/resolveSpecialCases";
import type { GeoKeys } from "@/shared/types/GeoKeys";
import { toFixed } from "@/shared/utils/math";

/**
 * Applies final Proj4 string transformations
 *
 * @param projObj Proj4 parameters
 * @param geoKeys Geokeys
 */
export function finalizeProj4(
  projObj: Record<string, string | undefined>,
  geoKeys: GeoKeys,
  method: number | undefined,
  errors: ConversionErrors,
) {
  const proj = projObj["+proj"];
  const a = projObj["+a"];
  const b = projObj["+b"];

  // Some geokeys should be mapped to different Proj4 parameters than specified in PCSKeys

  if (proj === "cea") {
    projObj["+lat_ts"] = projObj["+lat_1"];
    delete projObj["+lat_1"];
  }

  if (proj === "merc") {
    projObj["+lat_ts"] = projObj["+lat_0"];
    delete projObj["+lat_0"];
  }

  // Lambert Conic Conformal (1SP) has one standard parallel, at the latitude of natural origin. PROJ needs it as
  // +lat_1 (without it, PROJ refuses the string). proj4js assumes it already. The condition also covers Lambert Conic
  // Near-Conformal, which is written as lcc too, and user-defined geokeys.
  //
  // See http://geotiff.maptools.org/proj_list/lambert_conic_conformal_1sp.html, which quotes EPSG:
  //
  // > For a one standard parallel Lambert the natural origin of the projected coordinate system is the intersection
  // > of the standard parallel with the longitude of origin (central meridian).
  if (proj === "lcc" && projObj["+lat_1"] === undefined && projObj["+lat_0"] !== undefined) {
    projObj["+lat_1"] = projObj["+lat_0"];
  }

  const crsCode = geoKeys.ProjectedCRSGeoKey ?? geoKeys.ProjectedCSTypeGeoKey;

  // Web Mercator requires a sphere.
  // Original CRS defines an ellipsoid for some reason, it also should be replaced with a sphere.
  // See: https://github.com/matafokka/geotiff-geokeys-to-proj4/issues/7

  if (crsCode === 3857 && projObj["+a"]) {
    projObj["+b"] = projObj["+a"];
  }

  // These projections don't work with spheres, Proj4 requires +approx parameter in this case
  if (a === b && a !== undefined && (proj === "tmerc" || proj === "utm" || proj === "etmerc")) {
    delete projObj["+approx"];
  }

  const specialCaseError = resolveSpecialCases(projObj, method);

  if (specialCaseError) {
    errors.specialCaseError = specialCaseError;
  }

  // Prettify numbers
  for (const key in projObj) {
    const value = projObj[key];
    const float = toFixed(Number(value || "-"));

    if (!isNaN(float)) {
      projObj[key] = float + "";
    }
  }
}
