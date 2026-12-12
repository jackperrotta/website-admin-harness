import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {invoiceDay,invoiceDeadline} from '../packages/admin/src/billing/due-date.ts';
import {stripeFixture} from './stripe-fixture.ts';

const password='Synthetic customer passphrase';
const newPassword='Different customer passphrase';
const config={invoiceOnly:true,invoiceTimezone:'America/New_York',customerInvoiceVisibility:'sent',prices:[]} as const;

test('invoice calendar deadlines preserve the local date through DST and reject invalid dates',()=>{
  assert.equal(new Date(invoiceDeadline('2027-03-14',config.invoiceTimezone)!*1000).toISOString(),'2027-03-15T03:59:59.000Z');
  assert.equal(new Date(invoiceDeadline('2027-11-07',config.invoiceTimezone)!*1000).toISOString(),'2027-11-08T04:59:59.000Z');
  assert.equal(invoiceDeadline('2011-12-30','Pacific/Apia'),null);
  assert.equal(invoiceDeadline('2027-02-29','UTC'),null);
  assert.equal(invoiceDeadline('junk','UTC'),null);
});

test('separate accounts enforce company grants, audited staff delegation, artwork and invoice visibility',async t=>{
  const f=await stripeFixture({customers:true,config:{...config,prices:[]}});
  t.after(()=>f.app.dispose());
  const request=(path:string,data?:unknown,cookie='',override:Record<string,string>={})=>f.app.dispatchFetch(f.origin+path,{
    method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:f.origin,'content-type':'application/json'}),...override},
    ...(data===undefined?{}:{body:JSON.stringify(data)})
  });
  async function expect(r:Promise<Awaited<ReturnType<typeof request>>>,status:number){
    const response=await r;assert.equal(response.status,status,await response.clone().text());return response;
  }
  const json=async <T,>(r:Promise<Awaited<ReturnType<typeof request>>>,status=200):Promise<T>=>await (await expect(r,status)).json() as T;
  const staff='/api/modules/customers',base='/api/customer';
  const owner=f.cookies.owner,operator=f.cookies.editor;
  const grantPath='/api/access/staff-grants';
  const grant=(permissions:string[])=>request(grantPath,{userId:'editor',grants:permissions,password:'Synthetic owner passphrase'},owner);
  await expect(request(staff,undefined,operator),403);
  await expect(grant(['billing:connection:manage']),400);
  await expect(grant(['customer-contacts:manage','billing:invoices:read','billing:invoices:write','billing:invoices:send']),200);
  const company=async(name:string,reference:string)=>json<{id:string}>(request(staff,{name,reference},operator),201);
  const a=await company('Studio One','demo-one'),b=await company('Studio Two','demo-two');
  await expect(request(staff,{name:'Duplicate Studio',reference:'demo-one'},operator),409);

  async function mailToken(email:string,action:'invite'|'reset'){
    for(let i=0;i<10;i++){
      await f.tick();
      const row=await f.db.prepare(`SELECT message FROM fixture_mail WHERE json_extract(message,'$.to')=? AND json_extract(message,'$.text') LIKE ? ORDER BY rowid DESC LIMIT 1`)
        .bind(email,'%/customer/'+action+'#token=%').first<{message:string}>();
      if(row)return (JSON.parse(row.message).text as string).match(/#token=([a-f0-9]{64})/)![1];
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error('Missing captured customer email');
  }
  async function invite(companyId:string,email:string,grants:string[]){
    await expect(request(`${staff}/${companyId}/invitations`,{email,grants},operator),201);
    return mailToken(email,'invite');
  }
  const signIn=async(email:string,pwd=password)=> (await expect(request(base+'/sign-in',{email,password:pwd}),200)).headers.get('set-cookie')!.split(';')[0];
  const designer='owner@example.test',bookkeeper='bookkeeper@example.test';
  const token=await invite(a.id,designer,['artwork:upload']);
  const early=await json<{existing:boolean}>(request(base+'/action',{token}));
  assert.equal(early.existing,false);
  const activation={token,password,confirmation:password};
  const simultaneous=await Promise.all([request(base+'/complete',activation),request(base+'/complete',activation)]);
  assert.equal(simultaneous.filter(res=>res.status===200).length,1);
  const designerCookie=await signIn(designer);
  await expect(request(staff,undefined,designerCookie),401);
  assert.equal((await json<{user:null}>(request(base+'/session',undefined,owner))).user,null);
  const localA=await json<{companies:{id:string}[]}>(request(base+'/session',undefined,designerCookie));
  assert.deepEqual(localA.companies.map(c=>c.id),[a.id]);
  const bookkeeperToken=await invite(a.id,bookkeeper,['invoices:read','invoices:pay']);
  await expect(request(base+'/complete',{token:bookkeeperToken,password,confirmation:password}),200);
  const bookkeeperCookie=await signIn(bookkeeper);
  const secondToken=await invite(b.id,designer,['invoices:read']);
  assert.notEqual(token,secondToken);
  await expect(request(base+'/complete',{token:secondToken,password:newPassword,confirmation:newPassword}),401);
  await expect(request(base+'/complete',{token:secondToken},designerCookie),200);
  await expect(request(base+'/complete',{token:secondToken},designerCookie),400);
  assert.deepEqual((await json<{companies:{id:string}[]}>(request(base+'/session',undefined,designerCookie))).companies.map(c=>c.id),[a.id,b.id]);

  const artwork=`${base}/companies/${a.id}/artwork/${randomUUID()}`;
  const upload=(cookie:string,file='%PDF-1.7\nfixture',origin=f.origin)=>f.app.dispatchFetch(f.origin+artwork,{method:'PUT',
    headers:{cookie,origin,'content-type':'application/pdf','x-artwork-name':encodeURIComponent('Artwork É.pdf')},body:file});
  await expect(upload(designerCookie,'wrong format'),400);
  await expect(upload(designerCookie,undefined,'https://other.example.test'),403);
  await expect(upload(bookkeeperCookie),403);
  await expect(upload(designerCookie),201);
  await expect(upload(designerCookie),200);
  await expect(upload(designerCookie,'%PDF-1.7\nchanged'),409);
  const artworkId=artwork.split('/').at(-1)!;
  const file=await expect(request(`${staff}/${a.id}/artwork/${artworkId}`,undefined,operator),200);
  assert.match(file.headers.get('content-disposition')!,/attachment/);
  await expect(request(`${staff}/${b.id}/artwork/${artworkId}`,undefined,operator),404);

  await expect(f.request('/connection/verify',{},'editor'),403);
  await expect(f.request('/connection/verify',{}),200);
  const customer=await json<{result:{customerId:string}}>(f.request('/customers',{name:'Studio One',email:bookkeeper,idempotencyKey:randomUUID()}));
  const customerId=customer.result.customerId;
  await expect(f.request('/companies/link',{companyId:a.id,customerId,reviewed:false}),400);
  await expect(f.request('/companies/link',{companyId:a.id,customerId,reviewed:true}),200);
  await expect(f.request('/companies/link',{companyId:b.id,customerId,reviewed:true}),409);
  await expect(f.request(`/customers/${customerId}/checkout`,{}),404);
  const dueDate=invoiceDay(Math.floor(Date.now()/1000)+86400*30,config.invoiceTimezone);
  const draft=await json<{result:{draftId:string}}>(f.request('/drafts',{customerId,description:'Print invoice',dueDate,revision:0,
    lines:[{description:'Print placement',quantity:1,unitAmount:12500}],idempotencyKey:randomUUID()},'editor'));
  const issueKey=randomUUID(),issuePath='/drafts/'+draft.result.draftId+'/issue',issue={revision:0,reviewed:true,idempotencyKey:issueKey};
  f.protocol.dropAfter='/invoices';
  await expect(f.request(issuePath,issue,'editor'),503);
  const finalized=await json<{result:{invoiceId:string}}>(f.request(issuePath,issue,'editor'));
  assert.deepEqual(await json(f.request(issuePath,issue,'editor')),finalized);
  const invoiceId=finalized.result.invoiceId,object=f.protocol.objects.get(invoiceId)!;
  assert.equal(object.due_date,invoiceDeadline(dueDate,config.invoiceTimezone));
  const ap=`${base}/companies/${a.id}/modules/billing`,bp=`${base}/companies/${b.id}/modules/billing`;
  assert.deepEqual((await json<{rows:unknown[]}>(request(ap,undefined,bookkeeperCookie))).rows,[]);
  const sendPath='/invoices/'+invoiceId+'/send';
  const send=()=>f.request(sendPath,{reviewed:true,idempotencyKey:randomUUID()},'editor');
  await expect(send(),200);
  await expect(send(),200);
  assert.equal(f.protocol.calls.filter(call=>call.method==='POST'&&call.path.endsWith('/send')).length,1);
  await expect(request(ap,undefined,designerCookie),403);
  await expect(request(bp+'/'+invoiceId,undefined,designerCookie),404);
  await expect(request(bp,undefined,bookkeeperCookie),404);
  object.amount_remaining=12500;
  const payment=await json<{url:string}>(request(ap+'/'+invoiceId+'/pay',{},bookkeeperCookie));
  assert.match(payment.url,/^https:\/\/invoice\.stripe\.com\//);
  object.status='paid';object.amount_paid=12500;object.amount_remaining=0;
  await expect(f.webhook(f.protocol.event(object,'evt_paid','invoice.paid')),200);
  await expect(f.webhook(f.protocol.event({...object,status:'open'},'evt_late','invoice.payment_failed')),200);
  await f.tick();
  const invoice=await json<{status:string;remaining:number;dueDate:string}>(request(ap+'/'+invoiceId,undefined,bookkeeperCookie));
  assert.equal(invoice.status,'paid');assert.equal(invoice.remaining,0);assert.equal(invoice.dueDate,dueDate);
  await expect(request(ap+'/'+invoiceId+'/pay',{},bookkeeperCookie),409);
  const summary=await expect(request(ap+'/'+invoiceId+'/document',undefined,bookkeeperCookie),200);
  assert.doesNotMatch(await summary.text(),/stripe\.com/);

  const detail=await json<{members:{id:string;email:string}[]}>(request(staff+'/'+a.id,undefined,operator));
  const member=detail.members.find(m=>m.email===designer)!;
  await expect(request(staff+'/'+a.id+'/members/'+member.id,{active:true,grants:['artwork:upload','invoices:read']},operator),200);
  await expect(request(ap+'/'+invoiceId+'/document',undefined,designerCookie),200);
  await expect(request(ap+'/'+invoiceId+'/pay',{},designerCookie),403);
  await expect(request(ap+'/'+invoiceId+'/pdf',undefined,designerCookie),403);
  await expect(request(staff+'/'+a.id+'/members/'+member.id,{active:false},operator),200);
  await expect(upload(designerCookie),404);
  const reset=await json(request(base+'/reset',{email:designer}));
  assert.deepEqual(await json(request(base+'/reset',{email:'unknown@example.test'})),reset);
  const resetToken=await mailToken(designer,'reset');
  await expect(request(base+'/complete',{token:resetToken,password:newPassword,confirmation:newPassword}),200);
  const revoked=await json<{user:null}>(request(base+'/session',undefined,designerCookie));
  assert.equal(revoked.user,null);
  await signIn(designer,newPassword);
  await expect(grant([]),200);
  await expect(request(staff,undefined,operator),403);
  await expect(f.request('',undefined,'editor'),403);
});

test('installed customer and custom module routes respect manifest disablement',async t=>{
  const f=await stripeFixture({customers:true,customModule:true,enabled:false,config:{...config,prices:[]}});
  t.after(()=>f.app.dispose());
  for(const path of ['/customer','/api/customer/session','/api/modules/customers','/api/modules/demo-advertisers']){
    const response=await f.app.dispatchFetch(f.origin+path,{headers:{cookie:f.cookies.owner}});
    assert.equal(response.status,404,path);
  }
});
