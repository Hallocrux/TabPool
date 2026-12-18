importScripts('common.js');
const T=chrome.tabs,G=chrome.tabGroups,S=chrome.storage.session;
async function maintain(key,collapse=false){
 const {list}=await chrome.storage.local.get({list:[]});
 const {owned={},rates={},gid:savedGid=null}=await S.get(['owned','rates','gid']);
 const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
 const cachedGroups=(await G.query({title:'cached'})).filter(g=>wins.some(w=>w.id===g.windowId));
 let group=cachedGroups.find(g=>g.id===savedGid)||cachedGroups[0];
 if(!group && savedGid!=null){
  const g=await G.get(savedGid).catch(()=>null);
  if(g && (!g.title||g.title==='cached') && wins.some(w=>w.id===g.windowId))group=g;
 }
 let gid=group?.id;
 const windowId=group?.windowId??(wins.find(w=>w.focused)||wins[0])?.id;
 const members=group?await T.query({groupId:gid}):[];
 const ready=new Map();
 for(const t of members){
   const k=match(t,list);
   if(k&&!ready.has(k))ready.set(k,t.id);
 }
 let createdGroup=false, addedToGroup=false;
 for(const eg of cachedGroups){
  if(!group||eg.id===group.id)continue;
  const em=await T.query({groupId:eg.id});
  for(const t of em){
   const k=match(t,list);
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
 await S.set({owned});
 if(windowId===undefined)return;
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
     if(gid===undefined){
       gid=await T.group({tabIds:[id],createProperties:{windowId}});
       createdGroup=true;
       await S.set({gid});
       await G.update(gid,{title:'cached',color:'blue',collapsed:true});
     }else{
       await T.group({groupId:gid,tabIds:[id]});
       addedToGroup=true;
     }
   }
   const t=await T.get(id);
   if(t.groupId!==gid||match(t,list)!==url)continue;
   if(!(id in owned)){
     owned[id]=t.autoDiscardable??true;
     await S.set({owned});
   }
   if(t.autoDiscardable!==false)await T.update(id,{autoDiscardable:false});
   if(t.discarded)await T.reload(id);
   if(key && url===defaults[key==='gpt'?0:1]){
     await chrome.windows.update(windowId,{focused:true});
     await T.update(id,{active:true});
   }
 }
 if((gid??null)!==savedGid)await S.set({gid:gid??null});
 if(gid!==undefined){
  const g=await G.get(gid).catch(()=>null);
  if(g){
   const cur=await T.query({groupId:gid});
   const wantCol=(createdGroup||addedToGroup||collapse||!g.title) && !key && !cur.some(t=>t.active);
   const patch={};
   if(g.title!=='cached')patch.title='cached';
   if(g.color!=='blue')patch.color='blue';
   if(wantCol&&!g.collapsed)patch.collapsed=true;
   if(Object.keys(patch).length)await G.update(gid,patch);
  }
 }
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
 const {list}=await chrome.storage.local.get({list:[]});
 const target=matchNav(d.url,list);
 if(!target)return;
 const src=await T.get(d.tabId).catch(()=>null);
 if(!src||src.incognito||src.pinned)return;
 if(stage==='before'){
  if(!isBlank(src))return;
  if(src.pendingUrl && matchNav(src.pendingUrl,list)!==target)return;
 }else if(matchNav(src.pendingUrl||src.url,list)!==target)return;
 const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
 if(!wins.some(w=>w.id===src.windowId))return;
 const {gid:savedGid=null}=await S.get(['gid']);
 const cachedGroups=(await G.query({title:'cached'})).filter(g=>wins.some(w=>w.id===g.windowId));
 const group=cachedGroups.find(g=>g.id===savedGid)||cachedGroups[0];
 if(!group||src.groupId===group.id)return;
 const members=await T.query({groupId:group.id});
 const cached=members.find(t=>match(t,list)===target&&t.id!==src.id);
 if(!cached)return;
 if(members.length===1){
  const {rates={}}=await S.get(['rates']);
  const stamp=Date.now();
  const recent=(rates[target]||[]).filter(x=>stamp-x<60000);
  if(recent.length<5){
   rates[target]=recent.concat(stamp);
   await S.set({rates});
   const rep=await T.create({windowId:group.windowId,url:target,active:false});
   await T.group({groupId:group.id,tabIds:[rep.id]}).catch(()=>{});
  }
 }
 const wasActive=src.active, targetGroupId=src.groupId;
 await T.ungroup(cached.id);
 const curSrc=await T.get(src.id).catch(()=>null);
 if(!curSrc){await maintain(undefined,true);return}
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
 await maintain(undefined,true);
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
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.list)schedule(100,true)});
for(const event of [T.onMoved,T.onAttached,T.onDetached,T.onRemoved,T.onReplaced,G.onRemoved,chrome.windows.onCreated])event.addListener(()=>schedule());
T.onUpdated.addListener((id,c,t)=>{
 if('groupId' in c || (t.groupId>=0 && (c.url||c.status==='complete'||c.discarded)))schedule();
});
chrome.webNavigation.onBeforeNavigate.addListener(d=>{if(isMainNav(d))handleNav(d,'before')});
chrome.webNavigation.onCommitted.addListener(d=>{if(isMainNav(d)&&canInterceptCommitted(d))handleNav(d,'committed')});
