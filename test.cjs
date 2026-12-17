process.chdir(__dirname+'/extension');
const assert=require('node:assert/strict'),fs=require('fs');
let list=["https://chatgpt.com/","https://gemini.google.com/app"],store={},tabs=[],group,events={};
const api=o=>new Proxy(o,{get:(o,k)=>o[k]||{addListener:f=>events[k]=f}});
const get=id=>tabs.find(t=>t.id===id);
global.chrome={
 tabs:api({get:async id=>get(id),query:async q=>tabs.filter(t=>t.groupId===q.groupId),
 create:async ({url})=>{let t={id:tabs.length+1,url,autoDiscardable:true,status:'complete',groupId:-1};tabs.push(t);return t},
 group:async q=>{get(q.tabIds[0]).groupId=1;return 1},ungroup:async id=>get(id).groupId=-1,
 update:async(id,patch)=>Object.assign(get(id),patch)}),
 tabGroups:api({query:async()=>group?[group]:[],update:async()=>group={id:1,windowId:1}}),
 windows:api({getAll:async()=>[{id:1}]}),storage:api({local:{get:async d=>list?{list}:d},session:{get:async()=>structuredClone(store),set:async p=>Object.assign(store,structuredClone(p))}}),
 runtime:api({}),alarms:api({}),commands:api({}),action:api({})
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
 list=[];await maintain();assert(tabs.every(t=>t.autoDiscardable));console.log('PASS');
})()`)
