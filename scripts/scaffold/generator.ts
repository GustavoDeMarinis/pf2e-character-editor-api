/**
 * Module scaffolder — generates a content-catalog CRUD module that mirrors the
 * canonical `heritage` / `equipment` pattern (see CLAUDE.md).
 *
 * It ONLY writes brand-new files. Shared files (router.ts, fakes.ts,
 * swagger/config.ts, local-seed.ts, schema.prisma) are never auto-edited — the
 * CLI prints an exact manual-wiring checklist instead, so you stay in control of
 * every shared-file change.
 */

export type FieldType = "string" | "integer" | "boolean" | "enum";

export interface FieldSpec {
  /** camelCase column name, e.g. "level", "category". */
  name: string;
  type: FieldType;
  /** Prisma enum name, required when type === "enum" (e.g. "Rarity"). */
  enumName?: string;
  /** Required in the POST body and non-null in the model. */
  required?: boolean;
  /** Nullable in the response/body (Int? / String? in the model). */
  nullable?: boolean;
  /** Include as an exact-match search filter. `name` is ALWAYS a contains filter. */
  filter?: boolean;
  minimum?: number;
  maximum?: number;
  /** Human description for AJV/swagger. Defaults to "<Entity> <Field Title>". */
  description?: string;
}

export interface FkSpec {
  /** scalar FK column, e.g. "spellId". */
  field: string;
  /** Prisma model (Pascal) the FK points to, e.g. "Spell". */
  Model: string;
  /** Label for the 404 message ("<Label> not found"). Defaults to Model. */
  label?: string;
  required?: boolean;
  nullable?: boolean;
  /** Include as an exact-match search filter. */
  filter?: boolean;
}

export interface ModuleSpec {
  /** kebab-case module/route name, e.g. "consumable", "weapon-base". */
  entity: string;
  /** Fields excluding id/timestamps/traits/fks. Include `name` here. */
  fields: FieldSpec[];
  /** M:N traits relation (traitIds on the write side). */
  traits?: boolean;
  fks?: FkSpec[];
  /** 409 message for a duplicate active name. */
  conflictMessage?: string;
  /** FK field that scopes the name-conflict check (e.g. "ancestryId" for heritage). */
  parentScopeFk?: string;
}

// ---------------------------------------------------------------------------
// Naming helpers
// ---------------------------------------------------------------------------

export interface Names {
  kebab: string;
  Pascal: string;
  camel: string;
  param: string;
  route: string;
  human: string;
}

export const names = (kebab: string): Names => {
  const parts = kebab.split("-");
  const Pascal = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  const camel = Pascal.charAt(0).toLowerCase() + Pascal.slice(1);
  const human = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
  return { kebab, Pascal, camel, param: camel + "Id", route: "/" + kebab, human };
};

const titleCase = (field: string): string =>
  field
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();

const tsType = (f: FieldSpec): string =>
  f.type === "integer" ? "number" : f.type === "boolean" ? "boolean" : f.type === "enum" ? f.enumName! : "string";

const modelAccessor = (Model: string): string => Model.charAt(0).toLowerCase() + Model.slice(1);

const uniq = (xs: string[]): string[] => [...new Set(xs)];

// ---------------------------------------------------------------------------
// Field bookkeeping
// ---------------------------------------------------------------------------

const enumImports = (spec: ModuleSpec): string[] =>
  uniq(spec.fields.filter((f) => f.type === "enum").map((f) => f.enumName!));

const scalarColumns = (spec: ModuleSpec): string[] => [
  ...spec.fields.map((f) => f.name),
  ...(spec.fks ?? []).map((fk) => fk.field),
];

const writablePick = (spec: ModuleSpec): string =>
  scalarColumns(spec)
    .map((c) => `"${c}"`)
    .join(" | ");

// AJV property block for one field (indent = leading spaces).
const ajvField = (f: FieldSpec, n: Names, indent: string, opts: { body?: boolean } = {}): string => {
  const desc = f.description ?? `${n.human} ${titleCase(f.name)}`;
  const lines: string[] = [`${indent}${f.name}: {`];
  if (f.type === "enum") {
    lines.push(`${indent}  type: "string",`);
    lines.push(`${indent}  description: "${desc}",`);
    lines.push(`${indent}  enum: Object.values(${f.enumName}),`);
  } else {
    lines.push(`${indent}  type: "${f.type}",`);
    lines.push(`${indent}  description: "${desc}",`);
    if (opts.body && f.type === "integer" && f.minimum !== undefined)
      lines.push(`${indent}  minimum: ${f.minimum},`);
    if (opts.body && f.type === "integer" && f.maximum !== undefined)
      lines.push(`${indent}  maximum: ${f.maximum},`);
  }
  if (f.nullable) lines.push(`${indent}  nullable: true,`);
  lines.push(`${indent}},`);
  return lines.join("\n");
};

