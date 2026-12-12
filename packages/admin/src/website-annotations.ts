import {AccountError,body} from './accounts.ts';
import {installationScope,primary} from './installation-scope.ts';
import {isLoopback,isObject, type AdminManifest} from '../../contracts/src/index.ts';
import {annotationsId,reviewPath,reviewTarget,type ReviewSite,type ReviewWebsite,type ReviewNote} from './annotations-context.ts';
import type {AdminModule,CustomerModuleContext,ModuleContext} from './worker.ts';

const read='annotations:notes:read', write='annotations:notes:write', grant='annotations:create';
const idPattern=/^[\w-]{1,100}$/;
const base='/api/modules/'+annotationsId;
const ok=()=>Response.json({ok:true});
const fail=(status:number,message:string):never=>{throw new AccountError(status,message);};
type Viewer={kind:'staff'|'customer';id:string;name:string;company:string|null;condition:{sql:string;values:unknown[]}};
type Context=ModuleContext|CustomerModuleContext;

function validWebsite(value:unknown,manifest:AdminManifest):value is ReviewWebsite {
  if(!isObject(value)||typeof value.id!=='string'||!idPattern.test(value.id)||typeof value.name!=='string'||!value.name.trim()||
    value.name.length>160||typeof value.origin!=='string'||value.origin===manifest.adminOrigin)return false;
  try{
    const url=new URL(value.origin);
    const loopback=isLoopback(url.origin);
    return url.origin===value.origin && (loopback?isLoopback(manifest.adminOrigin)&&['https:','http:'].includes(url.protocol):
      url.protocol==='https:'&&/^[a-z0-9.-]+$/i.test(url.hostname));
  }catch{return false;}
}

// Use the directory's authenticated read contract. Only its public website identity crosses into review.
async function directory(ctx:ModuleContext) {
  const own=ctx.manifest.site,sites:ReviewWebsite[]=validWebsite(own,ctx.manifest)?[own]:[];
  const source=ctx.modules?.find(m=>m.id==='websites'&&ctx.manifest.modules.includes(m.id));
  if(source){
    ctx.require(source.permission);
    const result=await source.handle({...ctx,request:new Request(ctx.manifest.adminOrigin+'/api/modules/websites/connections',{headers:ctx.request.headers,method:'GET'})});
    if(!result.ok)fail(503,'The Websites directory is unavailable. Refresh to try again.');
    const data:unknown=await result.json();
    if(!isObject(data)||!Array.isArray(data.websites))throw new AccountError(503,'The Websites directory returned an unsupported list.');
    for(const website of data.websites)if(validWebsite(website,ctx.manifest)&&!sites.some(s=>s.origin===website.origin)){
      sites.push({id:website.id,name:website.name,origin:website.origin});
    }
  }
  return sites;
}

