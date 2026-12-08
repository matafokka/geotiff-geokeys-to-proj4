import { MethodParameters } from "@/mappings-generation/predefined-mappings/MethodParameters";
import { Methods } from "@/mappings-generation/predefined-mappings/Methods";
import { ARGS } from "@/cli/args";
import { mappingGenerator } from "@/mappings-generation/generators/mappingGenerator";
import type { WithEpsgId } from "@/mappings-generation/types/misc";
import { radToDeg } from "@/shared/utils/math";
import { toDeg } from "@/mappings-generation/generators/utils/toDeg";
import { unitsGenerator } from "@/mappings-generation/generators/unitsGenerator";
import { objToProj4 } from "@/shared/utils/proj4";
import type { ConversionObj } from "@/mappings-generation/types/ConversionObj";
import { isSpecialCaseMethod } from "@/shared/special-cases/resolveSpecialCases";

/** A coordinate operation's parameter: its EPSG code, its value and the EPSG code of its unit */
export interface OperationParameter {
  f1: number;
  f2: number | null;
  f3: number | null;
}

interface Row extends WithEpsgId {
  method: number;
  params: OperationParameter[];
}

/** Parameters of every coordinate operation that has any, conversions and transformations alike, by operation code */
export const operationParameters: Record<string, OperationParameter[] | undefined> = {};

const angularUnitsSubstrings = ["lat", "lon", "alpha", "gamma"];

export const conversionsGenerator = mappingGenerator<Row, string | ConversionObj>({
  name: "ProjectionGeoKey",
  type: "string | ConversionObj",
  before: ['import type { ConversionObj } from "@/mappings-generation/types/ConversionObj"'],

  jsdoc: [
    "Maps EPSG conversions to their Proj4 definitions.",
    "",
    "Corresponding geokeys are GeographicTypeGeoKey and ProjectedCSTypeGeoKey.",
  ],

  query: `
    SELECT
      op.coord_op_code AS id,
      op.coord_op_method_code AS method,
      -- In EPSG's order of the method's parameters. Proj4 doesn't depend on the order, but without ORDER BY it
      -- follows the query plan, so it could change between runs: in the generated files, and in which value wins in
      -- onEach() when two EPSG parameters map to the same proj4 parameter.
      json_agg((param.parameter_code, param.parameter_value, uom_code) ORDER BY usage.sort_order) AS params
    FROM
      ${ARGS.schema}.epsg_coordoperation op
      INNER JOIN
        ${ARGS.schema}.epsg_coordoperationmethod method ON op.coord_op_method_code = method.coord_op_method_code
      INNER JOIN
        ${ARGS.schema}.epsg_coordoperationparamvalue param ON op.coord_op_code = param.coord_op_code
      LEFT JOIN
        ${ARGS.schema}.epsg_coordoperationparamusage usage
          ON usage.coord_op_method_code = op.coord_op_method_code AND usage.parameter_code = param.parameter_code
    GROUP BY
      id
  `,

  dependencies: [unitsGenerator],

  onEach: (row) => {
    operationParameters[row.id] = row.params;
    const method = Methods[row.method];

    if (!method) {
      return;
    }

    const params: Record<string, number | undefined> = {};

    for (const param of row.params) {
      const paramDef = MethodParameters[param.f1];

      if (!paramDef) {
        continue;
      }

      let value = param.f2;

      if (value === null) {
        return;
      }

      const uomCode = param.f3;

      if (uomCode !== null && unitsGenerator.state[uomCode]) {
        let { m } = unitsGenerator.state[uomCode];

        if (angularUnitsSubstrings.some((str) => paramDef.includes(str))) {
          m = radToDeg(m); // Radians are angular base units
        }

        value *= m;
      } else if (param.f3 === null) {
        return;
      } else {
        value = toDeg(value, param.f3) ?? null;

        if (value === null) {
          return;
        }
      }

      params["+" + paramDef] = value;
    }

    const proj = method + " " + objToProj4(params);

    if (isSpecialCaseMethod(row.method)) {
      return { p: proj, m: row.method };
    }

    return proj;
  },
});