const fkAjv = (field: string, desc: string, indent: string, nullable?: boolean): string => {
  const lines = [
    `${indent}${field}: {`,
    `${indent}  type: "string",`,
    `${indent}  description: "${desc}",`,
    `${indent}  checkIdIsCuid: true,`,
  ];
  if (nullable) lines.push(`${indent}  nullable: true,`);
  lines.push(`${indent}},`);
  return lines.join("\n");
};

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const serviceTemplate = (spec: ModuleSpec, n: Names): string => {
  const enums = enumImports(spec);
  const importList = uniq([n.Pascal, ...enums, "Prisma"]).join(", ");
  const fks = spec.fks ?? [];

  const selectScalars = [
    "  id: true,",
    "  createdAt: true,",
    "  updatedAt: true,",
    "  deletedAt: true,",
    ...spec.fields.map((f) => `  ${f.name}: true,`),
    ...fks.map((fk) => `  ${fk.field}: true,`),
  ].join("\n");

  const traitsSelect = spec.traits
    ? `\n  traits: {\n    select: {\n      id: true,\n      name: true,\n    },\n  },`
    : "";

  // search signature
  const sigLines: string[] = ["    name?: string;"];
  for (const f of spec.fields) if (f.filter && f.name !== "name") sigLines.push(`    ${f.name}?: ${tsType(f)};`);
  for (const fk of fks) if (fk.filter) sigLines.push(`    ${fk.field}?: string;`);
  if (spec.traits) sigLines.push("    traitIds?: string[];");
  sigLines.push("    isActive?: boolean;");

  const destructure = spec.traits
    ? "const { isActive, name, traitIds, ...searchFilters } = search;"
    : "const { isActive, name, ...searchFilters } = search;";

  const traitsWhere = spec.traits
    ? "\n  if (traitIds !== undefined) {\n    where.traits = { every: { id: { in: traitIds } } };\n  }"
    : "";

  const traitsPickInsert = spec.traits ? " & { traitIds: string[] }" : "";
  const traitsPickUpdate = spec.traits ? " & { traitIds?: string[] }" : "";

  const validateTraits = spec.traits
    ? `
const validateTraitIds = async (
  traitIds: string[]
): Promise<ErrorResult | null> => {
  if (traitIds.length === 0) return null;
  const found = await prisma.trait.findMany({
    select: { id: true },
    where: { id: { in: traitIds } },
  });
  if (found.length !== traitIds.length) {
    return { code: ErrorCode.NotFound, message: "Trait not found in traitIds" };
  }
  return null;
};
`
    : "";

  const fkChecks = (accessorVar: string): string =>
    fks
      .map((fk) => {
        const label = fk.label ?? fk.Model;
        const acc = modelAccessor(fk.Model);
        return `  if (${accessorVar}.${fk.field}) {
    const ${acc} = await prisma.${acc}.findUnique({
      select: { id: true },
      where: { id: ${accessorVar}.${fk.field} },
    });
    if (!${acc}) {
      return { code: ErrorCode.NotFound, message: "${label} not found" };
    }
  }`;
      })
      .join("\n");

  const conflictWhere = spec.parentScopeFk
    ? `{ name: ${n.camel}ToInsert.name, ${spec.parentScopeFk}: ${n.camel}ToInsert.${spec.parentScopeFk} }`
    : `{ name: ${n.camel}ToInsert.name }`;

  const conflictMsg = spec.conflictMessage ?? `A ${n.human.toLowerCase()} with that name already exists`;

  const insertTraitsDestructure = spec.traits
    ? `  const { traitIds, ...rest } = ${n.camel}ToInsert;

  const traitError = await validateTraitIds(traitIds);
  if (traitError) return traitError;

  return prisma.${n.camel}.create({
    select: ${n.camel}Select,
    data: {
      ...rest,
      traits: { connect: traitIds.map((id) => ({ id })) },
    },
  });`
    : `  return prisma.${n.camel}.create({
    select: ${n.camel}Select,
    data: { ...${n.camel}ToInsert },
  });`;

  const updateTraitsBlock = spec.traits
    ? `  const { traitIds, ...rest } = ${n.camel}ToUpdate;

  if (traitIds !== undefined) {
    const traitError = await validateTraitIds(traitIds);
    if (traitError) return traitError;
  }

  const data: Prisma.${n.Pascal}UncheckedUpdateInput = {
    ...rest,
    ...(traitIds !== undefined && {
      traits: { set: traitIds.map((traitId) => ({ id: traitId })) },
    }),
  };`
    : `  const data: Prisma.${n.Pascal}UncheckedUpdateInput = { ...${n.camel}ToUpdate };`;

  const searchLog =
    "  logDebug({\n" +
    `    subService,\n` +
    "    message: `" +
    n.Pascal +
    " Search found (${count}) results`,\n" +
    "    details: { count, filter: where },\n" +
    "  });";

  return `import { ${importList} } from "@prisma/client";
import prisma from "../../integrations/prisma/prisma-client";
import {
  ErrorCode,
  ErrorResult,
  PaginationOptions,
  SearchResult,
} from "../../utils/shared-types";
import { handleSort } from "../../utils/sorting";
import { getQueryCount } from "../../utils/pagination";
import { logDebug } from "../../utils/logging";

const subService = "${n.kebab}/service";

export const ${n.camel}Select = {
${selectScalars}${traitsSelect}
};

export const ${n.camel}Args = Prisma.validator<Prisma.${n.Pascal}DefaultArgs>()({
  select: ${n.camel}Select,
});

export type ${n.Pascal}Result = Prisma.${n.Pascal}GetPayload<typeof ${n.camel}Args>;

type ${n.Pascal}ToInsert = Pick<
  Prisma.${n.Pascal}UncheckedCreateInput,
  ${writablePick(spec)}
>${traitsPickInsert};

type ${n.Pascal}ToUpdate = Pick<
  Prisma.${n.Pascal}UncheckedUpdateInput,
  ${writablePick(spec)}
>${traitsPickUpdate};
${validateTraits}
export const search${n.Pascal}s = async (
  search: {
${sigLines.join("\n")}
  },
  { skip, take }: PaginationOptions,
  sort?: string
): Promise<SearchResult<${n.Pascal}Result> | ErrorResult> => {
  ${destructure}
  const where: Prisma.${n.Pascal}WhereInput = { ...searchFilters };

  if (name !== undefined) {
    where.name = { contains: name, mode: "insensitive" };
  }${traitsWhere}
  if (isActive !== undefined) {
    where.deletedAt = !isActive ? { not: null } : null;
  }

  const orderBy = handleSort(sort);
  const items = await prisma.${n.camel}.findMany({
    select: ${n.camel}Select,
    skip,
    take,
    orderBy,
    where,
  });
  const count = await getQueryCount(prisma.${n.camel}, where);

${searchLog}
  return { items, count };
};

export const get${n.Pascal} = async ({
  id,
}: Required<Pick<Prisma.${n.Pascal}WhereUniqueInput, "id">>): Promise<
  ${n.Pascal}Result | ErrorResult
> => {
  const ${n.camel} = await prisma.${n.camel}.findUniqueOrThrow({
    where: { id },
    select: ${n.camel}Select,
  });
  logDebug({
    subService,
    message: "${n.Pascal} Retrieved by Id",
    details: { ${n.camel} },
  });
  return ${n.camel};
};

export const insert${n.Pascal} = async (
  ${n.camel}ToInsert: ${n.Pascal}ToInsert
): Promise<${n.Pascal}Result | ErrorResult> => {
${fks.length ? fkChecks(`${n.camel}ToInsert`) + "\n\n" : ""}  const existing = await prisma.${n.camel}.findFirst({
    select: { id: true, deletedAt: true },
    where: ${conflictWhere},
  });
  if (existing && !existing.deletedAt) {
    return {
      code: ErrorCode.DataConflict,
      message: "${conflictMsg}",
    };
  }

${insertTraitsDestructure}
};

export const update${n.Pascal} = async (
  { id }: Prisma.${n.Pascal}WhereUniqueInput,
  ${n.camel}ToUpdate: ${n.Pascal}ToUpdate,
  reactivate?: false
): Promise<${n.Pascal} | ErrorResult> => {
  const existing = await prisma.${n.camel}.findUnique({
    select: { id: true, deletedAt: true },
    where: { id },
  });
  if (!existing || existing.deletedAt) {
    return { code: ErrorCode.NotFound, message: "${n.Pascal} Not Found" };
  }
${fks.length ? "\n" + fkChecks(`${n.camel}ToUpdate`) + "\n" : ""}
${updateTraitsBlock}
  if (reactivate) {
    data.deletedAt = null;
  }
  return prisma.${n.camel}.update({ where: { id }, data });
};

export const delete${n.Pascal} = async ({
  id,
}: Prisma.${n.Pascal}WhereUniqueInput): Promise<${n.Pascal} | ErrorResult> => {
  const existing = await prisma.${n.camel}.findUnique({
    select: { deletedAt: true },
    where: { id },
  });
  if (!existing || existing.deletedAt) {
    return { code: ErrorCode.NotFound, message: "${n.Pascal} Not Found" };
  }
  return prisma.${n.camel}.update({
    data: { deletedAt: new Date() },
    where: { id },
  });
};
`;
};

