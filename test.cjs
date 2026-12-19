process.chdir(__dirname+'/extension');
const assert=require('node:assert/strict'),fs=require('fs');
let list=["https://chatgpt.com/","https://gemini.google.com/app"],position='none',groupName='',groupColor='blue',theme='system',redirects={},store={},tabs=[],groups=[],wins=[{id:1,type:'normal',incognito:false,focused:true}],events={},nextId=0,nextGid=0,emptiedWindow=false,failGroupUpdate=false,moveCalls=0;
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
   }else{
    const existing=groups.find(g=>g.id===gid);
    if(!existing)throw Error('No group '+gid);
    const idSet=new Set(ids);
    const wId=existing.windowId;
    const wAll=winTabs(wId);
    const curGroup=wAll.filter(t=>t.groupId===gid&&!idSet.has(t.id));
    if(curGroup.length){
     const moving=ids.map(get).filter(Boolean);
     for(const t of moving){
      if(t.windowId!==wId){
       const oldW=t.windowId;
       t.windowId=wId;
       reIndex(oldW);
      }
      t.groupId=gid;
     }
     const rest=winTabs(wId).filter(t=>!idSet.has(t.id));
     const anchorIdx=rest.findLastIndex(t=>t.groupId===gid);
     rest.splice(anchorIdx+1,0,...moving);
     rest.forEach((x,i)=>x.index=i);
     pruneGroups();
     return gid;
    }
   }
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
  query:async(q={})=>groups.filter(g=>(q.title===undefined||g.title===q.title)&&(q.color===undefined||g.color===q.color)&&(q.windowId===undefined||g.windowId===q.windowId)),
  update:async(gid,patch)=>{if(failGroupUpdate){failGroupUpdate=false;throw Error('Transient update failure');}const g=groups.find(x=>x.id===gid);if(!g)throw Error('No group '+gid);return Object.assign(g,patch);},
  move:async(gid,{windowId,index})=>{
   moveCalls++;
   const g=groups.find(x=>x.id===gid);
   if(!g)throw Error('No group '+gid);
   const oldWin=g.windowId,targetWin=windowId??oldWin;
   const gTabs=winTabs(oldWin).filter(t=>t.groupId===gid);
   const others=winTabs(targetWin).filter(t=>t.groupId!==gid);
   const pinnedCount=others.filter(t=>t.pinned).length;
   if(index>=0 && index<pinnedCount)throw Error('Cannot move group before pinned tabs');
   if(oldWin!==targetWin){
    winTabs(oldWin).filter(t=>t.groupId!==gid).forEach((x,i)=>x.index=i);
    g.windowId=targetWin;
    for(const t of gTabs)t.windowId=targetWin;
   }
   const to=index<0||index>others.length?others.length:index;
   others.splice(to,0,...gTabs);
   others.forEach((x,i)=>x.index=i);
   return g;
  }
 }),
 windows:api({
  getAll:async(q={})=>wins.filter(w=>!q.windowTypes||q.windowTypes.includes(w.type)),
  update:async(id,patch)=>{const w=wins.find(x=>x.id===id);if(!w)throw Error('No window '+id);if(patch.focused)for(const x of wins)x.focused=x.id===id;return Object.assign(w,patch);}
 }),
 storage:api({
  local:{
   get:async(d={})=>{
    const vals={list,position,groupName,groupColor,theme,redirects:structuredClone(redirects)};
    if(typeof d==='string')return vals[d]!==undefined?{[d]:vals[d]}:{};
    if(Array.isArray(d))return Object.fromEntries(d.filter(k=>vals[k]!==undefined).map(k=>[k,vals[k]]));
    const out={};
    for(const [k,def] of Object.entries(d))out[k]=vals[k]!==undefined?vals[k]:def;
    return out;
   },
   set:async p=>{
    if('list' in p)list=structuredClone(p.list);
    if('position' in p)position=p.position;
    if('groupName' in p)groupName=p.groupName;
    if('groupColor' in p)groupColor=p.groupColor;
    if('theme' in p)theme=p.theme;
    if('redirects' in p)redirects=structuredClone(p.redirects);
   }
  },
  session:{get:async()=>structuredClone(store),set:async p=>Object.assign(store,structuredClone(p))}
 }),
 runtime:api({}),alarms:api({}),commands:api({}),action:api({}),webNavigation:api({})
};
const wait=()=>new Promise(r=>setTimeout(r,180));
eval(fs.readFileSync('common.js','utf8')+fs.readFileSync('worker.js','utf8').split(';').slice(1).join(';')+`
;(async()=>{
 await maintain();assert.equal(tabs.length,2);
 get(1).groupId=-1;events.onUpdated(1,{groupId:-1},get(1));await wait();
 assert.equal(tabs.length,3);assert(get(1).autoDiscardable);assert(!get(3).autoDiscardable);
 get(2).groupId=5;events.onAttached();await wait();assert.equal(tabs.length,4);assert(get(2).autoDiscardable);
 events.onActivated({tabId:3});await queue;
 get(3).url+='c/123';await maintain();assert.equal(get(3).groupId,-1);assert(get(3).autoDiscardable);
 list=[...defaults,'https://example.org/'];await maintain();assert.equal(tabs.length,6);
 await maintain();assert.equal(tabs.length,6);
 list=[];await maintain();assert(tabs.every(t=>t.autoDiscardable));

 // 1. matchNav & normalizer cases
 assert.equal(normalizePosition('none'),'none');
 assert.equal(normalizePosition('left'),'left');
 assert.equal(normalizePosition('right'),'right');
 assert.equal(normalizePosition(undefined),'none');
 assert.equal(normalizePosition('middle'),'none');
 assert.equal(normalizeGroupName('  AI  '),'AI');
 assert.equal(normalizeGroupName('   '),'');
 assert.equal(normalizeGroupName(null),'');
 assert.equal(normalizeGroupColor('purple'),'purple');
 assert.equal(normalizeGroupColor('grey'),'grey');
 assert.equal(normalizeGroupColor('invalid'),'blue');
 assert.equal(normalizeGroupColor(undefined),'blue');
 assert.equal(normalizeTheme('dark'),'dark');
 assert.equal(normalizeTheme('light'),'light');
 assert.equal(normalizeTheme('system'),'system');
 assert.equal(normalizeTheme('sepia'),'system');
 assert.equal(canPersistRedirect('https://antigravity.google.com/','https://antigravity.google.com/remote'),true);
 assert.equal(canPersistRedirect('https://notion.so/','https://www.notion.so/home'),true);
 assert.equal(canPersistRedirect('https://antigravity.google.com/','https://accounts.google.com/signin'),false);
 assert.equal(canPersistRedirect('https://antigravity.google.com/','https://antigravity.google.com/'),false);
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
 assert.equal(matchNav('https://antigravity.google.com/remote',['https://antigravity.google.com/'],{'https://antigravity.google.com/':'https://antigravity.google.com/remote'}),'https://antigravity.google.com/');
 assert.equal(matchNav('https://antigravity.google.com/remote/',['https://antigravity.google.com/'],{'https://antigravity.google.com/':'https://antigravity.google.com/remote'}),'https://antigravity.google.com/');

 const reset=async(urls,pos='none',gName='',gColor='blue')=>{
  tabs=[];groups=[];store={};redirects={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=false;moveCalls=0;
  wins=[{id:1,type:'normal',incognito:false,focused:true}];
  list=urls;
  position=pos;
  groupName=gName;
  groupColor=gColor;
  theme='system';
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
 assert(refillGpt1&&refillGpt1.groupId===store.gid&&refillGpt1.autoDiscardable===false);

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
 assert(tabs.some(t=>t.id!==cachedGem1.id&&t.url===defaults[1]&&t.groupId===store.gid));

 // 4a. Existing tab onCommitted (typed + from_address_bar) inherits non-pool tab group (both left-of-src and right-of-src)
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
 assert(tabs.some(t=>t.id!==cachedGpt2.id&&t.url===defaults[0]&&t.groupId===store.gid));

 // Right-of-src swap inside non-pool group (pool tabs placed after work group)
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;position='none';moveCalls=0;
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const rA=await chrome.tabs.create({windowId:1,url:'https://ra.example/',active:false});
 const rSrc=await chrome.tabs.create({windowId:1,url:'https://rold.example/',active:true});
 const rB=await chrome.tabs.create({windowId:1,url:'https://rb.example/',active:false});
 const rGid=await chrome.tabs.group({tabIds:[rA.id,rSrc.id,rB.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(rGid,{title:'work2'});
 await maintain();
 rSrc.url=defaults[1];
 const cachedGemRight=tabs.find(t=>t.url===defaults[1]&&t.groupId===store.gid);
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
 const cachedGem2=tabs.find(t=>t.url===defaults[1]&&t.groupId===store.gid);
 events.onCommitted({tabId:bmTab.id,frameId:0,url:defaults[1],transitionType:'auto_bookmark',transitionQualifiers:[]});
 await queue;
 assert.equal(get(bmTab.id),undefined);
 assert.equal(cachedGem2.groupId,-1);
 assert.equal(cachedGem2.active,true);

 const linkTab=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const cachedGpt3=tabs.find(t=>t.url===defaults[0]&&t.groupId===store.gid);
 events.onCommitted({tabId:linkTab.id,frameId:0,url:defaults[0],transitionType:'link',transitionQualifiers:[]});
 await queue;
 assert.equal(get(linkTab.id),undefined);
 assert.equal(cachedGpt3.groupId,-1);
 assert.equal(cachedGpt3.active,false);

 // 5. Cross-window swap when old tab is the ONLY tab in Window 2
 wins.push({id:2,type:'normal',incognito:false,focused:false});
 const soleTab=await chrome.tabs.create({windowId:2,url:defaults[0],active:true});
 const cachedGpt4=tabs.find(t=>t.url===defaults[0]&&t.groupId===store.gid);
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
 assert(tabs.some(t=>t.id!==cachedGpt4.id&&t.url===defaults[0]&&t.windowId===1&&t.groupId===store.gid));

 // 6. Guards that MUST NOT intercept
 await reset([...defaults]);
 const cachedGid=store.gid;
 const guardCached=tabs.find(t=>t.url===defaults[0]&&t.groupId===cachedGid);
 const assertNotIntercepted=async(tab,fn)=>{
  await fn();
  await queue;
  assert(get(tab.id),'tab should remain');
  assert.equal(guardCached.groupId,cachedGid,'cached tab should remain in pool group');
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

 // Single-URL pool keeps same pool group alive on swap and stays collapsed
 await reset([defaults[0]]);
 const sTab=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 const sCached=tabs.find(t=>t.url===defaults[0]&&t.groupId>=0);
 const origGid=sCached.groupId;
 events.onBeforeNavigate({tabId:sTab.id,frameId:0,url:defaults[0]});
 await queue;
 assert.equal(get(sTab.id),undefined);
 assert.equal(sCached.groupId,-1);
 assert.equal(groups.filter(g=>g.id===origGid).length,1);
 const origGroup=groups.find(g=>g.id===origGid);
 assert.equal(origGroup.title,'');
 assert.equal(origGroup.color,'blue');
 assert.equal(origGroup.collapsed,true);
 assert(tabs.some(t=>t.id!==sCached.id&&t.url===defaults[0]&&t.groupId===origGid));

 // 7. Untitled blue dot & auto-collapse lifecycle
 await reset([...defaults]);
 const cg=groups.find(g=>g.id===store.gid);
 assert.equal(cg.title,'');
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

 // Adding a new URL collapses an expanded pool group
 cg.collapsed=false;
 list=[...defaults,'https://example.org/'];
 await maintain();
 assert.equal(cg.collapsed,true);

 // Intercept collapses an expanded pool group
 cg.collapsed=false;
 const colNav=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:defaults[0],active:true});
 events.onBeforeNavigate({tabId:colNav.id,frameId:0,url:defaults[0]});
 await queue;
 assert.equal(groups.find(g=>g.id===store.gid).collapsed,true);

 // 8. Legacy cached migration, duplicate deduplication & user untitled blue group protection
 // 8a. Legacy single 'cached' group migrates to untitled blue dot on restart
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;position='none';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const legA=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const legB=await chrome.tabs.create({windowId:1,url:defaults[1],active:false});
 const legGid=await chrome.tabs.group({tabIds:[legA.id,legB.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(legGid,{title:'cached',color:'blue',collapsed:false});
 await maintain(undefined,true);
 assert.equal(groups.length,1);
 assert.equal(groups[0].id,legGid);
 assert.equal(groups[0].title,'');
 assert.equal(groups[0].color,'blue');
 assert.equal(groups[0].collapsed,true);
 assert.equal(store.gid,legGid);

 // 8b. Duplicate legacy 'cached' group deduplication preserves active tab
 await reset([...defaults]);
 const primaryGid=store.gid;
 const dupPreload=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const dupActive=await chrome.tabs.create({windowId:1,url:defaults[1],active:true});
 const dupGid=await chrome.tabs.group({tabIds:[dupPreload.id,dupActive.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(dupGid,{title:'cached',color:'blue',collapsed:false});
 await maintain();
 assert.equal(groups.filter(g=>g.title===''&&g.color==='blue').length,1);
 assert.equal(groups.filter(g=>g.title==='cached').length,0);
 assert.equal(store.gid,primaryGid);
 assert.equal(get(dupPreload.id),undefined);
 assert(get(dupActive.id),'active tab in duplicate legacy cached group is preserved');
 assert.equal(dupActive.groupId,-1);

 // 8c. Duplicate collapsed untitled blue group deduplication preserves active tab
 await reset([...defaults]);
 const pBlueId=store.gid;
 const dupU1=await chrome.tabs.create({windowId:1,url:defaults[0],active:false});
 const dupU2=await chrome.tabs.create({windowId:1,url:defaults[1],active:true});
 const dupUGid=await chrome.tabs.group({tabIds:[dupU1.id,dupU2.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(dupUGid,{title:'',color:'blue',collapsed:true});
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(store.gid,pBlueId);
 assert.equal(get(dupU1.id),undefined);
 assert(get(dupU2.id),'active tab in collapsed duplicate untitled blue group is preserved');
 assert.equal(dupU2.groupId,-1);

 // 8d. Reuse non-duplicate inactive preload tab from expanded extra untitled blue group into primary group
 await reset([defaults[0]]);
 const p1Gid=store.gid;
 const reuseTab=await chrome.tabs.create({windowId:1,url:defaults[1],active:false});
 const extraGid=await chrome.tabs.group({tabIds:[reuseTab.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(extraGid,{title:'',color:'blue',collapsed:false});
 list=[...defaults];
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(reuseTab.groupId,p1Gid);
 assert.equal(groups.find(g=>g.id===p1Gid).collapsed,true);

 // 8e. Browser restart recovery (store = {}) adopts restored untitled blue group without creating duplicates
 await reset([...defaults]);
 const preRestartGid=store.gid;
 const preRestartIds=tabs.map(t=>t.id);
 store={};
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(store.gid,preRestartGid);
 assert.deepEqual(tabs.map(t=>t.id),preRestartIds);

 // 8f. User's own untitled blue groups are protected (both non-pool URLs and expanded active matching URL)
 await reset([...defaults]);
 const userOtherTab=await chrome.tabs.create({windowId:1,url:'https://user.example/',active:false});
 const userOtherGid=await chrome.tabs.group({tabIds:[userOtherTab.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(userOtherGid,{title:'',color:'blue',collapsed:true});
 const userActTab=await chrome.tabs.create({windowId:1,url:defaults[0],active:true});
 const userActGid=await chrome.tabs.group({tabIds:[userActTab.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(userActGid,{title:'',color:'blue',collapsed:false});
 await maintain();
 assert.equal(userOtherTab.groupId,userOtherGid);
 assert.equal(userActTab.groupId,userActGid);
 assert.equal(groups.length,3);

 // 9. Untitled savedGid recovery (gidReady: false -> true) & renamed group safety
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=true;position='none';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[defaults[0]];
 await maintain().catch(()=>{});
 assert.equal(groups.length,1);
 assert.equal(groups[0].title,'');
 assert.equal(groups[0].color,'grey');
 assert.equal(groups[0].collapsed,false);
 const recoveredGid=groups[0].id;
 assert.equal(store.gid,recoveredGid);
 assert.equal(store.gidReady,false);
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(groups[0].id,recoveredGid);
 assert.equal(groups[0].title,'');
 assert.equal(groups[0].color,'blue');
 assert.equal(groups[0].collapsed,true);
 assert.equal(store.gidReady,true);
 groups[0].collapsed=false;
 await maintain();
 assert.equal(groups[0].collapsed,false);

 // Renamed group is never hijacked back
 groups[0].title='work';
 await maintain();
 assert.equal(groups.filter(g=>g.title==='work').length,1);
 assert.equal(groups.filter(g=>g.title===''&&g.color==='blue').length,1);
 assert.notEqual(store.gid,recoveredGid);

 // 10. Fixed positioning options ('none', 'left', 'right') & no redundant moves
 // 10a. 'none' leaves group in place where created
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=false;moveCalls=0;position='none';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const leftU1=await chrome.tabs.create({windowId:1,url:'https://left1.example/',active:false});
 const leftU2=await chrome.tabs.create({windowId:1,url:'https://left2.example/',active:true});
 await maintain();
 assert.equal(moveCalls,0);
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[2,3]);
 const rightU3=await chrome.tabs.create({windowId:1,url:'https://right3.example/',active:true});
 await maintain();
 assert.equal(moveCalls,0);
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[2,3]);
 assert.equal(rightU3.index,4);

 // 10b. 'left' without pinned tabs moves to index 0, stays idempotent, recovers after drag
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=false;moveCalls=0;position='left';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const lA=await chrome.tabs.create({windowId:1,url:'https://la.example/',active:false});
 const lB=await chrome.tabs.create({windowId:1,url:'https://lb.example/',active:true});
 await maintain();
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[0,1]);
 assert.equal(lA.index,2);
 assert.equal(lB.index,3);
 const leftMoves0=moveCalls;
 await maintain();
 assert.equal(moveCalls,leftMoves0);
 await chrome.tabGroups.move(store.gid,{index:-1});
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[2,3]);
 events.onMoved();
 await wait();await queue;
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[0,1]);

 // 10c. 'left' with pinned tabs places pool right after pinned tabs and responds to unpin
 tabs=[];groups=[];store={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=false;moveCalls=0;position='left';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[...defaults];
 const pin1=await chrome.tabs.create({windowId:1,url:'https://pin1.example/',active:false,pinned:true});
 const pin2=await chrome.tabs.create({windowId:1,url:'https://pin2.example/',active:false,pinned:true});
 const norm1=await chrome.tabs.create({windowId:1,url:'https://norm1.example/',active:true});
 await maintain();
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[2,3]);
 assert.equal(norm1.index,4);
 const pinMoves0=moveCalls;
 await maintain();
 assert.equal(moveCalls,pinMoves0);
 pin2.pinned=false;
 events.onUpdated(pin2.id,{pinned:false},pin2);
 await wait();await queue;
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[1,2]);
 assert.equal(pin1.index,0);

 // 10d. 'right' places pool at end and responds to new tabs via onCreated
 await reset([...defaults],'right');
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[0,1]);
 const rightMoves0=moveCalls;
 await maintain();
 assert.equal(moveCalls,rightMoves0);
 const newT=await chrome.tabs.create({windowId:1,url:'https://newtab.example/',active:true});
 events.onCreated(newT);
 await wait();await queue;
 assert.equal(newT.index,0);
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[1,2]);
 const rightMoves1=moveCalls;
 await maintain();
 assert.equal(moveCalls,rightMoves1);

 // 10e. storage.onChanged triggers reposition and collapse only for local area
 groups.find(g=>g.id===store.gid).collapsed=false;
 position='left';
 events.onChanged({position:{oldValue:'right',newValue:'left'}},'sync');
 await wait();await queue;
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[1,2]);
 assert.equal(groups.find(g=>g.id===store.gid).collapsed,false);

 events.onChanged({position:{oldValue:'right',newValue:'left'}},'local');
 await wait();await queue;
 assert.deepEqual(winTabs(1).filter(t=>t.groupId===store.gid).map(t=>t.index),[0,1]);
 assert.equal(groups.find(g=>g.id===store.gid).collapsed,true);

 // 11. Event listeners wrapped safely (object args do not corrupt setTimeout delay)
 await reset([...defaults]);
 const gListener=groups.find(g=>g.id===store.gid);
 gListener.collapsed=false;
 events.onCreated({id:99});
 events.onAlarm({name:'repair'});
 await wait();await queue;
 assert.equal(gListener.collapsed,false);

 // Empty pool / no pool tab available leaves navigation untouched
 list=[];
 await maintain();
 const gEmpty=await chrome.tabs.create({windowId:1,url:defaults[0],active:true});
 events.onCommitted({tabId:gEmpty.id,frameId:0,url:defaults[0],transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert(get(gEmpty.id),'tab remains when pool is empty');

 // 12. Redirect handling (fixes infinite loop for e.g. antigravity.google.com -> /remote)
 const agRoot='https://antigravity.google.com/';
 const agRemote='https://antigravity.google.com/remote';
 await reset([agRoot]);
 assert.equal(tabs.length,1);
 const agTab=tabs[0];
 assert.equal(agTab.groupId,store.gid);

 // 12a. Inactive tab redirects from / to /remote (server or SPA redirect): stays in pool, no loop!
 agTab.status='loading';
 agTab.url=agRemote;
 await maintain();
 assert.equal(tabs.length,1);
 assert.equal(agTab.groupId,store.gid);
 agTab.status='complete';
 events.onUpdated(agTab.id,{url:agRemote,status:'complete'},agTab);
 await wait();await queue;
 await maintain();
 assert.equal(tabs.length,1,'must not spawn duplicate tabs on redirect');
 assert.equal(agTab.groupId,store.gid,'redirected inactive tab stays in pool group');
 assert.equal(agTab.autoDiscardable,false);
 assert.equal(redirects[agRoot],agRemote,'persists same-host redirect');

 // 12b. Intercepting both original URL and redirected URL swaps in the preloaded /remote tab
 const agNav1=await chrome.tabs.create({windowId:1,url:'chrome://newtab/',pendingUrl:agRoot,active:true});
 events.onBeforeNavigate({tabId:agNav1.id,frameId:0,url:agRoot});
 await queue;
 assert.equal(get(agNav1.id),undefined);
 assert.equal(agTab.groupId,-1);
 assert.equal(agTab.active,true);
 assert.equal(agTab.autoDiscardable,true);
 const agRefill1=tabs.find(t=>t.id!==agTab.id&&t.groupId===store.gid);
 assert(agRefill1,'replacement tab created in pool');
 // Replacement redirects again via SPA after load while inactive -> stays in pool
 agRefill1.url=agRemote;
 agRefill1.status='complete';
 await maintain();
 assert.equal(tabs.filter(t=>t.groupId===store.gid).length,1);
 assert.equal(agRefill1.groupId,store.gid);

 // Visiting /remote directly also swaps in the preloaded tab
 const agNav2=await chrome.tabs.create({windowId:1,url:agRemote,active:true});
 events.onCommitted({tabId:agNav2.id,frameId:0,url:agRemote,transitionType:'typed',transitionQualifiers:['from_address_bar']});
 await queue;
 assert.equal(get(agNav2.id),undefined);
 assert.equal(agRefill1.groupId,-1);
 assert.equal(agRefill1.active,true);

 // 12c. User activates redirected tab inside pool: stays while on /remote, ungroups when navigating away (even after switching away)
 await reset([agRoot]);
 const agTab2=tabs[0];
 agTab2.url=agRemote;
 await maintain();
 assert.equal(agTab2.groupId,store.gid);
 events.onActivated({tabId:agTab2.id});
 await queue;
 await maintain();
 assert.equal(agTab2.groupId,store.gid,'activating without navigating away keeps tab in pool');
 agTab2.url='https://antigravity.google.com/remote/session/123';
 await maintain();
 assert.equal(agTab2.groupId,-1,'navigating away after activation ungroups tab');
 assert.equal(agTab2.autoDiscardable,true);
 assert.equal(tabs.filter(t=>t.groupId===store.gid).length,1,'replacement tab preloaded');

 // 12d. Browser restart recovery with persisted redirects adopts /remote tab without ungrouping or duplicating
 await reset([agRoot]);
 tabs[0].url=agRemote;
 await maintain();
 const preAgId=tabs[0].id, preAgGid=store.gid;
 store={};
 await maintain();
 assert.equal(tabs.length,1);
 assert.equal(tabs[0].id,preAgId);
 assert.equal(tabs[0].groupId,preAgGid);
 assert.equal(store.gid,preAgGid);

 // 12e. Cross-host redirect (e.g. login wall) stays in pool without looping and does NOT pollute redirects
 await reset([agRoot]);
 const agLogin=tabs[0];
 agLogin.url='https://accounts.google.com/v3/signin?continue=test';
 await maintain();
 await maintain();
 assert.equal(tabs.length,1,'cross-host redirect must not loop');
 assert.equal(agLogin.groupId,store.gid);
 assert.equal(redirects[agRoot],undefined,'cross-host login URL is not persisted in redirects');

 // 12f. Removing URL from list ungroups redirected tab and cleans up redirects; direct landing clears stale redirect
 await reset([agRoot]);
 tabs[0].url=agRemote;
 await maintain();
 assert.equal(redirects[agRoot],agRemote);
 list=[];
 await maintain();
 assert.equal(tabs[0].groupId,-1);
 assert.equal(redirects[agRoot],undefined);

 await reset([agRoot]);
 redirects[agRoot]=agRemote;
 await maintain();
 assert.equal(redirects[agRoot],undefined,'landing directly on configured URL clears stale redirect');

 // 13. Custom groupName, groupColor, and theme handling
 // 13a. Creating pool group with custom name & color
 await reset([...defaults],'none','AI','purple');
 const customG=groups.find(g=>g.id===store.gid);
 assert.equal(customG.title,'AI');
 assert.equal(customG.color,'purple');
 assert.equal(customG.collapsed,true);

 // 13b. Updating groupName & groupColor via storage.onChanged renames/recolors existing group in place without duplicates
 groupName='Pool';
 groupColor='green';
 events.onChanged({groupName:{oldValue:'AI',newValue:'Pool'},groupColor:{oldValue:'purple',newValue:'green'}},'local');
 await wait();await queue;
 assert.equal(groups.length,1);
 assert.equal(groups[0].id,customG.id);
 assert.equal(groups[0].title,'Pool');
 assert.equal(groups[0].color,'green');

 // Clearing groupName back to blank dot updates in place
 groupName='';
 events.onChanged({groupName:{oldValue:'Pool',newValue:''}},'local');
 await wait();await queue;
 assert.equal(groups.length,1);
 assert.equal(groups[0].id,customG.id);
 assert.equal(groups[0].title,'');
 assert.equal(groups[0].color,'green');

 // 13c. Theme-only change does not disturb expanded pool group
 groups[0].collapsed=false;
 theme='dark';
 events.onChanged({theme:{oldValue:'system',newValue:'dark'}},'local');
 await wait();await queue;
 assert.equal(groups[0].collapsed,false);

 // 13d. Manually renaming a custom-named group in Chrome tab bar is still protected
 groupName='AI';
 groupColor='orange';
 await maintain();
 const aiGid=store.gid;
 groups.find(g=>g.id===aiGid).title='work';
 await maintain();
 assert.equal(groups.filter(g=>g.title==='work').length,1);
 assert.equal(groups.filter(g=>g.title==='AI'&&g.color==='orange').length,1);
 assert.notEqual(store.gid,aiGid);

 // 13e. Browser restart adopts custom-named + custom-colored pool group and protects user groups
 await reset([...defaults],'none','AI','cyan');
 const preCustomGid=store.gid;
 const preCustomTabIds=tabs.map(t=>t.id);
 const userSameNameTab=await chrome.tabs.create({windowId:1,url:'https://user.example/',active:false});
 const userSameNameGid=await chrome.tabs.group({tabIds:[userSameNameTab.id],createProperties:{windowId:1}});
 await chrome.tabGroups.update(userSameNameGid,{title:'AI',color:'cyan',collapsed:true});
 store={};
 await maintain();
 assert.equal(store.gid,preCustomGid);
 assert.deepEqual(tabs.filter(t=>t.groupId===preCustomGid).map(t=>t.id),preCustomTabIds);
 assert.equal(userSameNameTab.groupId,userSameNameGid);

 // 13f. Transient G.update failure with custom name & color recovers cleanly
 tabs=[];groups=[];store={};redirects={};nextId=0;nextGid=0;emptiedWindow=false;failGroupUpdate=true;position='none';groupName='AI';groupColor='pink';
 wins=[{id:1,type:'normal',incognito:false,focused:true}];
 list=[defaults[0]];
 await maintain().catch(()=>{});
 assert.equal(groups.length,1);
 assert.equal(store.gidReady,false);
 await maintain();
 assert.equal(groups.length,1);
 assert.equal(groups[0].title,'AI');
 assert.equal(groups[0].color,'pink');
 assert.equal(groups[0].collapsed,true);
 assert.equal(store.gidReady,true);

 console.log('PASS');
})()`)
