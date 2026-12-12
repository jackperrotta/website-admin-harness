import React,{useEffect,useRef,useState} from 'react';
import {isObject,userCan,type CustomerCompany,type CustomerMembership,type CustomerPermission,type CustomerPrincipal,type Permission,type User} from '../../../contracts/src/index.ts';
import type {CustomerInvoice} from '../../../contracts/src/stripe-billing.ts';
import './customers.css';

const Annotations=React.lazy(()=>import('./annotations/workspace.tsx'));
const staff='/api/modules/customers',portal='/api/customer';
const names:Record<CustomerPermission,string>={'artwork:upload':'Upload artwork','invoices:read':'View invoices','invoices:pay':'Pay invoices','annotations:create':'Annotate websites'};
const staffNames:Partial<Record<Permission,string>>={'customer-companies:read':'View companies','customer-contacts:manage':'Manage company contacts',
  'billing:invoices:read':'View staff invoices','billing:invoices:write':'Draft and finalize invoices','billing:invoices:send':'Send invoices'};
const message=(error:unknown)=>error instanceof Error?error.message:'The request failed.';
async function response<T>(result:Response):Promise<T>{
  const data=await result.json();
  if(!result.ok)throw Error(isObject(data)&&typeof data.error==='string'?data.error:'The request failed.');
  return data as T;
}
async function request<T>(path:string,data?:unknown){
  return response<T>(await fetch(path,data===undefined?undefined:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}));
}
const money=(amount:number,currency:string)=>{
  const format=new Intl.NumberFormat(undefined,{style:'currency',currency});
  const decimals=['ISK','UGX'].includes(currency.toUpperCase())?2:format.resolvedOptions().maximumFractionDigits??2;
  return format.format(amount/10**decimals);
};

function useAction(){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const flight=useRef(false);
  async function run(action:()=>Promise<unknown>,success=''){
    if(flight.current)return;
    flight.current=true;setBusy(true);setError('');setNotice('');
    try{await action();setNotice(success);}catch(e){setError(message(e));}finally{flight.current=false;setBusy(false);}
  }
  return {busy,error,notice,run};
}
function Feedback({error,notice}:{error:string;notice?:string}){
  return <>{error&&<p className="alert" role="alert">{error}</p>}{notice&&<p className="success" role="status">{notice}</p>}</>;
}
function GrantChoices({available,grants,change}:{available:CustomerPermission[];grants:CustomerPermission[];change:(grants:CustomerPermission[])=>void}){
  return <fieldset className="customer-grants"><legend>Company permissions</legend>{available.length?available.map(grant=>
    <label key={grant}><input type="checkbox" checked={grants.includes(grant)} onChange={e=>change(e.target.checked?[...grants,grant]:grants.filter(value=>value!==grant))}/>{names[grant]}</label>
  ):<p className="muted">No customer actions are enabled for this installation.</p>}</fieldset>;
}
type CompanyDetail={company:CustomerCompany;mailReady:boolean;permissions:CustomerPermission[];
  members:{id:string;email:string;grants:CustomerPermission[];active:number}[];
  invitations:{id:string;email:string;grants:CustomerPermission[];status:string;delivery:string}[];
  artwork:{id:string;name:string;mime:string;bytes:number}[]};