const schemaTemplate = (spec: ModuleSpec, n: Names): string => {
  const enums = enumImports(spec);
  const enumImport = enums.length ? `import { ${enums.join(", ")} } from "@prisma/client";\n` : "";
  const fks = spec.fks ?? [];

  const commonScalars = spec.fields
    .map((f) => ajvField(f, n, "  "))
    .join("\n");
  const commonFks = fks
    .map((fk) => fkAjv(fk.field, `${fk.label ?? fk.Model} Id`, "  ", fk.nullable || !fk.required))
    .join("\n");
  const traitsProp = spec.traits
    ? `  traits: {
    type: "array",
    items: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
      },
      additionalProperties: false,
      required: ["id", "name"],
    },
  },`
    : "";

  const responseRequired = [
    "id",
    "createdAt",
    "updatedAt",
    "deletedAt",
    ...spec.fields.map((f) => f.name),
    ...fks.map((fk) => fk.field),
    ...(spec.traits ? ["traits"] : []),
  ]
    .map((r) => `    "${r}",`)
    .join("\n");

  // search query props
  const searchProps: string[] = [`    name: { type: "string", description: "${n.human} Name" },`];
  for (const f of spec.fields) {
    if (!f.filter || f.name === "name") continue;
    if (f.type === "enum") {
      searchProps.push(
        `    ${f.name}: {\n      type: "string",\n      enum: Object.values(${f.enumName}),\n      description: "Filter by ${titleCase(f.name)}",\n    },`
      );
    } else {
      searchProps.push(`    ${f.name}: { type: "${f.type}", description: "Filter by ${titleCase(f.name)}" },`);
    }
  }
  for (const fk of fks) {
    if (fk.filter) searchProps.push(`    ${fk.field}: { type: "string", description: "Filter by ${fk.label ?? fk.Model}" },`);
  }
  if (spec.traits)
    searchProps.push(
      `    traitIds: {\n      type: "array",\n      description: "Filter by Trait Ids",\n      items: { type: "string", checkIdIsCuid: true },\n    },`
    );
  searchProps.push(`    isActive: { type: "boolean", description: "Is ${n.human} Active?" },`);

  // body props
  const bodyScalars = spec.fields.map((f) => ajvField(f, n, "    ", { body: true })).join("\n");
  const bodyFks = fks
    .map((fk) => fkAjv(fk.field, `${fk.label ?? fk.Model} Id`, "    ", fk.nullable || !fk.required))
    .join("\n");
  const bodyTraits = spec.traits
    ? `    traitIds: {\n      type: "array",\n      description: "${n.human} Trait Ids",\n      items: { type: "string", checkIdIsCuid: true },\n    },`
    : "";

  const postRequired = [
    ...spec.fields.filter((f) => f.required).map((f) => f.name),
    ...fks.filter((fk) => fk.required).map((fk) => fk.field),
    ...(spec.traits ? ["traitIds"] : []),
  ]
    .map((r) => `"${r}"`)
    .join(", ");

  const patchAnyOf = [
    ...spec.fields.map((f) => f.name),
    ...fks.map((fk) => fk.field),
    ...(spec.traits ? ["traitIds"] : []),
  ]
    .map((f) => `    { required: ["${f}"] },`)
    .join("\n");

  return `${enumImport}import {
  paginationRequestPropertySchema,
  paginationRequiredPropertiesSchema,
  paginationResponsePropertySchema,
} from "../../utils/pagination.types";

const common${n.Pascal}Properties = {
  id: {
    type: "string",
    description: "${n.human} Id",
  },
  createdAt: {
    type: "string",
    format: "date-time",
  },
  updatedAt: {
    type: "string",
    format: "date-time",
  },
  deletedAt: {
    type: "string",
    format: "date-time-nullable",
  },
${commonScalars}${commonFks ? "\n" + commonFks : ""}${traitsProp ? "\n" + traitsProp : ""}
} as const;

export const ${n.camel}SearchRequestQuerySchema = {
  type: "object",
  properties: {
${searchProps.join("\n")}
    sort: {
      type: "string",
      description: "Columns To Build Prisma OrderBy Clause",
    },
    ...paginationRequestPropertySchema,
  },
  additionalProperties: false,
} as const;

export const ${n.camel}SearchResponseSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { ...common${n.Pascal}Properties },
        required: [
${responseRequired}
        ],
        additionalProperties: false,
      },
    },
    ...paginationResponsePropertySchema,
  },
  ...paginationRequiredPropertiesSchema,
} as const;

export const ${n.camel}RequestParamsSchema = {
  type: "object",
  properties: {
    ${n.param}: {
      type: "string",
      description: "${n.human} Id",
      checkIdIsCuid: true,
    },
  },
  required: ["${n.param}"],
  additionalProperties: false,
} as const;

export const ${n.camel}GetPostResponseSchema = {
  type: "object",
  properties: { ...common${n.Pascal}Properties },
  required: [
${responseRequired}
  ],
  additionalProperties: false,
} as const;

export const ${n.camel}PostRequestBodySchema = {
  type: "object",
  properties: {
${bodyScalars}${bodyFks ? "\n" + bodyFks : ""}${bodyTraits ? "\n" + bodyTraits : ""}
  },
  required: [${postRequired}],
  additionalProperties: false,
} as const;

export const ${n.camel}PatchRequestBodySchema = {
  type: "object",
  properties: {
${bodyScalars}${bodyFks ? "\n" + bodyFks : ""}${bodyTraits ? "\n" + bodyTraits : ""}
  },
  additionalProperties: false,
  anyOf: [
${patchAnyOf}
  ],
} as const;
`;
};

