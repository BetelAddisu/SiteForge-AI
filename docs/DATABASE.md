# Database changes (Prisma Migrate)

Since 10 Dec 2026 every schema change is a migration file in `prisma/migrations/`. CI applies all of them to an empty Postgres and fails if `schema.prisma` has a change without a migration (job "database" in `.github/workflows/ci.yml`).

The live database (Supabase "SiteForge-AI") was baselined as `0_init`. `0_init` was generated from the schema, checked column by column against the live database (the only differences are harmless leftovers such as `now()` vs `CURRENT_TIMESTAMP`), and recorded in `_prisma_migrations` without being run.

## Making a change
1. Edit `prisma/schema.prisma`.
2. Create the migration against a local or throwaway Postgres:
   `npx prisma migrate dev --create-only --name <what_changed>`
   Or without a database: `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <throwaway db> --script > prisma/migrations/<timestamp>_<name>/migration.sql`.
3. Read the SQL. Commit it with the code that needs it.
4. Apply it to the live database, in one of two ways:
   - `npx prisma migrate deploy` with `DIRECT_URL` set (from your own computer); or
   - paste the output of `node scripts/db/record-migration.mjs <folder>` into the Supabase SQL editor. It runs the migration and records it, exactly like `migrate deploy`.

## The rule while previews share the production database
Branch previews use the same database as production. So a migration applied for a branch is live for production before the branch is merged. Until there's a separate preview database:
- Only **additive** changes before merge: new tables, new nullable columns, new indexes.
- **Removals and renames wait until after the merge.** The old code on `main` must keep working until the new code replaces it ("expand, then contract").
- Waiting for after-merge: dropping the unused tables `AIUsage`, `Asset` and `TemplateVersion`. The code no longer uses them.

## Row-level security
Every table in `public` has RLS on with no policies. The browser's anon key can't read anything; only the server (Prisma) can. New tables must do the same. Add `ALTER TABLE "<Table>" ENABLE ROW LEVEL SECURITY;` to their migration.
