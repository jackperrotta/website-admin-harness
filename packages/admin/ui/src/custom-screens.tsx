import React from 'react';
import {coreSections,isObject,type BootstrapResponse,userCan} from '../../../contracts/src/index.ts';
import type {AdminScreenProps,AdminScreenRequest,AdminShellOptions} from './screen-types.ts';

const reserved = new Set<string>([...coreSections,'work-queue','scheduling','webmaster','search-console','jobber','chatgpt-business',
  'email-campaigns','client-portfolio','client-onboarding','billing','account-billing','website-annotations','customers','webmaster-pairing','webmaster-sso','webmaster-sso-authorize']);
type Screens=Map<string,React.LazyExoticComponent<React.ComponentType<AdminScreenProps>>>;

export function registerScreens(options:AdminShellOptions):Screens {
  const screens:Screens=new Map();
  for(const screen of options.screens??[]){
    if(!/^[a-z][a-z0-9-]{0,99}$/.test(screen.id)||reserved.has(screen.id)||screens.has(screen.id)
      ||!options.moduleIds?.includes(screen.id)||typeof screen.load!=='function')throw Error('Invalid, reserved, duplicate or unregistered admin screen: '+screen.id);
    screens.set(screen.id,React.lazy(screen.load));
  }
  return screens;
}

class ScreenBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<section className="panel"><p role="alert">This screen could not open.</p><button onClick={()=>location.reload()}>Reload workspace</button></section>:this.props.children;}
}

export function CustomScreen({screens,boot,id,query}:{screens:Screens;boot:BootstrapResponse;id:string;query:string}){
  const module=boot.modules.find(entry=>entry.id===id),Screen=screens.get(id);
  if(!module||!boot.user||!Screen)return null;
  const request=async <T,>(path='',options:AdminScreenRequest={}):Promise<T>=>{
    const prefix='/api/modules/'+id;
    if(path.startsWith('/')||path.includes('\\')||path.includes('#'))throw Error('Use a relative module API path.');
    const url=new URL(prefix+(path.startsWith('?')?path:path?'/' + path:''),location.origin);
    if(url.origin!==location.origin||url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))throw Error('The API path is outside this module.');
    const response=await fetch(url,{method:options.method??(options.json===undefined?'GET':'POST'),credentials:'same-origin',redirect:'error',
      signal:options.signal,...(options.json===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(options.json)})});
    const data=await response.json();
    if(!response.ok)throw Error(isObject(data)&&typeof data.error==='string'?data.error:'The module request failed.');
    return data as T;
  };
  return <ScreenBoundary key={id}><React.Suspense fallback={<p role="status">Loading {module.label}…</p>}>
    <Screen module={module} theme={boot.theme||boot.manifest.theme||null} query={new URLSearchParams(query)} can={value=>userCan(boot.user!,value)}
      navigate={values=>{const search=values?.toString();location.hash=id+(search?'?'+search:'');}} request={request}/>
  </React.Suspense></ScreenBoundary>;
}
