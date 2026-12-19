importScripts('common.js');
const T=chrome.tabs,G=chrome.tabGroups,S=chrome.storage.session,W=chrome.windows;
const REFILL_DELAY_MS=800;
const FOLLOW_DELAY_MS=150;
const EVACUATE_DETACH_DELAY_MS=180;
const HTTP_FILTER={url:[{schemes:['http','https']}]};

let cfgCache=null;
let sessCache=null;
let lastSavedSessJson='';
let lastFocusedWinId=null;
const evacuatedFrom=new Map();

function buildCfg(raw={}){
 const list=Array.isArray(raw.list)?raw.list:[];
 const redirects=raw.redirects&&typeof raw.redirects==='object'?{...raw.redirects}:{};
 return {
  list,
  position:normalizePosition(raw.position),
  groupName:normalizeGroupName(raw.groupName),
  groupColor:normalizeGroupColor(raw.groupColor),
  redirects,
  fastIntercept:normalizeBool(raw.fastIntercept,false),
  directRedirect:normalizeBool(raw.directRedirect,true),
  followWindow:normalizeBool(raw.followWindow,false),
  delayedRefill:normalizeBool(raw.delayedRefill,false),
  poolSize:normalizePoolSize(raw.poolSize),
  matcher:compileMatcher(list,redirects)
 };
}
async function loadCfg(){
 const raw=await chrome.storage.local.get(defaultSettings);
 cfgCache=buildCfg(raw);
 return cfgCache;
}
async function ensureCfg(){
 return cfgCache||loadCfg();
}
function normalizeSess(raw={}){
 return {
  owned:raw.owned&&typeof raw.owned==='object'?raw.owned:{},
  rates:raw.rates&&typeof raw.rates==='object'?raw.rates:{},
  slots:raw.slots&&typeof raw.slots==='object'?raw.slots:{},
  gid:raw.gid??null,
  gidReady:raw.gidReady??true,
  gidTitle:raw.gidTitle??null,
  gidWindowId:raw.gidWindowId??null
 };
}
function sessPayload(sess){
 return {
  owned:sess.owned,
  rates:sess.rates,
  slots:sess.slots,
  gid:sess.gid,
  gidReady:sess.gidReady,
  gidTitle:sess.gidTitle,
  gidWindowId:sess.gidWindowId
 };
}
async function loadSess(){
 const raw=await S.get(['owned','rates','slots','gid','gidReady','gidTitle','gidWindowId']);
 sessCache=normalizeSess(raw);
 lastSavedSessJson=JSON.stringify(sessPayload(sessCache));
 return sessCache;
}
async function ensureSess(){
 return sessCache||loadSess();
}
async function saveSess(sess,force=false){
 sessCache=sess;
 const payload=sessPayload(sess);
 const json=JSON.stringify(payload);
 if(!force&&json===lastSavedSessJson)return;
 lastSavedSessJson=json;
 await S.set(payload);
}
function getPreloadUrl(url,cfg){
 if(cfg.directRedirect){
  const r=cfg.redirects?.[url];
  if(r&&canPersistRedirect(url,r))return r;
 }
 return url;
}
function pickBestTab(arr){
 if(!arr||!arr.length)return null;
 return arr.find(t=>!t.discarded&&t.status==='complete')||arr.find(t=>!t.discarded)||arr[0];
}
function isSavedGroupMatch(sg,savedGidTitle,groupName){
 if(!sg)return false;
 const st=sg.title||'';
 return st===groupName||(savedGidTitle!=null&&st===savedGidTitle)||(!st&&savedGidTitle==null)||st==='cached';
}
function matchTab(t,cfg,slots){
 const slot=slots?.[t.id];
 if(slot&&cfg.matcher.listSet.has(slot.url)){
  const cur=t.pendingUrl||t.url||'';
  if(!slot.active)return slot.url;
  if(cur&&slot.landedUrl&&cur===slot.landedUrl)return slot.url;
  if(cfg.matcher.matchUrl(cur)===slot.url)return slot.url;
  return;
 }
 return cfg.matcher.matchUrl(t.pendingUrl||t.url);
}
async function findPoolGroups(wins,cfg,sess,onlyPrimary=false,prefetchedGroups=null){
 const winIds=new Set(wins.map(w=>w.id));
 const all=(prefetchedGroups||await G.query({})).filter(g=>winIds.has(g.windowId));
 let group=null;
 const extras=[];
 if(sess.gid!=null){
  const sg=all.find(g=>g.id===sess.gid);
  if(isSavedGroupMatch(sg,sess.gidTitle,cfg.groupName))group=sg;
 }
 if(onlyPrimary&&group)return {group,extras};
 const cands=[];
 for(const g of all){
  if(group&&g.id===group.id)continue;
  const gt=g.title||'';
  if(gt==='cached'&&cfg.groupName!=='cached'){
   cands.push({g,mode:'legacy'});
  }else if(gt===cfg.groupName&&g.color===cfg.groupColor&&cfg.list.length){
   cands.push({g,mode:'styled'});
  }
 }
 if(cands.length){
  const memberLists=await Promise.all(cands.map(c=>T.query({groupId:c.g.id})));
  for(let i=0;i<cands.length;i++){
   const {g,mode}=cands[i];
   const em=memberLists[i];
   const isPool=mode==='legacy'
    ?(em.length>0&&em.some(t=>!!matchTab(t,cfg,sess.slots)))
    :(em.length>0&&em.every(t=>!!matchTab(t,cfg,sess.slots))&&(g.collapsed||em.every(t=>!t.active)));
   if(!isPool)continue;
   if(!group){
    group=g;
    if(onlyPrimary)return {group,extras};
   }else{
    extras.push(g);
   }
  }
 }
 return {group,extras};
}
function calcTargetIndex(winTabs,position){
 const pos=normalizePosition(position);
 if(pos==='left')return winTabs.filter(t=>t.pinned).length;
 return -1;
}
async function positionGroup(gid,windowId,position,prefetchedWinTabs=null){
 const pos=normalizePosition(position);
 if(pos==='none')return;
 const winTabs=prefetchedWinTabs||await T.query({windowId});
 const groupTabs=winTabs.filter(t=>t.groupId===gid);
 if(!groupTabs.length)return;
 if(pos==='left'){
  const pinnedCount=winTabs.filter(t=>t.pinned).length;
  const firstIndex=Math.min(...groupTabs.map(t=>t.index));
  if(firstIndex!==pinnedCount)await G.move(gid,{index:pinnedCount});
 }else if(pos==='right'){
  const lastIndex=Math.max(...groupTabs.map(t=>t.index));
  if(lastIndex!==winTabs.length-1)await G.move(gid,{index:-1});
 }
}
async function maintain(key,collapse=false){
 const [cfg,sess,rawWins,allGroups]=await Promise.all([
  loadCfg(),
  loadSess(),
  W.getAll({windowTypes:['normal']}),
  G.query({})
 ]);
 const pos=cfg.position,gName=cfg.groupName,gColor=cfg.groupColor,poolSize=cfg.poolSize;
 const nextRedirects={...cfg.redirects};
 let redirectsChanged=false;
 for(const k of Object.keys(nextRedirects)){
  if(!cfg.matcher.listSet.has(k)){delete nextRedirects[k];redirectsChanged=true;}
 }
 if(redirectsChanged){
  cfg.redirects=nextRedirects;
  cfg.matcher=compileMatcher(cfg.list,nextRedirects);
 }
 const {owned,rates,slots,gid:savedGid,gidReady:savedGidReady,gidTitle:savedGidTitle}=sess;
 const wins=rawWins.filter(w=>!w.incognito);
 const focusedWin=wins.find(w=>w.focused);
 if(focusedWin)lastFocusedWinId=focusedWin.id;
 const {group,extras}=await findPoolGroups(wins,cfg,sess,false,allGroups);
 let gid=group?.id;
 const windowId=group?.windowId??(focusedWin||wins[0])?.id;
 const members=group?await T.query({groupId:gid}):[];
 const memberMap=new Map();
 for(const t of members){
  memberMap.set(t.id,t);
  if(t.active&&slots[t.id]&&!slots[t.id].active)slots[t.id].active=true;
 }
 const groupedByUrl=new Map();
 for(const t of members){
  const k=matchTab(t,cfg,slots);
  if(!k)continue;
  let arr=groupedByUrl.get(k);
  if(!arr){arr=[];groupedByUrl.set(k,arr);}
  arr.push(t);
 }
 const ready=new Map();
 const excessIds=new Set();
 for(const [k,arr] of groupedByUrl.entries()){
  let chosen=arr;
  if(arr.length>poolSize){
   const sorted=[...arr].sort((a,b)=>{
    const sa=(a.active?4:0)+(a.discarded?2:0)+(a.status==='complete'?0:1);
    const sb=(b.active?4:0)+(b.discarded?2:0)+(b.status==='complete'?0:1);
    return sa-sb;
   });
   chosen=sorted.slice(0,poolSize);
   for(const ex of sorted.slice(poolSize))excessIds.add(ex.id);
  }
  ready.set(k,chosen.map(t=>t.id));
 }
 let createdGroup=false,addedToGroup=false;
 if(extras.length){
  const extraLists=await Promise.all(extras.map(eg=>T.query({groupId:eg.id})));
  const toRemove=[],toUngroup=[];
  for(const em of extraLists){
   for(const t of em){
    const k=matchTab(t,cfg,slots);
    if(k&&!t.active){
     const arr=ready.get(k)||[];
     if(arr.length<poolSize&&t.windowId===windowId&&gid!==undefined){
      try{
       await T.group({groupId:gid,tabIds:[t.id]});
       arr.push(t.id);
       ready.set(k,arr);
       t.groupId=gid;
       memberMap.set(t.id,t);
       addedToGroup=true;
       continue;
      }catch{}
     }
     toRemove.push(t.id);
    }else{
     toUngroup.push(t.id);
    }
   }
  }
  const extraOps=[];
  if(toRemove.length)extraOps.push(...toRemove.map(id=>T.remove(id).catch(()=>{})));
  if(toUngroup.length)extraOps.push(...toUngroup.map(id=>T.ungroup(id).catch(()=>{})));
  if(extraOps.length)await Promise.all(extraOps);
 }
 const keep=new Set();
 for(const ids of ready.values())for(const id of ids)keep.add(id);
 const departedOwned=Object.entries(owned).filter(([id])=>!keep.has(+id));
 if(departedOwned.length){
  const fetched=await Promise.all(departedOwned.map(([id])=>T.get(+id).catch(()=>null)));
  const restoreOps=[];
  for(let i=0;i<departedOwned.length;i++){
   const [id,previous]=departedOwned[i];
   const t=fetched[i];
   if(t&&t.autoDiscardable!==previous)restoreOps.push(T.update(+id,{autoDiscardable:previous}).catch(()=>{}));
   delete owned[id];
  }
  if(restoreOps.length)await Promise.all(restoreOps);
 }
 for(const id of Object.keys(slots)){
  if(!keep.has(+id))delete slots[id];
 }
 if(windowId===undefined){
  sess.gid=null;sess.gidReady=true;sess.gidTitle=null;sess.gidWindowId=null;
  await saveSess(sess);
  if(redirectsChanged)await chrome.storage.local.set({redirects:nextRedirects});
  return;
 }
 const nonKept=members.filter(t=>!keep.has(t.id));
 let ungroupedAny=false;
 if(nonKept.length){
  const curList=await Promise.all(nonKept.map(t=>T.get(t.id).catch(()=>null)));
  const ugIds=[];
  for(let i=0;i<nonKept.length;i++){
   const t=nonKept[i],now=curList[i];
   if(!now||now.groupId!==gid)continue;
   if(excessIds.has(t.id)||(now.status==='complete'&&!now.pendingUrl&&now.url===t.url))ugIds.push(t.id);
  }
  if(ugIds.length){
   await T.ungroup(ugIds);
   ungroupedAny=true;
  }
 }
 if(gid!==undefined&&ungroupedAny&&!(await G.query({windowId})).some(g=>g.id===gid))gid=undefined;

 const maxPerMin=5*poolSize;
 const stamp=Date.now();
 const toCreate=[];
 for(const url of cfg.list){
  const arr=ready.get(url)||[];
  const need=Math.max(0,poolSize-arr.length);
  if(!need)continue;
  const recent=(rates[url]||[]).filter(x=>stamp-x<60000);
  const can=Math.min(need,maxPerMin-recent.length);
  if(can<=0)continue;
  const loadUrl=getPreloadUrl(url,cfg);
  for(let i=0;i<can;i++){
   recent.push(stamp);
   toCreate.push({url,loadUrl});
  }
  rates[url]=recent;
 }
 if(toCreate.length){
  const createdTabs=await Promise.all(toCreate.map(item=>T.create({windowId,url:item.loadUrl,active:false})));
  const newIds=[];
  for(let i=0;i<createdTabs.length;i++){
   const t=createdTabs[i],url=toCreate[i].url;
   newIds.push(t.id);
   slots[t.id]={url,landedUrl:null,active:false};
   let arr=ready.get(url);
   if(!arr){arr=[];ready.set(url,arr);}
   arr.push(t.id);
   memberMap.set(t.id,t);
  }
  if(gid===undefined){
   gid=await T.group({tabIds:newIds,createProperties:{windowId}});
   createdGroup=true;
   sess.gid=gid;sess.gidReady=false;sess.gidTitle='';sess.gidWindowId=windowId;
   await saveSess(sess,true);
   await G.update(gid,{title:gName,color:gColor,collapsed:true});
   sess.gidReady=true;sess.gidTitle=gName;
  }else{
   await T.group({groupId:gid,tabIds:newIds});
   addedToGroup=true;
  }
  const freshNew=await Promise.all(newIds.map(id=>T.get(id).catch(()=>null)));
  for(const t of freshNew)if(t)memberMap.set(t.id,t);
 }

 const tabOps=[];
 let activateTab=null;
 const keyUrl=key?defaults[key==='gpt'?0:1]:null;
 for(const url of cfg.list){
  const ids=ready.get(url)||[];
  const validForUrl=[];
  for(const id of ids){
   const t=memberMap.get(id);
   if(!t||t.groupId!==gid||matchTab(t,cfg,slots)!==url)continue;
   validForUrl.push(t);
   let slot=slots[id];
   if(!slot||slot.url!==url){
    slot={url,landedUrl:(t.status==='complete'&&!t.pendingUrl&&t.url)?t.url:null,active:!!t.active};
    slots[id]=slot;
   }else if(t.active){
    slot.active=true;
   }
   if(!slot.active&&t.status==='complete'&&!t.pendingUrl&&t.url){
    slot.landedUrl=t.url;
    const direct=matchUrl(t.url,cfg.list);
    if(direct===url){
     if(url in nextRedirects){delete nextRedirects[url];redirectsChanged=true;}
    }else if(!direct&&canPersistRedirect(url,t.url)){
     if(nextRedirects[url]!==t.url){nextRedirects[url]=t.url;redirectsChanged=true;}
    }
   }
   if(!(id in owned))owned[id]=t.autoDiscardable??true;
   if(t.autoDiscardable!==false)tabOps.push(T.update(id,{autoDiscardable:false}).catch(()=>{}));
   if(t.discarded)tabOps.push(T.reload(id).catch(()=>{}));
  }
  if(keyUrl&&url===keyUrl&&validForUrl.length){
   activateTab=pickBestTab(validForUrl);
  }
 }
 if(activateTab){
  if(!focusedWin||focusedWin.id!==windowId)tabOps.push(W.update(windowId,{focused:true}));
  tabOps.push(T.update(activateTab.id,{active:true}));
  slots[activateTab.id].active=true;
  activateTab.active=true;
 }
 if(tabOps.length)await Promise.all(tabOps);

 let nextGidReady=gid===undefined?true:(gid===savedGid?savedGidReady:true);
 let nextGidTitle=gid===undefined?null:(gid===savedGid?savedGidTitle:(group?.title??''));
 let nextGidWinId=gid===undefined?null:(group?.windowId??windowId);
 if(gid!==undefined){
  const dirtyGroup=createdGroup||addedToGroup||ungroupedAny||extras.length>0||!!activateTab||!group;
  let g=group,cur=members;
  if(dirtyGroup){
   [g,cur]=await Promise.all([G.get(gid).catch(()=>null),T.query({groupId:gid}).catch(()=>[])]);
  }
  if(g){
   const needsInit=gid===savedGid&&!savedGidReady;
   const wantCol=(createdGroup||addedToGroup||collapse||needsInit)&&!key&&!cur.some(t=>t.active);
   const patch={};
   if((g.title||'')!==gName)patch.title=gName;
   if(g.color!==gColor)patch.color=gColor;
   if(wantCol&&!g.collapsed)patch.collapsed=true;
   if(Object.keys(patch).length)await G.update(gid,patch);
   nextGidReady=true;
   nextGidTitle=gName;
   nextGidWinId=g.windowId;
   if(pos!=='none')await positionGroup(gid,g.windowId,pos);
  }
 }
 sess.gid=gid??null;
 sess.gidReady=nextGidReady;
 sess.gidTitle=nextGidTitle;
 sess.gidWindowId=nextGidWinId;
 await saveSess(sess);
 if(redirectsChanged){
  cfg.redirects=nextRedirects;
  cfg.matcher=compileMatcher(cfg.list,nextRedirects);
  await chrome.storage.local.set({redirects:nextRedirects});
 }
}
function isMainNav(d){
 return d.frameId===0&&(!d.frameType||d.frameType==='outermost_frame')&&(!d.documentLifecycle||d.documentLifecycle==='active');
}
function isBlank(t){
 return !t.url||t.url==='about:blank'||/^(chrome|edge|brave|vivaldi):\/\/new-?tab(-page)?\/?$/i.test(t.url);
}
function canInterceptCommitted(d){
 const q=d.transitionQualifiers||[];
 if(q.includes('forward_back'))return false;
 if(d.transitionType==='reload'||d.transitionType==='form_submit')return false;
 if(q.includes('from_address_bar'))return true;
 if(['typed','generated','auto_bookmark','keyword','keyword_generated','start_page'].includes(d.transitionType))return true;
 return d.transitionType==='link'&&!q.includes('server_redirect')&&!q.includes('client_redirect');
}
async function intercept(d,stage){
 const [cfg,sess]=await Promise.all([ensureCfg(),ensureSess()]);
 const bailCreated=()=>{if(stage==='created'&&(cfg.position!=='none'||sess.gid==null))schedule();};
 const target=cfg.matcher.matchNav(d.url);
 if(!target){bailCreated();return;}
 const [src,rawWins,savedGroup,savedMembers]=await Promise.all([
  T.get(d.tabId).catch(()=>null),
  W.getAll({windowTypes:['normal']}),
  sess.gid!=null?G.get(sess.gid).catch(()=>null):null,
  sess.gid!=null?T.query({groupId:sess.gid}).catch(()=>[]):null
 ]);
 if(!src||src.incognito||src.pinned){bailCreated();return;}
 if(stage==='before'||stage==='created'){
  if(!isBlank(src)){
   if(!(stage==='before'&&cfg.fastIntercept)){bailCreated();return;}
   if(cfg.matcher.matchNav(src.url)===target){bailCreated();return;}
  }
  if(src.pendingUrl&&cfg.matcher.matchNav(src.pendingUrl)!==target){bailCreated();return;}
 }else if(cfg.matcher.matchNav(src.pendingUrl||src.url)!==target)return;
 const wins=rawWins.filter(w=>!w.incognito);
 const srcWin=wins.find(w=>w.id===src.windowId);
 if(!srcWin){bailCreated();return;}
 let group=null,members=null;
 if(savedGroup&&wins.some(w=>w.id===savedGroup.windowId)&&isSavedGroupMatch(savedGroup,sess.gidTitle,cfg.groupName)){
  group=savedGroup;
  members=savedMembers||[];
 }else{
  const found=await findPoolGroups(wins,cfg,sess,true);
  group=found.group;
  if(group)members=await T.query({groupId:group.id});
 }
 if(!group||src.groupId===group.id||sess.slots[src.id]){bailCreated();return;}
 const candidates=members.filter(t=>matchTab(t,cfg,sess.slots)===target&&t.id!==src.id);
 const cached=pickBestTab(candidates);
 if(!cached){bailCreated();return;}
 if(timer){clearTimeout(timer);timer=null;}
 let createdRep=false;
 if(members.length===1){
  const maxPerMin=5*cfg.poolSize;
  const stamp=Date.now();
  const recent=(sess.rates[target]||[]).filter(x=>stamp-x<60000);
  if(recent.length<maxPerMin){
   sess.rates[target]=recent.concat(stamp);
   const rep=await T.create({windowId:group.windowId,url:getPreloadUrl(target,cfg),active:false});
   sess.slots[rep.id]={url:target,landedUrl:null,active:false};
   await T.group({groupId:group.id,tabIds:[rep.id]}).catch(()=>{});
   createdRep=true;
  }
 }
 const wasActive=src.active,targetGroupId=src.groupId;
 const prevAuto=sess.owned[cached.id];
 delete sess.slots[cached.id];
 delete sess.owned[cached.id];
 let curSrc=src;
 if(cached.windowId===src.windowId){
  await T.ungroup(cached.id);
  curSrc=await T.get(src.id).catch(()=>null);
  if(!curSrc){
   await saveSess(sess);
   await maintain(undefined,true).catch(e=>{console.warn(e);schedule(350,true);});
   return;
  }
  await T.move(cached.id,{windowId:curSrc.windowId,index:curSrc.index});
 }else{
  if(createdRep){
   curSrc=await T.get(src.id).catch(()=>null);
   if(!curSrc){
    await saveSess(sess);
    await maintain(undefined,true).catch(e=>{console.warn(e);schedule(350,true);});
    return;
   }
  }
  await T.move(cached.id,{windowId:curSrc.windowId,index:curSrc.index});
 }
 if(targetGroupId>=0&&targetGroupId!==group.id){
  await T.group({groupId:targetGroupId,tabIds:[cached.id]}).catch(()=>{});
  const curSrc2=await T.get(src.id).catch(()=>null);
  if(curSrc2)await T.move(cached.id,{windowId:curSrc2.windowId,index:curSrc2.index}).catch(()=>{});
 }
 const finishOps=[];
 const patch={};
 if(wasActive)patch.active=true;
 if(prevAuto!==undefined&&cached.autoDiscardable!==prevAuto)patch.autoDiscardable=prevAuto;
 if(wasActive&&!srcWin.focused)finishOps.push(W.update(curSrc.windowId,{focused:true}));
 if(Object.keys(patch).length)finishOps.push(T.update(cached.id,patch));
 if(!wasActive&&cached.discarded)finishOps.push(T.reload(cached.id).catch(()=>{}));
 finishOps.push(T.remove(curSrc.id).catch(()=>{}));
 finishOps.push(saveSess(sess));
 await Promise.all(finishOps);
 if(cfg.delayedRefill){
  if(!group.collapsed&&(members.length>1||createdRep)){
   const curMembers=await T.query({groupId:group.id}).catch(()=>[]);
   if(curMembers.length&&!curMembers.some(t=>t.active))await G.update(group.id,{collapsed:true}).catch(()=>{});
  }
  schedule(REFILL_DELAY_MS,true,true);
 }else{
  await maintain(undefined,true).catch(e=>{console.warn(e);schedule(350,true);});
 }
}
async function openShortcut(key){
 const targetUrl=defaults[key==='gpt'?0:1];
 const [cfg,sess]=await Promise.all([ensureCfg(),ensureSess()]);
 if(!cfg.matcher.listSet.has(targetUrl)){
  await maintain(key);
  return;
 }
 if(sess.gid!=null){
  const [sg,members,rawWins]=await Promise.all([
   G.get(sess.gid).catch(()=>null),
   T.query({groupId:sess.gid}).catch(()=>[]),
   W.getAll({windowTypes:['normal']})
  ]);
  const wins=rawWins.filter(w=>!w.incognito);
  const win=sg&&wins.find(w=>w.id===sg.windowId);
  if(win&&isSavedGroupMatch(sg,sess.gidTitle,cfg.groupName)){
   const best=pickBestTab(members.filter(t=>matchTab(t,cfg,sess.slots)===targetUrl));
   if(best){
    const ops=[];
    if(!win.focused)ops.push(W.update(win.id,{focused:true}));
    ops.push(T.update(best.id,{active:true}));
    await Promise.all(ops);
    const slot=sess.slots[best.id]||{url:targetUrl,landedUrl:best.status==='complete'&&!best.pendingUrl&&best.url?best.url:null,active:true};
    slot.active=true;
    sess.slots[best.id]=slot;
    await saveSess(sess);
    return;
   }
  }
 }
 await maintain(key);
}
async function evacuateWindow(winId){
 const [cfg,sess]=await Promise.all([ensureCfg(),ensureSess()]);
 if(!cfg.list.length)return;
 const rawWins=await W.getAll({windowTypes:['normal']});
 const wins=rawWins.filter(w=>!w.incognito);
 if(wins.length<2)return;
 const {group}=await findPoolGroups(wins,cfg,sess,true);
 if(!group||group.windowId!==winId)return;
 const winTabs=await T.query({windowId:winId});
 if(!winTabs.length||!winTabs.every(t=>t.groupId===group.id))return;
 const others=wins.filter(w=>w.id!==winId);
 if(!others.length)return;
 const dest=others.find(w=>w.id===lastFocusedWinId)||others.find(w=>w.focused)||others[0];
 const destTabs=await T.query({windowId:dest.id});
 const targetIndex=calcTargetIndex(destTabs,cfg.position);
 for(const t of winTabs){
  evacuatedFrom.set(t.id,winId);
  const slot=sess.slots[t.id];
  if(slot&&slot.active){
   const cur=t.pendingUrl||t.url||'';
   if((cur&&slot.landedUrl&&cur===slot.landedUrl)||cfg.matcher.matchUrl(cur)===slot.url){
    slot.active=false;
   }
  }
 }
 await G.move(group.id,{windowId:dest.id,index:targetIndex});
 await G.update(group.id,{collapsed:true}).catch(()=>{});
 sess.gid=group.id;
 sess.gidWindowId=dest.id;
 await saveSess(sess);
}
async function followFocusedWindow(winId){
 const [cfg,sess]=await Promise.all([ensureCfg(),ensureSess()]);
 if(!cfg.followWindow||!cfg.list.length)return;
 const rawWins=await W.getAll({windowTypes:['normal']});
 const wins=rawWins.filter(w=>!w.incognito);
 const dest=wins.find(w=>w.id===winId);
 if(!dest)return;
 const {group}=await findPoolGroups(wins,cfg,sess,true);
 if(!group||group.windowId===winId)return;
 if(!group.collapsed)return;
 const members=await T.query({groupId:group.id});
 if(!members.length||members.some(t=>t.active))return;
 const destTabs=await T.query({windowId:winId});
 const targetIndex=calcTargetIndex(destTabs,cfg.position);
 await G.move(group.id,{windowId:winId,index:targetIndex});
 await G.update(group.id,{collapsed:true}).catch(()=>{});
 sess.gid=group.id;
 sess.gidWindowId=winId;
 await saveSess(sess);
}

