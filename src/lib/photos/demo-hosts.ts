/**
 * Which picture hosts belong to template kits (their demo pictures), so "Use these photos" can
 * replace those and leave pictures the user added or copied alone. Checked against the section
 * JSON in the template library, inside the database (only the matching host names come back).
 */
import { prisma } from '../prisma';

const MAX_HOSTS = 40;
const cache = new Map<string, { demo: boolean; at: number }>();
const TTL = 30 * 60_000;

export async function kitDemoHosts(hosts: string[]): Promise<Set<string>> {
  const now = Date.now();
  const clean = [...new Set(hosts.map((h) => h.toLowerCase()).filter((h) => /^[a-z0-9.-]{1,253}$/.test(h)))].slice(0, MAX_HOSTS);
  const unknown = clean.filter((h) => !(cache.get(h) && now - cache.get(h)!.at < TTL));
  if (unknown.length) {
    // One pass over the library; strpos is a plain substring test (no pattern characters to escape).
    const rows = await prisma.$queryRaw<{ host: string }[]>`
      SELECT DISTINCT h.host
      FROM "TemplateSection" s
      CROSS JOIN LATERAL (SELECT s.content::text AS t) c
      CROSS JOIN unnest(${unknown}::text[]) AS h(host)
      WHERE strpos(c.t, '://' || h.host || '/') > 0`;
    const found = new Set(rows.map((r) => r.host));
    for (const h of unknown) cache.set(h, { demo: found.has(h), at: now });
  }
  return new Set(clean.filter((h) => cache.get(h)?.demo));
}
