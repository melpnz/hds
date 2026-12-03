import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
export function isMain(url,argv=process.argv[1]){
  if(!argv)return false;
  try{
    const normalize=p=>process.platform==='win32'?p.toLowerCase():p;
    return normalize(fs.realpathSync(fileURLToPath(url)))===normalize(fs.realpathSync(argv));
  }catch{return false;}
}
