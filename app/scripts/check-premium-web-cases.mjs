import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ACCOUNTS,CSP,premiumWebConfig} from './build-premium-web.mjs';
const base={root:'/existing/app/b1',plugins:[],define:{'import.meta.env.VITE_SLM_FUNCTION_URL':'"http://127.0.0.1:54321/functions/v1/accounts"'},build:{outDir:'../dist-b1'}};
test('uses the EXISTING Premium entry and only whitelisted public build values',()=>{
 const c=premiumWebConfig(base,{SUPABASE_SERVICE_ROLE_KEY:'MUST_NOT_SHIP',VERCEL_TOKEN:'MUST_NOT_SHIP'});
 assert.equal(c.root,base.root);assert.equal(c.configFile,false);assert.equal(c.envDir,false);assert.deepEqual(c.envPrefix,[]);
 assert.equal(JSON.parse(c.define['import.meta.env.VITE_SLM_FUNCTION_URL']),ACCOUNTS);assert.equal(c.build.outDir,'../dist-premium-web');assert.equal(c.build.sourcemap,false);
 assert(!JSON.stringify(c).includes('MUST_NOT_SHIP'));
});
test('rejects other projects, localhost, insecure URLs and credential-bearing legal links',()=>{
 for(const value of ['http://127.0.0.1:54321/functions/v1/accounts','https://other.supabase.co/functions/v1/accounts',ACCOUNTS+'?redirect=evil'])assert.throws(()=>premiumWebConfig(base,{VITE_SLM_FUNCTION_URL:value}));
 for(const value of ['http://example.invalid','https://u:p@example.invalid','https://localhost/terms'])assert.throws(()=>premiumWebConfig(base,{VITE_SLM_TERMS_URL:value}));
});
test('rewrites only document policy/title; Vercel serves the same strict CSP and SPA callback',()=>{
 const c=premiumWebConfig(base,{}),html=readFileSync(new URL('../b1/index.html',import.meta.url),'utf8');
 const out=c.plugins.at(-1).transformIndexHtml(html);
 assert(out.includes('<title>Sunday League Mates</title>'));assert(!out.includes('127.0.0.1'));assert(out.includes("connect-src 'self' https://hjtcyybkxebvdropchac.supabase.co"));
 assert(!out.includes('frame-ancestors'));assert.throws(()=>c.plugins.at(-1).transformIndexHtml('unexpected'));
 const vercel=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.equal(vercel.buildCommand,'npm run build:premium-web');assert.equal(vercel.outputDirectory,'dist-premium-web');assert.deepEqual(vercel.git.deploymentEnabled,{'**':false,main:true});
 const globalHeaders=vercel.headers.find(rule=>rule.source==='/(.*)');
 assert.deepEqual(globalHeaders.headers.filter(h=>h.key==='Content-Security-Policy').map(h=>h.value),[CSP]);
 assert.deepEqual(vercel.rewrites,[{source:'/(.*)',destination:'/index.html'}]);assert(CSP.includes("frame-ancestors 'none'"));
 // The existing segmentation model uses WebAssembly. Check the exact directive
 // and reject JavaScript eval separately, including case variants.
 assert.deepEqual(CSP.split(';').map(d=>d.trim()).filter(d=>/^script-src\b/i.test(d)),["script-src 'self' 'wasm-unsafe-eval'"]);
 assert.doesNotMatch(CSP,/'unsafe-eval'/i);
 assert(!CSP.includes('https:;'));assert(!CSP.includes('*'));
});
test('only standalone Ionic component modules opt into side-effect removal',()=>{
 const config=premiumWebConfig(base,{});
 const rules=config.build.rolldownOptions.treeshake.moduleSideEffects;
 assert.equal(rules.length,1);
 const [{test:matches,sideEffects}]=rules;
 assert.equal(sideEffects,false);
 assert(matches.test('/app/node_modules/@ionic/core/components/ion-datetime.js'));
 assert(matches.test(String.raw`C:\app\node_modules\@ionic\core\components\ion-select.js`));
 for(const path of ['@ionic/core/components/index.js','@ionic/core/components/p-runtime.js','@ionic/core/css/core.css','@ionic/react/dist/index.js','another/components/ion-input.js'])
  assert(!matches.test('/app/node_modules/'+path));
});
