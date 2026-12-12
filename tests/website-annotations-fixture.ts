import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {accountFixture} from './accounts-fixture.ts';

export const staff='/api/modules/website-annotations';
export const listedWebsite='https://studio.example.test';
export const portal=(company:string)=>'/api/customer/companies/'+company+'/modules/website-annotations';

export async function annotationFixture(runtime='packages/admin',browser=false,websiteOrigin=listedWebsite){
  const f=await accountFixture(browser,runtime,true,websiteOrigin);
  try{
    await f.migrate();
    const scope=JSON.stringify([f.manifest.installationId,f.manifest.site.id,f.origin]);
    const apply=async(name:string)=>{
      const sql=await readFile(join(runtime,'migrations',name),'utf8');
      for(const statement of sql.split('-- statement-breakpoint').map(s=>s.trim()).filter(Boolean))await f.db.prepare(statement).run();
    };
    await apply('0015_customer_accounts.sql');
    for(const id of ['a','b'])await f.db.prepare('INSERT INTO customer_companies(scope,id,name) VALUES(?,?,?)').bind(scope,id,'Studio '+id.toUpperCase()).run();
    await apply('0017_website_annotations.sql');
    const owner=await f.login(await f.seed('owner')),analyst=await f.login(await f.seed('analyst','analyst'));
    async function contact(company:string,grants:string[]){
      const raw=randomBytes(32).toString('hex'),email=company+'@example.test';
      await f.db.prepare("INSERT INTO customer_people(scope,id,email,salt,tag,iterations,key_bits) VALUES(?,?,?,'fixture','fixture',100000,1536)").bind(scope,company,email).run();
      await f.db.prepare('INSERT INTO customer_memberships(scope,company_id,person_id,grants) VALUES(?,?,?,?)').bind(scope,company,company,JSON.stringify(grants)).run();
      await f.db.prepare('INSERT INTO customer_sessions(scope,digest,person_id,revision,expires_at) VALUES(?,?,?,1,unixepoch()+3600)').bind(scope,f.hash(raw),company).run();
      return (browser?'vitris-customer-local':'__Host-vitris-customer')+'='+raw;
    }
    const a=await contact('a',['annotations:create']),b=await contact('b',['annotations:create']);
    const setup=await f.request(staff+'/setup',{origin:websiteOrigin,company:'a',revision:0},owner);
    if(setup.status!==200)throw Error('Review fixture setup: '+await setup.text());
    const {sites}=await (await f.request(staff,undefined,owner)).json() as {sites:{id:string}[]};
    return {...f,site:sites[0].id,scope,owner,analyst,a,b};
  }catch(e){await f.app.dispose();throw e;}
}
