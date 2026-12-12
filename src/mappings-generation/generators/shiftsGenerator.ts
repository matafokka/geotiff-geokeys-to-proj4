import { ARGS } from "@/cli/args";
import { query } from "@/mappings-generation/db";
import type { Generator } from "@/mappings-generation/generators/mappingGenerator";
import { once } from "@/shared/utils/misc";
import { conversionsGenerator, operationParameters } from "@/mappings-generation/generators/conversionsGenerator";
import { unitsGenerator } from "@/mappings-generation/generators/unitsGenerator";
import { toDeg } from "@/mappings-generation/generators/utils/toDeg";

// Datum shifts to WGS 84 ("+towgs84") from the EPSG dataset's own transformations, chosen the way PROJ chooses one.
//
// PROJ (what pyproj, GDAL and QGIS use) transforms a point with the best transformation whose area of use contains it.
// A Proj4 string carries a single shift for the whole CRS, so the one PROJ uses at the centre of the CRS's area of use
// is taken:
//
// 1. Candidates are the transformations from the CRS's datum to WGS 84 whose area of use overlaps the CRS's area:
//    EPSG's Helmert transformations, EPSG's concatenated operations made of them, or, if EPSG links the datum to
//    WGS 84 in no way that works without grid files, a chain through another datum. A longitude rotation in a chain
//    only changes the prime meridian, which is "+pm"; where it rotates by another amount than the datum's prime
//    meridian, its own amount is written. Superseded and deprecated transformations are left out, as PROJ leaves them
//    out.
//    For a projected or geographic 2D CRS, geocentric and geographic 3D transformations count only when no geographic
//    2D one overlaps its area: PROJ goes through the datum's geocentric and 3D CRS only when it finds nothing between
//    the geographic 2D CRS.
// 2. They are ranked as PROJ ranks them: known accuracy first, then the larger overlap with the CRS's area, then the
//    better accuracy, then fewer transformations, then a shift of zero (fewer pipeline steps), then the shorter name,
//    then the name that sorts last.
// 3. At the centre, the first candidate whose area contains it is taken, unless a later one is more accurate, or as
//    accurate with a smaller area. An offshore one doesn't replace another: one whose area's description (not its
//    shorter name) says "- offshore", as PROJ reads it. If none contains the centre, PROJ uses no shift there
//    ("ballpark"), and neither does the string.
//
// Values are written as EPSG gives them, changed only as the EPSG Dataset Terms of Use permit (Table 1): units are
// converted to metres, arc-seconds and parts per million, Coordinate Frame rotations have their signs reversed to
// Position Vector ones, the steps of a chain are summed, and a transformation is reversed only when it is translations
// alone, whose reverse is exact.

// Where each rule comes from in PROJ 9.9.0:
// - Candidates overlapping the CRS's area (proj_create_crs_to_crs asks for a partial intersection with the smaller of
//   the two CRS's areas):
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/crs_to_crs.cpp#L569
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L1263-L1291
// - Deprecated and superseded operations left out:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/factory.cpp#L7403-L7447
// - A chain through another datum only when EPSG has no direct link, leaving out the links that need a grid file
//   PROJ doesn't have (the tests' PROJ points use none): an operation needs one when a parameter is a file, and PROJ
//   leaves those out from the start, or in a rerun when nothing else it can run is found:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L4447-L4463
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/singleoperation.cpp#L1755-L1781
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/factory.cpp#L7525-L7528
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/crs_to_crs.cpp#L570-L576
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/crs_to_crs.cpp#L668-L718
// - Geocentric and geographic 3D transformations only when nothing is found between the geographic 2D CRS:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L4403-L4418
// - Ranking (SortFunction::compare; the generator leaves out its criteria for grids, ballpark and exportability, which
//   don't apply to Helmert shifts, its ETRS89 hub rule, which can't apply with WGS 84 as the target, and its special
//   cases for two NTF (Paris) names):
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L922-L1160
// - The overlap and its pseudo area (the sort's is in degrees, the same up to a constant factor):
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L1444-L1473
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L140-L160
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/crs_to_crs.cpp#L119-L127
// - The choice at a point (pj_get_suggested_operation; the generator leaves out its special cases for unknown area
//   names, NAD83 HARN, GDA94 and GDA2020), and what counts as offshore, read from the area's description:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/trans.cpp#L47-L175
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/coord_operation.cpp#L88
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/factory.cpp#L4585-L4586
//   https://github.com/OSGeo/PROJ/blob/9.9.0/scripts/build_db.py#L138
// - The area PROJ gives a chain through another datum, which it builds from a projected CRS and then inverts, and
//   names after the step whose area lies within the other's:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L3703-L3707
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/oputils.cpp#L529-L555
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/metadata.cpp#L284-L331
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/metadata.cpp#L889-L910
// - No shift where nothing covers the point (the "ballpark" geographic offset):
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L2298-L2349
// - Coordinate Frame rotations written as Position Vector ones, as PROJ writes +towgs84:
//   https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/transformation.cpp#L194

