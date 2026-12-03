import fs from 'node:fs';import path from 'node:path';
import {readJSON} from './json-io.mjs';
const within=(file,dir)=>{const rel=path.relative(fs.realpathSync(dir),file);return rel===''||!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)};
export function captureAccess({mode='public',credentialsFile,url,skillDir,outDir}){
  const target=new URL(url);
  if(target.username||target.password)throw Error('Do not put credentials in URLs; use a separate credentials file');
  if(!['public','cisco','basic'].includes(mode))throw Error('access must be public, cisco or basic');
  if(mode!=='basic'){
    if(credentialsFile)throw Error('A credentials file is only valid with --access basic');
    return {mode,contextOptions:{}};
  }
  if(!credentialsFile)throw Error('Basic access requires --http-credentials-file outside the skill and review output');
  const file=fs.realpathSync(credentialsFile);
  if(within(file,skillDir)||within(file,outDir))throw Error('Keep credentials outside the skill and review output');
  let value;try{value=readJSON(file)}catch{throw Error('Cannot read Basic credentials JSON; contents are not logged')}
  const c=value.httpCredentials||value;
  if(typeof c.username!=='string'||!c.username||typeof c.password!=='string')throw Error('Credentials file must contain username and password strings');
  // Restricted to the requested origin, never written to a capture/report/profile.
  return {mode,contextOptions:{httpCredentials:{username:c.username,password:c.password,origin:target.origin}}};
}
