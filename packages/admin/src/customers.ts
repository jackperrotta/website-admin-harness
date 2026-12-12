import {customerPermissions,isLoopback,type AdminManifest,type CustomerCompany,type CustomerMembership,type CustomerPermission,type CustomerPrincipal,type User} from '../../contracts/src/index.ts';
import {AccountError,AccountService,body,cipherAccountMail,decipherAccountMail,email,hash,limitAccount,now,random,type AccountEnv} from './accounts.ts';
import {createPassword,passwordReady,validNewPassword,verifyCredential,type Credential} from './password.ts';
import {installationScope,primary} from './installation-scope.ts';
import type {AdminEnv,AdminModule,CustomerModuleContext,ModuleContext} from './worker.ts';

const api='/api/customer';
const staff='/api/modules/customers';
const sessionSeconds=604800;
const neutral={ok:true,message:'If this email is eligible, use the most recent password reset email.'};
const unavailable='This link is invalid or expired. Ask for a new email.';
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]{1,100}$/.test(id);
const address=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
const label=(value:unknown)=>typeof value==='string'?value.trim():'';
const encodedGrants=(value:unknown,supported:readonly CustomerPermission[])=>{
  if (!Array.isArray(value)||value.length>supported.length||value.some(grant=>!supported.includes(grant))||new Set(value).size!==value.length) {
    throw new AccountError(400,'Choose valid company permissions');
  }
  return JSON.stringify(value);
};
const fileName=(value:string)=>{try{return decodeURIComponent(value);}catch{return '';}};
const ok=()=>Response.json({ok:true});

type Person=CustomerPrincipal & Credential & {revision:number};
type SignedIn=CustomerPrincipal & {digest:string};
type Action={id:string;purpose:'invite'|'reset';email:string;company_id:string|null;person_id:string|null;revision:number|null;grants:string|null};
type AuthEnv=AccountEnv & {CUSTOMER_ARTWORK_ENABLED?:string;ASSET_STORE?:R2Bucket};
type Artwork={id:string;name:string;mime:string;bytes:number;object_key:string;state:string};
const membershipFence=`EXISTS(SELECT 1 FROM customer_memberships m JOIN customer_people p ON p.scope=m.scope AND p.id=m.person_id
  JOIN customer_sessions s ON s.scope=p.scope AND s.person_id=p.id AND s.revision=p.revision
  WHERE m.scope=? AND m.company_id=? AND m.person_id=? AND m.active=1 AND p.active=1 AND s.digest=? AND s.expires_at>unixepoch()
  AND EXISTS(SELECT 1 FROM json_each(m.grants) WHERE value=?))`;
const staffFence=`EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.active=1 AND
  (u.role='owner' OR EXISTS(SELECT 1 FROM admin_staff_grants g WHERE g.scope=? AND g.user_id=u.id AND g.permission='customer-contacts:manage')))`;