/** Geographic bounding box. East is less than west if the box crosses the antimeridian. */
export interface Box {
  w: number;
  s: number;
  e: number;
  n: number;
}

/** A way to get from a datum to WGS 84 that a "+towgs84" can express */
export interface Shift {
  /** "+towgs84" value */
  t: string;

  /** Accuracy in metres, if known */
  acc: number | null;

  /** Name of the transformation (used for ranking only, as PROJ does) */
  name: string;

  /** Longitude rotation in degrees, if the transformation rotates longitude first */
  lon?: number;

  /** Number of transformations PROJ concatenates for it, relative to PROJ's count (used for ranking only) */
  steps: number;

  /** Whether all its transformations are geographic 2D ones (used for choosing only) */
  geog2D: boolean;

  /** Area of use */
  box: Box;

  /** Whether the area of use is offshore */
  offshore: boolean;
}

/** Translations only */
const TRANSLATIONS = new Set([9603, 1031, 1035]);

/** Position Vector rotations */
const POSITION_VECTOR = new Set([9606, 1033, 1037]);

/** Coordinate Frame rotations, which are Position Vector ones with signs reversed */
const COORDINATE_FRAME = new Set([9607, 1032, 1038]);

const HELMERT = [...TRANSLATIONS, ...POSITION_VECTOR, ...COORDINATE_FRAME];

/** Changes only the prime meridian */
const LONGITUDE_ROTATION = 9601;

/** Longitude offset, the parameter of a longitude rotation */
const LONGITUDE_OFFSET = 8602;

/**
 * Methods between geographic 2D CRS: translations, Position Vector, Coordinate Frame, longitude rotation. The 2D rule
 * keys on them: a concatenated operation or a chain counts as 2D when all its steps do. (In EPSG's non-deprecated
 * operations, the only ones read here, a method and its CRS's kind agree, and no concatenated operation mixes the two
 * kinds.)
 */
const GEOG2D = new Set([9603, 9606, 9607, LONGITUDE_ROTATION]);

/** WGS 84: geographic 2D, geographic 3D and geocentric */
const WGS84 = new Set([4326, 4979, 4978]);

/** WGS 84 ensemble datum */
const WGS84_DATUM = 6326;

/** The units the shifts are written in, by the base unit of EPSG's unit: metres, arc-seconds and parts per million */
const TARGET_UNITS: Record<string, number | undefined> = { metre: 9001, radian: 9104, scale: 9202 };

/** dX, dY, dZ, rX, rY, rZ, dS */
const PARAMETERS = [8605, 8606, 8607, 8608, 8609, 8610, 8611];

interface OpRow {
  code: number;
  deprecated: number;
  name: string;
  method: number;
  source: number;
  target: number;
  accuracy: number | null;
  w: number | null;
  s: number | null;
  e: number | null;
  n: number | null;
  area: string | null;
}

interface Step {
  /** Parameters in the forward direction: dX, dY, dZ, rX, rY, rZ, dS. Undefined for a longitude rotation. */
  v?: number[];

  /** Longitude rotation in degrees, before the parameters. Undefined if there is none. */
  lon?: number;

  acc: number | null;
  name: string;
  steps: number;
  geog2D: boolean;
  box: Box;
  offshore: boolean;
}

/** Removes the noise that multiplying a decimal by a factor leaves */
function clean(x: number) {
  return x === 0 ? 0 : Number(x.toPrecision(12));
}

function format(x: number) {
  const s = String(clean(x));
  return s.includes("e")
    ? clean(x)
        .toFixed(15)
        .replace(/\.?0+$/, "")
    : s;
}