async function setup(ctx:ModuleContext) {
  if(ctx.user.role!=='owner'||ctx.user.webmaster)fail(403,'Only the installation owner can link a website.');
  const db=primary(ctx.env.DB),scope=installationScope(ctx.manifest);
  if(ctx.request.method==='GET'){
    const linked=await db.prepare('SELECT id,name,origin FROM annotation_sites WHERE scope=? ORDER BY name').bind(scope).all<ReviewWebsite>();
    let websites:ReviewWebsite[]=[],directoryUnavailable=false;
    try{websites=await directory(ctx);}catch{directoryUnavailable=true;}
    for(const site of linked.results)if(!websites.some(s=>s.origin===site.origin))websites.push(site);
    const companies=ctx.manifest.modules.includes('customers')?
      (await db.prepare('SELECT id,name FROM customer_companies WHERE scope=? ORDER BY name,id').bind(scope).all()).results:[];
    return Response.json({websites,companies,directoryUnavailable});
  }
  if(ctx.request.method!=='POST')fail(405,'Use GET or POST for review setup.');
  const input=await body(ctx.request);
  if(typeof input.origin!=='string')fail(400,'Choose a website from this installation.');
  const detaching=input.company===null&&typeof input.revision==='number'&&input.revision>0;
  const site=detaching?await db.prepare('SELECT id,name,origin FROM annotation_sites WHERE scope=? AND origin=?').bind(scope,input.origin).first<ReviewWebsite>():
    (await directory(ctx)).find(s=>s.origin===input.origin);
  if(!site)throw new AccountError(400,'Choose a website from this installation.');
  const company=input.company;
  if(company!==null&&(typeof company!=='string'||!idPattern.test(company)||!ctx.manifest.modules.includes('customers')||
    !await db.prepare('SELECT id FROM customer_companies WHERE scope=? AND id=?').bind(scope,company).first()))fail(400,'Choose an existing company.');
  if(typeof input.revision!=='number'||!Number.isSafeInteger(input.revision)||input.revision<0)fail(400,'Refresh the website link before saving.');
  const result=input.revision===0?
    await db.prepare('INSERT INTO annotation_sites(scope,id,name,origin,company_id) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING')
      .bind(scope,crypto.randomUUID(),site.name,site.origin,company).run():
    await db.prepare('UPDATE annotation_sites SET company_id=?,name=?,revision=revision+1 WHERE scope=? AND origin=? AND revision=?')
      .bind(company,site.name,scope,site.origin,input.revision).run();
  if(!result.meta.changes)fail(409,'This website link changed. Refresh before saving.');
  await ctx.audit('Updated website annotation access');
  return ok();
}

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function frame(site:ReviewSite,path:string){
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Website preview</title><style>html,body,iframe{display:block;margin:0;width:100%;height:100%;border:0}</style></head><body><iframe title="Live website" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" src="${escape(site.origin+path)}"></iframe></body></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','content-security-policy':`default-src 'none'; frame-src ${site.origin}; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`}
  });
}
// Only the authenticated, locally generated preview wrapper may be framed by the admin.
export function annotationFrameHeaders(request:Request,response:Response,headers:Headers){
  if(request.method==='GET'&&response.ok&&response.headers.get('content-type')?.startsWith('text/html')&&
    /^\/api\/(?:customer\/companies\/[\w-]+\/)?modules\/website-annotations\/sites\/[\w-]+\/frame$/.test(new URL(request.url).pathname)){
    const policy=response.headers.get('content-security-policy');
    if(policy){headers.set('content-security-policy',policy);headers.set('x-frame-options','SAMEORIGIN');headers.set('x-robots-tag','noindex');}
  }
}

