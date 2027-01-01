import {sourceFile,acceptableSource} from './modules.js';
const api='https://api.github.com';
export function parseRepo(input){
 let u;try{u=new URL(input)}catch{throw new Error('Enter a valid GitHub repository URL.')}
 if(u.protocol!=='https:'||u.hostname!=='github.com'||u.username||u.password)throw new Error('Only HTTPS github.com repository URLs are accepted.');
 const a=u.pathname.split('/').filter(Boolean);if(a.length!==2||!a.every(v=>/^[\w.-]+$/.test(v)))throw new Error('Use https://github.com/owner/repository.');
 return {owner:a[0],repo:a[1].replace(/\.git$/,'')};
}
async function request(p){
 const r=await fetch(api+p,{headers:{Accept:'application/vnd.github+json','User-Agent':'ImpactLens',...(process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{})},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error('GitHub API '+r.status+(r.status===403?' — configure a read-only token or retry after rate reset.':''));
 return r.json();
}
export async function importRepo(input,ref){
 const {owner,repo}=parseRepo(input),base='/repos/'+owner+'/'+repo,meta=await request(base);
 if(meta.private)throw new Error('Only public repositories are supported by this importer.');
 const commit=await request(base+'/commits/'+encodeURIComponent(ref||meta.default_branch));
 const t=await request(base+'/git/trees/'+commit.commit.tree.sha+'?recursive=1');
 if(t.truncated)throw new Error('Repository tree exceeds the supported import size.');
 const entries=t.tree.filter(x=>x.type==='blob'&&sourceFile(x.path)&&!/(?:^|\/)(?:node_modules|dist|build|vendor|coverage)(?:\/|$)/.test(x.path)&&x.size<=150000);
 const max=process.env.GITHUB_TOKEN?200:35,selected=entries.slice(0,max),files={};
 for(let i=0;i<selected.length;i+=5)await Promise.all(selected.slice(i,i+5).map(async e=>{let b=await request(base+'/git/blobs/'+e.sha);if(b.encoding==='base64'){const source=Buffer.from(b.content,'base64').toString('utf8');if(acceptableSource(source))files[e.path]=source;}}));
 return {name:owner+'/'+repo,sha:commit.sha,ref:ref||meta.default_branch,files,partial:entries.length>max,skipped:Math.max(0,entries.length-max)};
}