/** The transformation's parameters as Position Vector ones in metres, arc-seconds and ppm, or undefined if unknown */
function toParameters(row: OpRow) {
  const values = [0, 0, 0, 0, 0, 0, 0];

  for (const { f1: code, f2: value, f3: uom } of operationParameters[row.code] ?? []) {
    const i = PARAMETERS.indexOf(code);

    if (i === -1) {
      continue;
    }

    const unit = uom === null ? undefined : unitsGenerator.state[uom];
    const target = unit ? unitsGenerator.state[TARGET_UNITS[unit.t] ?? ""] : undefined;

    if (value === null || !unit || !target) {
      return;
    }

    // Through the target unit's own factor, so that a value already in that unit stays as it is
    values[i] = clean((value * unit.m) / target.m);
  }

  if (COORDINATE_FRAME.has(row.method)) {
    for (let i = 3; i < 6; i++) {
      values[i] = clean(-values[i]);
    }
  }

  return values;
}

/** A longitude rotation in degrees, or undefined if its value or unit is unknown */
function toRotation(row: OpRow) {
  const offset = operationParameters[row.code]?.find((p) => p.f1 === LONGITUDE_OFFSET);
  return offset && offset.f2 !== null && offset.f3 !== null ? toDeg(offset.f2, offset.f3) : undefined;
}

/** The parameters from the other end, or undefined if they can't be reversed exactly */
function reverse(v: number[]) {
  return v.slice(3).some((x) => x !== 0) ? undefined : v.map((x) => clean(-x));
}

function sum(a: number[], b: number[]) {
  return a.map((x, i) => clean(x + b[i]));
}

/**
 * One step after the other, or undefined if a longitude rotation would come after a shift: "+pm" is applied before
 * "+towgs84", so a rotation can only come first. (No EPSG concatenated operation has one later.)
 */
function chain(a: Pick<Step, "v" | "lon">, b: Pick<Step, "v" | "lon">): Pick<Step, "v" | "lon"> | undefined {
  if (b.lon !== undefined && a.v?.some((x) => x !== 0)) {
    return;
  }

  return {
    v: a.v && b.v ? sum(a.v, b.v) : (a.v ?? b.v),
    lon: a.lon === undefined ? b.lon : b.lon === undefined ? a.lon : a.lon + b.lon,
  };
}

function toTowgs84(v: number[]) {
  const values = v.slice(3).every((x) => x === 0) ? v.slice(0, 3) : v;
  return values.map(format).join(",");
}

/** West and east of a box with east past west, for arithmetic */
function span(box: Box) {
  return [box.w, box.e < box.w ? box.e + 360 : box.e];
}

/**
 * PROJ's "pseudo area": the box's area on a unit sphere.
 * https://github.com/OSGeo/PROJ/blob/9.9.0/src/crs_to_crs.cpp#L119-L127
 */
function pseudoArea(box: Box) {
  const [w, e] = span(box);
  const rad = Math.PI / 180;
  return (e - w) * rad * (Math.sin(box.n * rad) - Math.sin(box.s * rad));
}

function intersect(a: Box, b: Box): Box | undefined {
  const [aw, ae] = span(a);
  const [bw, be] = span(b);
  const s = Math.max(a.s, b.s);
  const n = Math.min(a.n, b.n);
  let best: Box | undefined;

  for (const shift of [-360, 0, 360]) {
    const w = Math.max(aw, bw + shift);
    const e = Math.min(ae, be + shift);

    if (w < e && s < n && (!best || pseudoArea({ w, s, e, n }) > pseudoArea(best))) {
      best = { w, s, e, n };
    }
  }

  // Back to the Box convention: longitudes within ±180, east less than west if the box crosses the antimeridian
  if (best) {
    best.w = best.w >= 180 ? best.w - 360 : best.w;
    best.e = best.e > 180 ? best.e - 360 : best.e;
  }

  return best;
}

/** Whether the inner box lies within the outer one, as PROJ tells: a box around the world contains any other */
function within(outer: Box, inner: Box) {
  if (inner.s < outer.s || inner.n > outer.n) {
    return false;
  }

  if (outer.w === -180 && outer.e === 180) {
    return inner.w !== inner.e;
  }

  const [ow, oe] = span(outer);
  const [iw, ie] = span(inner);
  return [-360, 0, 360].some((k) => iw + k >= ow && ie + k <= oe);
}