export function CompanyContacts({id,canManage}:{id:string;canManage:boolean}){
  const [detail,setDetail]=useState<CompanyDetail|null>(null),[error,setError]=useState(''),[email,setEmail]=useState(''),[grants,setGrants]=useState<CustomerPermission[]>([]);
  const action=useAction(),endpoint=`${staff}/${encodeURIComponent(id)}`;
  const refresh=()=>request<CompanyDetail>(endpoint).then(setDetail);
  useEffect(()=>{
    let active=true;
    request<CompanyDetail>(endpoint).then(value=>{if(active)setDetail(value);}).catch(e=>{if(active)setError(message(e));});
    return ()=>{active=false;};
  },[endpoint]);
  if(!detail)return <p role={error?'alert':'status'}>{error||'Loading company…'}</p>;
  const mutate=(path:string,data:unknown,success:string)=>action.run(async()=>{await request(endpoint+path,data);await refresh();},success);
  return <div className="customer-stack">
    <Feedback {...action}/>
    <section className="panel customer-card"><h2>Company contacts</h2>
      {detail.members.length?detail.members.map(member=><Member key={member.id+member.grants.join(',')+member.active} member={member}
        available={detail.permissions} editable={canManage&&!action.busy}
        save={(active,selected)=>void mutate('/members/'+member.id,{active,grants:selected},active?'Company permissions updated.':'Company access revoked.')}/>
      ):<p className="muted">No contacts yet.</p>}
    </section>
    {canManage&&<section className="panel customer-card"><h2>Invite a contact</h2>
      {detail.mailReady?<form className="customer-form" onSubmit={e=>{e.preventDefault();void action.run(async()=>{
        await request(endpoint+'/invitations',{email,grants});setEmail('');setGrants([]);await refresh();
      },'Invitation queued.');}}>
        <label>Email address<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <GrantChoices available={detail.permissions} grants={grants} change={setGrants}/><button className="primary" disabled={action.busy}>Invite contact</button>
      </form>:<p className="muted">Customer account email needs to be configured before invitations can be sent.</p>}
    </section>}
    <section className="panel customer-card"><h2>Invitations</h2>
      {detail.invitations.length?<ul className="customer-list">{detail.invitations.map(invite=><li key={invite.id}><div><strong>{invite.email}</strong>
        <small>{invite.status} · {invite.delivery==='sent'?'Email submitted':invite.delivery}</small></div>
        {canManage&&['pending','expired'].includes(invite.status)&&<div className="customer-actions">
          <button disabled={action.busy||!detail.mailReady} className="secondary" onClick={()=>void mutate('/invitations/'+invite.id+'/resend',{},'New invitation queued.')}>Resend</button>
          <button disabled={action.busy} className="secondary" onClick={()=>void mutate('/invitations/'+invite.id+'/cancel',{},'Invitation canceled.')}>Cancel</button>
        </div>}</li>)}</ul>:<p className="muted">No invitations yet.</p>}
    </section>
    <section className="panel customer-card"><h2>Artwork</h2>
      {detail.artwork.length?<ul className="customer-list">{detail.artwork.map(file=><li key={file.id}><a href={endpoint+'/artwork/'+file.id}>{file.name}</a></li>)}</ul>:<p className="muted">No artwork has been uploaded.</p>}
    </section>
  </div>;
}
function Member({member,available,editable,save}:{member:CompanyDetail['members'][number];available:CustomerPermission[];
  editable:boolean;save:(active:boolean,grants:CustomerPermission[])=>void}){
  const [grants,setGrants]=useState(member.grants.filter(grant=>available.includes(grant)));
  return <div className="customer-member"><strong>{member.email}</strong><small>{member.active?'Active':'Revoked'}</small>
    {editable&&!!member.active?<><GrantChoices available={available} grants={grants} change={setGrants}/><div className="customer-actions">
      <button className="secondary" onClick={()=>save(true,grants)}>Save permissions</button>
      <button className="secondary" onClick={()=>{if(confirm('Revoke this contact’s access to this company?'))save(false,[]);}}>Revoke access</button>
    </div></>:!!member.active&&<p>{member.grants.map(grant=>names[grant]).join(', ')||'Company sign-in only'}</p>}
  </div>;
}
export function CustomerManagement({user,companyId}:{user:User;companyId:string|null}){
  const [companies,setCompanies]=useState<CustomerCompany[]|null>(null),[loadError,setLoadError]=useState(''),[name,setName]=useState(''),[reference,setReference]=useState('');
  const canManage=userCan(user,'customer-contacts:manage'),action=useAction();
  const refresh=()=>request<{rows:CustomerCompany[]}>(staff).then(value=>setCompanies(value.rows));
  useEffect(()=>{void refresh().catch(e=>setLoadError(message(e)));},[]);
  const company=companies?.find(row=>row.id===companyId);
  return <section className="customer-workspace"><header className="customer-heading"><div><h1>{company?.name||'Customer accounts'}</h1>
    {company?<a href="#customers">All companies</a>:<a href="/customer">Open customer portal</a>}</div></header>
    <Feedback error={loadError||action.error} notice={action.notice}/>
    {!companies&&!loadError&&<p role="status">Loading companies…</p>}
    {company?<CompanyContacts key={company.id} id={company.id} canManage={canManage}/>:companies&&<div className="customer-stack">
      <section className="panel customer-card"><h2>Companies</h2>{companies.length?<ul className="customer-list">{companies.map(row=>
        <li key={row.id}><a href={`#customers?company=${row.id}`}>{row.name}</a>{row.reference&&<small>{row.reference}</small>}</li>
      )}</ul>:<p className="muted">No companies yet.</p>}</section>
      {canManage&&<section className="panel customer-card"><h2>Add a company</h2><form className="customer-form" onSubmit={e=>{
        e.preventDefault();void action.run(async()=>{const row=await request<CustomerCompany>(staff,{name,reference});setName('');setReference('');await refresh();location.hash='customers?company='+row.id;},'Company created.');
      }}><label>Company name<input value={name} required maxLength={160} onChange={e=>setName(e.target.value)}/></label>
        <label>Advertiser record ID (optional)<input value={reference} maxLength={100} onChange={e=>setReference(e.target.value)}/></label>
        <button className="primary" disabled={action.busy}>Add company</button></form></section>}
    </div>}
  </section>;
}

