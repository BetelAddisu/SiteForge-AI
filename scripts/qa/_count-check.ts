import { prisma } from '../../src/lib/prisma';

async function main() {
  const templates = await prisma.template.count();
  const kits = await prisma.templateKit.count();
  const sections = await prisma.templateSection.count();
  const complete = await prisma.template.count({ where: { importStatus: 'COMPLETE' } });
  const needsReview = await prisma.template.count({ where: { importStatus: 'NEEDS_REVIEW' } });
  const withImg = await prisma.template.count({ where: { previewImage: { not: null } } });
  console.log(JSON.stringify({ templates, kits, sections, complete, needsReview, withPreviewImage: withImg }));
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
