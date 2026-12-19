const defaults=['https://chatgpt.com/','https://gemini.google.com/app'];
const positions=['none','left','right'];
const groupColors=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
const themes=['system','light','dark'];
function normalizePosition(p){
 return positions.includes(p)?p:'none';
}
function normalizeGroupColor(c){
 return groupColors.includes(c)?c:'blue';
}
function normalizeGroupName(n){
 return typeof n==='string'?n.trim():'';
}
function normalizeTheme(t){
 return themes.includes(t)?t:'system';
}
function canonical(s){
 const u=new URL(s);
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('只支持不含账号密码的 HTTP(S) 地址');
 return u.href;
}
function canPersistRedirect(from,to){
 if(!from||!to||from===to)return false;
 let a,b;
 try{a=new URL(from);b=new URL(to)}catch{return false}
 if(!['https:','http:'].includes(a.protocol)||!['https:','http:'].includes(b.protocol))return false;
 return a.hostname.replace(/^www\./,'')===b.hostname.replace(/^www\./,'');
}
function matchUrl(s,list,redirects){
 if(!s)return;
 if(list.includes(s))return s;
 if(list.includes(defaults[1]) && /^https:\/\/gemini\.google\.com\/u\/\d+\/app\/?$/.test(s))return defaults[1];
 if(redirects){
  for(const [orig,landed] of Object.entries(redirects)){
   if(landed===s && list.includes(orig))return orig;
  }
 }
}
function match(t,list,redirects){
 return matchUrl(t.pendingUrl||t.url,list,redirects);
}
function matchNav(s,list,redirects){
 const direct=matchUrl(s,list,redirects);
 if(direct)return direct;
 if(!s)return;
 if(list.includes(defaults[1]) && /^https?:\/\/gemini\.google\.com\/(?:u\/\d+\/)?(?:app\/?)?$/.test(s))return defaults[1];
 let u;
 try{u=new URL(s)}catch{return}
 if(!['https:','http:'].includes(u.protocol))return;
 const bases=u.protocol==='http:'?[s,'https://'+s.slice(7)]:[s];
 for(const base of bases){
  const hit=matchUrl(base,list,redirects);
  if(hit)return hit;
  if(!u.search && !u.hash && u.pathname.length>1){
   const alt=base.endsWith('/')?base.slice(0,-1):base+'/';
   const altHit=matchUrl(alt,list,redirects);
   if(altHit)return altHit;
  }
 }
}
