process.chdir(__dirname+'/extension');
const assert=require('node:assert/strict'),fs=require('fs');
let list=["https://chatgpt.com/","https://gemini.google.com/app"],store={},tabs=[],groups=[],wins=[{id:1,type:'normal',incognito:false,focused:true}],events={},nextId=0,nextGid=0,emptiedWindow=false,failGroupUpdate=false;
const api=o=>new Proxy(o,{get:(o,k)=>o[k]||{addListener:f=>events[k]=f}});
const get=id=>tabs.find(t=>t.id===id);
const winTabs=wId=>tabs.filter(t=>t.windowId===wId).sort((a,b)=>a.index-b.index);
const reIndex=wId=>{winTabs(wId).forEach((t,i)=>t.index=i);};
const pruneGroups=()=>{groups=groups.filter(g=>tabs.some(t=>t.groupId===g.id));};
global.chrome={
 tabs:api({
  get:async id=>{const t=get(id);if(!t)throw Error('No tab '+id);return t},
  query:async(q={})=>tabs.filter(t=>(q.groupId===undefined||t.groupId===q.groupId)&&(q.windowId===undefined||t.windowId===q.windowId)).sort((a,b)=>a.windowId-b.windowId||a.index-b.index),
  create:async({windowId,url,pendingUrl,active=true,index,pinned=false,groupId=-1})=>{
   const wId=windowId??(wins.find(w=>w.focused)||wins[0]).id;
   const w=wins.find(x=>x.id===wId);
   const listW=winTabs(wId);
   const at=index===undefined||index<0||index>listW.length?listW.length:index;
   if(active)for(const x of tabs)if(x.windowId===wId)x.active=false;
   const t={id:++nextId,windowId:wId,index:at,url:url??'',pendingUrl,autoDiscardable:true,status:'complete',groupId,active,incognito:!!w?.incognito,pinned,discarded:false};
   listW.splice(at,0,t);
   listW.forEach((x,i)=>x.index=i);
   tabs.push(t);
   return t;
  },
  group:async({tabIds,groupId,createProperties})=>{
   const ids=Array.isArray(tabIds)?tabIds:[tabIds];
   const first=get(ids[0]);
   if(!first)throw Error('No tab');
   let gid=groupId;
   if(gid===undefined){
    gid=++nextGid;
    groups.push({id:gid,windowId:createProperties?.windowId??first.windowId,title:'',color:'grey',collapsed:false});
   }else if(!groups.some(g=>g.id===gid))throw Error('No group '+gid);
   for(const id of ids){const t=get(id);if(t)t.groupId=gid;}
   pruneGroups();
   return gid;
  },
  ungroup:async ids=>{
   for(const id of (Array.isArray(ids)?ids:[ids])){const t=get(id);if(t)t.groupId=-1;}
   pruneGroups();
  },
  move:async(id,{windowId,index})=>{
   const t=get(id);
   if(!t)throw Error('No tab '+id);
   const oldWin=t.windowId,targetWin=windowId??oldWin;
   if(oldWin===targetWin){
    const arr=winTabs(targetWin).filter(x=>x.id!==id);
    const to=index<0||index>arr.length?arr.length:index;
    arr.splice(to,0,t);
    arr.forEach((x,i)=>x.index=i);
   }else{
    winTabs(oldWin).filter(x=>x.id!==id).forEach((x,i)=>x.index=i);
    t.windowId=targetWin;
    t.groupId=-1;
    pruneGroups();
    const arr=winTabs(targetWin).filter(x=>x.id!==id);
    const to=index<0||index>arr.length?arr.length:index;
    arr.splice(to,0,t);
    arr.forEach((x,i)=>x.index=i);
   }
   return t;
  },
  remove:async ids=>{
   for(const id of (Array.isArray(ids)?ids:[ids])){
    const idx=tabs.findIndex(t=>t.id===id);
    if(idx<0)throw Error('No tab '+id);
    const [removed]=tabs.splice(idx,1);
    reIndex(removed.windowId);
    const rem=winTabs(removed.windowId);
    if(rem.length===0)emptiedWindow=true;
    else if(removed.active&&!rem.some(t=>t.active))rem[Math.min(removed.index,rem.length-1)].active=true;
   }
   pruneGroups();
  },
  reload:async id=>{const t=get(id);if(!t)throw Error('No tab '+id);t.discarded=false;t.reloaded=(t.reloaded||0)+1;},
  update:async(id,patch)=>{
   const t=get(id);
   if(!t)throw Error('No tab '+id);
   if(patch.active)for(const x of tabs)if(x.windowId===t.windowId)x.active=false;
   return Object.assign(t,patch);
  }
 }),
 tabGroups:api({
  get:async gid=>{const g=groups.find(x=>x.id===gid);if(!g)throw Error('No group '+gid);return g;},
  query:async(q={})=>groups.filter(g=>(q.title===undefined||g.title===q.title)&&(q.windowId===undefined||g.windowId===q.windowId)),
  update:async(gid,patch)=>{if(failGroupUpdate){failGroupUpdate=false;throw Error('Transient update failure');}const g=groups.find(x=>x.id===gid);if(!g)throw Error('No group '+gid);return Object.assign(g,patch);}
 }),
 windows:api({
  getAll:async(q={})=>wins.filter(w=>!q.windowTypes||q.windowTypes.includes(w.type)),
  update:async(id,patch)=>{const w=wins.find(x=>x.id===id);if(!w)throw Error('No window '+id);if(patch.focused)for(const x of wins)x.focused=x.id===id;return Object.assign(w,patch);}
 }),
 storage:api({local:{get:async d=>list?{list}:d},session:{get:async()=>structuredClone(store),set:async p=>Object.assign(store,structuredClone(p))}}),
 runtime:api({}),alarms:api({}),commands:api({}),action:api({}),webNavigation:api({})
};
const wait=()=>new Promise(r=>setTimeout(r,180));
eval(fs.readFileSync('common.js','utf8')+fs.readFileSync('worker.js','utf8').split(';').slice(1).join(';')+`
;(async()=>{
 await maintain();assert.equal(tabs.length,2);
 get(1).groupId=-1;events.onUpdated(1,{groupId:-1},get(1));await wait();
 assert.equal(tabs.length,3);assert(get(1).autoDiscardable);assert(!get(3).autoDiscardable);
 get(2).groupId=5;events.onAttached();await wait();assert.equal(tabs.length,4);assert(get(2).autoDiscardable);
 get(3).url+='c/123';await maintain();assert.equal(get(3).groupId,-1);assert(get(3).autoDiscardable);
 list=[...defaults,'https://example.org/'];await maintain();assert.equal(tabs.length,6);
 await maintain();assert.equal(tabs.length,6);
 list=[];await maintain();assert(tabs.every(t=>t.autoDiscardable));

 // 1. matchNav cases
 assert.equal(matchNav('https://chatgpt.com/',defaults),defaults[0]);
 assert.equal(matchNav('http://chatgpt.com/',defaults),defaults[0]);
 assert.equal(matchNav('https://example.org/foo',['https://example.org/foo/']),'https://example.org/foo/');
 assert.equal(matchNav('https://example.org/foo/',['https://example.org/foo']),'https://example.org/foo');
 assert.equal(matchNav('http://example.org/foo/',['https://example.org/foo']),'https://example.org/foo');
 assert.equal(matchNav('http://gemini.google.com/',defaults),defaults[1]);
 assert.equal(matchNav('https://gemini.google.com/',defaults),defaults[1]);
 assert.equal(matchNav('https://gemini.google.com/u/2/app/',defaults),defaults[1]);
 assert.equal(matchNav('https://gemini.google.com/u/2/app',defaults),defaults[1]);
 assert.equal(matchNav('https://chatgpt.com/c/123',defaults),undefined);
 assert.equal(matchNav('https://gemini.google.com/app/123',defaults),undefined);
 assert.equal(matchNav('https://chatgpt.com/?q=hi',defaults),undefined);
 assert.equal(matchNav('chrome://newtab/',defaults),undefined);
 assert.equal(matchNav('not-a-url',defaults),undefined);

 const reset=async(urls)=>{
  tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;
  wins=[{id:1,type:'normal',incognito:false,focused:true}];
  list=urls;
  await maintain();
 };

 // 2. Blank new tab onBeforeNavigate (foreground)
 await reset([...defaults]);
 const u1=await chrome.tabs.create({windowId:1,url:'https://example.com/',active:false});
 const cachedGpt1=tabs.find(t=>t.url===defaults[0]);
 const blankFg=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 const u2=await chrome.tabs.create({windowId:1,url:'https://after.example/',active:false});
 events.onBeforeNavigate({tabId:blankFg.id,frameId:0,frameType:'outermost_frame',documentLifecycle:'active',url:defaults[0]});
 await queue;
 assert.equal(get(blankFg.id),undefined);
 assert.equal(cachedGpt1.groupId,-1);
 assert.equal(cachedGpt1.index,u1.index+1);
 assert.equal(cachedGpt1.index,u2.index-1);
 assert.equal(cachedGpt1.active,true);
 assert.equal(cachedGpt1.autoDiscardable,true);
 const refillGpt1=tabs.find(t=>t.id!==cachedGpt1.id&&t.url===defaults[0]);
 assert(refillGpt1&&refillGpt1.groupId===groups.find(g=>g.title==='cached').id&&refillGpt1.autoDiscardable===false);

 // 3. Background new tab onBeforeNavigate (active: false)
 const cachedGem1=tabs.find(t=>t.url===defaults[1]);
 cachedGem1.discarded=true;
 const blankBg=await chrome.tabs.create({windowId:1,url:'about:blank',pendingUrl:'http://gemini.google.com/',active:false,index:u2.index});
 events.onBeforeNavigate({tabId:blankBg.id,frameId:0,url:'http://gemini.google.com/'});
 await queue;
 assert.equal(get(blankBg.id),undefined);
 assert.equal(cachedGem1.groupId,-1);
 assert.equal(cachedGem1.index,cachedGpt1.index+1);
 assert.equal(cachedGem1.index,u2.index-1);
 assert.equal(cachedGem1.active,false);
 assert.equal(cachedGpt1.active,true);
 assert.equal(cachedGem1.discarded,false);
 assert(tabs.some(t=>t.id!==cachedGem1.id&&t.url===defaults[1]&&t.groupId===groups.find(g=>g.title==='cached').id));

 // 4a. Existing tab onCommitted (typed + from_address_bar) inherits non-cached tab group (both left-of-src and right-of-src)
 await reset([...defaults]);
 const gA=await chrome.tabs.create({windowId:1,url:'https://a.example/',active:false});
 const gSrc=await chrome.tabs.create({windowId:1,url:'https://old.example/',active:true});
 const gB=await chrome.tabs.create({windowId:1,url:'https://b.example/',active:false});
 const otherGid=await chrome.tabs.group({tabIds:[gA.id,gSrc.id,gB.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(otherGid,{title:'work'});
 gSrc.url=defaults[0];
 const cachedGpt2=tabs.find(t=>t.url===defaults[0]&&t.groupId!==otherGid);
 events.onCommitted({tabId:gSrc.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert.equal(get(gSrc.id),undefined);
 assert.equal(cachedGpt2.groupId,otherGid);
 assert.equal(cachedGpt2.index,gA.index+1);
 assert.equal(cachedGpt2.index,gB.index-1);
 assert.equal(cachedGpt2.active,true);
 assert.equal(cachedGpt2.autoDiscardable,true);
 assert(tabs.some(t=>t.id!==cachedGpt2.id&&t.url===defaults[0]&&t.groupId===groups.find(g=>g.title==='cached').id));

 // Right-of-src swap inside non-cached group (cached tabs placed after work group)
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const rA=await chrome.tabs.create({windowId:1,url:'https://ra.example/',active:false});
 const rSrc=await chrome.tabs.create({windowId:1,url:'https://rold.example/',active:true});
 const rB=await chrome.tabs.create({windowId:1,url:'https://rb.example/',active:false});
 const rGid=await chrome.tabs.group({tabIds:[rA.id,rSrc.id,rB.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(rGid,{title:'work2'});
 await maintain();
 rSrc.url=defaults[1];
 const cachedGemRight=tabs.find(t=>t.url===defaults[1]&&t.groupId===groups.find(g=>g.title==='cached').id);
 assert(cachedGemRight.index>rSrc.index);
 events.onCommitted({tabId:rSrc.id,frameId:0,url:defaults[1],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert.equal(get(rSrc.id),undefined);
 assert.equal(cachedGemRight.groupId,rGid);
 assert.equal(cachedGemRight.index,rA.index+1);
 assert.equal(cachedGemRight.index,rB.index-1);
 assert.equal(cachedGemRight.active,true);

 // 4b. Existing tab onCommitted (auto_bookmark & direct link)
 const bmTab=await chrome.tabs.create({windowId:1,url:defaults[1],active:true});
 const cachedGem2=tabs.find(t=>t.url===defaults[1]&&t.groupId===groups.find(g=>g.title==='cached').id);
 events.onCommitted({tabId:bmTab.id,frameId:0,url:defaults[1],transitionType:'auto_bookmark',transitionQualifiers:[]});
 await queue;
 assert.equal(get(bmTab.id),undefined);
 assert.equal(cachedGem2.groupId,-1);
 assert.equal(cachedGem2.active,true);

 const linkTab=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const cachedGpt3=tabs.find(t=>t.url===defaults[0]&&t.groupId===groups.find(g=>g.title==='cached').id);
 events.onCommitted({tabId:linkTab.id,frameId:0,url:defaults[0],transitionType:'link',transitionQualifiers:[]});
 await queue;
 assert.equal(get(linkTab.id),undefined);
 assert.equal(cachedGpt3.groupId,-1);
 assert.equal(cachedGpt3.active,false);

 // 5. Cross-window swap when old tab is the ONLY tab in Window 2
 wins.push({id:2,type:'normal',incognito:false,focused:false});
 const soleTab=await chrome.tabs.create({windowId:2,url:defaults[0],active:true});
 const cachedGpt4=tabs.find(t=>t.url===defaults[0]&&t.groupId===groups.find(g=>g.title==='cached').id);
 emptiedWindow=false;
 events.onCommitted({tabId:soleTab.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert.equal(emptiedWindow,false);
 assert.equal(get(soleTab.id),undefined);
 assert.equal(cachedGpt4.windowId,2);
 assert.equal(cachedGpt4.index,0);
 assert.equal(cachedGpt4.active,true);
 assert.equal(wins.find(w=>w.id===2).focused,true);
 assert.equal(winTabs(2).length,1);
 assert(tabs.some(t=>t.id!==cachedGpt4.id&&t.url===defaults[0]&&t.windowId===1&&t.groupId===groups.find(g=>g.title==='cached').id));

 // 6. Guards that MUST NOT intercept
 await reset([...defaults]);
 const cachedGid=groups.find(g=>g.title==='cached').id;
 const guardCached=tabs.find(t=>t.url===defaults[0]&&t.groupId===cachedGid);
 const assertNotIntercepted=async(tab,fn)=>{
  await fn();
  await queue;
  assert(get(tab.id),'tab should remain');
  assert.equal(guardCached.groupId,cachedGid,'cached tab should remain in cached');
 };
 const gBlank=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 await assertNotIntercepted(gBlank,()=>events.onBeforeNavigate({tabId:gBlank.id,frameId:1,url:defaults[0]}));
 await assertNotIntercepted(gBlank,()=>events.onBeforeNavigate({tabId:gBlank.id,frameId:0,documentLifecycle:'prerender',url:defaults[0]}));
 await assertNotIntercepted(gBlank,()=>events.onBeforeNavigate({tabId:gBlank.id,frameId:0,frameType:'fenced_frame',url:defaults[0]}));

 const gNorm=await chrome.tabs.create({windowId:1,url:defaults[0],active:true});
 await assertNotIntercepted(gNorm,()=>events.onCommitted({tabId:gNorm.id,frameId:0,url:defaults[0],transitionType:'reload',transitionQualifiers:[]}));
 await assertNotIntercepted(gNorm,()=>events.onCommitted({tabId:gNorm.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar','forward_back']}));
 await assertNotIntercepted(gNorm,()=>events.onCommitted({tabId:gNorm.id,frameId:0,url:defaults[0],transitionType:'form_submit',transitionQualifiers:[]}));
 await assertNotIntercepted(gNorm,()=>events.onCommitted({tabId:gNorm.id,frameId:0,url:defaults[0],transitionType:'link',transitionQualifiers:['server_redirect']}));
 await assertNotIntercepted(gNorm,()=>events.onCommitted({tabId:gNorm.id,frameId:0,url:defaults[0],transitionType:'link',transitionQualifiers:['client_redirect']}));

 const gPinned=await chrome.tabs.create({windowId:1,url:defaults[0],active:false,pinned:true});
 await assertNotIntercepted(gPinned,()=>events.onCommitted({tabId:gPinned.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']}));

 wins.push({id:3,type:'normal',incognito:true,focused:false});
 const gIncog=await chrome.tabs.create({windowId:3,url:defaults[0],active:true});
 await assertNotIntercepted(gIncog,()=>events.onCommitted({tabId:gIncog.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']}));

 wins.push({id:4,type:'popup',incognito:false,focused:false});
 const gPopup=await chrome.tabs.create({windowId:4,url:defaults[0],active:true});
 await assertNotIntercepted(gPopup,()=>events.onCommitted({tabId:gPopup.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']}));

 await assertNotIntercepted(guardCached,()=>events.onCommitted({tabId:guardCached.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']}));

 // Mismatched tab URL/pendingUrl guards
 await reset([...defaults]);
 const mBlank=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:'https://other.example/',active:true});
 events.onBeforeNavigate({tabId:mBlank.id,frameId:0,url:defaults[0]});
 await queue;
 assert(get(mBlank.id),'blank tab with mismatched pendingUrl should remain');

 const mNorm=await chrome.tabs.create({windowId:1,url:'https://other.example/',active:true});
 events.onCommitted({tabId:mNorm.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert(get(mNorm.id),'tab whose url moved away should remain');

 // Single-URL pool keeps same cached group alive on swap and stays collapsed
 await reset([defaults[0]]);
 const sTab=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 const sCached=tabs.find(t=>t.url===defaults[0]&&t.groupId>=0);
 const origGid=sCached.groupId;
 events.onBeforeNavigate({tabId:sTab.id,frameId:0,url:defaults[0]});
 await queue;
 assert.equal(get(sTab.id),undefined);
 assert.equal(sCached.groupId,-1);
 assert.equal(groups.filter(g=>g.title==='cached').length,1);
 assert.equal(groups.find(g=>g.title==='cached').id,origGid);
 assert.equal(groups.find(g=>g.title==='cached').collapsed,true);
 assert(tabs.some(t=>t.id!==sCached.id&&t.url===defaults[0]&&t.groupId===origGid));

 // 7. Auto-collapse lifecycle
 await reset([...defaults]);
 const cg=groups.find(g=>g.title==='cached');
 assert.equal(cg.title,'cached');
 assert.equal(cg.color,'blue');
 assert.equal(cg.collapsed,true);

 // Manually expanded group stays expanded on plain maintain(), collapses when requested or when tab added/swapped
 cg.collapsed=false;
 await maintain();
 assert.equal(cg.collapsed,false);

 // Does not collapse while a member tab is active
 const cgTab=tabs.find(t=>t.groupId===cg.id);
 await chrome.tabs.update(cgTab.id,{active:true});
 await maintain(undefined,true);
 assert.equal(cg.collapsed,false);

 // Once no member is active, maintain(undefined,true) collapses it
 await chrome.tabs.create({windowId:1,url:'https://outside.example/',active:true});
 await maintain(undefined,true);
 assert.equal(cg.collapsed,true);

 // Adding a new URL collapses an expanded cached group
 cg.collapsed=false;
 list=[...defaults,'https://example.org/'];
 await maintain();
 assert.equal(cg.collapsed,true);

 // Intercept collapses an expanded cached group
 cg.collapsed=false;
 const colNav=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 events.onBeforeNavigate({tabId:colNav.id,frameId:0,url:defaults[0]});
 await queue;
 assert.equal(groups.find(g=>g.title==='cached').collapsed,true);

 // 8. Duplicate open cached groups deduplication
 await reset([...defaults]);
 const primaryGid=groups.find(g=>g.title==='cached').id;
 const dupPreload=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const dupActive=await chrome.tabs.create({windowId:1,url:defaults[1],active:true});
 const dupGid=await chrome.tabs.group({tabIds:[dupPreload.id,dupActive.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(dupGid,{title:'cached',color:'blue',collapsed:false});
 await maintain();
 assert.equal(groups.filter(g=>g.title==='cached').length,1);
 assert.equal(groups.find(g=>g.title==='cached').id,primaryGid);
 assert.equal(get(dupPreload.id),undefined);
 assert(get(dupActive.id),'active tab in duplicate cached group is preserved');
 assert.equal(dupActive.groupId,-1);

 // Reuse non-duplicate inactive preload tab from extra cached group into primary group
 await reset([defaults[0]]);
 const p1Gid=groups.find(g=>g.title==='cached').id;
 const reuseTab=await chrome.tabs.create({windowId:1,url:defaults[1],active:false});
 const extraGid=await chrome.tabs.group({tabIds:[reuseTab.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(extraGid,{title:'cached',color:'blue'});
 list=[...defaults];
 await maintain();
 assert.equal(groups.filter(g=>g.title==='cached').length,1);
 assert.equal(reuseTab.groupId,p1Gid);
 assert.equal(groups.find(g=>g.id===p1Gid).collapsed,true);

 // 9. Untitled savedGid recovery & renamed group safety
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=true;
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[defaults[0]];
 await maintain().catch(()=>{});
 assert.equal(groups.length,1);
 assert.equal(groups[0].title,'');
 const recoveredGid=groups[0].id;
 assert.equal(store.gid,recoveredGid);
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(groups[0].id,recoveredGid);
 assert.equal(groups[0].title,'cached');
 assert.equal(groups[0].color,'blue');
 assert.equal(groups[0].collapsed,true);

 // Renamed group is never hijacked back to cached
 groups[0].title='work';
 await maintain();
 assert.equal(groups.filter(g=>g.title==='work').length,1);
 assert.equal(groups.filter(g=>g.title==='cached').length,1);
 assert.notEqual(groups.find(g=>g.title==='cached').id,recoveredGid);

 // 10. Event listeners wrapped safely (object args do not corrupt setTimeout delay)
 await reset([...defaults]);
 const gListener=groups.find(g=>g.title==='cached');
 gListener.collapsed=false;
 events.onCreated({id:99});
 events.onAlarm({name:'repair'});
 await wait();
 assert.equal(gListener.collapsed,false);

 // Empty pool / no cached tab available leaves navigation untouched
 list=[];
 await maintain();
 const gEmpty=await chrome.tabs.create({windowId:1,url:defaults[0],active:true});
 events.onCommitted({tabId:gEmpty.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert(get(gEmpty.id),'tab remains when pool is empty');

 console.log('PASS');
})()`)
