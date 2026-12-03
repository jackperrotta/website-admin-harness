import {access} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,isAbsolute,relative,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function buildAdminUi(root:string,out:string) {
  const output=resolve(root,out),within=relative(root,output);
  if(!within||within==='..'||within.startsWith('..\\')||within.startsWith('../')||isAbsolute(within))throw Error('Choose a bundle output directory inside the installation.');
  const ui=join(root,'ui');
  try{await access(join(ui,'index.html'));}catch{throw Error('Create ui/index.html and its module entry before building admin UI.');}
  const installRequire=createRequire(join(root,'package.json'));
  let viteEntry:string;
  try{
    const vitePackage=installRequire.resolve('vite/package.json');
    viteEntry=join(resolve(vitePackage,'..'),'dist','node','index.js');
  }catch{throw Error('Install Vite as a dev dependency in this installation to build custom admin screens.');}
  const {build}=await import(pathToFileURL(viteEntry).href) as typeof import('vite');
  await build({root:ui,configFile:false,base:'/',resolve:{dedupe:['react','react-dom']},esbuild:{jsx:'automatic'},
    build:{outDir:output,emptyOutDir:false}});
}
