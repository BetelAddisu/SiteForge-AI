import { POST } from '../../src/app/api/templates/import/route';

async function main() {
  const response = await POST(new Request('http://localhost/api/templates/import', { method: 'POST' }));
  const body = await response.text();
  console.log('HTTP', response.status);
  console.log(body);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
