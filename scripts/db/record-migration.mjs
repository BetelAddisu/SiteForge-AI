#!/usr/bin/env node
/**
 * Prints the SQL that applies one Prisma migration AND records it in _prisma_migrations, exactly as
 * `prisma migrate deploy` would. Use it when the migration is applied through the Supabase SQL editor
 * or MCP instead of `prisma migrate deploy` (see docs/DATABASE.md).
 *   node scripts/db/record-migration.mjs 20261210_usage_limits            → apply + record
 *   node scripts/db/record-migration.mjs 0_init --record-only               → record only (baseline)
 */
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';

const [name, flag] = process.argv.slice(2);
if (!name || !/^[\w-]+$/.test(name)) { console.error('usage: record-migration.mjs <migration_folder> [--record-only]'); process.exit(1); }
const sql = readFileSync(`prisma/migrations/${name}/migration.sql`, 'utf8');
const checksum = createHash('sha256').update(sql).digest('hex');
const table = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL, "checksum" VARCHAR(64) NOT NULL, "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL, "logs" TEXT, "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(), "applied_steps_count" INTEGER NOT NULL DEFAULT 0);
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;`;
const record = `INSERT INTO "_prisma_migrations" ("id","checksum","finished_at","migration_name","started_at","applied_steps_count")
SELECT '${randomUUID()}', '${checksum}', now(), '${name}', now(), 1
WHERE NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = '${name}' AND "rolled_back_at" IS NULL);`;
console.log(['-- ' + name, table, flag === '--record-only' ? '' : sql, record].filter(Boolean).join('\n\n'));