function contains(box: Box, lon: number, lat: number) {
  if (lat < box.s || lat > box.n) {
    return false;
  }

  return box.e >= box.w ? lon >= box.w && lon <= box.e : lon >= box.w || lon <= box.e;
}

export function centre(box: Box) {
  const [w, e] = span(box);
  const lon = (w + e) / 2;
  return [lon > 180 ? lon - 360 : lon, (box.s + box.n) / 2];
}

/** Datum of each geodetic CRS */
const datumOfCrs: Record<number, number | undefined> = {};

/** Candidate shifts of each datum */
const shiftsOfDatum: Record<number, Shift[] | undefined> = {};

/** Largest area of use of each CRS and datum. Keys: "epsg_coordinatereferencesystem:<code>", "epsg_datum:<code>" */
const boxes: Record<string, Box | undefined> = {};

/** Area of use of a CRS, or `undefined` if EPSG gives none */
export function boxOfCrs(code: number | string) {
  return boxes["epsg_coordinatereferencesystem:" + code];
}

/** Area of use of a datum, or `undefined` if EPSG gives none */
export function boxOfDatum(code: number | string) {
  return boxes["epsg_datum:" + code];
}

async function generate() {
  // The transformations' parameters and their units come from these
  await Promise.all([conversionsGenerator.generate(), unitsGenerator.generate()]);

  const crsRows = await query<{ code: number; datum: number | null }>(`
    SELECT crs.coord_ref_sys_code AS code, COALESCE(crs.datum_code, base.datum_code) AS datum
    FROM ${ARGS.schema}.epsg_coordinatereferencesystem crs
      LEFT JOIN ${ARGS.schema}.epsg_coordinatereferencesystem base ON base.coord_ref_sys_code = crs.base_crs_code
  `);

  for (const row of crsRows) {
    datumOfCrs[row.code] = row.datum ?? undefined;
  }

  const boxRows = await query<{ t: string; code: number } & Box>(`
    SELECT u.object_table_name AS t, u.object_code AS code, e.bbox_west_bound_lon AS w, e.bbox_south_bound_lat AS s,
      e.bbox_east_bound_lon AS e, e.bbox_north_bound_lat AS n
    FROM ${ARGS.schema}.epsg_usage u JOIN ${ARGS.schema}.epsg_extent e ON e.extent_code = u.extent_code
    WHERE u.object_table_name IN ('epsg_coordinatereferencesystem', 'epsg_datum') AND e.bbox_west_bound_lon IS NOT NULL
  `);

  // The largest box, in square degrees, where a CRS has several
  function size(box: Box) {
    return (span(box)[1] - box.w) * (box.n - box.s);
  }

  for (const row of boxRows) {
    const key = row.t + ":" + row.code;
    const box = { w: row.w, s: row.s, e: row.e, n: row.n };

    if (!boxes[key] || size(box) > size(boxes[key])) {
      boxes[key] = box;
    }
  }

  // Single transformations and concatenated operations, with their first area of use
  const opRows = await query<OpRow>(`
    SELECT
      op.coord_op_code AS code,
      op.coord_op_name AS name,
      op.coord_op_method_code AS method,
      op.source_crs_code AS source,
      op.target_crs_code AS target,
      op.coord_op_accuracy AS accuracy,
      op.deprecated,
      ext.bbox_west_bound_lon AS w,
      ext.bbox_south_bound_lat AS s,
      ext.bbox_east_bound_lon AS e,
      ext.bbox_north_bound_lat AS n,
      ext.extent_description AS area
    FROM ${ARGS.schema}.epsg_coordoperation op
      LEFT JOIN LATERAL (
        SELECT e.* FROM ${ARGS.schema}.epsg_usage u
          JOIN ${ARGS.schema}.epsg_extent e ON e.extent_code = u.extent_code
        WHERE u.object_table_name = 'epsg_coordoperation' AND u.object_code = op.coord_op_code
        ORDER BY u.usage_code
        LIMIT 1
      ) ext ON TRUE
    WHERE (
      (op.coord_op_type = 'transformation' AND op.coord_op_method_code IN (${[...HELMERT, LONGITUDE_ROTATION].join(",")}))
      OR op.coord_op_type = 'concatenated operation'
    )
  `);

  const pathRows = await query<{ concat: number; step: number }>(`
    SELECT concat_operation_code AS concat, single_operation_code AS step
    FROM ${ARGS.schema}.epsg_coordoperationpath ORDER BY concat_operation_code, op_path_step
  `);

  // Datums that EPSG links to WGS 84 directly, by an operation that needs no grid file (PROJ looks for a chain only
  // when there's no such link: without the grid, it leaves out the operations that need one, such as NTv2's). A
  // concatenated operation needs one if any of its steps does.
  const linkedRows = await query<{ source: number; target: number }>(`
    SELECT source_crs_code AS source, target_crs_code AS target FROM ${ARGS.schema}.epsg_coordoperation
    WHERE deprecated = 0 AND coord_op_type IN ('transformation', 'concatenated operation')
      AND (source_crs_code IN (${[...WGS84].join(",")}) OR target_crs_code IN (${[...WGS84].join(",")}))
      AND coord_op_code NOT IN (
        SELECT v.coord_op_code FROM ${ARGS.schema}.epsg_coordoperationparamvalue v
        WHERE COALESCE(v.param_value_file_ref, '') <> ''
        UNION
        SELECT p.concat_operation_code FROM ${ARGS.schema}.epsg_coordoperationpath p
          JOIN ${ARGS.schema}.epsg_coordoperationparamvalue v ON v.coord_op_code = p.single_operation_code
        WHERE COALESCE(v.param_value_file_ref, '') <> ''
      )
  `);

  const linked = new Set(linkedRows.map((r) => datumOfCrs[WGS84.has(r.source) ? r.target : r.source]));

  // PROJ leaves out a transformation that another one between the same CRS supersedes
  const supersessionRows = await query<{ code: number; by: number }>(`
    SELECT object_code AS code, superseded_by AS by FROM ${ARGS.schema}.epsg_supersession
    WHERE object_table_name = 'epsg_coordoperation'
  `);

  const ops: Record<number, OpRow | undefined> = {};
  const steps: Record<number, (Step & { source: number; target: number }) | undefined> = {};

  for (const row of opRows) {
    ops[row.code] = row;

    if (
      row.deprecated !== 0 ||
      row.w === null ||
      row.s === null ||
      row.e === null ||
      row.n === null ||
      row.method === null
    ) {
      continue;
    }

    const step = {
      acc: row.accuracy,
      name: row.name,
      steps: 1,
      geog2D: GEOG2D.has(row.method),
      box: { w: row.w, s: row.s, e: row.e, n: row.n },
      offshore: (row.area ?? "").includes("- offshore"),
      source: row.source,
      target: row.target,
    };

    if (row.method === LONGITUDE_ROTATION) {
      const lon = toRotation(row);

      if (lon !== undefined) {
        steps[row.code] = { ...step, lon };
      }
    } else {
      const v = toParameters(row);

      if (v) {
        steps[row.code] = { ...step, v };
      }
    }
  }

  function isSuperseded(code: number) {
    const op = ops[code];
    return supersessionRows.some((r) => {
      const by = ops[r.code === code ? r.by : -1];
      return by && by.deprecated === 0 && by.source === op?.source && by.target === op?.target;
    });
  }

  for (const code of Object.keys(steps).map(Number)) {
    if (isSuperseded(code)) {
      delete steps[code];
    }
  }

  // Shifts between pairs of datums, in both directions where that's exact. Key: "from>to".
  const direct: Record<string, Step[] | undefined> = {};
  function add(from: number | undefined, to: number | undefined, step: Step) {
    if (from !== undefined && to !== undefined && from !== to) {
      (direct[`${from}>${to}`] ??= []).push(step);
    }
  }

  function addBothWays(step: Step & { source: number; target: number }) {
    const from = WGS84.has(step.source) ? WGS84_DATUM : datumOfCrs[step.source];
    const to = WGS84.has(step.target) ? WGS84_DATUM : datumOfCrs[step.target];
    add(from, to, step);

    const back = step.v ? reverse(step.v) : undefined;

    // A rotation and a shift reversed would put the rotation last
    if ((!step.v || back) && (step.lon === undefined || !back?.some((x) => x !== 0))) {
      add(to, from, {
        ...step,
        v: back,
        lon: step.lon === undefined ? undefined : -step.lon,
        name: "Inverse of " + step.name,
      });
    }
  }

  for (const step of Object.values(steps)) {
    if (step) {
      addBothWays(step);
    }
  }

  // EPSG's concatenated operations whose steps are all Helmert transformations or longitude rotations
  const pathsOf: Record<number, number[]> = {};

  for (const row of pathRows) {
    (pathsOf[row.concat] ??= []).push(row.step);
  }

  for (const [code, path] of Object.entries(pathsOf)) {
    const op = ops[Number(code)];

    if (
      !op ||
      op.deprecated !== 0 ||
      isSuperseded(Number(code)) ||
      op.w === null ||
      op.s === null ||
      op.e === null ||
      op.n === null
    ) {
      continue;
    }

    let sofar: Pick<Step, "v" | "lon"> | undefined = { v: [0, 0, 0, 0, 0, 0, 0] };
    let geog2D = true;
    let at = op.source;

    // Each step has to start where the previous one ended. EPSG can use a step backwards (EPSG:4837 does), which would
    // need its rotations reversed too, so such an operation is left out instead.
    for (const stepCode of path) {
      const step = steps[stepCode];
      sofar = step && step.source === at ? chain(sofar, step) : undefined;

      if (!step || !sofar) {
        break;
      }

      at = step.target;
      geog2D &&= step.geog2D;
    }

    if (sofar && at === op.target) {
      addBothWays({
        ...sofar,
        acc: op.accuracy,
        name: op.name,
        steps: path.length,
        geog2D,
        box: { w: op.w, s: op.s, e: op.e, n: op.n },
        offshore: (op.area ?? "").includes("- offshore"),
        source: op.source,
        target: op.target,
      });
    }
  }

  // Each datum's ways to WGS 84: directly, or, if there's none, through one other datum
  const datums = new Set(Object.keys(direct).map((key) => Number(key.split(">")[0])));

  for (const datum of datums) {
    if (datum === WGS84_DATUM) {
      continue;
    }

    let found = direct[`${datum}>${WGS84_DATUM}`]?.filter((step) => step.v) ?? [];

    if (!found.length && !linked.has(datum)) {
      for (const key of Object.keys(direct)) {
        const [from, via] = key.split(">").map(Number);

        if (from !== datum || via === WGS84_DATUM) {
          continue;
        }

        for (const first of direct[key]!) {
          for (const second of direct[`${via}>${WGS84_DATUM}`] ?? []) {
            const box = intersect(first.box, second.box);
            const both = second.v ? chain(first, second) : undefined;

            if (!box || !both) {
              continue;
            }

            found.push({
              ...both,
              acc: first.acc !== null && second.acc !== null ? first.acc + second.acc : null,
              name: first.name + " + " + second.name,
              steps: first.steps + second.steps,
              geog2D: first.geog2D && second.geog2D,
              box,
              // PROJ names a chain's area after the step whose area lies within the other's, or gives it no name, so
              // only that step can make the chain offshore. Where both areas are the same, that's the step to WGS 84
              // for a projected CRS (PROJ joins the steps from the CRS, then inverts them) and the datum's own step for
              // a geographic one; the generator takes the projected CRS's. (No two such steps in EPSG v13.108 differ
              // in being offshore.)
              offshore: within(first.box, second.box)
                ? second.offshore
                : within(second.box, first.box) && first.offshore,
            });
          }
        }
      }
    }

    found = found.filter((step) => step.v);

    if (found.length) {
      shiftsOfDatum[datum] = found.map((step) => ({
        t: toTowgs84(step.v!),
        acc: step.acc,
        name: step.name,
        lon: step.lon,
        steps: step.steps,
        geog2D: step.geog2D,
        box: step.box,
        offshore: step.offshore,
      }));
    }
  }
}

