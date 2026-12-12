import React,{useEffect,useState} from 'react';
import {annotationsId,type ReviewNote,type ReviewSite,type ReviewWebsite} from '../../../src/annotations-context.ts';
import {AnnotationEditor,CodexHandoff,errorText,request} from './editor.tsx';
import './workspace.css';

const staff='/api/modules/'+annotationsId;
type Setup={websites:ReviewWebsite[];companies:{id:string;name:string}[];directoryUnavailable:boolean};
function WebsiteLinks({sites,saved}:{sites:ReviewSite[];saved:()=>void}){
  const [options,setOptions]=useState<Setup|null>(null),[origin,setOrigin]=useState(''),[company,setCompany]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const link=sites.find(s=>s.origin===origin);
  useEffect(()=>{
    let active=true;
    request<Setup>(staff+'/setup').then(data=>{if(active)setOptions(data);}).catch(e=>{if(active)setError(errorText(e));});
    return ()=>{active=false;};
  },[]);
  async function save(e:React.FormEvent){
    e.preventDefault();setBusy(true);setNotice('');setError('');
    try{await request(staff+'/setup',{origin,company:company||null,revision:link?.revision??0});saved();setNotice('Website access saved.');}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  return <section className="review-box panel"><h2>Website access</h2>
    {options?<form className="review-form" onSubmit={save}><label>Website<select required value={origin} onChange={e=>{
      setOrigin(e.target.value);setCompany(sites.find(s=>s.origin===e.target.value)?.company_id||'');setNotice('');
    }}><option value="">Choose a listed website</option>{options.websites.map(s=><option key={s.origin} value={s.origin}>{s.name} · {s.origin}</option>)}</select></label>
    <label>Customer portal access<select value={company} onChange={e=>setCompany(e.target.value)}><option value="">Staff only</option>
      {options.companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <p>Company contacts also need the “Annotate websites” permission.</p>
    {options.directoryUnavailable&&<p role="alert">The website directory is unavailable. You can still remove portal access from a linked website.</p>}
    <div><button className="primary" disabled={busy||!origin}>{busy?'Saving…':'Save website access'}</button></div></form>:!error&&<p role="status">Loading websites…</p>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </section>;
}

function Notes({endpoint,sites,isStaff,canWrite,refresh,locate}:{endpoint:string;sites:ReviewSite[];isStaff:boolean;canWrite:boolean;refresh:number;locate:(note:ReviewNote)=>void}){
  const [resolved,setResolved]=useState(false),[before,setBefore]=useState<number[]>([]),[tick,setTick]=useState(0);
  const [data,setData]=useState<{rows:ReviewNote[];next:number|null}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true,serial=0;
    async function load(){
      const seq=++serial;
      try{
        const query=new URLSearchParams({resolved:resolved?'1':'0'});if(before.length)query.set('before',String(before.at(-1)));
        const result=await request<{rows:ReviewNote[];next:number|null}>(endpoint+'?'+query);
        if(active&&seq===serial){setData(result);setError('');}
      }catch(e){if(active&&seq===serial){setData(null);setError(errorText(e));}}
    }
    void load();
    const polling=()=>{if(document.visibilityState==='visible')void load();};
    const timer=setInterval(polling,30000);addEventListener('focus',polling);
    return ()=>{active=false;clearInterval(timer);removeEventListener('focus',polling);};
  },[endpoint,before,resolved,tick,refresh]);
  async function status(note:ReviewNote){
    setBusy(true);setError('');
    try{await request(staff+'/sites/'+note.site_id+'/notes/'+note.id,{resolved:!note.resolved});setTick(n=>n+1);window.dispatchEvent(new Event('vitris-annotations-updated'));}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  return <section className="review-notes"><div className="review-bar"><h2>{isStaff?'Review inbox':'Company annotations'}</h2><div className="review-actions">
    <select aria-label="Annotation status" value={resolved?'resolved':'open'} onChange={e=>{setData(null);setBefore([]);setResolved(e.target.value==='resolved');}}>
      <option value="open">Open</option><option value="resolved">Resolved</option></select>
    <button className="secondary" onClick={()=>setTick(n=>n+1)}>Refresh</button></div></div>
    {error&&<p className="alert" role="alert">{error}</p>}{!error&&!data&&<p role="status">Loading annotations…</p>}
    {data&&!data.rows.length&&<p className="panel review-box">No {resolved?'resolved':'open'} annotations{before.length?' on this page':''}.</p>}
    {data?.rows.map(note=>{
      const site=sites.find(s=>s.id===note.site_id);if(!site)return null;
      return <article key={note.id} className="panel review-box review-note"><header><strong>{site.name}</strong><time dateTime={new Date(note.created*1000).toISOString()}>{new Date(note.created*1000).toLocaleString()}</time></header>
        <p className="review-comment">{note.comment}</p>
        <a href={site.origin+note.path} rel="noreferrer" target="_blank">{note.path} ↗</a>
        {note.anchor&&<div className="review-selection"><strong>{note.anchor.tag} · {note.anchor.width} × {note.anchor.height}</strong><code>{note.anchor.selector}</code>{note.anchor.text&&<span>{note.anchor.text}</span>}</div>}
        <small>{note.author_name} · {note.author_type==='customer'?'Client':'Staff'}</small>
        <button className="text-button" onClick={()=>locate(note)}>Show on website</button>
        {isStaff&&<CodexHandoff note={note} site={site}/>}
        {isStaff&&canWrite&&<button className="text-button" disabled={busy} onClick={()=>status(note)}>{note.resolved?'Reopen annotation':'Mark resolved'}</button>}
      </article>;
    })}
    {data&&<div className="review-actions">{before.length>0&&<button className="secondary" onClick={()=>{setData(null);setBefore(b=>b.slice(0,-1));}}>Newer annotations</button>}
      {data.next!==null&&<button className="secondary" onClick={()=>{setData(null);setBefore(b=>[...b,data.next!]);}}>Older annotations</button>}</div>}
  </section>;
}

export default function Annotations({company,canWrite=true,owner=false}:{company?:string;canWrite?:boolean;owner?:boolean}){
  const endpoint=company?'/api/customer/companies/'+encodeURIComponent(company)+'/modules/'+annotationsId:staff;
  const [sites,setSites]=useState<ReviewSite[]|null>(null),[selected,setSelected]=useState(''),[setup,setSetup]=useState(false);
  const [refresh,setRefresh]=useState(0),[listRevision,setListRevision]=useState(0),[error,setError]=useState('');
  const [focusNote,setFocusNote]=useState<ReviewNote|null>(null);
  useEffect(()=>{
    let active=true;
    request<{sites:ReviewSite[]}>(endpoint).then(value=>{if(active){setSites(value.sites);setError('');}}).catch(e=>{if(active){setSites(null);setError(errorText(e));}});
    return ()=>{active=false;};
  },[endpoint,listRevision]);
  const site=sites?.find(s=>s.id===selected)??(company?sites?.[0]:undefined);
  const siteEndpoint=site?endpoint+'/sites/'+site.id:null;
  return <section className="review-workspace"><header className="review-bar"><div>{company?<h2>Website annotations</h2>:<h1>Website annotations</h1>}</div>
    {owner&&<button className="secondary" aria-expanded={setup} onClick={()=>setSetup(!setup)}>{setup?'Close setup':'Manage websites'}</button>}</header>
    {error&&<p role="alert" className="alert">{error} <button className="text-button" onClick={()=>setListRevision(n=>n+1)}>Retry</button></p>}
    {!sites&&!error&&<p role="status">Loading review workspace…</p>}
    {sites&&<>
      {owner&&setup&&<WebsiteLinks sites={sites} saved={()=>setListRevision(n=>n+1)}/>}
      {!sites.length?<p className="panel review-box">{owner?'Choose Manage websites to link your first website.':'No websites have been linked for review.'}</p>:<>
        <label className="review-website">Website<select value={site?.id||''} onChange={e=>{setFocusNote(null);setSelected(e.target.value);}}>
          {!company&&<option value="">All websites · inbox</option>}{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {site&&siteEndpoint&&<AnnotationEditor key={site.id} site={site} endpoint={siteEndpoint} canWrite={canWrite} focusNote={focusNote} saved={()=>setRefresh(n=>n+1)}/>}
        <Notes key={siteEndpoint||endpoint} endpoint={siteEndpoint?siteEndpoint+'/notes':endpoint+'/inbox'} sites={sites} isStaff={!company} canWrite={canWrite} refresh={refresh}
          locate={note=>{setSelected(note.site_id);setFocusNote({...note});}}/>
      </>}
    </>}
  </section>;
}
