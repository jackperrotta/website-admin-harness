import process from 'node:process';
import {build} from 'esbuild';
import {build as viteBuild} from 'vite';
import {mkdir, copyFile, readFile, writeFile, rm} from 'node:fs/promises';
await mkdir('packages/contracts/dist', {recursive: true});
for(const name of ['admin','contracts','create-admin']) await copyFile('LICENSE',`packages/${name}/LICENSE`);
// Keep the root and scheduling entry points on one module identity (including validation errors).
await build({entryPoints: ['packages/contracts/src/index.ts'], outfile: 'packages/contracts/dist/index.js', bundle: false, format: 'esm', platform: 'neutral'});
await writeFile('packages/contracts/dist/index.js', (await readFile('packages/contracts/dist/index.js', 'utf8')).replaceAll('./scheduling.ts', './scheduling.js').replaceAll('./client-portfolio.ts', './client-portfolio.js').replaceAll('./client-onboarding.ts', './client-onboarding.js').replaceAll('./billing.ts', './billing.js').replaceAll('./stripe-billing.ts','./stripe-billing.js').replaceAll('./webmaster.ts','./webmaster.js').replaceAll('./pairing.ts','./pairing.js').replaceAll('./signon.ts','./signon.js').replaceAll('./maintenance.ts','./maintenance.js').replaceAll('./email-campaigns.ts','./email-campaigns.js').replaceAll('./jobber.ts','./jobber.js').replaceAll('./search-console.ts','./search-console.js'));
for (const name of ['scheduling', 'client-portfolio', 'client-onboarding', 'billing', 'stripe-billing', 'webmaster', 'pairing', 'signon', 'maintenance', 'email-campaigns', 'search-console', 'jobber']) await build({entryPoints: [`packages/contracts/src/${name}.ts`], outfile: `packages/contracts/dist/${name}.js`, bundle: true, format: 'esm', platform: 'neutral'});
const {spawnSync} = await import('node:child_process');
const declaration = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', 'packages/contracts/src/index.ts', '--declaration', '--emitDeclarationOnly', '--outDir', 'packages/contracts/dist', '--target', 'ES2022', '--moduleResolution', 'bundler', '--module', 'esnext', '--allowImportingTsExtensions', '--strict', '--skipLibCheck'], {stdio: 'inherit'});
if (declaration.status !== 0) throw declaration.error || new Error('Contract declaration build failed');
await writeFile('packages/contracts/dist/index.d.ts', (await readFile('packages/contracts/dist/index.d.ts', 'utf8')).replaceAll('./scheduling.ts', './scheduling.js').replaceAll('./client-portfolio.ts', './client-portfolio.js').replaceAll('./client-onboarding.ts', './client-onboarding.js').replaceAll('./billing.ts', './billing.js').replaceAll('./stripe-billing.ts','./stripe-billing.js').replaceAll('./webmaster.ts','./webmaster.js').replaceAll('./pairing.ts','./pairing.js').replaceAll('./signon.ts','./signon.js').replaceAll('./maintenance.ts','./maintenance.js').replaceAll('./email-campaigns.ts','./email-campaigns.js').replaceAll('./jobber.ts','./jobber.js').replaceAll('./search-console.ts','./search-console.js'));
for(const name of ['pages','account-mail'])await build({entryPoints:[`packages/admin/src/${name}.ts`],outfile:`packages/admin/dist/${name}.js`,bundle:true,format:'esm',platform:'neutral',external:['cloudflare:*'],target:'es2022'});
await build({entryPoints: ['packages/admin/src/worker.ts'], outfile: 'packages/admin/dist/worker.js', bundle: true, format: 'esm', platform: 'neutral', target: 'es2022'});
await build({entryPoints: ['packages/admin/src/client-portfolio/prototype.ts'], outfile: 'packages/admin/dist/client-portfolio.js', bundle: true, format: 'esm', platform: 'neutral', target: 'es2022'});
await build({entryPoints: ['packages/admin/src/client-portfolio/onboarding.ts'], outfile: 'packages/admin/dist/client-onboarding.js', bundle: true, format: 'esm', platform: 'neutral', target: 'es2022'});
await build({entryPoints: ['packages/admin/src/billing/prototype.ts'], outfile: 'packages/admin/dist/billing-prototype.js', bundle: true, format: 'esm', platform: 'neutral', target: 'es2022'});
for(const [source,name] of [['module','email-campaigns'],['website','email-website'],['signup','email-signup']])await build({entryPoints:[`packages/admin/src/email-campaigns/${source}.ts`],outfile:`packages/admin/dist/${name}.js`,bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await build({entryPoints:['packages/admin/src/billing/module.ts'],outfile:'packages/admin/dist/stripe-billing.js',bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await build({entryPoints:['packages/admin/src/pairing/protocol.ts'],outfile:'packages/admin/dist/pairing.js',bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await build({entryPoints:['packages/admin/src/signon/service.ts'],outfile:'packages/admin/dist/signon.js',bundle:true,format:'esm',platform:'neutral',target:'es2022'});
const workerDeclarations = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', 'packages/admin/src/worker.ts', 'packages/admin/src/pages.ts', 'packages/admin/src/account-mail.ts', 'packages/admin/src/client-portfolio/prototype.ts', 'packages/admin/src/client-portfolio/onboarding.ts', 'packages/admin/src/billing/prototype.ts', 'packages/admin/src/billing/module.ts', 'packages/admin/src/billing/managed.ts', 'packages/admin/src/email-campaigns/module.ts', 'packages/admin/src/email-campaigns/website.ts', 'packages/admin/src/email-campaigns/signup.ts', 'packages/admin/src/pairing/protocol.ts', 'packages/admin/src/signon/service.ts', 'packages/admin/src/search-console/worker.ts', 'packages/admin/bin/admin.ts', 'packages/admin/ui/src/screen-types.ts', '--declaration', '--emitDeclarationOnly', '--outDir', 'packages/admin/dist/types', '--target', 'ES2022', '--moduleResolution', 'bundler', '--module', 'esnext', '--allowImportingTsExtensions', '--types', '@cloudflare/workers-types,node', '--strict', '--skipLibCheck'], {stdio:'inherit'});
if(workerDeclarations.status !== 0) throw workerDeclarations.error || new Error('Worker and CLI declaration build failed');
await copyFile('packages/admin/dist/types/admin/src/worker.d.ts','packages/admin/dist/worker.d.ts');
await mkdir('packages/admin/dist/contracts',{recursive:true});
await copyFile('packages/contracts/dist/index.d.ts','packages/admin/dist/contracts/index.d.ts');
await writeFile('packages/contracts/dist/signon.d.ts',(await readFile('packages/contracts/dist/signon.d.ts','utf8')).replaceAll('./pairing.ts','./pairing.js'));
await copyFile('packages/contracts/dist/signon.d.ts','packages/admin/dist/contracts/signon.d.ts');
await copyFile('packages/admin/dist/types/admin/src/signon/service.d.ts','packages/admin/dist/signon.d.ts');
await writeFile('packages/admin/dist/signon.d.ts',(await readFile('packages/admin/dist/signon.d.ts','utf8')).replaceAll('../../../contracts/src/signon.ts','./contracts/signon.js').replaceAll('../../../contracts/src/pairing.ts','./contracts/pairing.js').replaceAll('../../../contracts/src/index.ts','./contracts/index.js').replaceAll('../worker.ts','./worker.js'));
await copyFile('packages/contracts/dist/pairing.d.ts','packages/admin/dist/contracts/pairing.d.ts');
await copyFile('packages/admin/dist/types/admin/src/pairing/protocol.d.ts','packages/admin/dist/pairing.d.ts');
await writeFile('packages/admin/dist/pairing.d.ts',(await readFile('packages/admin/dist/pairing.d.ts','utf8')).replaceAll('../../../contracts/src/pairing.ts','./contracts/pairing.js'));
await copyFile('packages/contracts/dist/webmaster.d.ts','packages/admin/dist/contracts/webmaster.d.ts');
await copyFile('packages/contracts/dist/scheduling.d.ts','packages/admin/dist/contracts/scheduling.d.ts');
await copyFile('packages/contracts/dist/billing.d.ts','packages/admin/dist/contracts/billing.d.ts');
await copyFile('packages/contracts/dist/email-campaigns.d.ts','packages/admin/dist/contracts/email-campaigns.d.ts');
for(const [source,name] of [['module','email-campaigns'],['env','email-env'],['website','email-website'],['signup','email-signup']]){const declaration=await readFile(`packages/admin/dist/types/admin/src/email-campaigns/${source}.d.ts`,'utf8');await writeFile(`packages/admin/dist/${name}.d.ts`,declaration.replaceAll('../worker.ts','./worker.js').replaceAll('../../../contracts/src/email-campaigns.ts','./contracts/email-campaigns.js').replaceAll('./env.ts','./email-env.js'));}

await copyFile('packages/contracts/dist/stripe-billing.d.ts','packages/admin/dist/contracts/stripe-billing.d.ts');
await copyFile('packages/admin/dist/types/admin/src/billing/module.d.ts','packages/admin/dist/stripe-billing.d.ts');
await writeFile('packages/admin/dist/stripe-billing.d.ts',(await readFile('packages/admin/dist/stripe-billing.d.ts','utf8')).replaceAll('../worker.ts','./worker.js').replaceAll('../../../contracts/src/stripe-billing.ts','./contracts/stripe-billing.js').replaceAll('./stripe.ts','./stripe-billing-env.js'));
await copyFile('packages/admin/dist/types/admin/src/billing/stripe.d.ts','packages/admin/dist/stripe-billing-env.d.ts');
await writeFile('packages/admin/dist/stripe-billing-env.d.ts',(await readFile('packages/admin/dist/stripe-billing-env.d.ts','utf8')).replaceAll('../../../contracts/src/index.ts','./contracts/index.js').replaceAll('../../../contracts/src/stripe-billing.ts','./contracts/stripe-billing.js'));
await copyFile('packages/admin/dist/types/admin/src/billing/prototype.d.ts','packages/admin/dist/billing-prototype.d.ts');
await writeFile('packages/admin/dist/billing-prototype.d.ts',(await readFile('packages/admin/dist/billing-prototype.d.ts','utf8')).replace('../worker.ts','./worker.js'));
await copyFile('packages/contracts/dist/client-portfolio.d.ts','packages/admin/dist/contracts/client-portfolio.d.ts');
await copyFile('packages/contracts/dist/client-onboarding.d.ts','packages/admin/dist/contracts/client-onboarding.d.ts');
await copyFile('packages/admin/dist/types/admin/src/client-portfolio/onboarding.d.ts','packages/admin/dist/client-onboarding.d.ts');
await writeFile('packages/admin/dist/client-onboarding.d.ts', (await readFile('packages/admin/dist/client-onboarding.d.ts','utf8')).replace('../worker.ts','./worker.js'));
await writeFile('packages/admin/dist/contracts/client-portfolio.d.ts', (await readFile('packages/admin/dist/contracts/client-portfolio.d.ts','utf8')).replace('./index.ts','./index.js'));
await copyFile('packages/admin/dist/types/admin/src/client-portfolio/prototype.d.ts','packages/admin/dist/client-portfolio.d.ts');
await writeFile('packages/admin/dist/client-portfolio.d.ts', (await readFile('packages/admin/dist/client-portfolio.d.ts','utf8')).replace('../worker.ts','./worker.js').replace('../../../contracts/src/index.ts','./contracts/index.js'));
await writeFile('packages/admin/dist/worker.d.ts',(await readFile('packages/admin/dist/worker.d.ts','utf8')).replace('../../contracts/src/index.ts','./contracts/index.js').replace('./signon/service.ts','./signon.js'));
await copyFile('packages/admin/dist/types/admin/src/harness.d.ts','packages/admin/dist/harness.d.ts');
await writeFile('packages/admin/dist/harness.d.ts',(await readFile('packages/admin/dist/harness.d.ts','utf8')).replace('../../contracts/src/index.ts','./contracts/index.js'));
await writeFile('packages/admin/dist/worker.d.ts',(await readFile('packages/admin/dist/worker.d.ts','utf8')).replace('./harness.ts','./harness.js'));
await copyFile('packages/admin/dist/types/admin/src/scheduling/calendars/types.d.ts', 'packages/admin/dist/calendar.d.ts');
await writeFile('packages/admin/dist/calendar.d.ts', (await readFile('packages/admin/dist/calendar.d.ts', 'utf8')).replace('../../../../contracts/src/scheduling.ts', './contracts/scheduling.js'));
await writeFile('packages/admin/dist/worker.d.ts', (await readFile('packages/admin/dist/worker.d.ts', 'utf8')).replace('./scheduling/calendars/types.ts', './calendar.js'));
await copyFile('packages/admin/dist/types/admin/src/scheduling/booking-env.d.ts', 'packages/admin/dist/booking.d.ts');
await writeFile('packages/admin/dist/worker.d.ts', (await readFile('packages/admin/dist/worker.d.ts', 'utf8')).replace('./scheduling/booking-env.ts', './booking.js'));
await copyFile('packages/admin/dist/types/admin/src/accounts.d.ts','packages/admin/dist/accounts.d.ts');
await writeFile('packages/admin/dist/accounts.d.ts',(await readFile('packages/admin/dist/accounts.d.ts','utf8')).replace('../../contracts/src/index.ts','./contracts/index.js'));
await writeFile('packages/admin/dist/worker.d.ts',(await readFile('packages/admin/dist/worker.d.ts','utf8')).replace('./accounts.ts','./accounts.js'));
for(const name of ['pages','account-mail']){await copyFile(`packages/admin/dist/types/admin/src/${name}.d.ts`,`packages/admin/dist/${name}.d.ts`);await writeFile(`packages/admin/dist/${name}.d.ts`,(await readFile(`packages/admin/dist/${name}.d.ts`,'utf8')).replaceAll('./worker.ts','./worker.js').replaceAll('./accounts.ts','./accounts.js'));}
await viteBuild({root: 'packages/admin/ui', base: '/', build: {outDir: '../dist/client', emptyOutDir: true}});
await rm(new URL('../packages/admin/dist/ui-shell/',import.meta.url),{recursive:true,force:true});
await build({entryPoints:{index:'packages/admin/ui/src/main.tsx'},outdir:'packages/admin/dist/ui-shell',bundle:true,splitting:true,
  format:'esm',platform:'browser',target:'es2022',jsx:'automatic',external:['react','react-dom'],chunkNames:'chunks/[name]-[hash]'});
await writeFile('packages/admin/dist/ui-shell/index.d.ts',(await readFile('packages/admin/dist/types/admin/ui/src/screen-types.d.ts','utf8'))
  .replace('../../../contracts/src/index.ts','../contracts/index.js'));

// npm executes compiled JavaScript; all maintained entry-point sources are TypeScript.
for (const name of ['admin', 'setup']) {
  await build({entryPoints: [`packages/admin/bin/${name}.ts`], outfile: `packages/admin/bin/${name}.mjs`, bundle: true, packages: 'external', format: 'esm', platform: 'node', target: 'node24'});
}
await copyFile('packages/admin/dist/types/admin/bin/admin.d.ts', 'packages/admin/bin/admin.d.mts');
await build({entryPoints: ['packages/create-admin/index.ts'], outfile: 'packages/create-admin/index.mjs', bundle: true, packages: 'external', format: 'esm', platform: 'node', target: 'node24'});

await build({entryPoints:['packages/admin/src/maintenance.ts'],outfile:'packages/admin/dist/maintenance.js',bundle:true,format:'esm',platform:'node',target:'node24'});
const maintenanceTypes=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','packages/admin/src/maintenance.ts','--declaration','--emitDeclarationOnly','--outDir','packages/admin/dist/maintenance-types','--target','ES2022','--moduleResolution','bundler','--module','esnext','--allowImportingTsExtensions','--types','node','--strict','--skipLibCheck'],{stdio:'inherit'});if(maintenanceTypes.status!==0)throw Error('Maintenance declarations failed');
await copyFile('packages/admin/dist/maintenance-types/admin/src/maintenance.d.ts','packages/admin/dist/maintenance.d.ts');
await writeFile('packages/admin/dist/maintenance.d.ts',(await readFile('packages/admin/dist/maintenance.d.ts','utf8')).replaceAll('../../contracts/src/maintenance.ts','./contracts/maintenance.js'));
await copyFile('packages/contracts/dist/maintenance.d.ts','packages/admin/dist/contracts/maintenance.d.ts');

await mkdir('packages/admin/docs',{recursive:true});
await copyFile('docs/EMAIL-CAMPAIGNS.md','packages/admin/docs/EMAIL-CAMPAIGNS.md');

await copyFile('packages/contracts/dist/search-console.d.ts','packages/admin/dist/contracts/search-console.d.ts');
await copyFile('packages/contracts/dist/jobber.d.ts','packages/admin/dist/contracts/jobber.d.ts');
await copyFile('packages/admin/dist/types/admin/src/search-console/types.d.ts','packages/admin/dist/search-console-env.d.ts');
await writeFile('packages/admin/dist/worker.d.ts',(await readFile('packages/admin/dist/worker.d.ts','utf8')).replace('./search-console/types.ts','./search-console-env.js'));

await build({entryPoints:['packages/admin/src/search-console/worker.ts'],outfile:'packages/admin/dist/search-console.js',bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await writeFile('packages/admin/dist/search-console.d.ts',(await readFile('packages/admin/dist/types/admin/src/search-console/worker.d.ts','utf8')).replaceAll('./types.ts','./search-console-env.js'));

// Optional owner-managed billing shares the financial runtime; declarations stay self-contained.
await build({entryPoints:['packages/admin/src/billing/managed.ts'],outfile:'packages/admin/dist/billing-managed.js',bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await mkdir('packages/admin/dist/billing-setup',{recursive:true});
for(const name of ['managed','settings-store','setup']){let d=await readFile(`packages/admin/dist/types/admin/src/billing/${name}.d.ts`,'utf8');d=d.replaceAll('../../../contracts/src/stripe-billing.ts','../contracts/stripe-billing.js').replaceAll('../worker.ts','../worker.js').replaceAll('./module.ts','../stripe-billing.js').replaceAll('./stripe.ts','../stripe-billing-env.js').replaceAll('./settings-store.ts','./settings-store.js').replaceAll('./setup.ts','./setup.js');await writeFile(`packages/admin/dist/billing-setup/${name}.d.ts`,d);}