const typesTemplate = (_spec: ModuleSpec, n: Names): string => `import { FromSchema } from "json-schema-to-ts";
import { CommonDeserializationOptions } from "../../utils/schema.types";
import {
  ${n.camel}GetPostResponseSchema,
  ${n.camel}PatchRequestBodySchema,
  ${n.camel}PostRequestBodySchema,
  ${n.camel}RequestParamsSchema,
  ${n.camel}SearchRequestQuerySchema,
  ${n.camel}SearchResponseSchema,
} from "./${n.kebab}-api.schema";

export type ${n.Pascal}SearchRequestQuery = FromSchema<
  typeof ${n.camel}SearchRequestQuerySchema,
  CommonDeserializationOptions
>;

export type ${n.Pascal}SearchResponse = FromSchema<
  typeof ${n.camel}SearchResponseSchema,
  CommonDeserializationOptions
>;

export type ${n.Pascal}RequestParams = FromSchema<typeof ${n.camel}RequestParamsSchema>;

export type ${n.Pascal}GetResponse = FromSchema<
  typeof ${n.camel}GetPostResponseSchema,
  CommonDeserializationOptions
>;

export type ${n.Pascal}PostRequestBody = FromSchema<
  typeof ${n.camel}PostRequestBodySchema,
  CommonDeserializationOptions
>;

export type ${n.Pascal}PostResponse = FromSchema<
  typeof ${n.camel}GetPostResponseSchema,
  CommonDeserializationOptions
>;

export type ${n.Pascal}PatchRequestBody = FromSchema<
  typeof ${n.camel}PatchRequestBodySchema,
  CommonDeserializationOptions
>;
`;

