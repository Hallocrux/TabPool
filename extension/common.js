const defaults=['https://chatgpt.com/','https://gemini.google.com/app'];
const positions=['none','left','right'];
function normalizePosition(p){
 return positions.includes(p)?p:'none';
}
function canonical(s){
 const u=new URL(s);
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('只支持不含账号密码的 HTTP(S) 地址');
 return u.href;
}
function matchUrl(s,list){
 if(!s)return;
 if(list.includes(s))return s;
 if(list.includes(defaults[1]) && /^https:\/\/gemini\.google\.com\/u\/\d+\/app\/?$/.test(s))return defaults[1];
}
function match(t,list){
 return matchUrl(t.pendingUrl||t.url,list);
}
function matchNav(s,list){
 const direct=matchUrl(s,list);
 if(direct)return direct;
 if(!s)return;
 if(list.includes(defaults[1]) && /^https?:\/\/gemini\.google\.com\/(?:u\/\d+\/)?(?:app\/?)?$/.test(s))return defaults[1];
 let u;
 try{u=new URL(s)}catch{return}
 if(!['https:','http:'].includes(u.protocol))return;
 const bases=u.protocol==='http:'?[s,'https://'+s.slice(7)]:[s];
 for(const base of bases){
  const hit=matchUrl(base,list);
  if(hit)return hit;
  if(!u.search && !u.hash && u.pathname.length>1){
   const alt=base.endsWith('/')?base.slice(0,-1):base+'/';
   if(list.includes(alt))return alt;
  }
 }
}
