import type {AdminManifest} from '../../../contracts/src/index.ts';
import {validEmail,type EmailModuleConfig} from '../../../contracts/src/email-campaigns.ts';
import type {CampaignEnv,CampaignMessage} from './env.ts';
import {decrypt,hmac,verifyHmac,scopeOf,pilotRecipients} from './shared.ts';
import {EmailEngine,type JobRow} from './engine.ts';

export const schedulerPath='/api/modules/email-campaigns/hooks/scheduler';
const dispatchPath='/email-campaigns/dispatch';
const knownRejections=new Set(['E_RATE_LIMIT_EXCEEDED','E_DAILY_LIMIT_EXCEEDED','E_SENDER_NOT_VERIFIED','E_RECIPIENT_NOT_ALLOWED','E_RECIPIENT_SUPPRESSED','E_ACCOUNT_SUSPENDED','E_SENDER_DOMAIN_NOT_AVAILABLE','E_VALIDATION_ERROR','E_HEADER_NOT_ALLOWED']);
async function signed(env:CampaignEnv,manifest:AdminManifest,purpose:string,body:string){const timestamp=String(Date.now());return {'content-type':'application/json','x-vitris-email-time':timestamp,'x-vitris-email-signature':await hmac(env.CAMPAIGN_SCHEDULER_KEY||'',scopeOf(manifest)+'|'+purpose+'|'+timestamp+'|'+body)};}
async function authorized(request:Request,env:CampaignEnv,manifest:AdminManifest,purpose:string,body:string){
 const time=request.headers.get('x-vitris-email-time')||'',signature=request.headers.get('x-vitris-email-signature')||'';
 return request.method==='POST'&&!request.headers.has('origin')&&!!env.CAMPAIGN_SCHEDULER_KEY&&/^\d{13}$/.test(time)&&Math.abs(Date.now()-Number(time))<120000&&/^[a-f0-9]{64}$/.test(signature)&&await verifyHmac(env.CAMPAIGN_SCHEDULER_KEY,scopeOf(manifest)+'|'+purpose+'|'+time+'|'+body,signature);
}
async function smallBody(request:Request){const reader=request.body?.getReader();if(!reader)return '';let value='',size=0;const decoder=new TextDecoder();for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>1024){await reader.cancel();throw Error('Request too large');}value+=decoder.decode(part.value,{stream:true});}return value+decoder.decode();}
/** Pages delegates only an already prepared encrypted job to its private Worker. */
export function deliveryEnvironment(env:CampaignEnv,manifest:AdminManifest):CampaignEnv {
 if(env.CAMPAIGN_EMAIL||!env.CAMPAIGN_DELIVERY||!env.CAMPAIGN_SCHEDULER_KEY)return env;
 return {...env,CAMPAIGN_EMAIL:{async send(message:CampaignMessage){
  const jobId=message.headers?.['X-Vitris-Message'];if(!jobId)throw Error('Prepared message identity missing');
  const body=JSON.stringify({jobId});
  const response=await env.CAMPAIGN_DELIVERY!.fetch('https://email-worker.invalid'+dispatchPath,{method:'POST',body,headers:await signed(env,manifest,'dispatch',body),signal:AbortSignal.timeout(25000)});
  const value=await response.json() as {messageId?:string;code?:string};
  if(response.ok&&value.messageId)return {messageId:value.messageId};
  if(value.code&&knownRejections.has(value.code))throw Object.assign(Error('Native sender rejected the prepared job'),{code:value.code});
  throw Error('Submission outcome requires review');
 }}};
}
export async function scheduledAdminTick(env:CampaignEnv,manifest:AdminManifest){
 const body=JSON.stringify({minute:Math.floor(Date.now()/60000)});
 const response=await fetch(manifest.adminOrigin+schedulerPath,{method:'POST',redirect:'manual',body,headers:await signed(env,manifest,'tick',body),signal:AbortSignal.timeout(55000)});
 if(response.status!==200||(await response.json() as {ok?:boolean}).ok!==true)throw Error('Email scheduler unavailable');
}
export async function acceptSchedulerTick(request:Request,env:CampaignEnv,manifest:AdminManifest,config:EmailModuleConfig){
 if(config.scheduler!=='admin')return new Response('Not found',{status:404});
 const body=await smallBody(request);if(!await authorized(request,env,manifest,'tick',body))return Response.json({ok:false},{status:401});
 const input=JSON.parse(body) as {minute:number};if(!Number.isSafeInteger(input.minute)||Math.abs(input.minute-Math.floor(Date.now()/60000))>1)return Response.json({ok:false},{status:400});
 const nonce=String(input.minute),site=manifest.site.id;
 await env.DB.prepare('DELETE FROM email_scheduler_ticks WHERE site_id=? AND created_at<?').bind(site,Date.now()-86400000).run();
 const claim=await env.DB.prepare('INSERT OR IGNORE INTO email_scheduler_ticks(site_id,nonce,created_at) VALUES(?,?,?) RETURNING nonce').bind(site,nonce,Date.now()).first();
 if(!claim)return Response.json({ok:true,replayed:true});
 try{await new EmailEngine(deliveryEnvironment(env,manifest),manifest,config).tick();await env.DB.prepare('UPDATE email_scheduler_ticks SET completed_at=? WHERE site_id=? AND nonce=?').bind(Date.now(),site,nonce).run();return Response.json({ok:true});}
 catch(error){await env.DB.prepare('DELETE FROM email_scheduler_ticks WHERE site_id=? AND nonce=? AND completed_at IS NULL').bind(site,nonce).run();throw error;}
}
export async function dispatchPreparedJob(request:Request,env:CampaignEnv,manifest:AdminManifest,config:EmailModuleConfig){
 if(new URL(request.url).pathname!==dispatchPath)return new Response('Not found',{status:404});
 const body=await smallBody(request);if(!await authorized(request,env,manifest,'dispatch',body))return new Response('Not found',{status:404});
 const reject=(code:string,status=409)=>Response.json({code},{status});
 const engine=new EmailEngine(env,manifest,config),settings=await engine.settings();
 if(!manifest.modules.includes('email-campaigns')||!settings.data.enabled||settings.data.mode!=='send'||!env.CAMPAIGN_EMAIL||!(await engine.readiness()).liveReady)return reject('E_SENDER_NOT_VERIFIED');
 const input=JSON.parse(body) as {jobId:string};if(typeof input.jobId!=='string'||!/^[\w-]{1,100}$/.test(input.jobId))return reject('E_VALIDATION_ERROR');
 const site=manifest.site.id,job=await env.DB.prepare('SELECT * FROM email_jobs WHERE site_id=? AND id=?').bind(site,input.jobId).first<JobRow>();
 const previous=await env.DB.prepare('SELECT state,provider_message_id FROM email_dispatches WHERE site_id=? AND job_id=?').bind(site,input.jobId).first<{state:string;provider_message_id:string|null}>();
 if(previous?.state==='submitted'&&previous.provider_message_id)return Response.json({messageId:previous.provider_message_id});
 if(previous)return reject('submission_unknown');
 if(!job||job.mode!=='send'||job.state!=='sending'||!job.message_cipher||job.lease_until<=Date.now())return reject('E_VALIDATION_ERROR');
 const message=await decrypt<CampaignMessage>(env,engine.scope+'|message|'+job.id,job.message_cipher),payload=await decrypt<{testRecipient?:string;confirmationToken?:string;email:string}>(env,engine.scope+'|job|'+job.id,job.payload_cipher),contact=await engine.contact(job.contact_id);
 const owner=await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='owner' AND active=1").bind(job.actor_id).first();
 if(!owner||!contact||contact.email!==payload.email||message.headers?.['X-Vitris-Message']!==job.id||(typeof message.from==='string'?message.from:message.from.email)!==env.CAMPAIGN_FROM)return reject('E_VALIDATION_ERROR');
 const pilot=pilotRecipients(env);if(pilot&&!pilot.includes(message.to.toLowerCase()))return reject('E_RECIPIENT_NOT_ALLOWED');
 if(payload.testRecipient){let allowed:string[]=[];try{allowed=JSON.parse(env.CAMPAIGN_TEST_RECIPIENTS||'[]');}catch{}if(!allowed.includes(message.to)||Date.now()-job.created_at>86400000)return reject('E_RECIPIENT_NOT_ALLOWED');}
 else if(message.to!==contact.email||!payload.confirmationToken&&await engine.eligibility(contact,job.purpose))return reject('E_RECIPIENT_SUPPRESSED');
 if(job.purpose==='newsletter-draft'&&!payload.confirmationToken)return reject('E_VALIDATION_ERROR');
 const claim=await env.DB.prepare(`INSERT OR IGNORE INTO email_dispatches(site_id,job_id,state,created_at) SELECT site_id,id,'sending',? FROM email_jobs WHERE site_id=? AND id=? AND state='sending' AND lease_until>? AND message_cipher=? AND EXISTS(SELECT 1 FROM email_records r WHERE r.site_id=email_jobs.site_id AND r.kind='settings' AND r.id='settings' AND r.revision=? AND json_extract(r.data_json,'$.enabled')=1 AND json_extract(r.data_json,'$.mode')='send') AND (campaign_id='' OR (campaign_id LIKE 'auto_%' AND EXISTS(SELECT 1 FROM email_enrollments e JOIN email_records a ON a.site_id=e.site_id AND a.kind='automation' AND a.id=e.automation_id WHERE e.site_id=email_jobs.site_id AND e.id=substr(email_jobs.campaign_id,6) AND e.state='active' AND json_extract(a.data_json,'$.status')='active')) OR EXISTS(SELECT 1 FROM email_records r WHERE r.site_id=email_jobs.site_id AND r.kind='campaign' AND r.id=email_jobs.campaign_id AND json_extract(r.data_json,'$.status') IN ('running','scheduled','preparing')))` ).bind(Date.now(),site,job.id,Date.now(),job.message_cipher,settings.revision).run();
 if(!claim.meta.changes)return reject('submission_unknown');
 try{
  const result=await env.CAMPAIGN_EMAIL.send(message);if(!result?.messageId)throw Error('Missing receipt');
  await env.DB.batch([env.DB.prepare("UPDATE email_dispatches SET state='submitted',provider_message_id=? WHERE site_id=? AND job_id=?").bind(result.messageId,site,job.id),env.DB.prepare("UPDATE email_jobs SET state='submitted',provider_message_id=?,lease_id=NULL,lease_until=0,reason=NULL,updated_at=? WHERE site_id=? AND id=? AND state IN ('sending','uncertain') AND provider_message_id IS NULL").bind(result.messageId,Date.now(),site,job.id)]);
  return Response.json({messageId:result.messageId});
 }catch(error){const code=error&&typeof error==='object'&&'code'in error?String(error.code):'';if(knownRejections.has(code)){await env.DB.prepare('DELETE FROM email_dispatches WHERE site_id=? AND job_id=?').bind(site,job.id).run();return reject(code);}await env.DB.prepare("UPDATE email_dispatches SET state='uncertain' WHERE site_id=? AND job_id=?").bind(site,job.id).run();return reject('submission_unknown',503);}
}