const apiTemplate = (_spec: ModuleSpec, n: Names): string => `import { Request, Response } from "express";
import { validateJSONSchemaObject } from "../../middleware/validators/ajv-validator";
import { ErrorResponse } from "../../utils/shared-types";
import { ${n.Pascal} } from "@prisma/client";
import { getPaginationOptions } from "../../utils/pagination";
import {
  createDeleteResponse,
  createGetArrayResponse,
  createGetResponse,
  createPatchResponse,
  createPostResponse,
} from "../../utils/http-response-factory";
import {
  ${n.Pascal}Result,
  delete${n.Pascal},
  get${n.Pascal},
  insert${n.Pascal},
  search${n.Pascal}s,
  update${n.Pascal},
} from "./${n.kebab}";
import {
  ${n.Pascal}PatchRequestBody,
  ${n.Pascal}PostRequestBody,
  ${n.Pascal}PostResponse,
  ${n.Pascal}RequestParams,
  ${n.Pascal}SearchRequestQuery,
  ${n.Pascal}SearchResponse,
  ${n.Pascal}GetResponse,
} from "./${n.kebab}-api.types";
import {
  ${n.camel}PatchRequestBodySchema,
  ${n.camel}PostRequestBodySchema,
  ${n.camel}RequestParamsSchema,
  ${n.camel}SearchRequestQuerySchema,
} from "./${n.kebab}-api.schema";

export const handleSearch${n.Pascal} = async (
  req: Request,
  res: Response
): Promise<Response<${n.Pascal}SearchResponse> | Response<ErrorResponse>> => {
  const { pageOffset, pageLimit, sort, ...query } =
    validateJSONSchemaObject<${n.Pascal}SearchRequestQuery>(
      ${n.camel}SearchRequestQuerySchema,
      req.query
    );

  const pagination = getPaginationOptions({ pageLimit, pageOffset });

  const results = await search${n.Pascal}s(query, pagination, sort);
  return createGetArrayResponse<${n.Pascal}Result>(res, results, { pagination });
};

export const handleGet${n.Pascal} = async (
  req: Request,
  res: Response
): Promise<Response<${n.Pascal}GetResponse> | Response<ErrorResponse>> => {
  const { ${n.param} } = validateJSONSchemaObject<${n.Pascal}RequestParams>(
    ${n.camel}RequestParamsSchema,
    req.params
  );
  const result = await get${n.Pascal}({ id: ${n.param} });

  return createGetResponse<${n.Pascal}Result>(res, result);
};

export const handlePost${n.Pascal} = async (
  req: Request,
  res: Response
): Promise<Response<${n.Pascal}PostResponse> | Response<ErrorResponse>> => {
  const body = validateJSONSchemaObject<${n.Pascal}PostRequestBody>(
    ${n.camel}PostRequestBodySchema,
    req.body
  );
  const result = await insert${n.Pascal}(body);

  return createPostResponse<${n.Pascal}Result>(req, res, result);
};

export const handlePatch${n.Pascal} = async (
  req: Request,
  res: Response
): Promise<Response<void> | Response<ErrorResponse>> => {
  const { ${n.param} } = validateJSONSchemaObject<${n.Pascal}RequestParams>(
    ${n.camel}RequestParamsSchema,
    req.params
  );
  const body = validateJSONSchemaObject<${n.Pascal}PatchRequestBody>(
    ${n.camel}PatchRequestBodySchema,
    req.body
  );
  const result = await update${n.Pascal}({ id: ${n.param} }, body);
  return createPatchResponse<${n.Pascal}>(res, result);
};

export const handleDelete${n.Pascal} = async (
  req: Request,
  res: Response
): Promise<Response<void> | Response<ErrorResponse>> => {
  const { ${n.param} } = validateJSONSchemaObject<${n.Pascal}RequestParams>(
    ${n.camel}RequestParamsSchema,
    req.params
  );
  const result = await delete${n.Pascal}({ id: ${n.param} });

  return createDeleteResponse<${n.Pascal}>(res, result);
};
`;

const indexTemplate = (_spec: ModuleSpec, n: Names): string => `import Router from "express-promise-router";

import { authorize } from "../../middleware/security/authorization";
import { UserRole } from "@prisma/client";
import {
  handleSearch${n.Pascal},
  handleGet${n.Pascal},
  handlePost${n.Pascal},
  handlePatch${n.Pascal},
  handleDelete${n.Pascal},
} from "./${n.kebab}-api";

const router = Router();

router.get(
  "/",
  authorize({ roles: [UserRole.Admin, UserRole.Player] }),
  handleSearch${n.Pascal}
);
router.get(
  "/:${n.param}",
  authorize({ roles: [UserRole.Admin, UserRole.Player] }),
  handleGet${n.Pascal}
);
router.post("/", authorize({ roles: [UserRole.Admin] }), handlePost${n.Pascal});
router.patch(
  "/:${n.param}",
  authorize({ roles: [UserRole.Admin] }),
  handlePatch${n.Pascal}
);
router.delete(
  "/:${n.param}",
  authorize({ roles: [UserRole.Admin] }),
  handleDelete${n.Pascal}
);

export { router };
`;

