---
name: implement-section
description: Execute exactly ONE section of an issue's Implementation Checklist (e.g. "Schema & Migration", "Module Scaffold", "Seeder", "Swagger", "Testing"). Enforces the project's CLAUDE.md protocol, Hard Rules, and Reference File Map. Use when the user says "implement section N", "/implement-section <issue> <section>", or names a checklist section of an ISSUE-*.md file.
---

# implement-section

Execute a single checklist section of an `issues/ISSUE-*.md` file, following the project's Issue Execution Protocol in `CLAUDE.md`. This skill is a rigid wrapper around that protocol — its purpose is speed **without** drift, so it deliberately narrows scope rather than widening it.

## Arguments

`$ARGUMENTS` is free text naming the issue and the section, e.g.:
- `02.10 seeder`
- `ISSUE-02.10-consumables-alchemical Testing`
- `consumables schema & migration`

Resolve the issue file by matching the number/slug against `issues/ISSUE-*.md`. Resolve the section by matching the section name against the `## Implementation Checklist` headings (case-insensitive, fuzzy). If either is ambiguous or missing, **ask the user** — do not guess.

## Procedure

1. **Read the whole issue file first.** You need the Objective, Constraints, and especially the **Expected Behavior Snapshots** — those are the source of truth for response shapes, status codes, and error messages.

2. **Open the Reference File Map files for this section** (from `CLAUDE.md` → "Reference File Map"). Read them as reference. Do NOT modify reference files unless the section explicitly targets them. The canonical module is `heritage`; the newest standalone example is `equipment` — mirror them.

3. **Execute ONLY this section's checkboxes.** Do not touch files outside the section's scope. Do not refactor unrelated code, fix unrelated bugs, or rename anything not listed. If a checkbox requires editing a file that belongs to a different section, STOP and flag it to the user (cross-section bleed) instead of silently doing it.

4. **Hard Rules override issue text.** If the issue contradicts a Hard Rule in `CLAUDE.md`, stop and ask before proceeding. Non-negotiable Hard Rules to keep in view for most sections:
   - CUID ids; standard timestamps (`createdAt`/`updatedAt`/`deletedAt?`).
   - Soft-delete only (`update({ data: { deletedAt } })`, never `prisma.x.delete()`). `get` by id does NOT filter `deletedAt`.
   - Reads use explicit `<entity>Select`; no `any`; errors flow as `ErrorResult` (never thrown from services).
   - Validate at the edge with `validateJSONSchemaObject<T>`.
   - Auth (Hard Rule #8): new modules → GET = `[Admin, Player]`, POST/PATCH/DELETE = `[Admin]`.
   - M:N FK arrays use the `Ids` suffix; `connect` on create, `set` on update.
   - FK-not-found is always 404, never 400.
   - Name-conflict via `findFirst` selecting `{ id, deletedAt }`; 409 only when `existing && !existing.deletedAt`.

5. **Schema & Migration is special (Hard Rule #14):** edit `prisma/schema.prisma` only. Do NOT run `npx prisma migrate dev` — STOP and tell the user to run it with the `--name` given in the checklist.

6. **Verify** (these are pre-allowed): after code/test sections, run `npx tsc --noEmit` and `npm test`. Report failures honestly with the output.

7. **Mark checkboxes `[x]`** in the issue file only after the corresponding code/test/doc is actually in place.

8. **When unsure, ask — don't assume.** See the "When You're Unsure — Ask, Don't Assume" section of `CLAUDE.md` for the exact questions that warrant a pause (auth scope, FK validation depth, soft-delete semantics, seed scope, cross-section bleed).

## Output

End with a short summary: which checkboxes you completed, any Hard-Rule conflicts or cross-section bleed you flagged, and the `tsc`/`test` result. If the section was Schema & Migration, end with the exact `npx prisma migrate dev --name ...` command for the user to run.