async function review(ctx:Context,path:string,viewer:Viewer){
  const db=primary(ctx.env.DB),scope=installationScope(ctx.manifest),isCustomer=viewer.kind==='customer';
  const {sql,values}=viewer.condition,url=new URL(ctx.request.url),method=ctx.request.method;
  const companyFilter=isCustomer?' AND company_id=?':'',companyValues=isCustomer?[viewer.company]:[];
  if((path===''||path==='/')&&method==='GET'){
    const sites=await db.prepare('SELECT id,name,origin,company_id,revision FROM annotation_sites WHERE scope=?'+companyFilter+' AND '+sql+' ORDER BY name,id')
      .bind(scope,...companyValues,...values).all<ReviewSite>();
    return Response.json({sites:sites.results});
  }
  if(path==='/count'&&!isCustomer&&method==='GET'){
    return Response.json(await db.prepare("SELECT count(*) AS open FROM website_annotations WHERE scope=? AND author_type='customer' AND resolved=0").bind(scope).first());
  }
  const route=path.match(/^\/sites\/([\w-]+)\/(notes|frame)(?:\/([\w-]+))?$/);
  const inbox=!isCustomer&&path==='/inbox'&&method==='GET';
  if(!route&&!inbox)throw new AccountError(404,'Review action not found.');
  const site=route?await db.prepare('SELECT * FROM annotation_sites WHERE scope=? AND id=?'+companyFilter+' AND '+sql)
    .bind(scope,route[1],...companyValues,...values).first<ReviewSite>():null;
  if(route&&!site)fail(404,'Review website not found.');
  if(route?.[2]==='frame'&&!route[3]&&method==='GET'&&site){
    const page=reviewPath(url.searchParams.get('path')??'/',site.origin);
    if(!page)throw new AccountError(400,'Choose a path on this website.');
    return frame(site,page);
  }
  if(!inbox&&route?.[2]!=='notes')fail(404,'Review action not found.');
  // Customer reads and writes both fence the current website mapping and live membership.
  const visibility=isCustomer?` AND author_type='customer' AND company_id=? AND EXISTS
    (SELECT 1 FROM annotation_sites s WHERE s.scope=website_annotations.scope AND s.id=website_annotations.site_id AND s.company_id=?) AND ${sql}`:'';
  const visibilityValues=isCustomer?[viewer.company,viewer.company,...values]:[];
  if(method==='GET'&&!route?.[3]){
    const before=Number(url.searchParams.get('before')??Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<=0)fail(400,'Invalid annotation cursor.');
    const resolved=url.searchParams.get('resolved')==='1'?1:0;
    const result=await db.prepare(`SELECT seq,id,site_id,company_id,author_type,author_name,path,anchor,comment,created,resolved FROM website_annotations
      WHERE scope=? AND resolved=? AND seq<? ${site?'AND site_id=?':''} ${visibility} ORDER BY seq DESC LIMIT 31`)
      .bind(scope,resolved,before,...(site?[site.id]:[]),...visibilityValues).all<Omit<ReviewNote,'anchor'>&{anchor:string|null}>();
    const rows=result.results.slice(0,30).map(row=>({...row,anchor:row.anchor?JSON.parse(row.anchor):null}));
    return Response.json({rows,next:result.results.length>30?rows.at(-1)!.seq:null});
  }
  if(method!=='POST'||!route||!site)throw new AccountError(405,'Unsupported review action.');
  if(!isCustomer)(ctx as ModuleContext).require(write);
  const input=await body(ctx.request);
  if(route[3]){
    if(isCustomer)fail(403,'Staff review access is required.');
    if(typeof input.resolved!=='boolean')fail(400,'Choose an annotation status.');
    const saved=await db.prepare('UPDATE website_annotations SET resolved=? WHERE scope=? AND site_id=? AND id=?')
      .bind(input.resolved?1:0,scope,site.id,route[3]).run();
    if(!saved.meta.changes)fail(404,'Annotation not found.');
    return ok();
  }
  const page=reviewPath(input.path,site.origin),anchor=reviewTarget(input.anchor),comment=typeof input.comment==='string'?input.comment.trim():'';
  if(!page||input.anchor!==null&&!anchor||!comment||comment.length>2000||typeof input.id!=='string'||!/^[a-f0-9-]{36}$/.test(input.id)){
    throw new AccountError(400,'Provide a page, a valid selection and a comment of up to 2,000 characters.');
  }
  const serialized=anchor?JSON.stringify(anchor):null;
  const result=await db.prepare(`INSERT INTO website_annotations(scope,id,site_id,company_id,author_type,author_id,author_name,path,anchor,comment)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM annotation_sites WHERE scope=? AND id=?${companyFilter}) AND ${sql}
    ON CONFLICT(scope,id) DO NOTHING`)
    .bind(scope,input.id,site.id,viewer.company,viewer.kind,viewer.id,viewer.name,page,serialized,comment,scope,site.id,...companyValues,...values).run();
  if(!result.meta.changes){
    const previous=await db.prepare(`SELECT id FROM website_annotations WHERE scope=? AND site_id=? AND id=? AND author_type=? AND author_id=?
      AND path=? AND anchor IS ? AND comment=? ${visibility}`).bind(scope,site.id,input.id,viewer.kind,viewer.id,page,serialized,comment,...visibilityValues).first();
    if(!previous)fail(409,'The request or your website access changed. Refresh before retrying.');
  }
  return Response.json({id:input.id},{status:result.meta.changes?201:200});
}

export const annotationModule:AdminModule={
  id:annotationsId,version:1,label:'Website annotations',description:'Review website changes and prepare project-specific Codex requests.',
  permission:read,staffPermissions:{[read]:[],[write]:[]},customerPermissions:[grant],
  async handle(ctx){
    const path=new URL(ctx.request.url).pathname.slice(base.length);
    if(path==='/setup')return setup(ctx);
    return review(ctx,path,{kind:'staff',id:ctx.user.id,name:ctx.user.email,company:null,condition:{sql:'1',values:[]}});
  },
  async handleCustomer(ctx){
    return review(ctx,ctx.path,{kind:'customer',id:ctx.customer.id,name:ctx.customer.email,company:ctx.company.id,condition:ctx.membershipCondition(grant)});
  }
};