type StaffView={permissions:Permission[];rows:{id:string;email:string;permission:Permission|null}[]};
export function StaffGrants(){
  const [view,setView]=useState<StaffView|null>(null),[id,setId]=useState(''),[grants,setGrants]=useState<Permission[]>([]),[password,setPassword]=useState('');
  const action=useAction(),endpoint='/api/access/staff-grants';
  useEffect(()=>{void request<StaffView>(endpoint).then(setView).catch(()=>{});},[]);
  if(!view)return null;
  const staff=[...new Map(view.rows.map(row=>[row.id,row.email]))];
  return <section className="panel customer-card"><h2>Staff permissions</h2><Feedback {...action}/>
    {staff.length?<form className="customer-form" onSubmit={e=>{e.preventDefault();void action.run(async()=>{
      await request(endpoint,{userId:id,grants,password});setPassword('');setView(await request<StaffView>(endpoint));
    },'Staff permissions saved.');}}>
      <label>Staff member<select required value={id} onChange={e=>{const selected=e.target.value;setId(selected);
        setGrants(view.rows.filter(row=>row.id===selected&&row.permission&&view.permissions.includes(row.permission)).map(row=>row.permission!));}}>
        <option value="">Choose an account</option>{staff.map(([key,email])=><option key={key} value={key}>{email}</option>)}</select></label>
      {id&&<><fieldset className="customer-grants"><legend>Additional permissions</legend>{view.permissions.map(grant=><label key={grant}>
        <input type="checkbox" checked={grants.includes(grant)} onChange={e=>setGrants(e.target.checked?[...grants,grant]:grants.filter(value=>value!==grant))}/>{staffNames[grant]||grant}</label>)}</fieldset>
        <label>Confirm your password<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <button className="primary" disabled={action.busy}>Save staff permissions</button></>}
    </form>:<p className="muted">Invite a staff member before assigning additional permissions.</p>}
  </section>;
}

