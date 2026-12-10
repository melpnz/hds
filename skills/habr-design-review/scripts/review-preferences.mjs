import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {isMain} from './cli-main.mjs';
import {readJSON} from './json-io.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const roles=['developer','designer','other'];
export function preferencesFile(stateDir){
  if(stateDir)return path.resolve(stateDir,'preferences.json');
  const parent=path.dirname(path.dirname(fs.realpathSync(skill)));
  // Общий дом агентов: D:\.agent (до 2026-12-08) или D:\agent-sync — папка, где рядом лежат apps и skills.
  const isAgentRoot=dir=>['.agent','agent-sync'].includes(path.basename(dir))||(fs.existsSync(path.join(dir,'apps'))&&fs.existsSync(path.join(dir,'skills')));
  const agentRoot=process.env.AGENT_HOME||(isAgentRoot(parent)?parent:null);
  const base=agentRoot?path.join(agentRoot,'apps','habr-design-review'):osStateDir();
  return path.join(base,'preferences.json');
}
const osStateDir=()=>process.platform==='win32'?path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'habr-design-review'):path.join(process.env.XDG_STATE_HOME||path.join(os.homedir(),'.local','state'),'habr-design-review');
const validPref=p=>roles.includes(p?.audience)&&p?.schema==='design-review-preferences/1';
// Прежнее место настроек: если основного файла ещё нет, взять выбор оттуда и перенести, а не спрашивать роль заново.
function legacyPreferences(file){
  const old=path.join(osStateDir(),'preferences.json');
  if(path.resolve(old).toLowerCase()===path.resolve(file).toLowerCase()||!fs.existsSync(old))return null;
  try{const p=readJSON(old);return validPref(p)?{p,old}:null}catch{return null}
}
function outsideSkill(file){
  let target=path.resolve(file),suffix=[];
  while(!fs.existsSync(target)){suffix.unshift(path.basename(target));const next=path.dirname(target);if(next===target)break;target=next}
  target=path.resolve(fs.realpathSync(target),...suffix).toLowerCase();const root=fs.realpathSync(skill).toLowerCase();
  if(target===root||target.startsWith(root+path.sep))throw Error('Preferences must be outside the skill directory');
}
export function getPreferences(stateDir){
  const file=preferencesFile(stateDir);
  try{outsideSkill(file);if(!fs.existsSync(file)){const legacy=stateDir?null:legacyPreferences(file);if(!legacy)return {status:'needs-role',file};let migrated=false;try{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,JSON.stringify(legacy.p,null,2),{mode:0o600});migrated=true}catch{}return {status:'found',audience:legacy.p.audience,file:migrated?file:legacy.old,migratedFrom:legacy.old}}const p=readJSON(file);return validPref(p)?{status:'found',audience:p.audience,file}:{status:'needs-role',file,reason:'invalid-or-empty'}}catch(e){return {status:'unavailable',file,reason:e.code||'cannot-read'}}
}
export function setPreferences(audience,stateDir){
  if(audience!==null&&!roles.includes(audience))throw Error('Audience must be developer, designer or other');
  const file=preferencesFile(stateDir);outsideSkill(file);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const value={schema:'design-review-preferences/1',audience,updatedAt:new Date().toISOString()},tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(value,null,2),{mode:0o600});fs.renameSync(tmp,file);return {status:audience?'saved':'cleared',audience,file};
}
export function applyPreferences(run,{audience,stateDir}={}){
  if(audience!==undefined&&!roles.includes(audience))throw Error('Invalid audience');
  const file=path.resolve(run,'review-config.json');
  outsideSkill(file);
  const config=fs.existsSync(file)?readJSON(file):{};
  if(config.audience!==undefined&&!roles.includes(config.audience))throw Error('Invalid review-config audience');
  const pref=getPreferences(stateDir),role=audience??config.audience??pref.audience;
  if(!role)return {...pref,status:pref.status==='unavailable'?'unavailable':'needs-role'};
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({...config,schema:'design-review-config/1',audience:role},null,2));
  return {status:'applied',audience:role,source:audience?'explicit':config.audience?'run':'preferences',configFile:file,preferencesFile:pref.file};
}
if(isMain(import.meta.url)){
  const args=process.argv.slice(2),at=args.indexOf('--state-dir'),stateDir=at>=0?args[at+1]:undefined;
  const roleAt=args.indexOf('--audience');
  try{
    if(at>=0&&(!stateDir||stateDir.startsWith('--')))throw Error('--state-dir needs a path');
    if(roleAt>=0&&(!args[roleAt+1]||args[roleAt+1].startsWith('--')))throw Error('--audience needs a role');
    let result;
    if(args[0]==='get')result=getPreferences(stateDir);
    else if(args[0]==='set')result=setPreferences(args[1],stateDir);
    else if(args[0]==='clear')result=setPreferences(null,stateDir);
    else if(args[0]==='apply'&&args[1]&&!args[1].startsWith('--'))result=applyPreferences(args[1],{audience:roleAt>=0?args[roleAt+1]:undefined,stateDir});
    else throw Error('Usage: review-preferences.mjs get|set <role>|clear|apply <run> [--audience <role>] [--state-dir <dir>]');
    console.log(JSON.stringify(result));
  }catch(e){console.error(JSON.stringify({status:'unavailable',reason:e.message}));process.exitCode=1}
}
