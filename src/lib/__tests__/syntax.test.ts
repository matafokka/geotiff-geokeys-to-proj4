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
  // PROJ refuses any other +axis ("Invalid value for axis"), and proj4js ignores it
  test("every +axis has three letters from e, w, n, s, u, d", () => {
    const invalid = strings
      .map(([code, proj4]) => [code, /\+axis=(\S*)/.exec(proj4)?.[1]] as const)
      .filter(([, axis]) => axis !== undefined && !/^[ewnsud]{3}$/.test(axis))
      .map(([code, axis]) => `EPSG:${code}: +axis=${axis}`);

    expect(invalid).toEqual([]);
  });

  // PROJ refuses Lambert Conic Conformal without +lat_1 ("|lat_1 + lat_2| should be > 0")
  test("every Lambert Conic Conformal string has +lat_1", () => {
    const missing = strings
      .filter(([, proj4]) => proj4.includes("+proj=lcc") && !proj4.includes("+lat_1="))
      .map(([code, proj4]) => `EPSG:${code}: ${proj4}`);

    expect(missing).toEqual([]);
  });
});
