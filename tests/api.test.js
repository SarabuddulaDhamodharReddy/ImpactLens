import test from 'node:test';
import assert from 'node:assert/strict';
import {app} from '../server/index.js';
import {parseRepo} from '../server/github.js';
test('HTTP demo to analysis and explanation',async()=>{
 const server=app.listen(0,'127.0.0.1');
 try {
 await new Promise((ok,fail)=>{server.once('listening',ok);server.once('error',fail)});
 const root='http://127.0.0.1:'+server.address().port+'/api/';
 async function req(p,body){let r=await fetch(root+p,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
 assert.equal((await req('health')).status,200);
 const demo=(await req('demo')).body;
 const workspace={...demo.files,'src/discount.js':demo.demoChange};
 const response=await req('analyze',{baseline:demo.files,workspace});
 assert.equal(response.status,200);assert.deepEqual(response.body.summary,{changes:1,direct:1,transitive:1});
 assert.equal((await req('explain',{changes:response.body.changes,impacts:response.body.impacts})).status,200);
 assert.equal((await req('graph',{files:{'../unsafe.js':'const a=1'}})).status,400);
 } finally {await new Promise(resolve=>server.close(resolve));}
});
test('GitHub URL validation',()=>{assert.deepEqual(parseRepo('https://github.com/user/project.git'),{owner:'user',repo:'project'});assert.throws(()=>parseRepo('https://github.com.evil.test/user/project'));assert.throws(()=>parseRepo('http://github.com/user/project'));});
