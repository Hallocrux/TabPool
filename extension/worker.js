importScripts('common.js');
const T=chrome.tabs,G=chrome.tabGroups,S=chrome.storage.session;
async function maintain(key){
 const {list}=await chrome.storage.local.get({list:[]});
 const {owned={},rates={}}=await S.get(['owned','rates']);
 const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
 const group=(await G.query({title:'cached'})).find(g=>wins.some(w=>w.id===g.windowId));
 let gid=group?.id;
 const windowId=group?.windowId??(wins.find(w=>w.focused)||wins[0])?.id;
 const members=group?await T.query({groupId:gid}):[];
 const ready=new Map();
 for(const t of members){
   const k=match(t,list);
   if(k&&!ready.has(k))ready.set(k,t.id);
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
   const now=await T.get(t.id);
   if(now.groupId===gid && now.status==='complete' && !now.pendingUrl && now.url===t.url)await T.ungroup(t.id);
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
       await G.update(gid,{title:'cached',color:'blue'});
     }else await T.group({groupId:gid,tabIds:[id]});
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
}
let queue=Promise.resolve(), timer, retries=0;
function run(key){
 queue=queue.then(()=>maintain(key)).then(()=>{retries=0}).catch(e=>{
   console.warn(e);
   if(++retries<=3)setTimeout(()=>run(),350*retries);
 });
 return queue;
}
function schedule(){
 if(!timer)timer=setTimeout(()=>{timer=null;run()},100);
}
function start(info){if(info?.reason==='install')chrome.runtime.openOptionsPage();chrome.alarms.create('repair',{periodInMinutes:1});schedule()}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(schedule);
chrome.action.onClicked.addListener(()=>run());
chrome.commands.onCommand.addListener(run);
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.list)schedule()});
for(const event of [T.onMoved,T.onAttached,T.onDetached,T.onRemoved,T.onReplaced,G.onRemoved,chrome.windows.onCreated])event.addListener(schedule);
T.onUpdated.addListener((id,c,t)=>{
 if('groupId' in c || (t.groupId>=0 && (c.url||c.status==='complete'||c.discarded)))schedule();
});
