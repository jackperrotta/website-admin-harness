import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {annotationFixture,staff} from '../tests/website-annotations-fixture.ts';
import {syntheticPassword} from '../tests/accounts-fixture.ts';

const picker=await readFile('packages/admin/agent/website-annotation-picker.js');
let adminOrigin='';
const website=createServer((req,res)=>{
  if(req.url==='/picker.js'){res.writeHead(200,{'content-type':'text/javascript'});res.end(picker);return;}
  if(!['/','/studio'].includes(req.url||'')){res.writeHead(404);res.end();return;}
  const studio=req.url==='/studio';
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':`default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors ${adminOrigin||"'none'"}`});
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>North Studio</title>
    <style>*{box-sizing:border-box}body{margin:0;background:#edf0e9;color:#233a31;font:16px/1.55 system-ui}header,main{padding:clamp(1.25rem,5vw,4rem)}header{display:flex;justify-content:space-between;border-bottom:1px solid #acbbb0}a{color:inherit}main{max-width:53rem}h1{font:normal clamp(2.5rem,7vw,5rem)/1.05 Georgia,serif;margin:.4em 0}p{max-width:34rem}</style></head>
    <body><header><b>North Studio</b><nav><a href="/">Home</a> · <a href="/studio">Studio</a></nav></header><main>
    <h1 id="headline">${studio?'Inside the studio':'Spaces for everyday life'}</h1>
    <p id="intro">${studio?'Our team designs homes around the people who live in them.':'Residential architecture, interiors and gardens designed together.'}</p>
    <a id="studio-link" href="${studio?'/':'/studio'}">${studio?'Return home':'Meet the studio'} →</a></main>
    <script defer src="/picker.js" data-admin-origin="${adminOrigin}"></script></body></html>`);
});
await new Promise<void>((done,reject)=>{website.once('error',reject);website.listen(0,'127.0.0.1',done);});
const address=website.address();
if(!address||typeof address==='string')throw Error('No local preview port');
const siteOrigin='http://localhost:'+address.port;
let fixture:Awaited<ReturnType<typeof annotationFixture>>|undefined;
try{
  fixture=await annotationFixture('packages/admin',true,siteOrigin);adminOrigin=fixture.origin;
  const {db,scope}=fixture;
  // Supply the synthetic contact with the same public demo passphrase as the preview owner.
  await db.prepare(`UPDATE customer_people SET (salt,tag,iterations,key_bits)=(SELECT salt,tag,iterations,key_bits FROM password_credentials WHERE user_id='owner')
    WHERE scope=? AND id='a'`).bind(scope).run();
  const note=await fixture.request('/api/customer/companies/a/modules/website-annotations/sites/'+fixture.site+'/notes',{
    id:crypto.randomUUID(),path:'/',anchor:null,comment:'Please mention our garden design work in the home page introduction.'
  },fixture.a);
  if(!note.ok)throw Error('Could not prepare the sample annotation.');
  const check=await fixture.request(staff+'/count',undefined,fixture.owner);
  if(!check.ok)throw Error('Could not open the review inbox.');
  console.log('Local annotation preview · synthetic records for this run');
  console.log('Staff inbox  '+adminOrigin+'/#website-annotations  ·  owner@example.test');
  console.log('Client portal  '+adminOrigin+'/customer  ·  a@example.test');
  console.log('Demo passphrase  '+syntheticPassword);
  await new Promise<void>(done=>{process.once('SIGINT',done);process.once('SIGTERM',done);});
}finally{website.close();await fixture?.app.dispose();}
