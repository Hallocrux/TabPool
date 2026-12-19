const box=document.querySelector('textarea');
const nameInput=document.querySelector('#groupName');
const preview=document.querySelector('#groupPreview');
const swatchesEl=document.querySelector('#groupColors');
const pos=document.querySelector('#position');
const themeSel=document.querySelector('#theme');
const poolSizeSel=document.querySelector('#poolSize');
const directRedirectEl=document.querySelector('#directRedirect');
const fastInterceptEl=document.querySelector('#fastIntercept');
const delayedRefillEl=document.querySelector('#delayedRefill');
const followWindowEl=document.querySelector('#followWindow');
const out=document.querySelector('output');
const colorLabels={grey:'灰色',blue:'蓝色',red:'红色',yellow:'黄色',green:'绿色',pink:'粉色',purple:'紫色',cyan:'青色',orange:'橙色'};
let selectedColor='blue';

function applyTheme(t){
 const norm=normalizeTheme(t);
 if(norm==='system')delete document.documentElement.dataset.theme;
 else document.documentElement.dataset.theme=norm;
}
function renderPreview(){
 const title=normalizeGroupName(nameInput.value);
 preview.textContent=title;
 preview.classList.toggle('dot',!title);
 preview.style.background=`var(--c-${selectedColor})`;
 preview.style.color=selectedColor==='yellow'?'var(--pill-yellow-text)':'var(--pill-text)';
 for(const btn of swatchesEl.children){
  btn.setAttribute('aria-pressed',String(btn.dataset.color===selectedColor));
 }
}
for(const c of groupColors){
 const btn=document.createElement('button');
 btn.type='button';
 btn.className='swatch';
 btn.dataset.color=c;
 btn.style.setProperty('--sw',`var(--c-${c})`);
 btn.title=colorLabels[c]||c;
 btn.setAttribute('aria-label',colorLabels[c]||c);
 btn.setAttribute('aria-pressed','false');
 btn.onclick=()=>{selectedColor=c;renderPreview();out.value='尚未保存'};
 swatchesEl.appendChild(btn);
}
chrome.storage.local.get(defaultSettings).then(s=>{
 box.value=(Array.isArray(s.list)?s.list:[]).join('\n');
 pos.value=normalizePosition(s.position);
 nameInput.value=normalizeGroupName(s.groupName);
 selectedColor=normalizeGroupColor(s.groupColor);
 const t=normalizeTheme(s.theme);
 themeSel.value=t;
 poolSizeSel.value=String(normalizePoolSize(s.poolSize));
 directRedirectEl.checked=normalizeBool(s.directRedirect,true);
 fastInterceptEl.checked=normalizeBool(s.fastIntercept,false);
 delayedRefillEl.checked=normalizeBool(s.delayedRefill,false);
 followWindowEl.checked=normalizeBool(s.followWindow,false);
 applyTheme(t);
 renderPreview();
});
const dirty=()=>{out.value='尚未保存'};
box.oninput=dirty;
nameInput.oninput=()=>{renderPreview();dirty();};
pos.onchange=dirty;
themeSel.onchange=()=>{applyTheme(themeSel.value);dirty();};
poolSizeSel.onchange=dirty;
directRedirectEl.onchange=dirty;
fastInterceptEl.onchange=dirty;
delayedRefillEl.onchange=dirty;
followWindowEl.onchange=dirty;
document.querySelector('#reset').onclick=()=>{box.value=defaults.join('\n');dirty();};
document.querySelector('#save').onclick=async()=>{
 try{
  const list=[...new Set(box.value.split('\n').map(x=>x.trim()).filter(Boolean).map(canonical))];
  const position=normalizePosition(pos.value);
  const groupName=normalizeGroupName(nameInput.value);
  const groupColor=normalizeGroupColor(selectedColor);
  const theme=normalizeTheme(themeSel.value);
  const poolSize=normalizePoolSize(poolSizeSel.value);
  const directRedirect=directRedirectEl.checked;
  const fastIntercept=fastInterceptEl.checked;
  const delayedRefill=delayedRefillEl.checked;
  const followWindow=followWindowEl.checked;
  await chrome.storage.local.set({list,position,groupName,groupColor,theme,poolSize,directRedirect,fastIntercept,delayedRefill,followWindow});
  box.value=list.join('\n');
  pos.value=position;
  nameInput.value=groupName;
  selectedColor=groupColor;
  themeSel.value=theme;
  poolSizeSel.value=String(poolSize);
  directRedirectEl.checked=directRedirect;
  fastInterceptEl.checked=fastIntercept;
  delayedRefillEl.checked=delayedRefill;
  followWindowEl.checked=followWindow;
  applyTheme(theme);
  renderPreview();
  out.value='已保存 '+list.length+' 个网址';
 }catch(e){out.value='请检查网址格式 '+e.message}
};
