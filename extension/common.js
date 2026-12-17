const defaults=['https://chatgpt.com/','https://gemini.google.com/app'];
function canonical(s){
 const u=new URL(s);
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('只支持不含账号密码的 HTTP(S) 地址');
 return u.href;
}
function match(t,list){
 const s=t.pendingUrl||t.url;
 if(list.includes(s))return s;
 if(list.includes(defaults[1]) && /^https:\/\/gemini\.google\.com\/u\/\d+\/app\/?$/.test(s))return defaults[1];
}
