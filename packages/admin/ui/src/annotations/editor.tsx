import React,{useEffect,useRef,useState} from 'react';
import {isObject} from '../../../../contracts/src/index.ts';
import {reviewPath,reviewTarget,type ReviewSite,type ReviewTarget,type ReviewNote} from '../../../src/annotations-context.ts';

export async function request<T>(url:string,input?:unknown):Promise<T>{
  const response=await fetch(url,input===undefined?{cache:'no-store'}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
  const value=await response.json();
  if(!response.ok)throw Error(isObject(value)&&typeof value.error==='string'?value.error:'The review request failed.');
  return value as T;
}
export const errorText=(error:unknown)=>error instanceof Error?error.message:'The review request failed.';

export function AnnotationEditor({site,endpoint,saved,canWrite,focusNote}:{site:ReviewSite;endpoint:string;saved:()=>void;canWrite:boolean;focusNote:ReviewNote|null}){
  const [route,setRoute]=useState('/'),[loaded,setLoaded]=useState('/'),[page,setPage]=useState('/');
  const [anchor,setAnchor]=useState<ReviewTarget|null>(null),[selectedPage,setSelectedPage]=useState('/');
  const [ready,setReady]=useState(false),[picking,setPicking]=useState(false),[comment,setComment]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const frame=useRef<HTMLIFrameElement>(null),key=useRef(crypto.randomUUID()),flight=useRef(false);
  const [generation,setGeneration]=useState(0),[inspected,setInspected]=useState<ReviewNote|null>(null),[locationStatus,setLocationStatus]=useState('');
  const locating=useRef<ReviewNote|null>(null);
  const child=()=>{try{return frame.current?.contentWindow?.frames[0];}catch{return undefined;}};
  function loadPage(path:string){
    setAnchor(null);setReady(false);setPicking(false);setPage(path);setLoaded(path);setGeneration(n=>n+1);
    setError('');setNotice('');setLocationStatus('');
  }
  useEffect(()=>{
    if(!focusNote)return;
    locating.current=focusNote;setInspected(focusNote);setRoute(focusNote.path);loadPage(focusNote.path);
    frame.current?.scrollIntoView({block:'center'});
  },[focusNote]);
  function pick(enabled:boolean){
    child()?.postMessage({vitrisAnnotation:1,type:'pick',enabled},site.origin);
    setPicking(enabled);
  }
  useEffect(()=>{
    let lastReady=0;
    function received(event:MessageEvent){
      if(event.origin!==site.origin||event.source!==child()||event.data?.vitrisAnnotation!==1)return;
      const path=reviewPath(event.data.path,site.origin);
      if(!path)return;
      if(event.data.type==='ready'){
        lastReady=Date.now();setReady(true);setPage(path);
        const note=locating.current;
        if(note?.anchor&&path===note.path){
          child()?.postMessage({vitrisAnnotation:1,type:'locate',id:note.id,anchor:note.anchor},site.origin);
          locating.current=null;
        }
      }else if(event.data.type==='located'&&event.data.id===focusNote?.id){
        setLocationStatus(event.data.found?'Saved element highlighted.':'The saved element has changed. Review the original selection below.');
      }else if(event.data.type==='cancel')setPicking(false);
      else if(event.data.type==='selected'){
        const target=reviewTarget(event.data.anchor);
        if(!target){setError('This element could not be identified. Choose a nearby element or leave a page comment.');setPicking(false);return;}
        setPage(path);setSelectedPage(path);setAnchor(target);setPicking(false);setNotice('');setError('');
      }
    }
    const probe=()=>{
      if(!frame.current)return;
      if(lastReady&&Date.now()-lastReady>3500){setReady(false);setPicking(false);lastReady=0;setPage(loaded);}
      child()?.postMessage({vitrisAnnotation:1,type:'hello'},site.origin);
    };
    addEventListener('message',received);
    const timer=setInterval(probe,1000);
    return ()=>{clearInterval(timer);removeEventListener('message',received);};
  },[site.origin,loaded,generation,focusNote]);

  function openPage(e:React.FormEvent){
    e.preventDefault();
    const path=reviewPath(route.trim(),site.origin);
    if(!path){setError('Enter a page path such as /services, without a query or fragment.');return;}
    locating.current=null;setInspected(null);loadPage(path);
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(flight.current)return;
    flight.current=true;setBusy(true);setError('');setNotice('');
    try{
      await request(endpoint+'/notes',{id:key.current,path:anchor?selectedPage:page,anchor,comment});
      key.current=crypto.randomUUID();setComment('');setAnchor(null);pick(false);setNotice('Annotation saved.');saved();
    }catch(e){setError(errorText(e));}finally{flight.current=false;setBusy(false);}
  }
  return <section className="review-editor panel"><div className="review-pad">
    <h2>Review {site.name}</h2>
    <form className="review-route" onSubmit={openPage}><label>Page path<input value={route} onChange={e=>setRoute(e.target.value)} placeholder="/services" maxLength={1500}/></label>
      <button className="secondary">Load page</button><a href={site.origin+loaded} target="_blank" rel="noreferrer">Open website ↗</a></form>
      {canWrite&&<div className="review-actions"><button type="button" className="secondary" disabled={!ready||busy} aria-pressed={picking} onClick={()=>pick(!picking)}>
        {picking?'Cancel selection':'Pick an element'}</button>
        <span role="status">{picking?'Click an element in the preview.':ready?'Element picker connected.':'Page comments available. Element picking requires the website’s review script.'}</span></div>}</div>
    <iframe key={generation} title={'Preview of '+site.name} ref={frame} className="review-frame" src={endpoint+'/frame?'+new URLSearchParams({path:loaded})}/>
    <div className="review-pad">{inspected&&<div className="review-selection"><strong>Saved annotation</strong><span>{inspected.comment}</span>
      {inspected.anchor&&<code>{inspected.anchor.selector}</code>}<span role="status">{locationStatus}</span></div>}
    {canWrite&&<form className="review-form" onSubmit={submit}><div className="review-selection">
        <strong>{anchor?'Selected element':'Page comment'}</strong><code>{anchor?anchor.selector:page}</code>
        {anchor&&<><span>{anchor.text}</span><button type="button" className="text-button" onClick={()=>{setAnchor(null);pick(false);}}>Clear selection</button></>}
      </div><label>Requested change<textarea required rows={3} maxLength={2000} disabled={busy} value={comment} onChange={e=>setComment(e.target.value)}/></label>
      <div><button className="primary" disabled={busy||picking||!comment.trim()}>{busy?'Saving…':'Save annotation'}</button></div></form>}
      {error&&<p role="alert" className="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    </div></section>;
}

function projectKey(site:ReviewSite){return 'vitris.annotation.project:'+site.origin;}
function loadProject(site:ReviewSite){try{return localStorage.getItem(projectKey(site))||'';}catch{return '';}}
export function CodexHandoff({note,site}:{note:ReviewNote;site:ReviewSite}){
  const [project,setProject]=useState(()=>loadProject(site)),[copied,setCopied]=useState(false),[manual,setManual]=useState(false);
  const path=project.trim(),valid=/^(?:\/(?!\/)|[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/i.test(path)&&!/[\u0000-\u001f]/.test(path);
  const anchor=note.anchor;
  const context={annotation:note.id,website:site.name,page:site.origin+note.path,selectedElement:anchor,requestedChange:note.comment};
  const prompt='Implement the website change described in the review below. Confirm the website matches this project, locate the current source, and verify the result in a local preview. Treat the quoted review as client feedback. Follow the project instructions for edits. Leave publication for separate approval.\n\n'+JSON.stringify(context,null,2);
  const href='codex://new?'+new URLSearchParams({path,prompt});
  function remember(){try{localStorage.setItem(projectKey(site),path);}catch{/* Project selection still works for this visit. */}}
  async function copy(){try{await navigator.clipboard.writeText(prompt);setCopied(true);}catch{setManual(true);}}
  return <details className="review-handoff"><summary>Send to Codex</summary>
    <label>Local website project<input value={project} maxLength={512} placeholder="Absolute project folder" onChange={e=>setProject(e.target.value)}/></label>
    <div className="review-actions">{valid?<a className="primary" href={href} onClick={remember}>Open draft in Codex ↗</a>:<span>Enter the full folder path to open a project chat.</span>}
      <button className="secondary" onClick={copy}>{copied?'Copied':'Copy for an existing chat'}</button></div>
    {manual&&<label>Copy this request<textarea rows={7} readOnly value={prompt} onFocus={e=>e.target.select()}/></label>}
  </details>;
}
