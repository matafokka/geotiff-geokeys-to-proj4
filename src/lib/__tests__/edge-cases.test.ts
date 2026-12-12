// Checks the Proj4 string of every CRS in the mappings for mistakes that make PROJ (what pyproj, GDAL and QGIS use)
// refuse it.
// proj4js is more lenient: it ignores what it can't read.

import { describe, expect, test } from "vitest";
import { CRS } from "@/lib/mappings/compressed/CRS";
import { toProj4 } from "@/lib/toProj4";

/** Proj4 string of every CRS in the mappings, by EPSG code. Vertical CRS (only multipliers) are left out. */
const strings = Object.entries(CRS)
  .filter(([, crs]) => typeof crs !== "number")
  .map(([code]) => [code, toProj4({ ProjectedCSTypeGeoKey: Number(code) }).proj4] as const);

describe("Proj4 syntax", () => {
  test("every Lambert Conic Conformal string has +lat_1", () => {
    const missing = strings
      .filter(([, proj4]) => proj4.includes("+proj=lcc") && !proj4.includes("+lat_1="))
      .map(([code, proj4]) => `EPSG:${code}: ${proj4}`);

    expect(missing).toEqual([]);
  });

  // PROJ refuses any other count ("Invalid number of elements in TOWGS84Parameters")
  test("every +towgs84 has 3 or 7 numbers", () => {
    const invalid = strings
      .map(([code, proj4]) => [code, /\+towgs84=(\S*)/.exec(proj4)?.[1]] as const)
      .filter(
        ([, t]) => t !== undefined && ![3, 7].includes(t.split(",").filter((v) => v !== "" && isFinite(+v)).length),
      )
      .map(([code, t]) => `EPSG:${code}: +towgs84=${t}`);

    expect(invalid).toEqual([]);
  });
});
