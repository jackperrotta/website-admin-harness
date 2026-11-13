import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {emailFixture} from './email-campaigns-fixture.ts';
import type {EmailAutomation} from '../packages/contracts/src/email-campaigns.ts';
async function enquiry(f:Awaited<ReturnType<typeof emailFixture>>,email='reply-customer@example.test'){
 const a=await f.result<EmailAutomation>(await f.post('/automations',{id:'',revision:0,name:'Reply check',trigger:'lead.created',purpose:'enquiry-response',steps:[{type:'send',templateId:'starter-response'},{type:'wait',minutes:2880},{type:'send',templateId:'starter-response'},{type:'exit'}]}));
 await f.post('/automations/publish',{id:a.id,revision:a.revision,reviewed:true});
 await f.event({version:1,mode:'production',id:'reply-event',installationId:f.manifest.installationId,siteId:f.manifest.site.id,type:'lead.created',occurredAt:new Date().toISOString(),contact:{email,name:'Reply Customer',interactionRef:'requested-reply'}});
 await f.tick();await f.tick();
 return (await f.db.prepare('SELECT * FROM email_enrollments').first())!;
}
const inbound=(f:Awaited<ReturnType<typeof emailFixture>>,to:string,headers:Record<string,string>={},id='matching')=>f.app.dispatchFetch(f.origin+'/__fixture/reply',{method:'POST',body:JSON.stringify({from:'reply-customer@example.test',to,headers:{from:'reply-customer@example.test','message-id':'<'+id+'@example.test>','authentication-results':'mx.cloudflare.net; dmarc=pass',...headers}})});
test('shared reply tokens stop the correct capture enquiry and expose scoped forwarding history',async()=>{
 const f=await emailFixture({replies:true});try{
  await f.settings();const enrollment=await enquiry(f),job=await f.db.prepare('SELECT id FROM email_jobs').first<{id:string}>();
  const capture=await(await f.get('/capture?job='+job!.id)).json() as {message:{replyTo:string}};assert.match(capture.message.replyTo,/^reply\+[a-f0-9]{48}@replies.example.test$/);
  for(const [id,headers] of [['automatic',{'auto-submitted':'auto-replied'}],['other',{from:'other@example.test'}]] as const){await inbound(f,capture.message.replyTo,headers,id);assert.equal((await f.db.prepare('SELECT state FROM email_enrollments').first())?.state,'active');}
  const forged=await(await inbound(f,capture.message.replyTo,{'authentication-results':'mx.cloudflare.net; dmarc=fail, mx.cloudflare.net; dmarc=pass'},'forged')).json() as {rejected:string[]};assert.equal(forged.rejected.length,1);
  const accepted=await(await inbound(f,capture.message.replyTo)).json() as {forwarded:string[]};assert.deepEqual(accepted.forwarded,['owner@example.test']);
  assert.deepEqual((await(await inbound(f,capture.message.replyTo)).json() as {forwarded:string[]}).forwarded,[]);
  assert.equal((await f.db.prepare('SELECT state FROM email_enrollments').first())?.state,'stopped');
  const timeline=await(await f.get('/timeline?contact='+enrollment.contact_id)).json() as {replies:{outcome:string;forwarded_at:number}[]};assert.equal(timeline.replies.filter(r=>r.outcome==='matched'&&r.forwarded_at).length,1);
  assert.equal((await f.get('/timeline?contact='+enrollment.contact_id,'analyst')).status,403);
  assert.equal((await f.get('/timeline?contact='+enrollment.contact_id,'owner','http://127.0.0.1:'+(f.port+1))).status,404);
  await f.advance(3*86400000);await f.tick();assert.equal((await f.db.prepare('SELECT count(*) n FROM email_jobs').first())?.n,1);
 }finally{await f.dispose();}
});
test('private native sender receives the token before submission and handles a real-shaped reply without enabling other recipients',async()=>{
 const sent:Record<string,unknown>[]=[];const f=await emailFixture({replies:true,privateDelivery:true,bindingOverrides:{CAMPAIGN_PILOT_RECIPIENTS:'["reply-customer@example.test"]'},mail:async m=>{sent.push(m);return {messageId:'native-reply-pilot'};}});try{
  await f.settings({mode:'send'});await enquiry(f);assert.equal(sent.length,1);assert.match(String(sent[0].replyTo),/^reply\+/);
  const result=await(await inbound(f,String(sent[0].replyTo))).json() as {forwarded:string[]};assert.deepEqual(result.forwarded,['owner@example.test']);assert.equal((await f.db.prepare('SELECT state FROM email_enrollments').first())?.state,'stopped');
  const job=(await f.db.prepare('SELECT id FROM email_jobs').first<{id:string}>())!;
  const body=JSON.stringify({jobId:job.id}),time=String(Date.now()),scope=f.manifest.installationId+'|'+f.manifest.site.id+'|'+f.origin;
  const signature=createHmac('sha256',f.websiteKey).update(scope+'|dispatch|'+time+'|'+body).digest('hex');
  const replay=await f.app.dispatchFetch(f.origin+'/__fixture/dispatch',{method:'POST',body,headers:{'x-vitris-email-time':time,'x-vitris-email-signature':signature}});assert.equal(replay.status,200);assert.equal(sent.length,1);
  assert.equal((await f.app.dispatchFetch(f.origin+'/__fixture/dispatch',{method:'POST',body})).status,404);
  await f.contact({email:'outside-pilot@example.test'});const c=await f.campaign();assert.equal((await f.post('/campaigns/approve',{id:c.id,revision:c.revision,audienceCount:1,reviewed:true})).status,200);await f.tick();assert.equal(sent.filter(m=>m.to==='outside-pilot@example.test').length,0);
  assert.equal((await f.db.prepare("SELECT count(*) n FROM email_jobs WHERE reason='pilot_recipient_not_allowed'").first())?.n,1);
 }finally{await f.dispose();}
});
test('disabled native sending cannot dispatch from a private service binding',async()=>{
 let sent=0;const f=await emailFixture({privateDelivery:true,bindingOverrides:{CAMPAIGN_SEND_ENABLED:'0'},mail:async()=>{sent++;return {messageId:'must-not-send'};}});try{
  await f.settings();await f.contact();const c=await f.campaign();await f.post('/campaigns/approve',{id:c.id,revision:c.revision,audienceCount:1,reviewed:true});await f.tick();
  assert.equal(sent,0);assert.equal((await f.db.prepare('SELECT state FROM email_jobs').first())?.state,'captured');
  const body=JSON.stringify({jobId:'invented'}),time=String(Date.now()),signature=createHmac('sha256',f.websiteKey).update(f.manifest.installationId+'|'+f.manifest.site.id+'|'+f.origin+'|dispatch|'+time+'|'+body).digest('hex');
  const response=await f.app.dispatchFetch(f.origin+'/__fixture/dispatch',{method:'POST',body,headers:{'x-vitris-email-time':time,'x-vitris-email-signature':signature}});assert.equal(response.status,409);assert.equal(sent,0);
 }finally{await f.dispose();}
});
test('signed admin scheduler rejects anonymous and cross-purpose requests and deduplicates a minute',async()=>{
 const f=await emailFixture({scheduler:'admin',replies:true});try{
  await f.settings();const body=JSON.stringify({minute:Math.floor(Date.now()/60000)}),time=String(Date.now()),scope=f.manifest.installationId+'|'+f.manifest.site.id+'|'+f.origin;
  const send=(signature:string)=>f.app.dispatchFetch(f.origin+'/api/modules/email-campaigns/hooks/scheduler',{method:'POST',body,headers:{'x-vitris-email-time':time,'x-vitris-email-signature':signature}});
  assert.equal((await send('0'.repeat(64))).status,401);
  assert.equal((await send(createHmac('sha256',f.websiteKey).update(scope+'|dispatch|'+time+'|'+body).digest('hex'))).status,401);
  const signature=createHmac('sha256',f.websiteKey).update(scope+'|tick|'+time+'|'+body).digest('hex');
  assert.equal((await send(signature)).status,200);assert.equal((await(await send(signature)).json() as {replayed:boolean}).replayed,true);
  assert.ok((await f.db.prepare('SELECT completed_at FROM email_scheduler_ticks').first())?.completed_at);
  await f.app.dispatchFetch(f.origin+'/__fixture/disable');assert.equal((await send(signature)).status,404);
 }finally{await f.dispose();}
});
test('an ambiguous private dispatch is retained for review and cannot submit the same job again',async()=>{
 let attempts=0;const f=await emailFixture({privateDelivery:true,mail:async()=>{attempts++;throw Error('Lost provider response');}});try{
  await f.settings({mode:'send'});await f.contact();const c=await f.campaign();await f.post('/campaigns/approve',{id:c.id,revision:c.revision,audienceCount:1,reviewed:true});await f.tick();await f.tick();
  assert.equal(attempts,1);assert.equal((await f.db.prepare('SELECT state FROM email_jobs').first())?.state,'uncertain');assert.equal((await f.db.prepare('SELECT state FROM email_dispatches').first())?.state,'uncertain');
 }finally{await f.dispose();}
});
