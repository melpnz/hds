import fs from 'node:fs';
import {alphaBounds} from './visual-geometry.mjs';
const file=process.argv[2];if(!file)throw Error('Usage: asset-bounds.mjs <local.png>');
console.log(JSON.stringify({...alphaBounds(fs.readFileSync(file)),note:'Alpha bounds only; compare the rendered artwork, clipping and transform in paired screenshots.'},null,2));
