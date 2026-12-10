// Holds a dozen CRS to where PROJ (what pyproj, GDAL and QGIS use) puts two points of each, one CRS for each way the
// datum shift (+towgs84) is chosen (see shiftsGenerator.ts). The points are the centre of the CRS's area of use and a
// point a quarter of the way from its south-west corner, put through `cs2cs EPSG:4326 EPSG:<code>` by PROJ 9.9.0 with
// EPSG v13.108 and no grid files. Each is [longitude, latitude, x, y], with x and y as a GeoTIFF stores them. Then, at
// the centre only, one CRS for each way PROJ passes over an offshore transformation, and one whose transformation
// rotates longitude by another amount than its prime meridian.

import proj4 from "proj4";
import { describe, expect, test } from "vitest";
import { toProj4 } from "@/lib/toProj4";

type Point = [number, number, number, number];

const cases: [number, string, Point, Point][] = [
  [
    27700,
    "Position Vector transformation, the first of 7 Helmert candidates in PROJ's ranking",
    [-3.5, 55.38, 305055.40551, 610582.44819],
    [-6.255, 52.565, 111741.44253, 304862.06615],
  ],
  [
    2039,
    "Coordinate Frame rotation, written with its rotations' signs reversed",
    [34.93, 31.365, 193346.08768, 585940.48243],
    [34.55, 30.4075, 156570.005, 479932.74702],
  ],
  [
    31370,
    "Coordinate Frame rotation, the first of 3 candidates",
    [4.45, 50.505, 155763.88273, 132693.38265],
    [3.475, 50.0025, 85928.88714, 77182.76969],
  ],
  [
    2100,
    "translations only",
    [23.935, 38.25, 494163.01236, 4233267.8591],
    [21.7525, 36.5, 298558.98394, 4041468.32238],
  ],
  [
    3035,
    "a shift of zero",
    [4.625, 54.665, 3974432.43031, 3519463.68534],
    [-15.4775, 39.6325, 2167877.61305, 2204113.15025],
  ],
  [
    27572,
    "EPSG concatenated operation: a longitude rotation and translations",
    [1.68, 46.735, 549826.63065, 2192990.71219],
    [-1.595, 44.5325, 287424.27486, 1955770.97043],
  ],
  [
    2312,
    "EPSG concatenated operation: translations and a Position Vector transformation, summed",
    [13.545, 9.395, 340358.48555, 1038841.22357],
    [13.2225, 9.1575, 304805.5442, 1012734.57006],
  ],
  [
    5682,
    "chain through another datum (ETRS89)",
    [6.685, 51.46, 2547650.0969, 5703045.35471],
    [6.2725, 50.285, 2519464.43263, 5572144.28197],
  ],
  [
    3398,
    "chain through another datum (ETRS89), as EPSG's direct link needs a grid file PROJ doesn't have (NTv2)",
    [12.7, 50.93, 4549317.89437, 5644090.09917],
    [12.295, 50.565, 4521007.50153, 5603293.90614],
  ],
  [
    3374,
    "chain through another datum (ED50), the first of 2 candidates",
    [-6.91, 61.87, 610222.18483, 6861549.37329],
    [-7.2, 61.6, 595805.15718, 6831023.50257],
  ],
  [
    21780,
    "chain through another datum (CH1903) with a longitude rotation",
    [8.225, 46.81, 60019.11186, -15383.83216],
    [7.0875, 46.31, -27050.24803, -71206.23509],
  ],
  [
    2402,
    "no transformation contains the centre of the CRS's area, so no shift",
    [78, 36.43, 26500000, 4033328.22102],
    [77.25, 33.73, 26430491.02631, 3734031.92567],
  ],
  [
    2385,
    "EPSG has no transformation for the datum, so no shift",
    [120, 38.88, 500000, 4305184.27222],
    [119.25, 31.655, 428865.11059, 3503843.50202],
  ],
];

// PROJ's choice at the centre of the CRS's area, where the library takes it: the centre point only, as the other point
// can lie where PROJ uses another transformation.
const atCentre: [number, string, Point][] = [
  [
    21150,
    'an offshore transformation (area described "- offshore Madura Strait") doesn\'t replace an onshore one',
    [115.505, -7.12, 334872.22468, 9212763.55108],
  ],
  [
    21148,
    'an area named "- offshore" but not described so doesn\'t count as offshore: the more accurate one replaces',
    [106.53, -5.93, 669174.95323, 9344344.64696],
  ],
  [
    5337,
    "all candidates offshore: the first that contains the centre stays",
    [-33, -10.055, 499838.34147, 8888661.544],
  ],
  [
    23031,
    'an area named "Europe - common offshore", described "- offshore", doesn\'t replace the first',
    [3, 60.505, 500093.2756, 6707869.89428],
  ],
  [
    26759,
    "the Gulf of Mexico's offshore transformations don't replace the onshore one",
    [-82.235, 27.935, 424075.72319, 1308979.90981],
  ],
];

/** Approximate ground distance between two nearby points, in metres */
function metres(lat: number, dLon: number, dLat: number) {
  return Math.hypot(dLon * 111320 * Math.cos((lat * Math.PI) / 180), dLat * 110574);
}

describe("Datum shifts against PROJ", () => {
  test.each(cases)("EPSG:%i (%s) lands within 1 cm of PROJ", (code, _, ...points) => {
    const projObj = toProj4({ ProjectedCSTypeGeoKey: code });
    const converter = proj4(projObj.proj4, "+proj=longlat +datum=WGS84 +no_defs");

    for (const [lon, lat, x, y] of points) {
      const point = projObj.convertCoordinates({ x, y });
      const [l, b] = converter.forward([point.x, point.y], true);
      expect(metres(lat, l - lon, b - lat)).toBeLessThan(0.01);
    }
  });

  test.each(atCentre)("EPSG:%i (%s) lands within 1 cm of PROJ at the centre", (code, _, [lon, lat, x, y]) => {
    const projObj = toProj4({ ProjectedCSTypeGeoKey: code });
    const point = projObj.convertCoordinates({ x, y });
    const [l, b] = proj4(projObj.proj4, "+proj=longlat +datum=WGS84 +no_defs").forward([point.x, point.y], true);
    expect(metres(lat, l - lon, b - lat)).toBeLessThan(0.01);
  });

  // EPSG:4805's transformation (EPSG:3966) starts with a longitude rotation of 17°39'46.02" W (EPSG:3913), where its
  // prime meridian, Ferro, is at 17°40' W: 306 m apart there. PROJ puts the centre of its area, 16.285° E 44.935° N, at
  // 33.9526752719° E of Ferro, 44.9351427932° N.
  test.each([
    ["EPSG:4805", { GeographicTypeGeoKey: 4805 }],
    ["its datum, MGI (Ferro), in a user-defined CRS", { GeographicTypeGeoKey: 32767, GeogGeodeticDatumGeoKey: 6805 }],
  ])("%s takes its prime meridian from the transformation's longitude rotation", (_, geoKeys) => {
    const projObj = toProj4({ ...geoKeys, GeogAngularUnitsGeoKey: 9102 });
    const [l, b] = proj4(projObj.proj4, "+proj=longlat +datum=WGS84 +no_defs").forward(
      [33.9526752719, 44.9351427932],
      true,
    );
    expect(metres(44.935, l - 16.285, b - 44.935)).toBeLessThan(0.01);
  });
});
