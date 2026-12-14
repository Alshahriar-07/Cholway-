import fs from 'node:fs';

const source = new URL('../public/data/transit.json', import.meta.url);
const target = new URL('../server/data/transit.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(source, 'utf8'));

if (!Array.isArray(data.routes) || !Array.isArray(data.stops)) {
  console.error('Source dataset is not valid');
  process.exit(1);
}

fs.writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Synced ${data.routes.length} routes and ${data.stops.length} stops to server/data/transit.json`);
