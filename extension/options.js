const box=document.querySelector('textarea'),pos=document.querySelector('#position'),out=document.querySelector('output');
chrome.storage.local.get({list:[],position:'none'}).then(({list,position})=>{
 box.value=list.join('\n');
 pos.value=normalizePosition(position);
});
pos.onchange=()=>{out.value='尚未保存'};
document.querySelector('#reset').onclick=()=>{box.value=defaults.join('\n');out.value='尚未保存'};
document.querySelector('#save').onclick=async()=>{
 try{
 const list=[...new Set(box.value.split('\n').map(x=>x.trim()).filter(Boolean).map(canonical))];
 const position=normalizePosition(pos.value);
 await chrome.storage.local.set({list,position});
 box.value=list.join('\n');pos.value=position;out.value='已保存 '+list.length+' 个网址';
 }catch(e){out.value='请检查网址格式 '+e.message}
};
