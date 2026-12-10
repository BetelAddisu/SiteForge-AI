/** GET /api/usage → { rows, unlimited, maxProjects, projects }: the signed-in user's last 24 hours. */
import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/server';
import { prisma } from '@/lib/prisma';
import { DEFAULT_MAX_PROJECTS, readLimits, usageRows } from '@/lib/usage/limits';
import { usageSummary } from '@/lib/usage/store';

export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  const [used, projects] = await Promise.all([usageSummary(auth.appUser.id), prisma.project.count({ where: { userId: auth.appUser.id } })]);
  return NextResponse.json({
    rows: usageRows(used, readLimits()),
    unlimited: auth.isAdmin,
    projects,
    maxProjects: Number(process.env.MAX_PROJECTS_PER_USER) || DEFAULT_MAX_PROJECTS,
  });
}