/** A datum's way to WGS 84 */
export interface Choice {
  /** "+towgs84" value; empty if PROJ shifts nothing there */
  towgs84: string;

  /**
   * Longitude rotation in degrees that PROJ applies first, if its transformation has one: the "+pm" to write where it
   * differs from the datum's prime meridian
   */
  pm?: number;
}

/**
 * Chooses a datum's shift to WGS 84 for an area, as PROJ would at the area's centre.
 *
 * @param datum EPSG datum code
 * @param box Area of use of the CRS (or of the datum)
 * @param from2D Whether the CRS is projected or geographic 2D (or it's a datum): then geocentric and geographic 3D
 * transformations count only when no geographic 2D one overlaps the area, as PROJ looks for them only then
 * @returns The shift, with no "+towgs84" value if PROJ shifts nothing there; or `undefined` if the EPSG dataset has no
 * transformation for this datum
 */
export function chooseShift(datum: number, box: Box, from2D = true): Choice | undefined {
  const overlapping = (shiftsOfDatum[datum] ?? [])
    .map((shift) => ({ shift, overlap: intersect(shift.box, box) }))
    .filter((c) => c.overlap)
    .map(({ shift, overlap }) => ({ shift, overlap: pseudoArea(overlap!), area: pseudoArea(shift.box) }));

  // From a 2D CRS, geocentric and 3D transformations only when no geographic 2D one overlaps: PROJ goes through the
  // datum's other CRS only when it finds nothing between the geographic 2D CRS.
  // https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L4403-L4418
  const geog2D = overlapping.filter((c) => c.shift.geog2D);
  const candidates = from2D && geog2D.length ? geog2D : overlapping;

  if (!candidates.length) {
    return;
  }

  // PROJ's SortFunction::compare:
  // https://github.com/OSGeo/PROJ/blob/9.9.0/src/iso19111/operation/coordinateoperationfactory.cpp#L922-L1160
  candidates.sort((a, b) => {
    const accA = a.shift.acc;
    const accB = b.shift.acc;

    // Known accuracy first (#L982-L990)
    if ((accA === null) !== (accB === null)) {
      return accA === null ? 1 : -1;
    }

    // The larger overlap with the CRS's area (#L1003-L1016)
    if (a.overlap !== b.overlap) {
      return b.overlap - a.overlap;
    }

    // The better accuracy (#L1018-L1024)
    if (accA !== null && accB !== null && accA !== accB) {
      return accA - accB;
    }

    // Fewer transformations: "the less intermediate steps, the better" (#L1059-L1065)
    if (a.shift.steps !== b.shift.steps) {
      return a.shift.steps - b.shift.steps;
    }

    // A shift of zero takes fewer steps in PROJ's pipeline, which PROJ prefers next (#L1067-L1077)
    const zeroA = /^[0,]+$/.test(a.shift.t);
    const zeroB = /^[0,]+$/.test(b.shift.t);

    if (zeroA !== zeroB) {
      return zeroA ? -1 : 1;
    }

    // The shorter name, then the name that sorts last (#L1123-L1159)
    if (a.shift.name.length !== b.shift.name.length) {
      return a.shift.name.length - b.shift.name.length;
    }

    return a.shift.name > b.shift.name ? -1 : a.shift.name < b.shift.name ? 1 : 0;
  });

  // PROJ's choice at a point: the first that contains it, unless a later one is more accurate, or as accurate with a
  // smaller area; an offshore one never replaces another.
  // https://github.com/OSGeo/PROJ/blob/9.9.0/src/trans.cpp#L150-L165
  const [lon, lat] = centre(box);
  let best: (typeof candidates)[number] | undefined;

  for (const c of candidates) {
    if (!contains(c.shift.box, lon, lat)) {
      continue;
    }

    const acc = c.shift.acc ?? -1;
    const bestAcc = best?.shift.acc ?? -1;

    if (!best || (((acc >= 0 && acc < bestAcc) || (acc === bestAcc && c.area < best.area)) && !c.shift.offshore)) {
      best = c;
    }
  }

  // None contains the centre: there PROJ uses its "ballpark" transformation, which doesn't shift the datum
  return best ? { towgs84: best.shift.t, pm: best.shift.lon } : { towgs84: "" };
}

/**
 * The "+pm" value to write: the datum's prime meridian, or the longitude rotation of PROJ's transformation where that
 * differs from it. (EPSG:3913, "MGI (Ferro) to MGI 1901 (1)", rotates by 17°39'46.02" W where Ferro is at 17°40' W.)
 *
 * @param pm The datum's "+pm" value in degrees, if any
 * @param shift The chosen shift
 */
export function primeMeridian(pm: string | undefined, shift: Choice | undefined) {
  const lon = shift?.pm;

  // The same angle given in another unit can differ in its last digits: only a real difference counts
  return lon === undefined || Math.abs(lon - Number(pm ?? 0)) < 1e-9 ? pm : String(lon);
}

export const shiftsGenerator: Generator<never> = {
  state: {},
  writable: false,
  generate: once(generate),
  write: async () => {},
  backup: () => {},
};
