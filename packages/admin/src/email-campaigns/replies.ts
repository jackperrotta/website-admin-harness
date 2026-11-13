import {newReplyToken,replyHash,openReplyCipher,sealReplyCipher} from './reply-crypto.ts';
import {parseManifest,type AdminManifest} from '../../../contracts/src/index.ts';
import type {EmailModuleConfig} from '../../../contracts/src/email-campaigns.ts';
import type {CampaignEnv,CampaignMessage} from './env.ts';
import {config as validateConfig} from './shared.ts';
type Thread={enrollment_id:string;contact_id:string;email_key:string;token_hash:string;token_cipher:string;expires_at:number};
const scope=(m:AdminManifest)=>m.installationId+'|'+m.site.id+'|'+m.adminOrigin;
const tokenContext=(m:AdminManifest,id:string)=>'email-reply|'+scope(m)+'|token|'+id;
const normalize=(v:string)=>v.trim().toLowerCase();
export async function replySchema(env:CampaignEnv){try{await env.DB.prepare('SELECT enrollment_id FROM email_reply_threads LIMIT 0').all();return true;}catch{return false;}}
export async function prepareReplyAddress(env:CampaignEnv,manifest:AdminManifest,config:EmailModuleConfig,job:{id:string;campaign_id:string;contact_id:string;purpose:string},message:CampaignMessage){
 if(!config.replies||job.purpose!=='enquiry-response'||!job.campaign_id.startsWith('auto_'))return;
 const site=manifest.site.id,now=Date.now(),enrollment=job.campaign_id.slice(5);
 const row=await env.DB.prepare(`SELECT c.email,c.email_key FROM email_enrollments e JOIN email_contacts c ON c.site_id=e.site_id AND c.id=e.contact_id WHERE e.site_id=? AND e.id=? AND e.contact_id=? AND e.state='active' AND c.deleted_at IS NULL`).bind(site,enrollment,job.contact_id).first<{email:string;email_key:string}>();
 if(!row||normalize(message.to)!==normalize(row.email))return;
 const token=newReplyToken();
 await env.DB.prepare('INSERT OR IGNORE INTO email_reply_threads(site_id,enrollment_id,contact_id,email_key,token_hash,token_cipher,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(site,enrollment,job.contact_id,row.email_key,await replyHash(token),await sealReplyCipher(env.CAMPAIGN_TOKEN_KEYS,tokenContext(manifest,enrollment),token),now,now+90*86400000).run();
 const thread=await env.DB.prepare('SELECT * FROM email_reply_threads WHERE site_id=? AND enrollment_id=?').bind(site,enrollment).first<Thread>();
 if(!thread||thread.email_key!==row.email_key||thread.expires_at<=now)throw Error('Reply thread unavailable');
 const retained=await openReplyCipher<string>(env.CAMPAIGN_TOKEN_KEYS,tokenContext(manifest,enrollment),thread.token_cipher);
 if(!/^[a-f0-9]{48}$/.test(retained)||await replyHash(retained)!==thread.token_hash)throw Error('Reply token integrity failed');
 await env.DB.prepare('INSERT OR IGNORE INTO email_reply_jobs(site_id,job_id,enrollment_id,created_at) VALUES(?,?,?,?)').bind(site,job.id,enrollment,now).run();
 message.replyTo=(config.replies.prefix||'reply')+'+'+retained+'@'+config.replies.domain;
}
export async function pruneReplyRecords(env:CampaignEnv,manifest:AdminManifest){
 if(!await replySchema(env))return;
 const site=manifest.site.id,now=Date.now();
 await env.DB.batch([
 env.DB.prepare('DELETE FROM email_reply_receipts WHERE site_id=? AND created_at<?').bind(site,now-90*86400000),
 env.DB.prepare('DELETE FROM email_reply_jobs WHERE site_id=? AND created_at<?').bind(site,now-90*86400000),
 env.DB.prepare('DELETE FROM email_reply_threads WHERE site_id=? AND expires_at<=?').bind(site,now),
 env.DB.prepare("DELETE FROM email_dispatches WHERE site_id=? AND created_at<? AND state='submitted' AND NOT EXISTS(SELECT 1 FROM email_jobs j WHERE j.site_id=email_dispatches.site_id AND j.id=email_dispatches.job_id AND j.state IN ('pending','preparing','sending','uncertain'))").bind(site,now-90*86400000)
 ]);
}
export function trustedDmarc(headers:Headers){
 const raw=headers.get('authentication-results')||'';if(raw.length>8192)return false;
 let first='',depth=0,quote=false,escape=false;
 for(const char of raw){if(escape){escape=false;continue;}if(char==='\\'){if(!quote&&!depth)return false;escape=true;continue;}if(char==='"'&&depth===0){quote=!quote;first+='"';continue;}if(!quote&&char==='('){depth++;if(depth>4)return false;first+=' ';continue;}if(!quote&&char===')'){if(--depth<0)return false;continue;}if(depth||quote)continue;if(char===',')break;first+=char;}
 if(depth||quote||escape)return false;
 const parts=first.split(';').map(s=>s.trim());if(!/^mx\.cloudflare\.net(?:\s+\d+)?$/i.test(parts.shift()||''))return false;
 const dmarc=parts.filter(s=>/^dmarc\s*=/i.test(s));return dmarc.length===1&&/^dmarc=pass(?:\s|$)/i.test(dmarc[0]);
}
export function senderMailbox(headers:Headers){const value=(headers.get('from')||'').trim();if(value.length>600||/[\r\n]/.test(value))return null;const bracket=value.match(/^(?:"[^"\r\n]*"|[^<>,\r\n]*)?\s*<([^<>\s,]+)>$/);const email=bracket?bracket[1]:value;if(!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email))return null;return normalize(email);}
export function automaticReply(message:Pick<ForwardableEmailMessage,'from'|'headers'>){
 const h=message.headers,submitted=h.get('auto-submitted');return !message.from||!!submitted&&submitted.trim().toLowerCase()!=='no'||h.has('x-autoreply')||h.has('x-autorespond')||h.has('list-id')||/\b(bulk|list|junk)\b/i.test(h.get('precedence')||'')||/multipart\/report|message\/delivery-status|message\/disposition-notification/i.test(h.get('content-type')||'');
}
export function createEmailReplyWorker(input:unknown,options:EmailModuleConfig){const manifest=parseManifest(input),config=validateConfig(options);if(!config.replies)throw Error('Reply configuration required');const reply=config.replies;return {
 fetch(){return new Response('Not found',{status:404});},
 async email(message:ForwardableEmailMessage,env:CampaignEnv){
  const site=manifest.site.id,now=Date.now(),to=normalize(message.to),match=to.match(/^([a-z][a-z0-9-]{0,14})\+([a-f0-9]{48})@([^@]+)$/);
  const reject=()=>{message.setReject('This reply could not be accepted. Contact the business through its website.');};
  if(!match||match[1]!== (reply.prefix||'reply')||match[3]!==reply.domain||!trustedDmarc(message.headers)){reject();return;}
  const tokenHash=await replyHash(match[2]);
  const thread=await env.DB.prepare(`SELECT t.*,c.email,e.state FROM email_reply_threads t
   JOIN email_contacts c ON c.site_id=t.site_id AND c.id=t.contact_id AND c.email_key=t.email_key
   JOIN email_enrollments e ON e.site_id=t.site_id AND e.id=t.enrollment_id AND e.contact_id=t.contact_id
   WHERE t.site_id=? AND t.token_hash=? AND t.expires_at>? AND c.deleted_at IS NULL
   AND EXISTS(SELECT 1 FROM email_reply_jobs r JOIN email_jobs j ON j.site_id=r.site_id AND j.id=r.job_id WHERE r.site_id=t.site_id AND r.enrollment_id=t.enrollment_id AND ((j.mode='capture' AND j.state='captured' AND j.provider_message_id IS NULL) OR (j.mode='send' AND j.state IN ('sending','uncertain','submitted','delivered','bounced','complained'))) AND j.purpose='enquiry-response')`).bind(site,tokenHash,now).first<Thread&{email:string;state:string}>();
  if(!thread){reject();return;}
  const messageId=(message.headers.get('message-id')||'').trim();if(!/^<[^<>\s,]{1,990}>$/.test(messageId)){reject();return;}
  const sender=senderMailbox(message.headers),automatic=automaticReply(message),outcome=automatic?'automatic':!sender?'invalid_sender':sender!==normalize(thread.email)?'sender_mismatch':'matched';
  const id=await replyHash(scope(manifest)+'|'+tokenHash+'|'+messageId),fingerprint=await replyHash(JSON.stringify({sender,automatic,from:normalize(message.from),to}));
  // The receipt, state stop, pending-job cancellation and audit are one D1 batch.
  await env.DB.batch([
   env.DB.prepare('INSERT OR IGNORE INTO email_reply_receipts(site_id,id,enrollment_id,fingerprint,outcome,created_at) VALUES(?,?,?,?,?,?)').bind(site,id,thread.enrollment_id,fingerprint,outcome,now),
   env.DB.prepare("UPDATE email_enrollments SET state='stopped',lease_id=NULL,lease_until=0,updated_at=? WHERE site_id=? AND id=? AND state IN ('active','blocked') AND EXISTS(SELECT 1 FROM email_reply_receipts WHERE site_id=? AND id=? AND fingerprint=? AND outcome='matched')").bind(now,site,thread.enrollment_id,site,id,fingerprint),
   env.DB.prepare("UPDATE email_jobs SET state='superseded',reason='reply_received',lease_id=NULL,lease_until=0,updated_at=? WHERE site_id=? AND campaign_id=? AND contact_id=? AND state IN ('pending','preparing','blocked') AND EXISTS(SELECT 1 FROM email_reply_receipts WHERE site_id=? AND id=? AND fingerprint=? AND outcome='matched')").bind(now,site,'auto_'+thread.enrollment_id,thread.contact_id,site,id,fingerprint),
   env.DB.prepare("INSERT OR IGNORE INTO audit(id,actor,action) SELECT ?,'Cloudflare reply receiver',? WHERE EXISTS(SELECT 1 FROM email_reply_receipts WHERE site_id=? AND id=? AND fingerprint=? AND outcome='matched')").bind('reply_'+id,'Stopped enquiry follow-up after an authenticated matching reply. Enrollment '+thread.enrollment_id,site,id,fingerprint)
  ]);
  const receipt=await env.DB.prepare('SELECT fingerprint,forwarded_at FROM email_reply_receipts WHERE site_id=? AND id=?').bind(site,id).first<{fingerprint:string;forwarded_at:number|null}>();
  if(!receipt||receipt.fingerprint!==fingerprint){reject();return;}
  if(receipt.forwarded_at)return;
  const lease=crypto.randomUUID();
  const claim=await env.DB.prepare('UPDATE email_reply_receipts SET forward_lease=?,forward_lease_until=? WHERE site_id=? AND id=? AND forwarded_at IS NULL AND forward_lease_until<=?').bind(lease,now+300000,site,id,now).run();
  if(!claim.meta.changes)throw Error('Reply forwarding is already in progress; retry later');
  // Forwarding the actual inbound reply is separate from campaign sending.
  // Never synthesize an auto-response or use a campaign send binding here.
  try{
   await message.forward(reply.forwardTo);
   await env.DB.prepare('UPDATE email_reply_receipts SET forwarded_at=?,forward_lease=NULL,forward_lease_until=0 WHERE site_id=? AND id=? AND fingerprint=? AND forward_lease=?').bind(Date.now(),site,id,fingerprint,lease).run();
  }catch(error){await env.DB.prepare('UPDATE email_reply_receipts SET forward_lease=NULL,forward_lease_until=0 WHERE site_id=? AND id=? AND forward_lease=?').bind(site,id,lease).run();throw error;}
 }
};}
