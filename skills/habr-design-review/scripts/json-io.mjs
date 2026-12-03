import fs from 'node:fs';
export const parseJSON=text=>JSON.parse(String(text).replace(/^\uFEFF/,''));
export const readJSON=file=>parseJSON(fs.readFileSync(file,'utf8'));