type PortalSession={business:string;user:CustomerPrincipal|null;companies:CustomerMembership[];invoiceModule:string|null};
type CustomerAction={email:string;purpose:'invite'|'reset';existing:boolean;company:string|null};
export function CustomerPortal(){
  const [token,setToken]=useState(()=>{const raw=new URLSearchParams(location.hash.slice(1)).get('token');if(location.hash)history.replaceState(null,'',location.pathname);return raw;});
  const [session,setSession]=useState<PortalSession|null>(null),[invite,setInvite]=useState<CustomerAction|null>(null),[loadError,setLoadError]=useState('');
  const [companyId,setCompanyId]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState('');
  const [recover,setRecover]=useState(location.pathname==='/customer/reset'&&!token),action=useAction();
  const refresh=()=>request<PortalSession>(portal+'/session').then(setSession);
  useEffect(()=>{void refresh().catch(e=>setLoadError(message(e)));},[]);
  useEffect(()=>{if(token)void request<CustomerAction>(portal+'/action',{token}).then(value=>{setInvite(value);setEmail(value.email);}).catch(e=>setLoadError(message(e)));},[token]);
  const signIn=()=>action.run(async()=>{await request(portal+'/sign-in',{email,password});setPassword('');await refresh();});
  const signOut=()=>action.run(async()=>{await request(portal+'/sign-out',{});await refresh();});
  const finish=()=>action.run(async()=>{
    await request(portal+'/complete',{token,password,confirmation});
    history.replaceState(null,'','/customer');setToken(null);setInvite(null);setPassword('');setConfirmation('');await refresh();
  },invite?.purpose==='reset'?'Password changed. Sign in with your new password.':'Invitation accepted.');
  const company=session?.companies.find(row=>row.id===companyId)??session?.companies[0];
  if(session)document.title=`Customer portal · ${session.business}`;
  const loginForm=<form className="customer-form" onSubmit={e=>{e.preventDefault();void signIn();}}>
    <label>Email address<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    <button className="primary" disabled={action.busy}>Sign in</button>
    <button className="text-button" type="button" onClick={()=>setRecover(true)}>Forgot password</button>
  </form>;
  return <main className="customer-portal"><header className="customer-heading"><div><p>{session?.business}</p><h1>Customer portal</h1></div>
    {session?.user&&<button className="secondary" disabled={action.busy} onClick={signOut}>Sign out</button>}</header>
    <Feedback error={loadError||action.error} notice={action.notice}/>
    {!session&&!loadError&&<p role="status">Opening customer portal…</p>}
    {loadError&&<a href="/customer">Back to customer sign-in</a>}
    {!loadError&&token&&invite&&<section className="panel customer-card">
      <h2>{invite.purpose==='reset'?'Choose a new password':`Join ${invite.company}`}</h2>
      {invite.existing?(session?.user?.email===invite.email?<button className="primary" disabled={action.busy} onClick={finish}>Accept invitation</button>
        :session?.user?<p>Sign out and sign in as {invite.email} to accept.</p>:loginForm)
      :<form className="customer-form" onSubmit={e=>{e.preventDefault();void finish();}}>
        <p>{invite.email}</p>
        <label>New password<input type="password" required minLength={15} maxLength={256} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        <label>Confirm password<input type="password" required minLength={15} maxLength={256} autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
        <button className="primary" disabled={action.busy}>{invite.purpose==='reset'?'Reset password':'Accept invitation'}</button>
      </form>}
    </section>}
    {session&&!recover&&!token&&!session.user&&<section className="panel customer-card"><h2>Sign in</h2>{loginForm}</section>}
    {recover&&<section className="panel customer-card"><h2>Reset your password</h2>
      <form className="customer-form" onSubmit={e=>{e.preventDefault();void action.run(async()=>{
        const result=await request<{message:string}>(portal+'/reset',{email});if(!result.message)throw Error('The request failed.');
      },'If this email is eligible, use the most recent reset email.');}}>
        <label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <button className="primary" disabled={action.busy}>Request reset email</button>
        <button className="text-button" type="button" onClick={()=>setRecover(false)}>Back to sign-in</button>
      </form>
    </section>}
    {session?.user&&!token&&!recover&&<div className="customer-stack">
      <section className="panel customer-card"><h2>Company</h2><p className="muted">{session.user.email}</p>
        {company?<label>Choose a company<select value={company.id} onChange={e=>setCompanyId(e.target.value)}>
          {session.companies.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          :<p>Your account has no active company memberships.</p>}</section>
      {company?.grants.includes('annotations:create')&&<React.Suspense fallback={<p role="status">Loading annotations…</p>}><Annotations key={'review:'+company.id} company={company.id}/></React.Suspense>}
      {company?.grants.includes('artwork:upload')&&<PortalArtwork key={'artwork:'+company.id} company={company.id}/>}
      {company?.grants.includes('invoices:read')&&session.invoiceModule&&<PortalInvoices key={'invoices:'+company.id} company={company} module={session.invoiceModule}/>}
      {company&&!company.grants.length&&<section className="panel customer-card"><p>No actions are available for this company.</p></section>}
    </div>}
  </main>;
}
function PortalArtwork({company}:{company:string}){
  const endpoint=`${portal}/companies/${company}/artwork`,action=useAction();
  const [file,setFile]=useState<File|null>(null),[rows,setRows]=useState<{id:string;name:string}[]|null>(null),[error,setError]=useState(''),id=useRef('');
  const load=()=>request<{rows:{id:string;name:string}[]}>(endpoint).then(value=>setRows(value.rows));
  useEffect(()=>{void load().catch(e=>setError(message(e)));},[endpoint]);
  return <section className="panel customer-card"><h2>Artwork</h2><Feedback error={error||action.error} notice={action.notice}/>
    {rows?<ul className="customer-list">{rows.map(row=><li key={row.id}>{row.name}</li>)}</ul>:!error&&<p role="status">Loading artwork…</p>}
    <form className="customer-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;
      if(file)void action.run(async()=>{
        await response(await fetch(endpoint+'/'+id.current,{method:'PUT',headers:{'content-type':file.type,'x-artwork-name':encodeURIComponent(file.name)},body:file}));
        setFile(null);form.reset();await load();
      },'Artwork uploaded.');}}>
      <label>Artwork file<input type="file" required accept="application/pdf,image/png,image/jpeg" onChange={e=>{setFile(e.target.files?.[0]??null);id.current=crypto.randomUUID();}}/></label>
      <p className="muted">PDF, PNG or JPEG, up to 10 MB.</p>
      <button className="primary" disabled={!file||action.busy}>Upload artwork</button>
    </form></section>;
}
function PortalInvoices({company,module}:{company:CustomerMembership;module:string}){
  const endpoint=`${portal}/companies/${company.id}/modules/${module}`,action=useAction();
  const [rows,setRows]=useState<CustomerInvoice[]|null>(null),[error,setError]=useState('');
  useEffect(()=>{void request<{rows:CustomerInvoice[]}>(endpoint).then(value=>setRows(value.rows)).catch(e=>setError(message(e)));},[endpoint]);
  const hasPay=company.grants.includes('invoices:pay');
  const open=(id:string,kind:'pay'|'pdf')=>action.run(async()=>{
    const result=await request<{url:string}>(endpoint+'/'+id+'/'+kind,kind==='pay'?{}:undefined);
    location.assign(result.url);
  });
  return <section className="panel customer-card"><h2>Invoices</h2><Feedback error={error||action.error}/>
    {rows?rows.length?<ul className="customer-list">{rows.map(invoice=><li key={invoice.id}>
      <div><strong>{invoice.label}</strong><small>{invoice.overdue?'Overdue':invoice.status} · {money(invoice.remaining,invoice.currency)} due
        {invoice.dueDate?' · '+invoice.dueDate:''}</small></div>
      <div className="customer-actions"><a href={`${endpoint}/${invoice.id}/document`} target="_blank" rel="noreferrer">View summary</a>
        {hasPay&&['open','paid'].includes(invoice.status)&&<button className="secondary" disabled={action.busy} onClick={()=>void open(invoice.id,'pdf')}>Invoice PDF</button>}
        {hasPay&&invoice.status==='open'&&invoice.remaining>0&&<button className="primary" disabled={action.busy} onClick={()=>void open(invoice.id,'pay')}>Pay invoice</button>}
      </div></li>)}</ul>:<p className="muted">No invoices are available yet.</p>:!error&&<p role="status">Loading invoices…</p>}
  </section>;
}
