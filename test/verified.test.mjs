import { makeVerified, clean } from '/tmp/lumao/lib/verified.mjs'; import { writeFileSync, rmSync } from 'node:fs';
let F=0,P=0; const ok=(n,c)=>{ if(c)P++; else {F++;console.log('FAIL',n);} };
const D='/tmp/vt'; (await import('node:fs')).mkdirSync(D+'/assets',{recursive:true}); const V=makeVerified(D);
const L=()=>[{key:'alpha',name:'Alpha',stage:'potential',post:'',ended:false},{key:'beta',name:'Beta',post:'',ended:false},{key:'gamma',name:'Gamma',post:'',ended:false},{key:'delta',name:'Delta',post:'trading',token:{sym:'D'}},{key:'eps',name:'Eps',post:'',ended:false},{key:'mine',name:'Mine',post:'',ended:false},{key:'old',name:'Old',post:'',ended:false}];
rmSync(D+'/assets/verified.json',{force:true}); ok('审查 A3：名单不见＝全部不上架', V.apply(L()).length===0); process.env.LUMAO_TEST='1'; ok('测试模式才放行', makeVerified(D).apply(L()).length===7); delete process.env.LUMAO_TEST;
writeFileSync(D+'/assets/verified.json',JSON.stringify({enforce:true,updated:'2026-12-02',items:[
 {name:'Alpha',status:'listed',steps:[{zh:'a',url:'http://evil.x'},{zh:'b',url:'https://ok.xyz/p'}],auto:{level:'full'}},
 {name:'Beta',status:'launched'},{name:'Gamma',status:'ended'},{name:'Delta',status:'listed'},{name:'Eps',status:'rejected'},{name:'Old',status:'listed',deadline:'2026-01-01'},{name:'Bad',status:'weird'}]}));
const out=V.apply(L(),(o)=>o.key==='mine','2026-12-02'); const g=(k)=>out.find(o=>o.key===k);
ok('listed shown verified', g('alpha')?.verified===true && g('alpha').stage==='confirmed');
ok('http url dropped', g('alpha').ver.steps[0].url==='' && g('alpha').ver.steps[1].url==='https://ok.xyz/p');
ok('launched -> trading', g('beta')?.post==='trading');
ok('ended -> ended', g('gamma')?.ended===true);
ok('listed but token live stays trading', g('delta')?.post==='trading' && !g('delta').verified);
ok('rejected hidden', !g('eps'));
ok('mine kept', !!g('mine'));
ok('deadline passed -> ended', g('old')?.ended===true && !g('old').verified);
ok('bad status ignored', V.info().n===6);
writeFileSync(D+'/assets/verified.json','{broken'); await new Promise(r=>setTimeout(r,20));
const o2=V.apply(L(),()=>false); ok('broken file hides all', o2.length===0);
ok('clean rejects junk', clean({name:'',status:'listed'})===null && clean({name:'x',status:'nope'})===null);
ok('审查 A5：ISO 时间格式的截止日也收', clean({name:'x',status:'listed',deadline:'2027-02-27T00:00:00Z'}).deadline==='2027-02-27');
console.log('TOTAL',P+F,'FAIL',F);