const testTemplate = (spec: ModuleSpec, n: Names): string => {
  const enums = enumImports(spec);
  const enumImport = enums.length ? `import { ${enums.join(", ")} } from "@prisma/client";\n` : "";
  const traitImport = spec.traits ? `, getFakeTrait` : "";
  const conflictMsg = spec.conflictMessage ?? `A ${n.human.toLowerCase()} with that name already exists`;

  const traitInsertTests = spec.traits
    ? `
    test("insert${n.Pascal} creates item with traitIds (verifies connect)", async () => {
      const fake = getFake${n.Pascal}();
      const trait = getFakeTrait();

      prismaMock.${n.camel}.findFirst.mockResolvedValue(null);
      prismaMock.trait.findMany.mockResolvedValue([trait]);
      prismaMock.${n.camel}.create.mockResolvedValue(fake);

      const { id, createdAt, updatedAt, deletedAt, ...rest } = fake;
      await insert${n.Pascal}({ ...rest, traitIds: [trait.id] });

      expect(prismaMock.${n.camel}.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            traits: { connect: [{ id: trait.id }] },
          }),
        })
      );
    });

    test("insert${n.Pascal} returns 404 when a traitId does not exist", async () => {
      const fake = getFake${n.Pascal}();

      prismaMock.${n.camel}.findFirst.mockResolvedValue(null);
      prismaMock.trait.findMany.mockResolvedValue([]);

      const { id, createdAt, updatedAt, deletedAt, ...rest } = fake;
      const result = await insert${n.Pascal}({ ...rest, traitIds: ["nonexistent-id"] });

      expect(result).toStrictEqual({
        code: ErrorCode.NotFound,
        message: "Trait not found in traitIds",
      });
      expect(prismaMock.${n.camel}.create).not.toHaveBeenCalled();
    });`
    : "";

  const insertArgs = spec.traits ? "{ ...rest, traitIds: [] }" : "{ ...rest }";
  const insertArgsFk = spec.fks?.length
    ? "// TODO(scaffold): mock FK lookups (prismaMock.<model>.findUnique) for the happy path"
    : "";

  return `${enumImport}import { getFake${n.Pascal}${traitImport} } from "../../../testing/fakes";
import { mockCount } from "../../../testing/mock-pagination";
import { prismaMock } from "../../../testing/mock-prisma";
import { getPaginationOptions } from "../../../utils/pagination";
import { ErrorCode } from "../../../utils/shared-types";
import {
  delete${n.Pascal},
  get${n.Pascal},
  insert${n.Pascal},
  search${n.Pascal}s,
  update${n.Pascal},
} from "../${n.kebab}";

describe("${n.Pascal} tests", () => {
  describe("Search ${n.Pascal}", () => {
    test("search${n.Pascal}s returns items", async () => {
      const pagination = getPaginationOptions({});
      const fake = getFake${n.Pascal}();
      prismaMock.${n.camel}.findMany.mockResolvedValue([fake]);
      mockCount(prismaMock.${n.camel}, 1);

      const result = await search${n.Pascal}s({}, pagination);

      expect(result).toStrictEqual({ items: [fake], count: 1 });
    });

    test("search${n.Pascal}s handles empty result", async () => {
      const pagination = getPaginationOptions({});
      prismaMock.${n.camel}.findMany.mockResolvedValue([]);
      mockCount(prismaMock.${n.camel}, 0);

      const result = await search${n.Pascal}s({}, pagination);

      expect(result).toStrictEqual({ items: [], count: 0 });
    });

    test("search${n.Pascal}s applies name filter (contains, insensitive)", async () => {
      const pagination = getPaginationOptions({});
      prismaMock.${n.camel}.findMany.mockResolvedValue([]);
      mockCount(prismaMock.${n.camel}, 0);

      await search${n.Pascal}s({ name: "abc" }, pagination);

      expect(prismaMock.${n.camel}.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            name: { contains: "abc", mode: "insensitive" },
          }),
        })
      );
    });

    // TODO(scaffold): add per-filter assertions for ${spec.fields
      .filter((f) => f.filter && f.name !== "name")
      .map((f) => f.name)
      .concat((spec.fks ?? []).filter((fk) => fk.filter).map((fk) => fk.field))
      .join(", ") || "(none)"}${spec.traits ? ", traitIds" : ""}, isActive.
  });

  describe("Get ${n.Pascal}", () => {
    test("get${n.Pascal} returns item by id", async () => {
      const fake = getFake${n.Pascal}({ id: "test-id" });
      prismaMock.${n.camel}.findUniqueOrThrow.mockResolvedValue(fake);

      const result = await get${n.Pascal}({ id: fake.id });

      expect(result).toBe(fake);
    });

    test("get${n.Pascal} throws when not found", async () => {
      prismaMock.${n.camel}.findUniqueOrThrow.mockRejectedValue(new Error("Not found"));

      await expect(get${n.Pascal}({ id: "nonexistent" })).rejects.toThrow("Not found");
    });
  });

  describe("Insert ${n.Pascal}", () => {
    test("insert${n.Pascal} creates item", async () => {
      const fake = getFake${n.Pascal}();
      ${insertArgsFk}
      prismaMock.${n.camel}.findFirst.mockResolvedValue(null);
      prismaMock.${n.camel}.create.mockResolvedValue(fake);

      const { id, createdAt, updatedAt, deletedAt, ...rest } = fake;
      const result = await insert${n.Pascal}(${insertArgs});

      expect(prismaMock.${n.camel}.create).toHaveBeenCalledTimes(1);
      expect(result).toBe(fake);
    });

    test("insert${n.Pascal} returns 409 when active name conflict", async () => {
      const existing = getFake${n.Pascal}({ deletedAt: null });
      prismaMock.${n.camel}.findFirst.mockResolvedValue(existing);

      const { id, createdAt, updatedAt, deletedAt, ...rest } = existing;
      const result = await insert${n.Pascal}(${insertArgs});

      expect(result).toStrictEqual({
        code: ErrorCode.DataConflict,
        message: "${conflictMsg}",
      });
      expect(prismaMock.${n.camel}.create).not.toHaveBeenCalled();
    });
${traitInsertTests}
  });

  describe("Update ${n.Pascal}", () => {
    test("update${n.Pascal} updates and returns item", async () => {
      const fake = getFake${n.Pascal}({ id: "id-123" });
      prismaMock.${n.camel}.findUnique.mockResolvedValue(fake);
      prismaMock.${n.camel}.update.mockResolvedValue({ ...fake, name: "Updated" });

      const result = await update${n.Pascal}({ id: fake.id }, { name: "Updated" });

      expect(prismaMock.${n.camel}.update).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({ ...fake, name: "Updated" });
    });

    test("update${n.Pascal} returns 404 when item not found", async () => {
      prismaMock.${n.camel}.findUnique.mockResolvedValue(null);

      const result = await update${n.Pascal}({ id: "nonexistent" }, { name: "X" });

      expect(result).toStrictEqual({
        code: ErrorCode.NotFound,
        message: "${n.Pascal} Not Found",
      });
      expect(prismaMock.${n.camel}.update).not.toHaveBeenCalled();
    });
  });

  describe("Delete ${n.Pascal}", () => {
    test("delete${n.Pascal} soft-deletes the item", async () => {
      const fake = getFake${n.Pascal}({ deletedAt: null });
      prismaMock.${n.camel}.findUnique.mockResolvedValue(fake);
      prismaMock.${n.camel}.update.mockResolvedValue({ ...fake, deletedAt: new Date() });

      const result = await delete${n.Pascal}({ id: fake.id });

      expect(prismaMock.${n.camel}.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
      expect((result as typeof fake).deletedAt).toBeTruthy();
    });

    test("delete${n.Pascal} returns 404 when missing", async () => {
      prismaMock.${n.camel}.findUnique.mockResolvedValue(null);

      const result = await delete${n.Pascal}({ id: "nonexistent" });

      expect(result).toStrictEqual({
        code: ErrorCode.NotFound,
        message: "${n.Pascal} Not Found",
      });
    });

    test("delete${n.Pascal} returns 404 when already deleted", async () => {
      const fake = getFake${n.Pascal}({ deletedAt: new Date() });
      prismaMock.${n.camel}.findUnique.mockResolvedValue(fake);

      const result = await delete${n.Pascal}({ id: fake.id });

      expect(result).toStrictEqual({
        code: ErrorCode.NotFound,
        message: "${n.Pascal} Not Found",
      });
    });
  });
});
`;
};