let queue=Promise.resolve(),timer,followTimer,evacTimer,retries=0,wantCollapse=false;
function run(key,collapse=false){
 queue=queue.then(()=>key?openShortcut(key):maintain(undefined,collapse)).then(()=>{retries=0}).catch(e=>{
  console.warn(e);
  if(++retries<=3)setTimeout(()=>run(undefined,collapse),350*retries);
 });
 return queue;
}
function handleNav(d,stage){
 queue=queue.then(()=>intercept(d,stage)).catch(e=>{console.warn(e);schedule(350,true);});
 return queue;
}
function runEvacuate(winId,retry=true){
 queue=queue.then(()=>evacuateWindow(winId)).catch(e=>{
  console.warn(e);
  if(retry)setTimeout(()=>runEvacuate(winId,false),300);
 });
 return queue;
}
function scheduleEvacuate(winId){
 if(evacTimer)clearTimeout(evacTimer);
 evacTimer=setTimeout(()=>{evacTimer=null;runEvacuate(winId);},EVACUATE_DETACH_DELAY_MS);
}
function scheduleFollow(winId){
 if(followTimer)clearTimeout(followTimer);
 followTimer=setTimeout(()=>{
  followTimer=null;
  queue=queue.then(()=>followFocusedWindow(winId)).catch(e=>{
   console.warn(e);
   setTimeout(()=>{queue=queue.then(()=>followFocusedWindow(winId)).catch(()=>{});},300);
  });
 },FOLLOW_DELAY_MS);
}
function markActive(tabId,windowId){
 if(windowId!==undefined&&evacuatedFrom.get(tabId)===windowId){evacuatedFrom.delete(tabId);return;}
 evacuatedFrom.delete(tabId);
 if(sessCache!==null&&(!sessCache.slots[tabId]||sessCache.slots[tabId].active))return;
 queue=queue.then(async()=>{
  const sess=await ensureSess();
  const slot=sess.slots[tabId];
  if(!slot||slot.active)return;
  const t=await T.get(tabId).catch(()=>null);
  if(t&&!slot.landedUrl&&t.status==='complete'&&!t.pendingUrl&&t.url)slot.landedUrl=t.url;
  slot.active=true;
  await saveSess(sess);
 }).catch(e=>{console.warn(e)});
 return queue;
}
function schedule(delay=100,collapse=false,override=false){
 if(collapse)wantCollapse=true;
 if(override&&timer){clearTimeout(timer);timer=null}
 if(!timer)timer=setTimeout(()=>{const c=wantCollapse;wantCollapse=false;timer=null;run(undefined,c)},delay);
}
function start(info){if(info?.reason==='install')chrome.runtime.openOptionsPage();chrome.alarms.create('repair',{periodInMinutes:1});schedule(info?100:1500,true,true)}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(()=>schedule());
chrome.action.onClicked.addListener(()=>run(undefined,true));
chrome.commands.onCommand.addListener(key=>run(key));
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local')return;
 if(cfgCache){
  let recompile=false;
  for(const [k,ch] of Object.entries(changes)){
   const v=ch.newValue;
   if(k==='list'){cfgCache.list=Array.isArray(v)?v:[];recompile=true;}
   else if(k==='redirects'){cfgCache.redirects=v&&typeof v==='object'?{...v}:{};recompile=true;}
   else if(k==='position')cfgCache.position=normalizePosition(v);
   else if(k==='groupName')cfgCache.groupName=normalizeGroupName(v);
   else if(k==='groupColor')cfgCache.groupColor=normalizeGroupColor(v);
   else if(k==='fastIntercept')cfgCache.fastIntercept=normalizeBool(v,false);
   else if(k==='directRedirect')cfgCache.directRedirect=normalizeBool(v,true);
   else if(k==='followWindow')cfgCache.followWindow=normalizeBool(v,false);
   else if(k==='delayedRefill')cfgCache.delayedRefill=normalizeBool(v,false);
   else if(k==='poolSize')cfgCache.poolSize=normalizePoolSize(v);
  }
  if(recompile)cfgCache.matcher=compileMatcher(cfgCache.list,cfgCache.redirects);
 }
 if(changes.list||changes.position||changes.groupName||changes.groupColor||changes.poolSize||changes.directRedirect){
  schedule(100,true);
 }
});
T.onCreated.addListener(tab=>{
 if(!tab){schedule();return;}
 if(tab.pendingUrl&&isBlank(tab)&&!tab.incognito&&!tab.pinned){
  if(cfgCache===null||cfgCache.matcher.matchNav(tab.pendingUrl)){
   handleNav({tabId:tab.id,url:tab.pendingUrl},'created');
   return;
  }
 }
 if(sessCache?.slots?.[tab.id])return;
 if(cfgCache===null||cfgCache.position!=='none'||sessCache?.gid==null)schedule();
});
T.onMoved.addListener(tabId=>{
 if(tabId===undefined||cfgCache===null||cfgCache.position!=='none'||sessCache?.slots?.[tabId])schedule();
});
T.onAttached.addListener(tabId=>{
 if(tabId===undefined||cfgCache===null||cfgCache.position!=='none'||sessCache?.slots?.[tabId]||sessCache?.gid==null)schedule();
});
T.onDetached.addListener((tabId,info)=>{
 if(tabId===undefined){schedule();return;}
 if(info?.oldWindowId!=null&&(!sessCache||(sessCache.gid!=null&&(sessCache.gidWindowId==null||info.oldWindowId===sessCache.gidWindowId)&&!sessCache.slots[tabId]))){
  scheduleEvacuate(info.oldWindowId);
 }
 if(cfgCache===null||sessCache===null||sessCache.slots[tabId]||cfgCache.position!=='none')schedule();
});
T.onRemoved.addListener((tabId,info)=>{
 if(tabId===undefined){schedule();return;}
 if(info&&!info.isWindowClosing&&(!sessCache||(sessCache.gid!=null&&(sessCache.gidWindowId==null||info.windowId===sessCache.gidWindowId)&&!sessCache.slots[tabId]))){
  runEvacuate(info.windowId);
 }
 if(cfgCache===null||sessCache===null||sessCache.slots[tabId]||sessCache.owned[tabId]!==undefined||info?.isWindowClosing||cfgCache.position!=='none'){
  schedule();
 }
});
T.onReplaced.addListener((_,removedTabId)=>{
 if(removedTabId===undefined||cfgCache===null||sessCache===null||sessCache.slots[removedTabId]||sessCache.owned[removedTabId]!==undefined)schedule();
});
T.onActivated.addListener(({tabId,windowId})=>markActive(tabId,windowId));
T.onUpdated.addListener((id,c,t)=>{
 if('groupId' in c){
  if(sessCache?.slots?.[id]&&c.groupId===sessCache.gid&&!c.url&&c.status!=='complete'&&!c.discarded)return;
  if(cfgCache===null||sessCache===null||sessCache.gid==null||c.groupId===sessCache.gid||sessCache.slots[id]||sessCache.owned[id]!==undefined)schedule();
 }else if('pinned' in c){
  if(cfgCache===null||cfgCache.position==='left'||sessCache?.slots?.[id])schedule();
 }else if(t.groupId>=0&&(c.url||c.status==='complete'||c.discarded)){
  if(cfgCache===null||sessCache===null||sessCache.gid==null||t.groupId===sessCache.gid||sessCache.slots[id])schedule();
 }
});
G.onMoved.addListener(g=>{
 if(!g||cfgCache===null||cfgCache.position!=='none')schedule();
});
G.onRemoved.addListener(g=>{
 if(!g||cfgCache===null||sessCache===null||sessCache.gid==null||g.id===sessCache.gid)schedule();
});
W.onCreated.addListener(()=>{
 if(cfgCache===null||sessCache?.gid==null)schedule();
});
W.onRemoved.addListener(winId=>{
 if(winId===lastFocusedWinId)lastFocusedWinId=null;
 if(winId===undefined||cfgCache===null||sessCache===null||sessCache.gidWindowId==null||winId===sessCache.gidWindowId)schedule(50,true,true);
});
W.onFocusChanged.addListener(winId=>{
 if(typeof winId!=='number'||winId<0)return;
 lastFocusedWinId=winId;
 if(cfgCache===null||cfgCache.followWindow)scheduleFollow(winId);
});
chrome.webNavigation.onBeforeNavigate.addListener(d=>{
 if(!isMainNav(d))return;
 if(cfgCache!==null&&!cfgCache.matcher.matchNav(d.url))return;
 handleNav(d,'before');
},HTTP_FILTER);
chrome.webNavigation.onCommitted.addListener(d=>{
 if(!isMainNav(d)||!canInterceptCommitted(d))return;
 if(cfgCache!==null&&!cfgCache.matcher.matchNav(d.url))return;
 handleNav(d,'committed');
},HTTP_FILTER);
