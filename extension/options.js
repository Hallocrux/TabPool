const box=document.querySelector('textarea'),out=document.querySelector('output');
chrome.storage.local.get({list:[]}).then(({list})=>box.value=list.join('\n'));
document.querySelector('#reset').onclick=()=>{box.value=defaults.join('\n');out.value='尚未保存'};
document.querySelector('#save').onclick=async()=>{
 try{
 const list=[...new Set(box.value.split('\n').map(x=>x.trim()).filter(Boolean).map(canonical))];
 await chrome.storage.local.set({list});
 box.value=list.join('\n');out.value='已保存 '+list.length+' 个网址';
 }catch(e){out.value='请检查网址格式 '+e.message}
};