const swaggerTemplate = (_spec: ModuleSpec, n: Names): string => `import { commonErrorsResponseSchema } from "../error.swagger";
import { securitySchema } from "../security.swagger";

// TODO(scaffold): fill in prose descriptions, parameters (read from the AJV
// schema .properties), requestBody, and response schemas. Mirror an existing
// swagger file (e.g. src/swagger/equipment/equipment.swagger.ts).
export const ${n.camel}Paths = {
  "${n.route}": {
    get: {
      tags: ["${n.Pascal}"],
      description: "Search ${n.human}",
      operationId: "search${n.Pascal}",
      security: [securitySchema],
      parameters: [], // TODO(scaffold)
      responses: {
        "200": {}, // TODO(scaffold)
        ...commonErrorsResponseSchema,
      },
    },
    post: {
      tags: ["${n.Pascal}"],
      description: "Create ${n.human}",
      operationId: "create${n.Pascal}",
      security: [securitySchema],
      requestBody: {}, // TODO(scaffold)
      responses: {
        "201": {}, // TODO(scaffold)
        ...commonErrorsResponseSchema,
      },
    },
  },
  "${n.route}/{${n.param}}": {
    get: {
      tags: ["${n.Pascal}"],
      description: "Get ${n.human} by Id",
      operationId: "get${n.Pascal}",
      security: [securitySchema],
      parameters: [], // TODO(scaffold): spread the shared id parameter
      responses: { "200": {}, ...commonErrorsResponseSchema },
    },
    patch: {
      tags: ["${n.Pascal}"],
      description: "Update ${n.human}",
      operationId: "update${n.Pascal}",
      security: [securitySchema],
      requestBody: {}, // TODO(scaffold)
      responses: { "204": {}, ...commonErrorsResponseSchema },
    },
    delete: {
      tags: ["${n.Pascal}"],
      description: "Soft-delete ${n.human}",
      operationId: "delete${n.Pascal}",
      security: [securitySchema],
      responses: { "204": {}, ...commonErrorsResponseSchema },
    },
  },
} as const;
`;

