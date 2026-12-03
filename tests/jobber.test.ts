import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createAdmin,type AdminEnv} from '../packages/admin/dist/worker.js';
import {jobberEmbed,shareLinkFromJobberSnippet} from '../packages/contracts/src/jobber.ts';

const hub='00000000-0000-4000-8000-000000000001';
const host='https://clienthub.getjobber.com';
const bookingUrl=host+'/booking/'+hub;
const quoteUrl=host+'/hubs/'+hub+'/public/requests/123/new?utm_source=referral';
test('Jobber embeds retain form identity and allow only public form links',()=>{
  assert.equal(new URL(jobberEmbed(quoteUrl)!.embedUrl).pathname,'/hubs/'+hub+'/public/requests/123/embedded_new');
  assert.equal(new URL(jobberEmbed(quoteUrl)!.href).searchParams.get('utm_source'),'referral');
  assert.equal(new URL(jobberEmbed(bookingUrl)!.embedUrl).pathname,'/booking/'+hub+'/embedded');
  const legacy=jobberEmbed(host+'/client_hubs/'+hub+'/public/work_request/new?request_form_id=321')!;
  assert.ok(legacy.wrapper); assert.equal(new URL(legacy.embedUrl).searchParams.get('request_form_id'),'321');
  assert.equal(shareLinkFromJobberSnippet('<script form_url="'+host+'/client_hubs/'+hub+'/public/work_request/embedded_work_request_form?form_id=12&amp;utm_source=website"></script>'),host+'/client_hubs/'+hub+'/public/work_request/new?form_id=12&utm_source=website');
  assert.equal(shareLinkFromJobberSnippet('<iframe src="'+bookingUrl+'/embedded"></iframe>'),bookingUrl);
  assert.equal(shareLinkFromJobberSnippet('<script src="https://example.test/other"></script>'),undefined);
  for (const input of [host+'/login',bookingUrl+'?token=private',bookingUrl+'#secret',bookingUrl.replace('https:','http:'),
    bookingUrl.replace('clienthub.','other.'),bookingUrl.replace('https://','https://secret@'),'<iframe>']) assert.equal(jobberEmbed(input),undefined);
});

test('Jobber forms start paused, change independently and stay scoped to one authorized installation',async t=>{
  const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
  const migrate=(file:string)=>db.exec(readFileSync('packages/admin/migrations/'+file,'utf8'));
  migrate('0001_core.sql');
  const prepare=(sql:string,values:Array<string|number>=[])=>({
    bind:(...params:Array<string|number>)=>prepare(sql,params),
    first:async()=>db.prepare(sql).get(...values)??null,
    run:async()=>db.prepare(sql).run(...values),
  });
  for (const role of ['owner','editor']) {
    db.prepare('INSERT INTO users(id,email,role) VALUES(?,?,?)').run(role,role+'@example.test',role);
    db.prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES(?,?,?)').run(createHash('sha256').update(role).digest('hex'),role,Math.floor(Date.now()/1000)+600);
  }
  const env={DB:{prepare}} as unknown as AdminEnv;
  const site='https://website.example.test',origin='https://admin.example.test';
  function installation(id:string,modules=['jobber']) {
    return createAdmin({schemaVersion:1,installationId:id,business:{name:'Fixture',initials:'F'},site:{name:'Fixture',id:'site',origin:site},adminOrigin:origin,modules});
  }
  const a=installation('a'), b=installation('b');
  const route='/api/settings/jobber',pub='/api/jobber/v1/placements';
  const call=(app:typeof a,path:string,role='owner',data?:unknown,source=origin)=>app.fetch(new Request(origin+path,{
    method:data?'POST':'GET',headers:{origin:source,cookie:'__Host-vitris-admin='+role,'content-type':'application/json'},
    ...(data?{body:JSON.stringify(data)}:{})
  }),env);
  const read=async(app:typeof a)=>{const response=await call(app,pub,'',undefined,site);assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),site);return response.json() as Promise<{installationId:string;placements:Record<string,unknown>}>;};
  assert.equal((await call(a,route)).status,503);
  migrate('0018_jobber_forms.sql');
  const disabled=installation('a',[]);
  const draft={revision:0,booking:{url:bookingUrl,enabled:true},quote:{url:quoteUrl,enabled:false}};
  assert.equal((await call(disabled,pub,'',undefined,site)).status,404);
  assert.equal((await call(disabled,route,'owner',draft)).status,404);
  assert.equal((await call(a,route,'')).status,401);
  assert.equal((await call(a,route,'editor',draft)).status,403);
  assert.equal((await call(a,route,'owner',draft,site)).status,403);
  assert.equal((await call(a,pub,'',undefined,'https://other.example.test')).status,403);
  assert.equal((await call(a,route,'owner',{...draft,siteId:'other'})).status,400);
  assert.equal((await call(a,route,'owner',{...draft,booking:{url:'',enabled:true}})).status,400);
  assert.deepEqual((await read(a)).placements,{});
  assert.equal((await call(a,route,'owner',draft)).status,200);
  assert.equal((await call(a,route,'owner',draft)).status,409);
  assert.deepEqual(Object.keys((await read(a)).placements),['booking']);
  assert.deepEqual((await read(b)).placements,{});
  const switched={revision:1,booking:{...draft.booking,enabled:false},quote:{...draft.quote,enabled:true}};
  assert.equal((await call(a,route,'owner',switched)).status,200);
  assert.deepEqual(Object.keys((await read(a)).placements),['quote']);
  assert.equal((await read(b)).installationId,'b');
});
