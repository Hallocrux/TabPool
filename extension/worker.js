importScripts('common.js');
const T=chrome.tabs,G=chrome.tabGroups,S=chrome.storage.session;
function matchTab(t,list,slots,redirects){
 const slot=slots?.[t.id];
 if(slot && list.includes(slot.url)){
  const cur=t.pendingUrl||t.url||'';
  if(!slot.active)return slot.url;
  if(cur && slot.landedUrl && cur===slot.landedUrl)return slot.url;
  if(matchUrl(cur,list,redirects)===slot.url)return slot.url;
  return;
 }
 return match(t,list,redirects);
}
async function findPoolGroups(wins,list,savedGid,savedGidTitle,groupName,groupColor,slots,redirects){
 const winIds=new Set(wins.map(w=>w.id));
 const all=(await G.query({})).filter(g=>winIds.has(g.windowId));
 let group=null;
 const extras=[];
 if(savedGid!=null){
  const sg=all.find(g=>g.id===savedGid);
  const st=sg?.title||'';
  if(sg && (st===groupName || (savedGidTitle!=null && st===savedGidTitle) || (!st && savedGidTitle==null) || st==='cached'))group=sg;
 }
 for(const g of all){
  if(group && g.id===group.id)continue;
  let isPool=false;
  const gt=g.title||'';
  if(gt==='cached' && groupName!=='cached'){
   const em=await T.query({groupId:g.id});
   isPool=em.length>0 && em.some(t=>!!matchTab(t,list,slots,redirects));
  }else if(gt===groupName && g.color===groupColor && list.length){
   const em=await T.query({groupId:g.id});
   isPool=em.length>0 && em.every(t=>!!matchTab(t,list,slots,redirects)) && (g.collapsed||em.every(t=>!t.active));
  }
  if(!isPool)continue;
  if(!group)group=g;
  else extras.push(g);
 }
 return {group,extras};
}
async function positionGroup(gid,windowId,position){
 const pos=normalizePosition(position);
 if(pos==='none')return;
 const winTabs=await T.query({windowId});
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
 const {list,position='none',groupName='',groupColor='blue',redirects={}}=await chrome.storage.local.get({list:[],position:'none',groupName:'',groupColor:'blue',redirects:{}});
 const pos=normalizePosition(position), gName=normalizeGroupName(groupName), gColor=normalizeGroupColor(groupColor);
 const nextRedirects={...(redirects||{})};
 let redirectsChanged=false;
 for(const k of Object.keys(nextRedirects)){
  if(!list.includes(k)){delete nextRedirects[k];redirectsChanged=true;}
 }
 const {owned={},rates={},slots={},gid:savedGid=null,gidReady=true,gidTitle:savedGidTitle=null}=await S.get(['owned','rates','slots','gid','gidReady','gidTitle']);
 const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
 const {group,extras}=await findPoolGroups(wins,list,savedGid,savedGidTitle,gName,gColor,slots,nextRedirects);
 let gid=group?.id;
 const windowId=group?.windowId??(wins.find(w=>w.focused)||wins[0])?.id;
 const members=group?await T.query({groupId:gid}):[];
 for(const t of members){
  if(t.active && slots[t.id] && !slots[t.id].active)slots[t.id].active=true;
 }
 const ready=new Map();
 for(const t of members){
   const k=matchTab(t,list,slots,nextRedirects);
   if(k&&!ready.has(k))ready.set(k,t.id);
 }
 let createdGroup=false, addedToGroup=false;
 for(const eg of extras){
  const em=await T.query({groupId:eg.id});
  for(const t of em){
   const k=matchTab(t,list,slots,nextRedirects);
   if(k&&!t.active){
    if(!ready.has(k) && t.windowId===windowId && gid!==undefined){
     try{
      await T.group({groupId:gid,tabIds:[t.id]});
      ready.set(k,t.id);
      addedToGroup=true;
      continue;
     }catch{}
    }
    await T.remove(t.id).catch(()=>{});
   }else{
    await T.ungroup(t.id).catch(()=>{});
   }
  }
 }
 const keep=new Set(ready.values());
 for(const [id,previous] of Object.entries(owned)){
   if(keep.has(+id))continue;
   const t=await T.get(+id).catch(()=>null);
   if(t&&t.autoDiscardable!==previous)await T.update(+id,{autoDiscardable:previous});
   delete owned[id];
 }
 for(const id of Object.keys(slots)){
   if(!keep.has(+id))delete slots[id];
 }
 await S.set({owned,slots});
 if(windowId===undefined){
  if(redirectsChanged)await chrome.storage.local.set({redirects:nextRedirects});
  return;
 }
 for(const t of members){
   if(keep.has(t.id))continue;
   const now=await T.get(t.id).catch(()=>null);
   if(now && now.groupId===gid && now.status==='complete' && !now.pendingUrl && now.url===t.url)await T.ungroup(t.id);
 }
 if(gid!==undefined && !(await G.query({windowId})).some(g=>g.id===gid))gid=undefined;
 for(const url of list){
   let id=ready.get(url);
   if(id===undefined){
     const stamp=Date.now();
     const recent=(rates[url]||[]).filter(x=>stamp-x<60000);
     if(recent.length>=5)continue;
     rates[url]=recent.concat(stamp);
     await S.set({rates});
     const created=await T.create({windowId,url,active:false});
     id=created.id;
     slots[id]={url,landedUrl:null,active:false};
     if(gid===undefined){
       gid=await T.group({tabIds:[id],createProperties:{windowId}});
       createdGroup=true;
       await S.set({gid,gidReady:false,gidTitle:'',slots});
       await G.update(gid,{title:gName,color:gColor,collapsed:true});
       await S.set({gidReady:true,gidTitle:gName});
     }else{
       await T.group({groupId:gid,tabIds:[id]});
       await S.set({slots});
       addedToGroup=true;
     }
   }
   const t=await T.get(id);
   if(t.groupId!==gid||matchTab(t,list,slots,nextRedirects)!==url)continue;
   let slot=slots[id];
   if(!slot || slot.url!==url){
     slot={url,landedUrl:(t.status==='complete'&&!t.pendingUrl&&t.url)?t.url:null,active:!!t.active};
     slots[id]=slot;
   }else if(t.active){
     slot.active=true;
   }
   if(!slot.active && t.status==='complete' && !t.pendingUrl && t.url){
     slot.landedUrl=t.url;
     const direct=matchUrl(t.url,list);
     if(direct===url){
       if(url in nextRedirects){delete nextRedirects[url];redirectsChanged=true;}
     }else if(!direct && canPersistRedirect(url,t.url)){
       if(nextRedirects[url]!==t.url){nextRedirects[url]=t.url;redirectsChanged=true;}
     }
   }
   if(!(id in owned)){
     owned[id]=t.autoDiscardable??true;
     await S.set({owned,slots});
   }
   if(t.autoDiscardable!==false)await T.update(id,{autoDiscardable:false});
   if(t.discarded)await T.reload(id);
   if(key && url===defaults[key==='gpt'?0:1]){
     await chrome.windows.update(windowId,{focused:true});
     await T.update(id,{active:true});
     slot.active=true;
   }
 }
 let nextGidReady=gid===undefined?true:(gid===savedGid?gidReady:true);
 let nextGidTitle=gid===undefined?null:(gid===savedGid?savedGidTitle:(group?.title??''));
 if(gid!==undefined){
  const g=await G.get(gid).catch(()=>null);
  if(g){
   const cur=await T.query({groupId:gid});
   const needsInit=gid===savedGid && !gidReady;
   const wantCol=(createdGroup||addedToGroup||collapse||needsInit) && !key && !cur.some(t=>t.active);
   const patch={};
   if((g.title||'')!==gName)patch.title=gName;
   if(g.color!==gColor)patch.color=gColor;
   if(wantCol&&!g.collapsed)patch.collapsed=true;
   if(Object.keys(patch).length)await G.update(gid,patch);
   nextGidReady=true;
   nextGidTitle=gName;
   await positionGroup(gid,g.windowId,pos);
  }
 }
 await S.set({owned,slots,gid:gid??null,gidReady:nextGidReady,gidTitle:nextGidTitle});
 if(redirectsChanged)await chrome.storage.local.set({redirects:nextRedirects});
}
function isMainNav(d){
 return d.frameId===0 && (!d.frameType||d.frameType==='outermost_frame') && (!d.documentLifecycle||d.documentLifecycle==='active');
}
function isBlank(t){
 return !t.url || t.url==='about:blank' || /^(chrome|edge|brave|vivaldi):\/\/new-?tab(-page)?\/?$/i.test(t.url);
}
function canInterceptCommitted(d){
 const q=d.transitionQualifiers||[];
 if(q.includes('forward_back'))return false;
 if(d.transitionType==='reload'||d.transitionType==='form_submit')return false;
 if(q.includes('from_address_bar'))return true;
 if(['typed','generated','auto_bookmark','keyword','keyword_generated','start_page'].includes(d.transitionType))return true;
 return d.transitionType==='link' && !q.includes('server_redirect') && !q.includes('client_redirect');
}
async function intercept(d,stage){
 const {list,groupName='',groupColor='blue',redirects={}}=await chrome.storage.local.get({list:[],groupName:'',groupColor:'blue',redirects:{}});
 const gName=normalizeGroupName(groupName), gColor=normalizeGroupColor(groupColor);
 const target=matchNav(d.url,list,redirects);
 if(!target)return;
 const src=await T.get(d.tabId).catch(()=>null);
 if(!src||src.incognito||src.pinned)return;
 if(stage==='before'){
  if(!isBlank(src))return;
  if(src.pendingUrl && matchNav(src.pendingUrl,list,redirects)!==target)return;
 }else if(matchNav(src.pendingUrl||src.url,list,redirects)!==target)return;
 const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
 if(!wins.some(w=>w.id===src.windowId))return;
 const {gid:savedGid=null,gidTitle:savedGidTitle=null,slots={}}=await S.get(['gid','gidTitle','slots']);
 const {group}=await findPoolGroups(wins,list,savedGid,savedGidTitle,gName,gColor,slots,redirects);
 if(!group||src.groupId===group.id)return;
 const members=await T.query({groupId:group.id});
 const cached=members.find(t=>matchTab(t,list,slots,redirects)===target&&t.id!==src.id);
 if(!cached)return;
 if(members.length===1){
  const {rates={}}=await S.get(['rates']);
  const stamp=Date.now();
  const recent=(rates[target]||[]).filter(x=>stamp-x<60000);
  if(recent.length<5){
   rates[target]=recent.concat(stamp);
   await S.set({rates});
   const rep=await T.create({windowId:group.windowId,url:target,active:false});
   slots[rep.id]={url:target,landedUrl:null,active:false};
   await S.set({slots});
   await T.group({groupId:group.id,tabIds:[rep.id]}).catch(()=>{});
  }
 }
 const wasActive=src.active, targetGroupId=src.groupId;
 delete slots[cached.id];
 await S.set({slots});
 await T.ungroup(cached.id);
 const curSrc=await T.get(src.id).catch(()=>null);
 if(!curSrc){await maintain(undefined,true).catch(e=>{console.warn(e);schedule(350,true);});return}
 await T.move(cached.id,{windowId:curSrc.windowId,index:curSrc.index});
 if(targetGroupId>=0 && targetGroupId!==group.id){
  await T.group({groupId:targetGroupId,tabIds:[cached.id]}).catch(()=>{});
  const curSrc2=await T.get(src.id).catch(()=>null);
  if(curSrc2)await T.move(cached.id,{windowId:curSrc2.windowId,index:curSrc2.index}).catch(()=>{});
 }
 if(wasActive){
  await chrome.windows.update(curSrc.windowId,{focused:true});
  await T.update(cached.id,{active:true});
 }else if(cached.discarded){
  await T.reload(cached.id).catch(()=>{});
 }
 await T.remove(curSrc.id).catch(()=>{});
 await maintain(undefined,true).catch(e=>{console.warn(e);schedule(350,true);});
}
let queue=Promise.resolve(), timer, retries=0, wantCollapse=false;
function run(key,collapse=false){
 queue=queue.then(()=>maintain(key,collapse)).then(()=>{retries=0}).catch(e=>{
   console.warn(e);
   if(++retries<=3)setTimeout(()=>run(undefined,collapse),350*retries);
 });
 return queue;
}
function handleNav(d,stage){
 queue=queue.then(()=>intercept(d,stage)).catch(e=>{console.warn(e)});
 return queue;
}
function markActive(tabId){
 queue=queue.then(async()=>{
  const {slots={}}=await S.get(['slots']);
  const slot=slots[tabId];
  if(!slot||slot.active)return;
  const t=await T.get(tabId).catch(()=>null);
  if(t && !slot.landedUrl && t.status==='complete' && !t.pendingUrl && t.url)slot.landedUrl=t.url;
  slot.active=true;
  await S.set({slots});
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
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.list||changes.position||changes.groupName||changes.groupColor))schedule(100,true)});
for(const event of [T.onCreated,T.onMoved,T.onAttached,T.onDetached,T.onRemoved,T.onReplaced,G.onMoved,G.onRemoved,chrome.windows.onCreated])event.addListener(()=>schedule());
T.onActivated.addListener(({tabId})=>markActive(tabId));
T.onUpdated.addListener((id,c,t)=>{
 if('groupId' in c || 'pinned' in c || (t.groupId>=0 && (c.url||c.status==='complete'||c.discarded)))schedule();
});
chrome.webNavigation.onBeforeNavigate.addListener(d=>{if(isMainNav(d))handleNav(d,'before')});
chrome.webNavigation.onCommitted.addListener(d=>{if(isMainNav(d)&&canInterceptCommitted(d))handleNav(d,'committed')});
