const defaults=['https://chatgpt.com/','https://gemini.google.com/app'];
const positions=['none','left','right'];
const groupColors=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
const themes=['system','light','dark'];
const poolSizes=[1,2,3];
const GEMINI_URL_RE=/^https:\/\/gemini\.google\.com\/u\/\d+\/app\/?$/;
const GEMINI_NAV_RE=/^https?:\/\/gemini\.google\.com\/(?:u\/\d+\/)?(?:app\/?)?$/;
const defaultSettings={
 list:[],
 position:'none',
 groupName:'',
 groupColor:'blue',
 theme:'system',
 redirects:{},
 fastIntercept:false,
 directRedirect:true,
 followWindow:false,
 delayedRefill:false,
 poolSize:1
};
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
function normalizeBool(v,fallback=false){
 return typeof v==='boolean'?v:fallback;
}
function normalizePoolSize(n){
 const x=Number(n);
 return poolSizes.includes(x)?x:1;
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
function compileMatcher(list,redirects){
 const arr=Array.isArray(list)?list:[];
 const listSet=new Set(arr);
 const hasGem=listSet.has(defaults[1]);
 const landedMap=new Map();
 const navMap=new Map();
 const addNav=(k,orig)=>{if(k&&!navMap.has(k))navMap.set(k,orig);};
 const addVariants=(s,orig)=>{
  let u;
  try{u=new URL(s)}catch{return}
  if(!['https:','http:'].includes(u.protocol))return;
  const alt=(!u.search&&!u.hash&&u.pathname.length>1)?(s.endsWith('/')?s.slice(0,-1):s+'/'):null;
  if(alt)addNav(alt,orig);
  if(u.protocol==='https:'){
   const httpBase='http://'+s.slice(8);
   addNav(httpBase,orig);
   if(alt)addNav('http://'+alt.slice(8),orig);
  }
 };
 for(const orig of arr)addNav(orig,orig);
 if(redirects){
  for(const [orig,landed] of Object.entries(redirects)){
   if(landed&&listSet.has(orig)){
    if(!landedMap.has(landed))landedMap.set(landed,orig);
    addNav(landed,orig);
   }
  }
 }
 for(const orig of arr)addVariants(orig,orig);
 for(const [landed,orig] of landedMap.entries())addVariants(landed,orig);
 const matchUrlFast=s=>{
  if(!s)return;
  if(listSet.has(s))return s;
  if(hasGem&&s.startsWith('https://gemini.google.com/u/')&&GEMINI_URL_RE.test(s))return defaults[1];
  return landedMap.get(s);
 };
 const matchNavFast=s=>{
  if(!s)return;
  if(listSet.has(s))return s;
  if(hasGem&&s.includes('gemini.google.com/')&&GEMINI_NAV_RE.test(s))return defaults[1];
  return navMap.get(s);
 };
 return {list:arr,listSet,hasGem,landedMap,navMap,matchUrl:matchUrlFast,matchNav:matchNavFast};
}
function matchUrl(s,list,redirects){
 if(!s)return;
 if(list.includes(s))return s;
 if(list.includes(defaults[1]) && GEMINI_URL_RE.test(s))return defaults[1];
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
 if(list.includes(defaults[1]) && GEMINI_NAV_RE.test(s))return defaults[1];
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
