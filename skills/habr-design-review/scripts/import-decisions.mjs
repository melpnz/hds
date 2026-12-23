// Переносит решения из копии отчёта, скачанной кнопкой «Скачать с моими решениями» (отчёт открыт как файл, без сервера),
// в папку прогона: <run>/decisions.json и report.html с решениями внутри — как будто дизайнер работал через serve-report.
// node scripts/import-decisions.mjs <скачанный.html> <run>
// По каждой находке побеждает более свежее решение (поле at). Чужой отчёт (другой runId) не принимается.
import fs from 'node:fs';
import path from 'node:path';
import {readJSON} from './json-io.mjs';
import {embedDecisions,withReportLock,writeAtomicSync} from './report-commit.mjs';
import {reportContentRevision} from './feedback-state.mjs';

const [src,runArg]=process.argv.slice(2);
if(!src||!runArg){console.error('usage: import-decisions.mjs <downloaded.html> <run>');process.exit(1)}
const run=path.resolve(runArg),html=fs.readFileSync(src,'utf8');
const TAG='<script type="application/json" id="decisions">',i=html.indexOf(TAG),j=html.indexOf('</script>',i);
if(i<0||j<0)throw Error('В файле нет блока решений — это не отчёт дизайн-ревью');
const incoming=JSON.parse(html.slice(i+TAG.length,j)||'{}');
const findings=readJSON(path.join(run,'findings.json'));
const runId=findings.meta?.runId,fileRun=(html.match(/<meta name="design-review-run" content="([^"]*)">/)||[])[1];
if(runId&&fileRun&&fileRun!==runId)throw Error(`Отчёт от другого прогона (${fileRun}), а папка — ${runId}`);
const ids=new Set(findings.findings.map(f=>f.id)),unknown=Object.keys(incoming).filter(k=>!k.startsWith('__')&&!k.startsWith('M-')&&!ids.has(k));
if(unknown.length>Object.keys(incoming).length/2)throw Error('Большая часть решений не относится к находкам этого прогона: '+unknown.slice(0,5).join(', '));

await withReportLock(run,async()=>{
  const decFile=path.join(run,'decisions.json'),prev=fs.existsSync(decFile)?readJSON(decFile):{},merged={...(prev.decisions||{})};
  let taken=0;for(const [id,d] of Object.entries(incoming))if(!merged[id]||(d?.at||'')>(merged[id]?.at||'')){merged[id]=d;taken++}
  const savedAt=new Date().toISOString();
  writeAtomicSync(decFile,JSON.stringify({...prev,savedAt,revision:(prev.revision||0)+1,contentRevision:reportContentRevision(run),importedFrom:path.basename(src),decisions:merged},null,1));
  const report=path.join(run,'report.html');if(fs.existsSync(report))writeAtomicSync(report,embedDecisions(fs.readFileSync(report,'utf8'),merged));
  const verdicts=Object.entries(merged).filter(([k,d])=>!k.startsWith('__')&&d?.v&&!d.auto).length;
  console.log(`Принято решений: ${taken} из ${Object.keys(incoming).length}; всего с вердиктом: ${verdicts}. Записано: ${decFile}`);
  if(unknown.length)console.log('⚠ нет таких находок в прогоне: '+unknown.join(', '));
});
