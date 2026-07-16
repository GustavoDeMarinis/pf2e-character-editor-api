# Module scaffolder

Generates a content-catalog CRUD module that mirrors the canonical `heritage` /
`equipment` pattern (see `CLAUDE.md`). Its goal is speed **without** architectural
drift: it stamps the ~90% mechanical boilerplate and leaves the judgment parts
(seed data, swagger prose) as `TODO(scaffold)` markers.

## Usage

```bash
# preview everything (nothing is written)
npm run scaffold -- ./scripts/scaffold/specs/consumable.spec.ts --dry

# write the module files
npm run scaffold -- ./scripts/scaffold/specs/consumable.spec.ts

# overwrite an existing module
npm run scaffold -- ./scripts/scaffold/specs/consumable.spec.ts --force
```

## What it writes (new files only)

- `src/api/<entity>/<entity>.ts` — service (search/get/insert/update/delete)
- `src/api/<entity>/<entity>-api.schema.ts` — AJV schemas
- `src/api/<entity>/<entity>-api.types.ts` — `FromSchema` types
- `src/api/<entity>/<entity>-api.ts` — 5 thin handlers
- `src/api/<entity>/index.ts` — router (Hard Rule #8 auth: GET Admin+Player, mutations Admin)
- `src/api/<entity>/test/<entity>.test.ts` — service unit tests (standard cases)
- `src/swagger/<entity>/<entity>.swagger.ts` — swagger skeleton (TODO)
- `prisma/seeders/local/seed-<entity>.ts` — seeder skeleton (TODO)

## What it does NOT touch (by design)

Shared files are never auto-edited. The CLI prints a **manual wiring checklist**
with exact snippets to paste yourself:

- `prisma/schema.prisma` (model + enums + back-relations) → then run the migration
- `src/router.ts` (mount)
- `src/testing/fakes.ts` (`getFake<Entity>` — full snippet printed)
- `src/swagger/config.ts` (import + spread)
- `prisma/seeders/local/local-seed.ts` (awaited call)

This keeps you in control of every shared-file change and makes reruns safe.

## Writing a spec

See `specs/consumable.spec.ts` for a full example (it mirrors ISSUE-02.10).

```ts
import { ModuleSpec } from "../generator";

export const spec: ModuleSpec = {
  entity: "consumable",          // kebab-case module + route name
  traits: true,                  // M:N traits relation (traitIds on the write side)
  conflictMessage: "A consumable with that name already exists", // 409 message
  fields: [
    { name: "name", type: "string", required: true, filter: true },
    { name: "category", type: "enum", enumName: "ConsumableCategory", required: true, filter: true },
    { name: "level", type: "integer", minimum: 0, filter: true },
    { name: "healingText", type: "string", nullable: true },
    // ...
  ],
  fks: [
    { field: "spellId", Model: "Spell", label: "Spell", nullable: true, filter: true },
  ],
};
```

### Field flags

| flag | meaning |
|---|---|
| `type` | `"string" \| "integer" \| "boolean" \| "enum"` |
| `enumName` | Prisma enum name (required for `type: "enum"`) |
| `required` | required in POST body + non-null in model |
| `nullable` | nullable in response/body |
| `filter` | include as a search filter (`name` is always a `contains` filter) |
| `minimum` / `maximum` | AJV bounds for integers |

### FK flags

`field` (scalar column), `Model` (Pascal Prisma model), `label` (404 message),
`required`, `nullable`, `filter`. Each FK gets an existence check on insert/update
(→ 404 `"<Label> not found"`) and an optional exact-match search filter.

## After generating

1. Paste the wiring-checklist snippets (schema, router, fake, swagger config, seeder call).
2. Run `npx prisma migrate dev --name add_<entity>_model` (Hard Rule #14 — manual).
3. Fill the `TODO(scaffold)` markers: seed rows (pinned cuids), swagger prose, and
   any per-filter test assertions.
4. Run `npm test` and `npx tsc --noEmit`.

## Limitations / maintenance

- Templates encode the **current** convention (contains-name-search, `Ids` suffix,
  soft-delete, Hard Rule #8 auth). When conventions evolve, edit `generator.ts`.
- Owner-scoped entities (Character-style `callerAuth`/`isOwner`) are **not** covered
  — this scaffolds content-catalog entities only.
- `scripts/` is outside `tsconfig` (`src/**/*`), so the generated code is validated
  by `tsc`/`jest` only once wired into `src/`, not by scaffolding itself.
