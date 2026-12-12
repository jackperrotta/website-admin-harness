import process from 'node:process';
import type {PackedPackage} from '../scripts/release-types.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {annotationFixture,staff as annotationBase} from './website-annotations-fixture.ts';
import {createPortfolioFixture} from './client-portfolio-fixture.ts';
import {createBillingPair} from './billing-fixture.ts';
import {stripePair} from './stripe-fixture.ts';
import {stripeFixture} from './stripe-fixture.ts';
import {chromium} from 'playwright';
import {setupFixture} from './billing-setup-fixture.ts';
import {accountFixture,syntheticPassword} from './accounts-fixture.ts';
import {webmasterFixture,webmasterConfig} from './webmaster-fixture.ts';
import {pairingFixture} from './pairing-fixture.ts';
import {signOnFixture} from './signon-fixture.ts';
import {assertSafeArchive} from '../scripts/publication-safety.ts';
import {emailFixture} from './email-campaigns-fixture.ts';
import {searchConsoleFixture} from './search-console-fixture.ts';
const npmCLI=process.env.npm_execpath;
const npm=(args: string[],cwd: string)=>execFileSync(process.execPath,[npmCLI!,...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
test('packed npm packages scaffold an external installation, agent kit, and safe website connection',async()=>{
  assert.ok(npmCLI,'Run tests using npm test');
  const root=await mkdtemp(join(tmpdir(),'vitris-admin-package-'));
  const pack=async(directory:string):Promise<PackedPackage>=>{
    const releaseDirectory=process.env.VITRIS_RELEASE_DIRECTORY;
    if(!releaseDirectory)return (JSON.parse(npm(['pack','--json','--pack-destination',root],resolve(directory))) as PackedPackage[])[0];
    const manifest=JSON.parse(await readFile(join(releaseDirectory,'manifest.json'),'utf8')) as {version:string;packages:PackedPackage[]};
    const source=JSON.parse(await readFile(join(directory,'package.json'),'utf8')) as {name:string;version:string};
    const packed=manifest.packages.find(candidate=>candidate.name===source.name);assert.ok(packed);assert.equal(packed.version,source.version);assert.equal(manifest.version,source.version);
    assert.equal(packed.filename,packed.filename.split(/[\\/]/).at(-1));
    const archive=join(releaseDirectory,packed.filename),bytes=await readFile(archive);
    assert.equal('sha512-'+createHash('sha512').update(bytes).digest('base64'),packed.integrity);
    await copyFile(archive,join(root,packed.filename));return packed;
  };
  const runtime=await pack('packages/admin'),initializer=await pack('packages/create-admin'),contracts=await pack('packages/contracts');
  for(const packed of [runtime,initializer,contracts])await assertSafeArchive(join(root,packed.filename));
  const paths=runtime.files.map(x=>x.path);
  for(const file of ['migrations/0017_website_annotations.sql','agent/website-annotation-picker.js','agent/refs/website-annotations.md'])assert.ok(paths.includes(file),'Missing annotation asset: '+file);
  for(const file of ['dist/ui-shell/index.js','dist/ui-shell/index.css','dist/ui-shell/index.d.ts','migrations/0015_customer_accounts.sql',
    'modules/billing/migrations/0016_billing_company_accounts.sql','agent/refs/customers.md'])assert.ok(paths.includes(file),'Missing packed customer account or UI file: '+file);
  assert.ok(paths.includes('dist/worker.js')&&paths.includes('dist/client/index.html')&&paths.includes('agent/WORKFLOW.md'));
  for (const file of ['migrations/0014_chatgpt_business.sql', 'agent/refs/chatgpt-business.md']) assert.ok(paths.includes(file), 'Missing packed ChatGPT Business file: '+file);
  for(const file of ['migrations/0012_search_console.sql','migrations/0013_search_console_app.sql','dist/search-console.js','dist/search-console.d.ts','dist/search-console-env.d.ts','dist/contracts/search-console.d.ts','agent/refs/search-console.md'])assert.ok(paths.includes(file),'Missing packed Search Console file: '+file);
  assert.ok(paths.includes('dist/client-portfolio.js') && paths.includes('dist/client-portfolio.d.ts'));
  assert.ok(paths.includes('dist/client-onboarding.js') && paths.includes('dist/client-onboarding.d.ts') && paths.includes('dist/contracts/client-onboarding.d.ts'));
  assert.ok(paths.includes('prototypes/client-onboarding/migrations/0010_client_onboarding_prototype.sql'));
  assert.ok(paths.includes('prototypes/client-onboarding/migrations/0011_onboarding_templates.sql'));
  assert.ok(!paths.includes('migrations/0011_onboarding_templates.sql'));
  assert.ok(!paths.includes('migrations/0010_client_onboarding_prototype.sql'));
  assert.ok(paths.includes('dist/billing-prototype.js')&&paths.includes('dist/billing-prototype.d.ts')&&paths.includes('dist/contracts/billing.d.ts'));
  assert.ok(paths.includes('dist/stripe-billing.js')&&paths.includes('dist/stripe-billing.d.ts')&&paths.includes('dist/stripe-billing-env.d.ts')&&paths.includes('dist/contracts/stripe-billing.d.ts'));
  assert.ok(paths.includes('modules/billing/migrations/0010_stripe_billing.sql')&&paths.includes('agent/refs/billing.md'));
  for(const name of ['dist/billing-managed.js','dist/billing-setup/managed.d.ts','modules/billing/migrations/0011_billing_settings.sql','modules/billing/migrations/0012_billing_setup_health.sql'])assert.ok(paths.includes(name));
  assert.ok(!paths.includes('migrations/0010_stripe_billing.sql'));
  assert.ok(paths.includes('prototypes/billing/migrations/0001_billing_prototype.sql'));
  assert.ok(!paths.includes('migrations/0001_billing_prototype.sql'));
  assert.ok(paths.includes('prototypes/client-portfolio/migrations/0009_client_portfolio_prototype.sql'));
  assert.ok(!paths.includes('migrations/0009_client_portfolio_prototype.sql'));
  assert.ok(paths.every(x=>!/(?:\.dev\.vars|admin\.config|\.wrangler|bootstrap-owner)/.test(x)));
  assert.ok(paths.includes('bin/setup.mjs') && paths.includes('bin/admin.d.mts'));
  assert.ok(paths.includes('migrations/0008_appointment_reminders.sql'));
  assert.ok(paths.includes('dist/pages.js')&&paths.includes('dist/pages.d.ts')&&paths.includes('dist/account-mail.js')&&paths.includes('dist/account-mail.d.ts'));
  assert.ok(paths.includes('migrations/0009_account_lifecycle.sql')&&paths.includes('dist/accounts.d.ts')&&paths.includes('agent/refs/accounts.md'));
  assert.ok(paths.includes('migrations/0011_webmaster_connections.sql')&&paths.includes('dist/contracts/webmaster.d.ts')&&paths.includes('agent/refs/webmaster.md'));
  assert.ok(paths.includes('dist/signon.js')&&paths.includes('dist/signon.d.ts')&&paths.includes('dist/contracts/signon.d.ts')&&paths.includes('agent/refs/webmaster-sign-on.md')&&paths.includes('modules/webmaster/migrations/0013_webmaster_signon.sql')&&!paths.includes('migrations/0013_webmaster_signon.sql'));
  assert.ok(paths.includes('dist/maintenance.js')&&paths.includes('dist/maintenance.d.ts')&&paths.includes('agent/refs/package-updates.md'));
  for(const file of ['dist/email-campaigns.js','dist/email-campaigns.d.ts','dist/email-env.d.ts','dist/email-website.js','dist/email-website.d.ts','dist/email-signup.js','dist/email-signup.d.ts','dist/contracts/email-campaigns.d.ts','modules/email-campaigns/migrations/0001_email_campaigns.sql','modules/email-campaigns/website/0001_website_email_outbox.sql','docs/EMAIL-CAMPAIGNS.md','agent/refs/email-campaigns.md'])assert.ok(paths.includes(file),'Missing packed email file: '+file);
  assert.ok(!paths.includes('migrations/0001_email_campaigns.sql'));
  assert.ok(paths.includes('dist/pairing.js')&&paths.includes('dist/pairing.d.ts')&&paths.includes('dist/contracts/pairing.d.ts')&&paths.includes('agent/refs/reporting-pairing.md'));
  assert.ok(paths.includes('modules/webmaster/migrations/0014_connection_approval.sql')&&!paths.includes('migrations/0014_connection_approval.sql'));
  assert.ok(paths.includes('modules/webmaster/migrations/0012_reporting_pairing.sql')&&!paths.includes('migrations/0012_reporting_pairing.sql'));
  assert.ok(contracts.files.some(file=>file.path==='dist/pairing.js')&&contracts.files.some(file=>file.path==='dist/pairing.d.ts'));
  assert.ok(paths.includes('migrations/0007_customer_notifications.sql') && paths.includes('agent/refs/customer-notifications.md'));
  assert.ok(paths.includes('migrations/0006_public_booking.sql') && paths.includes('dist/booking.d.ts') && paths.includes('agent/refs/public-booking.md'));
  assert.ok(paths.includes('migrations/0005_calendar_sync.sql') && paths.includes('dist/calendar.d.ts') && paths.includes('agent/refs/calendar-sync.md'));
  assert.ok(paths.includes('migrations/0004_scheduling.sql') && paths.includes('dist/contracts/scheduling.d.ts'));
  assert.ok(contracts.files.some(file=>file.path==='dist/scheduling.js') && contracts.files.some(file=>file.path==='dist/scheduling.d.ts'));
  assert.ok(!paths.some(path=>path.startsWith('bin/') && path.endsWith('.ts')));
  assert.ok(paths.every(x=>!x.startsWith('dist/types/')&&!x.endsWith('.map')));
  const tool=join(root,'tool');await mkdir(tool);
  const viteVersion=JSON.parse(await readFile('node_modules/vite/package.json','utf8')).version;
  npm(['install','--ignore-scripts','--no-audit','--no-fund',join(root,runtime.filename),join(root,initializer.filename),join(root,contracts.filename),'vite@'+viteVersion],tool);
  const runtimeRoot=join(tool,'node_modules/@tryvitris/website-admin-harness'),assetDirectory=join(tool,'public');
  const ui=join(tool,'ui');await mkdir(ui);
  await writeFile(join(ui,'index.html'),'<!doctype html><html><meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
  await writeFile(join(ui,'main.tsx'),`import {mountAdmin} from '@tryvitris/website-admin-harness/ui';
    import '@tryvitris/website-admin-harness/ui/styles.css';
    mountAdmin(document.querySelector('#root'),{moduleIds:['demo-advertisers'],screens:[{id:'demo-advertisers',load:()=>import('./advertisers.tsx')}]});`);
  await writeFile(join(ui,'advertisers.tsx'),`import {useEffect,useState} from 'react';
    import type {AdminScreenProps} from '@tryvitris/website-admin-harness/ui';
    export default function Advertisers({request,query,navigate,can}:AdminScreenProps){
      const [name,setName]=useState('');useEffect(()=>{void request<{rows:{name:string}[]}>().then(data=>setName(data.rows[0].name));},[]);
      return <section><h1>{name||'Loading advertisers'}</h1><p>{query.get('view')||'List'}</p>
        {can('demo:crm:read')&&<button onClick={()=>navigate(new URLSearchParams({view:'contacts'}))}>Contacts</button>}</section>;
    }`);
  execFileSync(process.execPath,[join(runtimeRoot,'bin/admin.mjs'),'build-ui','--dir',tool],{cwd:tool,encoding:'utf8'});
  const reviews=await annotationFixture(runtimeRoot);
  try{assert.equal((await reviews.request(annotationBase+'/inbox',undefined,reviews.owner)).status,200);}finally{await reviews.app.dispose();}
  const custom=await stripeFixture({runtimeRoot,assetDirectory,customModule:true,customers:true,config:{invoiceOnly:true,invoiceTimezone:'UTC',prices:[]}});
  const browser=await chromium.launch();
  try {
    const context=await browser.newContext({viewport:{width:390,height:800}});
    const editor=custom.cookies.editor.split('=');
    await context.addCookies([{name:editor[0],value:editor[1],url:custom.origin}]);
    const page=await context.newPage();
    await page.goto(custom.origin+'/#demo-advertisers?view=account');
    await page.getByRole('heading',{name:'Demo advertiser'}).waitFor();
    await page.getByText('account',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Contacts',exact:true}).click();
    await page.getByText('contacts',{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await context.clearCookies();
    const analyst=custom.cookies.analyst.split('=');
    await context.addCookies([{name:analyst[0],value:analyst[1],url:custom.origin}]);
    await page.reload();
    await page.getByRole('heading',{name:'Your website, at a glance.'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Advertisers',exact:true}).count(),0);
    assert.equal((await custom.app.dispatchFetch(custom.origin+'/api/modules/demo-advertisers',{headers:{cookie:custom.cookies.analyst}})).status,403);
    await page.goto(custom.origin+'/customer');
    await page.getByRole('heading',{name:'Customer portal'}).waitFor();
    await page.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  }finally{await browser.close();await custom.app.dispose();}
  const search=await searchConsoleFixture(join(tool,'node_modules/@tryvitris/website-admin-harness'));
  try{await search.connect();const report=await search.request('/api/search-console/report',undefined,'analyst');assert.equal(report.status,200);assert.equal((await report.json() as {source:string}).source,'google-search-console');assert.equal((await search.request('/api/search-console/connect',{},'analyst')).status,403);}finally{await search.dispose();}
  for(const name of ['website-admin-harness','website-admin-contracts','create-website-admin-harness']){const directory=join(tool,'node_modules/@tryvitris',name),notes=JSON.parse(await readFile(join(directory,'vitris-release.json'),'utf8'));assert.equal(notes.documentation,await readFile(join(directory,'README.md'),'utf8'),'Release documentation must match the actual package README');}
  const email=await emailFixture({runtimeRoot:join(tool,'node_modules/@tryvitris/website-admin-harness'),localWebsite:true,server:true});
  try{
    await email.settings();const contact=await email.contact();const campaign=await email.campaign();assert.equal((await email.post('/campaigns/approve',{id:campaign.id,revision:campaign.revision,audienceCount:1,reviewed:true})).status,200);await email.tick();const job=await email.db.prepare("SELECT id FROM email_jobs WHERE state='captured'").first<{id:string}>();assert.ok(job);const capture=await(await email.get('/capture?job='+job.id)).json() as {message:{headers:Record<string,string>}};const preference=capture.message.headers['List-Unsubscribe'].slice(1,-1);assert.equal((await email.app.dispatchFetch(preference,{method:'POST',body:'List-Unsubscribe=One-Click'})).status,200);
    const a=await email.result<{id:string;revision:number}>(await email.post('/automations',{id:'',revision:0,name:'Packed website receipt',trigger:'lead.created',purpose:'enquiry-response',steps:[{type:'send',templateId:'starter-response'}]}));await email.post('/automations/publish',{id:a.id,revision:a.revision,reviewed:true});const event={version:1,mode:'production',id:'packed-website-enquiry',installationId:email.manifest.installationId,siteId:email.manifest.site.id,type:'lead.created',occurredAt:new Date().toISOString(),contact:{email:'packed-enquiry@example.test',name:'Packed Customer',interactionRef:'packed-form'}};assert.equal((await email.app.dispatchFetch(email.origin+'/__fixture/website-event',{method:'POST',body:JSON.stringify(event)})).status,200);await email.tick();assert.equal((await email.db.prepare('SELECT count(*) n FROM email_enrollments').first<{n:number}>())?.n,1);assert.equal((await email.websiteDb.prepare('SELECT count(*) n FROM website_fixture_leads').first<{n:number}>())?.n,1);
    const signup=await import(pathToFileURL(join(tool,'node_modules/@tryvitris/website-admin-harness/dist/email-signup.js')).href);const originalFetch=globalThis.fetch;try{globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{const headers=new Headers(init?.headers);headers.set('origin',email.manifest.site.origin);return originalFetch(input,{...init,headers});}) as typeof fetch;assert.match(await signup.subscribeToCustomerEmails({adminOrigin:email.origin,local:true},{email:'packed-subscriber@example.test',name:'Packed subscriber',topic:'newsletter',turnstileToken:'synthetic-valid-challenge'}),/If eligible/);}finally{globalThis.fetch=originalFetch;}
    await email.tick();const confirmation=await email.db.prepare("SELECT id FROM email_jobs WHERE id LIKE 'confirm_%'").first<{id:string}>();assert.ok(confirmation);const confirmedCapture=await(await email.get('/capture?job='+confirmation.id)).json() as {message:{text:string}};const link=confirmedCapture.message.text.match(/http[^\s]+/)?.[0];assert.ok(link);assert.equal((await email.app.dispatchFetch(link)).status,200);assert.equal((await email.db.prepare("SELECT count(*) n FROM email_preferences WHERE topic='newsletter' AND status='subscribed'").first<{n:number}>())?.n,0);assert.equal((await email.app.dispatchFetch(link,{method:'POST',body:'confirm=yes',headers:{'content-type':'application/x-www-form-urlencoded'}})).status,200);
    await email.settings({mode:'send'});const nativeContact=await email.contact({email:'packed-native@example.test'}),nativeCampaign=await email.campaign();await email.result(await email.post('/campaigns/approve',{id:nativeCampaign.id,revision:nativeCampaign.revision,audienceCount:1,reviewed:true}));await email.tick();const native=await email.db.prepare("SELECT provider_message_id FROM email_jobs WHERE mode='send' AND contact_id=?").bind(nativeContact.id).first<{provider_message_id:string}>();assert.ok(native?.provider_message_id);const lifecycle={type:'cf.email.sending.message.complained',source:{type:'email.sending',zoneId:email.config.zoneId,domain:email.config.sendingDomain},metadata:{accountId:email.config.accountId,eventSubscriptionId:email.config.eventSubscriptionId,eventSchemaVersion:1,eventTimestamp:new Date().toISOString()},payload:{eventId:'packed-native-complaint',messageId:native.provider_message_id,sender:'reports@example.test',recipient:nativeContact.email}};assert.equal((await email.feedback([lifecycle],true)).status,200);assert.equal((await email.db.prepare('SELECT count(*) n FROM email_suppressions').first<{n:number}>())?.n,1);
  }finally{await email.dispose();}
  const signOn=await signOnFixture(join(tool,'node_modules/@tryvitris/website-admin-harness'));
  try{const flow=await signOn.handshake();assert.equal((await signOn.complete(flow)).status,200);const response=await signOn.approve(flow);assert.equal(response.status,200);const cookie=/vitris-admin-local=([^;, ]+)/.exec(response.headers.get('set-cookie')||'')![0];assert.equal((await signOn.client.request('/api/analytics',undefined,'',{cookie})).status,200);assert.equal((await signOn.broker.request('/api/auth/logout',{})).status,200);assert.equal((await signOn.client.request('/api/analytics',undefined,'',{cookie})).status,401);}finally{await signOn.dispose();}
  const pairing=await pairingFixture(join(tool,'node_modules/@tryvitris/website-admin-harness'));
  try{const {credential}=await pairing.paired();assert.equal((await pairing.client.call(pairing.manifest.adminOrigin,'report',{grantId:credential.grantId,operation:'analytics',days:14},credential.token)).data.rows[0].views,3);}finally{await pairing.app.dispose();}
  const webmaster=await webmasterFixture({runtimeRoot:join(tool,'node_modules/@tryvitris/website-admin-harness')});
  try{assert.equal((await webmaster.request(undefined,webmasterConfig)).status,200);assert.equal((await webmaster.view()).connection?.billingProvider,false);assert.equal((await webmaster.request('/api/analytics',undefined,'editor')).status,200);assert.equal((await webmaster.request('/api/leads',undefined,'editor')).status,403);assert.equal((await webmaster.request('/api/modules/webmaster/disconnect',{revision:1,acknowledgeSubscription:true})).status,200);assert.equal((await webmaster.request('/api/analytics',undefined,'editor')).status,401);}finally{await webmaster.app.dispose();}
  execFileSync(process.execPath,['--input-type=module','-e',"import assert from 'node:assert/strict';import {webmasterScopes,validWebmasterScopes,userCan} from '@tryvitris/website-admin-contracts';assert.ok(webmasterScopes.includes('analytics:read'));assert.equal(validWebmasterScopes(['account-billing:manage']),false);assert.equal(userCan({id:'owner',email:'owner@example.test',role:'owner'},'access:write'),true);"],{cwd:tool,encoding:'utf8'});
  const portfolio = await createPortfolioFixture({runtimeRoot: join(tool,'node_modules/@tryvitris/website-admin-harness'), onboarding: true});
  try {const response = await portfolio.request();assert.equal(response.status,200);assert.equal((await response.json() as {simulated:boolean}).simulated,true);const prospects=await portfolio.app.dispatchFetch(`${portfolio.origin}/api/modules/client-onboarding`,{headers:{cookie:portfolio.cookies.owner}});assert.equal(prospects.status,200);assert.equal((await prospects.json() as {localOnly:boolean}).localOnly,true);} finally {await portfolio.app.dispose();}
  const billing=await createBillingPair({runtimeRoot:join(tool,'node_modules/@tryvitris/website-admin-harness')});
  try {assert.equal((await billing.seller.state()).audience,'seller');const client=await billing.client.state();assert.deepEqual(client.customers.map(c=>c.id),['alder']);assert.ok(client.invoices.every(i=>i.customerId==='alder'));} finally {await billing.dispose();}
  const stripe=await stripePair(join(tool,'node_modules/@tryvitris/website-admin-harness'));
  try{assert.equal((await stripe.seller.view()).setup.verified,true);assert.deepEqual((await stripe.client.view()).customers.map(c=>c.id),[stripe.customerId]);}finally{await stripe.dispose();}
  const managed=await setupFixture({runtimeRoot:join(tool,'node_modules/@tryvitris/website-admin-harness'),config:{mode:'live'},liveGate:true});
  try{await managed.prepare();assert.equal((await managed.status()).activated,false);assert.equal((await managed.view()).setup.liveWritesAllowed,false);assert.equal((await managed.action('activation',{enabled:true,confirmation:'ENABLE LIVE BILLING'})).status,200);assert.equal((await managed.action('activation',{enabled:false})).status,200);}finally{await managed.app.dispose();}
  execFileSync(process.execPath,['--input-type=module','-e',"import assert from 'node:assert/strict';import {billingPrototype,accountBillingPrototype} from '@tryvitris/website-admin-harness/prototypes/billing';import {billingPermissions,invoiceTotal} from '@tryvitris/website-admin-contracts';assert.equal(billingPrototype.id,'billing');assert.equal(accountBillingPrototype.id,'account-billing');assert.ok(billingPermissions.includes('billing:read'));assert.equal(invoiceTotal({lines:[{description:'Sample',quantity:2,unitAmount:100}]}),200);"],{cwd:tool,encoding:'utf8'});
  const accounts=await accountFixture(false,join(tool,'node_modules/@tryvitris/website-admin-harness'));try{await accounts.migrate();await accounts.seed('owner');await accounts.login('owner@example.test');assert.equal((await accounts.request('/api/auth/password/reset/request',{email:'owner@example.test'})).status,200);await accounts.tick();const token=await accounts.token('owner@example.test');assert.equal((await accounts.request('/api/auth/action/complete',{token,password:syntheticPassword,confirmPassword:syntheticPassword})).status,200);}finally{await accounts.app.dispose();}
  execFileSync(process.execPath,['--input-type=module','-e',"import assert from 'node:assert/strict'; import {SchedulingValidationError} from '@tryvitris/website-admin-contracts'; import {schedulingContractVersion,emptySchedulingConfig,parseSchedulingConfig} from '@tryvitris/website-admin-contracts/scheduling'; assert.equal(schedulingContractVersion,1); assert.equal(parseSchedulingConfig(emptySchedulingConfig()).mode,'disabled'); assert.throws(()=>parseSchedulingConfig({}),SchedulingValidationError);"],{cwd:tool,encoding:'utf8'});
  const cli=join(tool,'node_modules/@tryvitris/website-admin-harness/bin/admin.mjs');
  const command=(args: string[],cwd: string)=>execFileSync(process.execPath,[cli,...args],{cwd,encoding:'utf8'});
  const clientSetup=join(root,'existing-client-setup');command(['init','--dir',clientSetup,'--slug','connection-client','--domain','admin.connection.test','--website','https://connection.test','--tenant','existing-tenant','--backend-origin','https://backend.connection.test'],root);
  const connectionFile=join(root,'connection.json');await writeFile(connectionFile,JSON.stringify({version:1,broker:{installationId:'trusted-consumer',siteId:'trusted-site',adminOrigin:'https://admin.trusted.test'},organization:{id:'studio',name:'Studio'},signOn:{subjectId:'named-owner'},publicKey:signOn.publicKey}));
  const originalClient=JSON.parse(await readFile(join(clientSetup,'admin.config.json'),'utf8'));command(['webmaster-setup','--dir',clientSetup,'--from',connectionFile,'--plan'],root);command(['webmaster-setup','--dir',clientSetup,'--from',connectionFile,'--apply'],root);const configuredClient=JSON.parse(await readFile(join(clientSetup,'admin.config.json'),'utf8'));assert.deepEqual(configuredClient.backend,originalClient.backend);assert.equal(configuredClient.webmasterSignOn.subjectId,'named-owner');assert.ok(await readFile(join(clientSetup,'.vitris/webmaster-setup/migrations/0014_connection_approval.sql'),'utf8'));
  const target=join(root,'acme-admin');
  execFileSync(process.execPath,[join(tool,'node_modules/@tryvitris/create-website-admin-harness/index.mjs'),'--dir',target,'--slug','acme','--name','Acme Business','--domain','admin.acme.test','--website','https://acme.test'],{cwd:tool,encoding:'utf8'});
  const manifest=JSON.parse(await readFile(join(target,'admin.config.json'),'utf8'));assert.equal(manifest.adminOrigin,'https://admin.acme.test');
  const privateBilling=join(root,'private-billing.json');await writeFile(privateBilling,JSON.stringify({accountId:'acct_fixture',mode:'test',currency:'usd',prices:[],allowLiveWrites:false}));
  command(['billing-plan','--dir',target,'--from',privateBilling],root);
  const billingPlan=JSON.parse(await readFile(join(target,'.vitris/billing-plan.json'),'utf8'));assert.equal(billingPlan.cloudWrites,false);assert.equal(billingPlan.installationId,manifest.installationId);assert.equal(billingPlan.liveWritesDefault,'disabled');assert.deepEqual(JSON.parse(await readFile(join(target,'admin.config.json'),'utf8')),manifest);
  const config=JSON.parse(await readFile(join(target,'wrangler.jsonc'),'utf8'));assert.equal(config.vars.MODE,'production');assert.equal(config.workers_dev,false);assert.equal(config.main,'worker.ts');assert.equal(config.vars.AUTH_FROM,'accounts@tryvitris.com');assert.equal(config.vars.AUTH_EMAIL_READY,'0');assert.equal(config.vars.AUTH_ACCOUNTS_ENABLED,'1');assert.deepEqual(config.send_email,[{name:'AUTH_EMAIL',allowed_sender_addresses:['accounts@tryvitris.com']}]);
  command(['owner-setup','--dir',target,'--email','designated@example.test'],root);const ownerSetup=await readFile(join(target,'.vitris/owner-setup.sql'),'utf8');assert.match(ownerSetup,/INSERT INTO auth_owner_setup/);assert.match(ownerSetup,/https:\/\/admin\.acme\.test/);assert.ok(!ownerSetup.includes('INSERT INTO users'));command(['owner-setup','--dir',target,'--email','designated@example.test'],root);assert.throws(()=>command(['owner-setup','--dir',target,'--email','other@example.test'],root));
  const localConfig=JSON.parse(await readFile(join(target,'wrangler.local.jsonc'),'utf8')) as {main: string};assert.equal(localConfig.main,'worker.local.ts');
  const tsconfig=JSON.parse(await readFile(join(target,'tsconfig.json'),'utf8')) as {compilerOptions: {strict: boolean}};assert.equal(tsconfig.compilerOptions.strict,true);
  npm(['install','--ignore-scripts','--no-audit','--no-fund',join(root,runtime.filename)],target);
  const maintenance=await import(pathToFileURL(join(tool,'node_modules/@tryvitris/website-admin-harness/dist/maintenance.js')).href);const maintained=await maintenance.checkPackageUpdates(target,{fetcher:async(url:string)=>{const name=decodeURIComponent(new URL(url).pathname.slice(1).replace(/\/latest$/,'')),version='1.5.1';return Response.json({name,version,dist:{integrity:'sha512-'+Buffer.alloc(64,1).toString('base64'),tarball:'https://registry.npmjs.org/'+name+'/-/'+name.split('/')[1]+'-'+version+'.tgz'}});}});assert.equal(maintenance.planPackageUpdates(maintained).ready,false);assert.equal(maintained.packages[0].status,'unmanaged');assert.equal(maintenance.planPackageUpdates(maintained).install,null);assert.match(JSON.parse(await readFile(join(target,'package.json'),'utf8')).scripts['updates:check'],/updates check/);

  await mkdir(join(target,'modules/client-portfolio'),{recursive:true});
  await writeFile(join(target,'modules/client-portfolio/index.ts'),"export {clientPortfolioPrototype as default} from '@tryvitris/website-admin-harness/prototypes/client-portfolio';\n");
  await mkdir(join(target,'modules/billing'),{recursive:true});
  await writeFile(join(target,'modules/billing/index.ts'),"export {billingPrototype as default,accountBillingPrototype} from '@tryvitris/website-admin-harness/prototypes/billing';\n");
  await mkdir(join(target,'modules/stripe-billing'),{recursive:true});
  await writeFile(join(target,'modules/stripe-billing/index.ts'),"export {createStripeBilling,createBillingAccount,stripeApiVersion} from '@tryvitris/website-admin-harness/billing';\nexport type {StripeBillingConfig,StripeBillingEnv} from '@tryvitris/website-admin-harness/billing';\n");
  await writeFile(join(target,'modules/stripe-billing/managed.ts'),"export {createManagedStripeBilling} from '@tryvitris/website-admin-harness/billing/managed';\n");
  execFileSync(process.execPath,[join(target,'node_modules/wrangler/bin/wrangler.js'),'deploy','--dry-run','--config','wrangler.local.jsonc','--outdir','dist'],{cwd:target,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.match(await readFile(join(target,'agent/WORKFLOW.md'),'utf8'),/Cloudflare/);
  assert.throws(()=>command(['init','--dir',target],root));
  assert.throws(()=>command(['module','--dir',target,'--slug','scheduling','--name','Scheduling'],root));
  assert.throws(()=>command(['module','--dir',target,'--slug','webmaster','--name','Webmaster'],root));
  command(['module','--dir',target,'--slug','estimates','--name','Estimates'],root);
  assert.match(await readFile(join(target,'modules/estimates/index.ts'),'utf8'),/request.method !== 'GET'/);
  npm(['run','typecheck'],target);
  const moduleFile=join(target,'modules/estimates/index.ts'),moduleSource=await readFile(moduleFile,'utf8');
  // Ensure generated modules participate in strict checks and use the packed public types.
  await writeFile(moduleFile,moduleSource.replace("permission: 'activity:read'", "permission: 'not-a-permission'"));
  assert.throws(()=>npm(['run','typecheck'],target));
  await writeFile(moduleFile,moduleSource);
  const localManifest=JSON.parse(await readFile(join(target,'admin.local.json'),'utf8')) as {modules:string[]};
  localManifest.modules.push('scheduling');
  await writeFile(join(target,'admin.local.json'),JSON.stringify(localManifest));
  npm(['run','check'],target);

  const website=join(root,'website');await mkdir(website);await writeFile(join(website,'launch.json'),JSON.stringify({slug:'acme',backendOrigin:'https://existing.test',forms:[{id:'keep-me'}]}));
  command(['connect','--dir',target,'--site',website,'--plan'],root);
  assert.equal(JSON.parse(await readFile(join(website,'launch.json'),'utf8')).admin,undefined);
  command(['connect','--dir',target,'--site',website,'--apply'],root);
  const launch=JSON.parse(await readFile(join(website,'launch.json'),'utf8'));assert.equal(launch.admin.url,'https://admin.acme.test');assert.equal(launch.backendOrigin,'https://existing.test');assert.equal(launch.forms[0].id,'keep-me');
  command(['connect','--dir',target,'--site',website,'--apply'],root);
  const setupSite=join(root,'setup-site'),setupAdmin=join(root,'setup-admin');await mkdir(setupSite);
  const original=JSON.stringify({slug:'setup-acme',name:'Setup Acme',publicOrigin:'https://setup.test',backendOrigin:'https://existing.test',forms:[{id:'keep-form'}]});
  await writeFile(join(setupSite,'launch.json'),original);
  await mkdir(join(setupSite,'theme'));const palette=JSON.stringify({colorAccent:'#7c2849',colorBg:'#fff8ef',fontBody:'Do not copy private theme settings'});await writeFile(join(setupSite,'theme/defaults.json'),palette);
  const packedCLI=join(tool,'node_modules/@tryvitris/website-admin-harness/bin/admin.mjs');
  const args=['setup','--site',setupSite,'--dir',setupAdmin,'--domain','admin.setup.test','--tenant','existing-tenant'];
  const credential='synthetic-package-setup-token-32-characters';
  const runSetup=(extra: string[])=>execFileSync(process.execPath,[packedCLI,...args,...extra],{cwd:tool,encoding:'utf8',env:{...process.env,VITRIS_ADMIN_API_TOKEN:credential},stdio:['ignore','pipe','pipe']});
  assert.throws(()=>runSetup(['--apply']));
  runSetup(['--plan']);assert.equal(await readFile(join(setupSite,'launch.json'),'utf8'),original);
  await writeFile(join(setupSite,'theme/defaults.json'),JSON.stringify({colorAccent:'#223344'}));assert.throws(()=>runSetup(['--apply']));await writeFile(join(setupSite,'theme/defaults.json'),palette);
  runSetup(['--apply']);runSetup(['--apply']);runSetup(['--plan']);
  assert.deepEqual(JSON.parse(await readFile(join(setupAdmin,'admin.config.json'),'utf8')).theme,{colorBg:'#fff8ef',colorAccent:'#7c2849'});
  assert.deepEqual(JSON.parse(await readFile(join(setupAdmin,'admin.local.json'),'utf8')).theme,{colorBg:'#fff8ef',colorAccent:'#7c2849'});
  const connected=JSON.parse(await readFile(join(setupSite,'launch.json'),'utf8'));assert.deepEqual(connected.forms,[{id:'keep-form'}]);assert.equal(connected.backendOrigin,'https://existing.test');assert.equal(connected.admin.tenantId,'existing-tenant');
  const generated=JSON.parse(await readFile(join(setupAdmin,'package.json'),'utf8'));assert.equal(generated.dependencies['@tryvitris/website-admin-harness'],runtime.version);
  const grant=JSON.parse(await readFile(join(setupAdmin,'.vitris/backend-grant.json'),'utf8'));assert.deepEqual(grant['setup-acme'].scopes,['leads:read','analytics:read']);
  for(const file of [join(setupSite,'launch.json'),join(setupSite,'artifacts/admin/setup-plan.json'),join(setupSite,'artifacts/admin/setup-state.json'),join(setupAdmin,'.vitris/backend-grant.json'),join(setupAdmin,'BACKEND-SETUP.md')])assert.ok(!(await readFile(file,'utf8')).includes(credential));
  assert.throws(()=>runSetup(['--apply','--lead-write']));
  await writeFile(join(setupSite,'launch.json'),JSON.stringify({...connected,name:'Changed after setup'}));assert.throws(()=>runSetup(['--apply']));
  const forbidden=join(setupSite,'..admin');assert.throws(()=>execFileSync(process.execPath,[packedCLI,'setup','--site',setupSite,'--dir',forbidden,'--domain','admin.setup.test','--tenant','existing-tenant','--plan'],{cwd:tool,stdio:'pipe'}));
  const emailConfig=join(root,'email-configuration.json');await writeFile(emailConfig,JSON.stringify({from:'reports@example.test',module:{feedbackQueue:'synthetic-email-feedback'}}));const emailArgs=['email-setup','--dir',target,'--from',emailConfig,'--local'];const productionBefore=await readFile(join(target,'admin.config.json'),'utf8');command([...emailArgs,'--plan'],root);const emailPlan=JSON.parse(await readFile(join(target,'.vitris/email-setup/local-plan.json'),'utf8'));assert.equal(emailPlan.cloudWrites,false);assert.equal(emailPlan.liveSending,false);command([...emailArgs,'--apply'],root);command([...emailArgs,'--apply'],root);assert.equal(await readFile(join(target,'admin.config.json'),'utf8'),productionBefore);assert.ok(JSON.parse(await readFile(join(target,'admin.local.json'),'utf8')).modules.includes('email-campaigns'));assert.match(await readFile(join(target,'worker.local.ts'),'utf8'),/modules:\[emailCampaigns\]/);assert.equal(JSON.parse(await readFile(join(target,'wrangler.local.jsonc'),'utf8')).vars.CAMPAIGN_SEND_ENABLED,'0');
  await writeFile(join(target,'modules/email-campaigns/types.ts'),"import {createEmailCampaigns,createEmailCampaignWorker,type CampaignEnv} from '@tryvitris/website-admin-harness/email-campaigns';\nimport {prepareWebsiteEmailEvent,flushWebsiteEmailEvents} from '@tryvitris/website-admin-harness/email-campaigns/website';\nimport {subscribeToCustomerEmails} from '@tryvitris/website-admin-harness/email-campaigns/signup';\nimport {parseEmailTemplate,type EmailPurpose,type EmailWebsiteEvent} from '@tryvitris/website-admin-contracts/email-campaigns';\nconst module=createEmailCampaigns({feedbackQueue:'example-feedback'});\n// @ts-expect-error marketing is not a supported purpose\nconst purpose:EmailPurpose='marketing';\n// @ts-expect-error website events must declare a production/test mode\nconst event:EmailWebsiteEvent={version:1,id:'test',installationId:'a',siteId:'a',type:'lead.created',occurredAt:'2026-01-01T00:00:00Z',contact:{email:'user@example.test',name:'User'}};\nexport {module,createEmailCampaignWorker,prepareWebsiteEmailEvent,flushWebsiteEmailEvents,subscribeToCustomerEmails,parseEmailTemplate};\nexport type {CampaignEnv};\n");
  npm(['install','--ignore-scripts','--no-audit','--no-fund',join(root,contracts.filename)],target);npm(['run','typecheck'],target);execFileSync(process.execPath,[join(target,'node_modules/wrangler/bin/wrangler.js'),'deploy','--dry-run','--config','wrangler.local.jsonc','--outdir','dist-email'],{cwd:target,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const workerBefore=await readFile(join(target,'worker.local.ts'),'utf8');await writeFile(join(target,'worker.local.ts'),workerBefore+'\n// Owner edit after the prepared plan\n');assert.throws(()=>command([...emailArgs,'--apply'],root));await writeFile(join(target,'worker.local.ts'),workerBefore);
});