const seederTemplate = (spec: ModuleSpec, n: Names): string => {
  const flavor = spec.traits
    ? `  // Rows carry a relational \`traits: { connect }\` clause → use the $transaction/create flavor.
  return prisma.$transaction(items.map((item) => prisma.${n.camel}.create({ data: item })));`
    : `  // Scalar-only rows → createMany flavor.
  await prisma.${n.camel}.createMany({ data: items });`;

  const traitsField = spec.traits ? "\n      traits: { connect: [] }," : "";

  return `import { Prisma } from "@prisma/client";
import prisma from "../../../src/integrations/prisma/prisma-client";

// TODO(scaffold): generate pinned cuids via \`npm run generate-cuid\` (Hard Rule #12).
export const ${n.camel}Ids = {
  // exampleKey: "cuid...",
};

const buildLocal${n.Pascal}s = (): Prisma.${n.Pascal}UncheckedCreateInput[] => [
  // TODO(scaffold): real seed rows. Example shape:
  // {
  //   id: ${n.camel}Ids.exampleKey,
  //   name: "...",${traitsField}
  // },
];

export const seedLocal${n.Pascal}s = async (): Promise<void> => {
  const items = buildLocal${n.Pascal}s();
${flavor}
};
`;
};

// ---------------------------------------------------------------------------
// Wiring checklist (printed, not auto-applied)
// ---------------------------------------------------------------------------

const wiringChecklist = (spec: ModuleSpec, n: Names): string => {
  const enums = enumImports(spec);
  const fakeFields = [
    `  id: partial?.id ?? cuid(),`,
    `  createdAt: partial?.createdAt ?? new Date(),`,
    `  updatedAt: partial?.updatedAt ?? new Date(),`,
    `  deletedAt: partial?.deletedAt ?? null,`,
    ...spec.fields.map((f) => {
      if (f.nullable) return `  ${f.name}: partial?.${f.name} ?? null,`;
      if (f.type === "integer") return `  ${f.name}: partial?.${f.name} ?? 0,`;
      if (f.type === "boolean") return `  ${f.name}: partial?.${f.name} ?? false,`;
      if (f.type === "enum") return `  ${f.name}: partial?.${f.name} ?? ${f.enumName}.TODO,`;
      return `  ${f.name}: partial?.${f.name} ?? faker.lorem.word(),`;
    }),
    ...(spec.fks ?? []).map((fk) => `  ${fk.field}: partial?.${fk.field} ?? null,`),
  ].join("\n");

  return `
==================================================================
 MANUAL WIRING CHECKLIST for "${n.kebab}"
 (shared files are never auto-edited — paste these yourself)
==================================================================

[ ] prisma/schema.prisma
    Add the ${n.Pascal} model + any new enums (${enums.join(", ") || "none"}).
    ${spec.traits ? `Add \`${n.camel} ${n.Pascal}[]\` back-relation to Trait.` : ""}
    ${(spec.fks ?? []).map((fk) => `Add \`${n.camel}s ${n.Pascal}[]\` back-relation to ${fk.Model}.`).join("\n    ")}
    Then STOP and run:  npx prisma migrate dev --name add_${n.camel}_model

[ ] src/router.ts
    import { router as ${n.camel}Router } from "./api/${n.kebab}";
    router.use("${n.route}", ${n.camel}Router);

[ ] src/testing/fakes.ts  — add near the other fakes:
export const getFake${n.Pascal} = (partial?: Partial<${n.Pascal}>): ${n.Pascal} => ({
${fakeFields}
});
    (import ${n.Pascal}${enums.length ? " and " + enums.join(", ") : ""} from "@prisma/client")

[ ] src/swagger/config.ts
    import { ${n.camel}Paths } from "./${n.kebab}/${n.kebab}.swagger";
    // spread ${n.camel}Paths into swaggerDocument.paths

[ ] prisma/seeders/local/local-seed.ts
    import { seedLocal${n.Pascal}s } from "./seed-${n.kebab}";
    await seedLocal${n.Pascal}s();   // place respecting FK parents

==================================================================
`;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface GeneratedFile {
  path: string; // relative to repo root
  content: string;
}

export interface GenerateResult {
  files: GeneratedFile[];
  wiring: string;
}

export const generate = (spec: ModuleSpec): GenerateResult => {
  const n = names(spec.entity);
  const base = `src/api/${n.kebab}`;
  const files: GeneratedFile[] = [
    { path: `${base}/${n.kebab}.ts`, content: serviceTemplate(spec, n) },
    { path: `${base}/${n.kebab}-api.schema.ts`, content: schemaTemplate(spec, n) },
    { path: `${base}/${n.kebab}-api.types.ts`, content: typesTemplate(spec, n) },
    { path: `${base}/${n.kebab}-api.ts`, content: apiTemplate(spec, n) },
    { path: `${base}/index.ts`, content: indexTemplate(spec, n) },
    { path: `${base}/test/${n.kebab}.test.ts`, content: testTemplate(spec, n) },
    { path: `src/swagger/${n.kebab}/${n.kebab}.swagger.ts`, content: swaggerTemplate(spec, n) },
    { path: `prisma/seeders/local/seed-${n.kebab}.ts`, content: seederTemplate(spec, n) },
  ];
  return { files, wiring: wiringChecklist(spec, n) };
};
