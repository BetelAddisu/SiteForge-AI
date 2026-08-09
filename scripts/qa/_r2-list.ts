import { listFiles } from '../../src/lib/storage/r2';

async function main() {
  const files = await listFiles('');
  const zips = files.filter((f) => f.endsWith('.zip'));
  console.log(`Total objects: ${files.length}`);
  console.log(`ZIP files: ${zips.length}`);
  console.log('First 10 ZIPs:', zips.slice(0, 10));
  console.log('Last 5 ZIPs:', zips.slice(-5));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