export class CustomerService {
  private db;
  private scope;
  private mailScope;
  constructor(private env:AuthEnv,private manifest:AdminManifest,private modules:readonly AdminModule[] = []) {
    this.db=primary(env.DB);
    this.scope=installationScope(manifest);
    this.mailScope=['customers',this.scope];
  }
  get enabled(){return this.manifest.modules.includes('customers');}
  private get ready(){return new AccountService(this.env,this.manifest).ready;}
  private get artworkEnabled(){return this.env.CUSTOMER_ARTWORK_ENABLED==='1'&&!!this.env.ASSET_STORE;}
  private async enabledGrants():Promise<CustomerPermission[]>{
    const enabled=await Promise.all(this.modules.filter(module=>this.manifest.modules.includes(module.id)&&module.customerPermissions?.length)
      .map(async module=>!module.hasCustomerAccess||await module.hasCustomerAccess(this.env as AdminEnv,this.manifest).catch(()=>false)?module.customerPermissions:[]));
    return customerPermissions.filter(grant=>grant==='artwork:upload'?this.artworkEnabled:enabled.some(grants=>grants?.includes(grant)));
  }
  private statement(sql:string,...args:unknown[]){return this.db.prepare(sql).bind(...args);}
  private ensureReady(){if(!this.ready)throw new AccountError(503,'Customer account email is unavailable');}
  private async limit(request:Request,purpose:string,target:string){await limitAccount(this.env.DB,this.mailScope,'customer-accounts',request,purpose,target);}
  private get local(){return this.env.MODE==='local'&&isLoopback(this.manifest.adminOrigin)&&this.manifest.adminOrigin.startsWith('http:');}
  private get cookieName(){return this.local?'vitris-customer-local':'__Host-vitris-customer';}
  private cookie(raw:string,maxAge:number){return `${this.cookieName}=${raw}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.local?'':'; Secure'}`;}
  private async session(request:Request):Promise<SignedIn|null>{
    const token=request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(this.cookieName+'='))?.split('=')[1];
    if (!token||!/^[a-f0-9]{64}$/.test(token)) return null;
    const digest=await hash(token);
    const row=await this.statement(`SELECT p.id,p.email FROM customer_sessions s JOIN customer_people p
      ON p.scope=s.scope AND p.id=s.person_id AND p.revision=s.revision WHERE s.scope=? AND s.digest=? AND s.expires_at>unixepoch() AND p.active=1`,this.scope,digest).first<CustomerPrincipal>();
    return row?{...row,digest}:null;
  }
  private async person(email:string) {
    return this.statement('SELECT id,email,revision,salt,tag,iterations,key_bits FROM customer_people WHERE scope=? AND email=? AND active=1',this.scope,email).first<Person>();
  }
  private async signIn(request:Request,input:Record<string,unknown>){
    if (!passwordReady(this.env)) throw new AccountError(503,'Customer sign-in is unavailable');
    const target=address(input.email);
    await this.limit(request,'sign-in',email(target)?target:'invalid');
    const person=await this.person(email(target)?target:'');
    if (!await verifyCredential(this.env,person,input.password)||!person) throw new AccountError(401,'Email or password is incorrect');
    const raw=random();
    const result=await this.statement(`INSERT INTO customer_sessions(scope,digest,person_id,revision,expires_at)
      SELECT ?,?,id,revision,? FROM customer_people WHERE scope=? AND id=? AND active=1 AND revision=?`,
      this.scope,await hash(raw),now()+sessionSeconds,this.scope,person.id,person.revision).run();
    if (!result.meta.changes) throw new AccountError(401,'Email or password is incorrect');
    return Response.json({ok:true},{headers:{'set-cookie':this.cookie(raw,sessionSeconds)}});
  }
  private async action(token:unknown){
    if (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) throw new AccountError(400,unavailable);
    const action=await this.statement(`SELECT id,purpose,email,company_id,person_id,revision,grants FROM customer_actions
      WHERE scope=? AND digest=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>unixepoch()`,this.scope,await hash(token)).first<Action>();
    if (!action) throw new AccountError(400,unavailable);
    return action;
  }
  private async issue(input:{email:string;company?:CustomerCompany;grants?:string;person?:Person;issuer?:string;replace?:string}){
    const token=random(),id=crypto.randomUUID(),digest=await hash(token),mailId=crypto.randomUUID();
    const purpose=input.company?'invite':'reset',company=input.company?.id??null;
    const title=input.company?'Accept your customer invitation':'Reset your customer password';
    const business=this.manifest.business.name.replace(/[\r\n]+/g,' ').slice(0,100);
    const titleSuffix=input.company?` for ${input.company.name}`:'';
    const cipher=await cipherAccountMail(this.env,this.mailScope,mailId,{to:input.email,from:this.env.AUTH_FROM!,
      subject:`${title} · ${business} · Vitris`,text:`${title}${titleSuffix} at ${business}.\n\n${this.manifest.adminOrigin}/customer/${purpose}#token=${token}\n\nUse the most recent email. If you did not expect this message, ignore it.`});
    const guard=input.company?`${staffFence} AND NOT EXISTS(SELECT 1 FROM customer_memberships m JOIN customer_people p
      ON p.scope=m.scope AND p.id=m.person_id WHERE m.scope=? AND m.company_id=? AND p.email=? AND m.active=1)
      AND (? IS NULL OR EXISTS(SELECT 1 FROM customer_actions WHERE scope=? AND id=? AND consumed_at IS NULL AND revoked_at IS NULL))`
      :'EXISTS(SELECT 1 FROM customer_people WHERE scope=? AND id=? AND revision=? AND active=1)';
    const guardValues=input.company?[input.issuer,this.scope,this.scope,company,input.email,input.replace??null,this.scope,input.replace??null]
      :[this.scope,input.person?.id??'',input.person?.revision??0];
    const insert=this.statement(`INSERT INTO customer_actions(scope,id,digest,purpose,company_id,email,person_id,revision,grants,issuer,created_at,expires_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,unixepoch(),? WHERE ${guard}`,this.scope,id,digest,purpose,company,input.email,input.person?.id??null,
      input.person?.revision??null,input.grants??null,input.issuer??null,now()+(company?86400:1800),...guardValues);
    const result=await this.db.batch([
      insert,
      this.statement(`UPDATE customer_actions SET revoked_at=unixepoch() WHERE scope=? AND purpose=? AND email=? AND company_id IS ?
        AND id<>? AND consumed_at IS NULL AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM customer_actions WHERE scope=? AND id=?)`,this.scope,purpose,input.email,company,id,this.scope,id),
      this.statement(`INSERT INTO customer_mail(scope,id,action_id,message_cipher)
        SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_actions WHERE scope=? AND id=?)`,this.scope,mailId,id,cipher,this.scope,id),
      this.statement(`INSERT INTO audit(id,actor,action) SELECT ?,?,? WHERE ? IS NOT NULL AND EXISTS(SELECT 1 FROM customer_actions WHERE scope=? AND id=?)`,
        crypto.randomUUID(),input.issuer??'customer',input.replace?'Resent customer invitation':'Invited a company contact',input.issuer??null,this.scope,id)
    ]);
    if (input.company&&!result[0].meta.changes) throw new AccountError(409,'This contact or invitation changed. Refresh and try again.');
    return id;
  }
  private async complete(request:Request,input:Record<string,unknown>){
    const action=await this.action(input.token);
    const person=await this.person(action.email);
    const existing=action.purpose==='invite'&&!!person;
    const session=existing?await this.session(request):null;
    if (existing&&(!session||session.id!==person!.id)) throw new AccountError(401,'Sign in as the invited customer to accept this invitation');
    if (!existing&&(!validNewPassword(input.password)||input.password!==input.confirmation)) {
      throw new AccountError(400,'Enter matching passwords of at least 15 characters');
    }
    const credential=existing?null:await createPassword(this.env,input.password);
    try {
      await this.statement(`INSERT INTO customer_completions(scope,action_id,person_id,session_digest,salt,tag,iterations,key_bits)
        VALUES(?,?,?,?,?,?,?,?)`,this.scope,action.id,person?.id??crypto.randomUUID(),session?.digest??null,
        credential?.salt??null,credential?.tag??null,credential?.iterations??null,credential?.key_bits??null).run();
    } catch(error) {
      if (String(error).includes('customer_action_unavailable')) throw new AccountError(409,unavailable);
      throw error;
    }
    return Response.json({ok:true,purpose:action.purpose});
  }
  private async companies(person:SignedIn,id?:string){
    const rows=await this.statement(`SELECT c.id,c.name,c.reference,m.grants FROM customer_companies c JOIN customer_memberships m
      ON m.scope=c.scope AND m.company_id=c.id WHERE c.scope=? AND m.person_id=? AND m.active=1 AND (? IS NULL OR c.id=?)
      ORDER BY c.name,c.id`,this.scope,person.id,id??null,id??null).all<CustomerCompany & {grants:string}>();
    const enabled=await this.enabledGrants();
    return rows.results.map(({grants,...company})=>({...company,grants:enabled.filter(grant=>(JSON.parse(grants) as string[]).includes(grant))}));
  }
  private async company(id:string){
    const company=await this.statement('SELECT id,name,reference FROM customer_companies WHERE scope=? AND id=?',this.scope,id).first<CustomerCompany>();
    if (!company) throw new AccountError(404,'Company not found');
    return company;
  }
  async portal(request:Request,env:AdminEnv){
    if (!this.enabled) throw new AccountError(404,'Customer accounts are disabled');
    const path=new URL(request.url).pathname.slice(api.length);
    if (request.method==='POST'&&['/sign-in','/reset','/action','/complete'].includes(path)) {
      const input=await body(request);
      if (path==='/sign-in') return this.signIn(request,input);
      if (path==='/reset'){
        this.ensureReady();
        const target=address(input.email);
        await this.limit(request,'reset',email(target)?target:'invalid');
        const person=await this.person(email(target)?target:'');
        if(person) await this.issue({email:person.email,person});
        return Response.json(neutral);
      }
      if(path==='/complete') {
        if (!passwordReady(this.env)) throw new AccountError(503,'Customer passwords are unavailable');
        return this.complete(request,input);
      }
      const action=await this.action(input.token);
      return Response.json({email:action.email,purpose:action.purpose,existing:action.purpose==='invite'&&!!await this.person(action.email),
        company:action.company_id?(await this.company(action.company_id)).name:null});
    }
    const current=await this.session(request);
    if (path==='/session'&&request.method==='GET') {
      const {id,email}=current??{};
      return Response.json({business:this.manifest.business.name,user:current?{id,email}:null,
        companies:current?(await this.companies(current)).map(row=>({...row,reference:null})):[],invoiceModule:(await this.enabledGrants()).includes('invoices:read')?'billing':null});
    }
    if (!current) throw new AccountError(401,'Customer sign-in required');
    if (path==='/sign-out'&&request.method==='POST') {
      await this.statement('DELETE FROM customer_sessions WHERE scope=? AND digest=?',this.scope,current.digest).run();
      return Response.json({ok:true},{headers:{'set-cookie':this.cookie('',0)}});
    }
    const match=path.match(/^\/companies\/([\w-]{1,100})\/(.+)$/);
    if (!match) throw new AccountError(404,'Customer action not found');
    const [,companyId,route]=match;
    const [membership]=await this.companies(current,companyId);
    if (!membership) throw new AccountError(404,'Company not found');
    const require=(grant:CustomerPermission)=>{if(!membership.grants.includes(grant))throw new AccountError(403,'Your company membership does not allow this action');};
    const fence=(grant:CustomerPermission)=>[this.scope,companyId,current.id,current.digest,grant];
    const recheck=async(grant:CustomerPermission)=>{
      require(grant);
      if(!await primary(this.env.DB).prepare('SELECT 1 WHERE '+membershipFence).bind(...fence(grant)).first()) throw new AccountError(403,'Your company access changed');
    };
    if (route==='artwork'||/^artwork\/[\w-]{1,100}$/.test(route)) {
      await recheck('artwork:upload');
      return this.artwork(request,membership,current,route,fence('artwork:upload'));
    }
    const subroute=route.match(/^modules\/([\w-]+)(?:\/(.*))?$/);
    const extension=subroute&&this.modules.find(module=>module.id===subroute[1]&&this.manifest.modules.includes(module.id));
    if(!extension||!extension.handleCustomer)throw new AccountError(404,'Customer module not found');
    const scopedGrant=(grant:CustomerPermission)=>{
      if (!extension.customerPermissions?.includes(grant)) throw new AccountError(403,'Customer action is unavailable');
      require(grant);
    };
    const {id,email:customerEmail}=current;
    const ctx:CustomerModuleContext={request,env,manifest:this.manifest,path:'/'+(subroute?.[2]??''),customer:{id,email:customerEmail},
      company:{id:membership.id,name:membership.name,reference:membership.reference},require:scopedGrant,
      recheck:async grant=>{scopedGrant(grant);await recheck(grant);},
      membershipCondition:grant=>{scopedGrant(grant);return {sql:membershipFence,values:fence(grant)};}};
    return extension.handleCustomer(ctx);
  }

  async manage(context:ModuleContext){
    const {request,user}=context;
    const path=new URL(request.url).pathname.slice(staff.length);
    if (path===''&&request.method==='GET') {
      const rows=await this.statement('SELECT id,name,reference FROM customer_companies WHERE scope=? ORDER BY name,id',this.scope).all<CustomerCompany>();
      return Response.json({rows:rows.results,permissions:await this.enabledGrants(),mailReady:this.ready});
    }
    const actorFence=[user.id,this.scope];
    if(path===''&&request.method==='POST'){
      context.require('customer-contacts:manage');
      const input=await body(request),name=label(input.name),reference=label(input.reference)||null;
      if(!name||name.length>160||/[\r\n]/.test(name)||reference&&!validId(reference))throw new AccountError(400,'Enter a company name and valid advertiser ID');
      const id=crypto.randomUUID();
      const results=await this.db.batch([
        this.statement(`INSERT OR IGNORE INTO customer_companies(scope,id,name,reference) SELECT ?,?,?,? WHERE ${staffFence}`,this.scope,id,name,reference,...actorFence),
        this.auditIfChanged(user,'Created a customer company')
      ]);
      if(!results[0].meta.changes)throw new AccountError(409,'Company link already exists or staff access changed');
      return Response.json({id,name,reference}, {status:201});
    }
    const match=path.match(/^\/([\w-]{1,100})(?:\/(.*))?$/);
    if(!match)throw new AccountError(404,'Company action not found');
    const company=await this.company(match[1]), action=match[2]??'';
    if(!action&&request.method==='GET'){
      const [members,invitations,artwork]=await Promise.all([
        this.statement(`SELECT p.id,p.email,m.grants,m.active FROM customer_memberships m JOIN customer_people p ON p.scope=m.scope AND p.id=m.person_id
          WHERE m.scope=? AND m.company_id=? ORDER BY p.email`,this.scope,company.id).all<{id:string;email:string;grants:string;active:number}>(),
        this.statement(`SELECT a.id,a.email,a.grants,a.expires_at AS expiresAt,CASE WHEN a.consumed_at IS NOT NULL THEN 'accepted'
          WHEN a.revoked_at IS NOT NULL THEN 'canceled' WHEN a.expires_at<=unixepoch() THEN 'expired' ELSE 'pending' END AS status,
          m.status AS delivery FROM customer_actions a JOIN customer_mail m ON m.scope=a.scope AND m.action_id=a.id
          WHERE a.scope=? AND a.company_id=? ORDER BY a.created_at DESC LIMIT 100`,this.scope,company.id).all<{grants:string}>(),
        this.statement("SELECT id,name,mime,bytes FROM customer_artwork WHERE scope=? AND company_id=? AND state='ready' ORDER BY updated_at DESC",this.scope,company.id).all<Artwork>()
      ]);
      return Response.json({company,permissions:await this.enabledGrants(),mailReady:this.ready,members:members.results.map(({grants,...m})=>({...m,grants:JSON.parse(grants)})),
        invitations:invitations.results.map(({grants,...i})=>({...i,grants:JSON.parse(grants)})),artwork:artwork.results});
    }
    const file=action.match(/^artwork\/([\w-]{1,100})$/);
    if(file&&request.method==='GET'){
      const row=await this.statement("SELECT * FROM customer_artwork WHERE scope=? AND company_id=? AND id=? AND state='ready'",this.scope,company.id,file[1]).first<Artwork>();
      const object=row?await this.env.ASSET_STORE?.get(row.object_key):null;
      if(!row||!object)throw new AccountError(404,'Artwork not found');
      return new Response(object.body,{headers:{'content-type':row.mime,'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.name)}});
    }
    if (request.method!=='POST') throw new AccountError(405,'Method not allowed');
    context.require('customer-contacts:manage');
    const input=await body(request);
    if(action==='invitations'){
      this.ensureReady();
      const target=address(input.email);
      if(!email(target))throw new AccountError(400,'Enter a valid email address');
      const grants=encodedGrants(input.grants,await this.enabledGrants());
      await this.limit(request,'invite',target);
      return Response.json({id:await this.issue({email:target,company,grants,issuer:user.id})}, {status:201});
    }
    const invite=action.match(/^invitations\/([\w-]{1,100})\/(resend|cancel)$/);
    if(invite){
      const [,id,operation]=invite;
      if(operation==='resend'){
        this.ensureReady();
        const original=await this.statement(`SELECT email,grants FROM customer_actions WHERE scope=? AND company_id=? AND id=?
          AND consumed_at IS NULL AND revoked_at IS NULL`,this.scope,company.id,id).first<{email:string;grants:string}>();
        if(!original)throw new AccountError(404,'Invitation not found');
        const grants=encodedGrants(JSON.parse(original.grants),await this.enabledGrants());
        await this.limit(request,'invite',original.email);
        return Response.json({id:await this.issue({email:original.email,company,grants,issuer:user.id,replace:id})});
      }
      return this.staffMutation(user,'Canceled customer invitation',this.statement(`UPDATE customer_actions SET revoked_at=unixepoch()
        WHERE scope=? AND company_id=? AND id=? AND consumed_at IS NULL AND revoked_at IS NULL AND ${staffFence}`,this.scope,company.id,id,...actorFence));
    }
    const member=action.match(/^members\/([\w-]{1,100})$/);
    if(member){
      if(typeof input.active!=='boolean')throw new AccountError(400,'Choose an access state');
      const grants=encodedGrants(input.active?input.grants:[],await this.enabledGrants());
      return this.staffMutation(user,input.active?'Updated company membership permissions':'Revoked company membership',this.statement(`
        UPDATE customer_memberships SET grants=?,active=? WHERE scope=? AND company_id=? AND person_id=? AND active=1 AND ${staffFence}`,
        grants,input.active?1:0,this.scope,company.id,member[1],...actorFence));
    }
    throw new AccountError(404,'Company action not found');
  }
  private auditIfChanged(user:User,action:string){
    return this.statement('INSERT INTO audit(id,actor,action) SELECT ?,?,? WHERE changes()>0',crypto.randomUUID(),user.id,action);
  }
  private async staffMutation(user:User,action:string,statement:D1PreparedStatement){
    const [result]=await this.db.batch([statement,this.auditIfChanged(user,action)]);
    if(!result.meta.changes)throw new AccountError(404,'Record not found or no longer available');
    return ok();
  }

  private async artwork(request:Request,company:CustomerMembership,person:SignedIn,route:string,fence:unknown[]){
    if (route==='artwork'&&request.method==='GET') {
      const records=await this.statement(`SELECT id,name,mime,bytes FROM customer_artwork WHERE scope=? AND company_id=? AND person_id=?
        AND state='ready' AND ${membershipFence} ORDER BY updated_at DESC LIMIT 100`,this.scope,company.id,person.id,...fence).all<Artwork>();
      return Response.json({rows:records.results});
    }
    if (request.method!=='PUT'||route==='artwork') throw new AccountError(405,'Method not allowed');
    const id=route.split('/')[1],mime=request.headers.get('content-type')??'',name=fileName(request.headers.get('x-artwork-name')??'');
    const signatures:Record<string,number[]>={'application/pdf':[37,80,68,70,45],'image/png':[137,80,78,71,13,10,26,10],'image/jpeg':[255,216,255]};
    const signature=signatures[mime],maximum=10*1024*1024;
    if (!signature||!name||name.length>180||/[\/\\\x00-\x1f]/.test(name)) throw new AccountError(400,'Choose a PDF, PNG, or JPEG with a valid filename');
    if(Number(request.headers.get('content-length'))>maximum)throw new AccountError(413,'Artwork must be 10 MB or smaller');
    const reader=request.body?.getReader();
    if(!reader)throw new AccountError(400,'Artwork is required');
    const chunks:Uint8Array[]=[];
    let bytes=0;
    for(;;){
      const result=await reader.read();
      if(result.done)break;
      bytes+=result.value.length;
      if(bytes>maximum){await reader.cancel();throw new AccountError(413,'Artwork must be 10 MB or smaller');}
      chunks.push(result.value);
    }
    const data=new Uint8Array(bytes);
    let offset=0;
    for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
    if (!signature.every((byte,index)=>data[index]===byte))throw new AccountError(400,'File content does not match the selected type');
    const objectKey=`customer-artwork/${await hash(this.scope)}/${company.id}/${crypto.randomUUID()}`;
    const claimed=await this.statement(`INSERT OR IGNORE INTO customer_artwork(scope,company_id,id,person_id,name,mime,bytes,object_key,state,updated_at)
      SELECT ?,?,?,?,?,?,?,?,'uploading',unixepoch() WHERE ${membershipFence}`,this.scope,company.id,id,person.id,name,mime,bytes,objectKey,...fence).run();
    if(!claimed.meta.changes){
      const existing=await this.statement(`SELECT id,name,mime,bytes,object_key,state FROM customer_artwork WHERE scope=? AND company_id=? AND id=? AND person_id=?
        AND ${membershipFence}`,this.scope,company.id,id,person.id,...fence).first<Artwork>();
      if(existing?.state==='ready'){
        const object=await this.env.ASSET_STORE!.head(existing.object_key);
        const digest=await crypto.subtle.digest('SHA-256',data);
        const digestText=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
        if(object?.customMetadata?.digest===digestText&&existing.name===name&&existing.mime===mime)return Response.json({id,name,mime,bytes});
      }
      throw new AccountError(409,'Upload is unavailable or its identifier was already used');
    }
    try{
      const digest=await crypto.subtle.digest('SHA-256',data);
      const digestText=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
      await this.env.ASSET_STORE!.put(objectKey,data,{httpMetadata:{contentType:mime},customMetadata:{digest:digestText}});
      const finished=await this.statement(`UPDATE customer_artwork SET state='ready',updated_at=unixepoch() WHERE scope=? AND company_id=? AND id=?
        AND object_key=? AND state='uploading' AND ${membershipFence}`,this.scope,company.id,id,objectKey,...fence).run();
      if(!finished.meta.changes)throw new AccountError(403,'Your company access changed');
      return Response.json({id,name,mime,bytes},{status:201});
    }catch(error){
      const cleanup=await this.statement(`UPDATE customer_artwork SET state='cleanup',updated_at=unixepoch()
        WHERE scope=? AND company_id=? AND id=? AND object_key=? AND state='uploading'`,this.scope,company.id,id,objectKey).run();
      if(cleanup.meta.changes)await this.cleanObject(company.id,id,objectKey).catch(()=>{});
      throw error;
    }
  }
  private async cleanObject(company:string,id:string,key:string){
    await this.env.ASSET_STORE!.delete(key);
    await this.statement("DELETE FROM customer_artwork WHERE scope=? AND company_id=? AND id=? AND object_key=? AND state='cleanup'",this.scope,company,id,key).run();
  }
  async maintenance(){
    if (!this.enabled) return;
    await this.statement('DELETE FROM customer_sessions WHERE scope=? AND expires_at<=unixepoch()',this.scope).run();
    if (!this.env.ASSET_STORE) return;
    await this.statement("UPDATE customer_artwork SET state='cleanup' WHERE scope=? AND state='uploading' AND updated_at<unixepoch()-3600",this.scope).run();
    const ready=await this.statement("SELECT company_id,id,object_key FROM customer_artwork WHERE scope=? AND state='cleanup' LIMIT 10",this.scope)
      .all<{company_id:string;id:string;object_key:string}>();
    for (const row of ready.results) await this.cleanObject(row.company_id,row.id,row.object_key);
  }
  async drainMail(){
    if (!this.enabled||!new AccountService(this.env,this.manifest).mailReady) return;
    await this.statement("UPDATE customer_mail SET status='failed',lease=NULL WHERE scope=? AND status='sending' AND lease_until<=unixepoch()",this.scope).run();
    const jobs=await this.statement("SELECT id FROM customer_mail WHERE scope=? AND status='pending' LIMIT 5",this.scope).all<{id:string}>();
    for(const {id} of jobs.results){
      const lease=crypto.randomUUID();
      const job=await this.statement(`UPDATE customer_mail SET status='sending',lease=?,lease_until=unixepoch()+120
        WHERE scope=? AND id=? AND status='pending' RETURNING message_cipher,action_id`,lease,this.scope,id)
        .first<{message_cipher:string;action_id:string}>();
      if(!job)continue;
      let status='superseded';
      try{
        const valid=await this.statement(`SELECT 1 FROM customer_actions WHERE scope=? AND id=? AND expires_at>unixepoch()
          AND consumed_at IS NULL AND revoked_at IS NULL AND (purpose='reset' OR EXISTS(SELECT 1 FROM users u WHERE u.id=issuer AND u.active=1
            AND (u.role='owner' OR EXISTS(SELECT 1 FROM admin_staff_grants g WHERE g.scope=customer_actions.scope AND g.user_id=u.id AND g.permission='customer-contacts:manage'))))`,
          this.scope,job.action_id).first();
        if(valid){
          const message=await decipherAccountMail(this.env,this.mailScope,id,job.message_cipher);
          if(!email(message.to)||message.from!==this.env.AUTH_FROM)throw Error('Invalid customer mail');
          await this.env.AUTH_EMAIL!.send(message);
          status='sent';
        }
      }catch{status='failed';}
      await this.statement('UPDATE customer_mail SET status=?,lease=NULL WHERE scope=? AND id=? AND lease=?',status,this.scope,id,lease).run();
    }
  }
}

export const customerModule:AdminModule={id:'customers',version:1,label:'Customer accounts',permission:'customer-companies:read',
  description:'Manage companies and customer contacts.',ui:'customers',disableLocalDemo:true,anyStaffPermission:['customer-contacts:manage'],
  handle:context=>new CustomerService(context.env,context.manifest,context.modules).manage(context)};
