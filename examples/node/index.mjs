// Run from the repo root after `npm ci && npm run build:node`:  node examples/node/index.mjs
// In your own project: npm i @warlockcode/wartools-ai  and import from '@warlockcode/wartools-ai'.
import { WarTools } from '../../packages/node/dist/esm/index.js';

const kit = WarTools.create({ preset: 'minimal' });
const res = await kit.execute('time.now', { timezone: 'UTC' });
console.log(JSON.stringify(res));
