// 自治会 物品販売（スマホだけで動く版）
// 記録は各スマホの中（localStorage）。集計はQRコード／ファイル受け渡し、またはGoogleシート連携（任意）で行う。
'use strict';
const APP_VERSION='4（2026-12-12）';  // 直したら sw.js の CACHE と一緒に上げる
const $=s=>document.querySelector(s);
const app=$('#app');
const yen=n=>(Math.round(n)||0).toLocaleString('ja-JP')+'円';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rid=(n=6)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>'abcdefghijkmnpqrstuvwxyz23456789'[b%32]).join('');
const int=v=>{const n=parseInt(String(v).replace(/[^\d-]/g,''),10);return Number.isFinite(n)?n:0;};
const pad=n=>String(n).padStart(2,'0');
const fmtTime=t=>{const d=new Date(t);return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;};
const stamp=()=>{const d=new Date();return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;};

// ---------- 保存 ----------
const KEY={config:'hanbai.config',device:'hanbai.device',sales:'hanbai.sales',received:'hanbai.received',cart:'hanbai.cart',remote:'hanbai.remote'};
const load=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v??d;}catch{return d;}};
const save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
function defaultConfig(){return {eventId:rid(8),eventName:'自治会 物品販売',
  products:[{id:rid(4),name:'お弁当',price:500,stock:30},{id:rid(4),name:'お茶',price:100,stock:50}],
  vouchers:[{id:rid(4),name:'自治会商品券',value:500}],voucherChange:false,gasUrl:''};}
let config=load(KEY.config,null)||defaultConfig();
let device=load(KEY.device,null)||{id:rid(6),name:''};
let sales=load(KEY.sales,[]);
let received=load(KEY.received,{});   // dev -> {dev,name,t,summary,sales?}
let remote=load(KEY.remote,null);     // Googleシートから最後に読んだ全記録 {t,sales}
let cart=load(KEY.cart,null)||emptyCart();
function emptyCart(){return {items:{},vouchers:{},cash:''};}
save(KEY.config,config);save(KEY.device,device);

// ---------- 文字列 <-> URL用コード ----------
function toCode(obj){const b=new TextEncoder().encode(JSON.stringify(obj));let s='';b.forEach(x=>s+=String.fromCharCode(x));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function fromCode(code){const s=atob(code.replace(/-/g,'+').replace(/_/g,'/'));return JSON.parse(new TextDecoder().decode(Uint8Array.from(s,c=>c.charCodeAt(0))));}
const baseUrl=()=>location.href.split('#')[0].split('?')[0];

// ---------- 計算 ----------
function calc(c=cart){
  let total=0,count=0,vv=0,vcount=0;
  for(const p of config.products){const n=c.items[p.id]||0;total+=n*p.price;count+=n;}
  for(const v of config.vouchers){const n=c.vouchers[v.id]||0;vv+=n*v.value;vcount+=n;}
  const cash=int(c.cash);
  let payable,over=0;
  if(config.voucherChange){payable=total-vv;}else{payable=Math.max(0,total-vv);over=Math.max(0,vv-total);}
  const change=cash-payable;
  return {total,count,vv,vcount,cash,payable,change,over,short:change<0};
}
function summarize(list){
  const s={count:0,total:0,cashNet:0,vv:0,over:0,products:{},vouchers:{}};
  for(const r of list){if(r.cancel)continue;s.count++;s.total+=r.total;s.vv+=r.vv;s.over+=r.over||0;s.cashNet+=r.cash-r.change;
    for(const it of r.items){const p=s.products[it.pid]||(s.products[it.pid]={n:0,amount:0,name:it.name,price:it.price});p.n+=it.n;p.amount+=it.n*it.price;}
    for(const v of r.vouchers){const x=s.vouchers[v.vid]||(s.vouchers[v.vid]={n:0,amount:0,name:v.name,value:v.value});x.n+=v.n;x.amount+=v.n*v.value;}}
  return s;
}
function addSummary(a,b){
  a.count+=b.count;a.total+=b.total;a.cashNet+=b.cashNet;a.vv+=b.vv;a.over+=b.over;
  for(const [k,p] of Object.entries(b.products)){const x=a.products[k]||(a.products[k]={n:0,amount:0,name:p.name,price:p.price});x.n+=p.n;x.amount+=p.amount;}
  for(const [k,v] of Object.entries(b.vouchers)){const x=a.vouchers[k]||(a.vouchers[k]={n:0,amount:0,name:v.name,value:v.value});x.n+=v.n;x.amount+=v.amount;}
  return a;
}
const emptySummary=()=>summarize([]);
const itemsText=r=>r.items.map(i=>`${i.name}×${i.n}`).join('、')+(r.vouchers.length?' ／券 '+r.vouchers.map(v=>`${v.name}×${v.n}`).join('、'):'');

// 全端末ぶん（この端末＋受け取った分）
function sources(){
  const list=[{dev:device.id,name:device.name||'この端末',t:Date.now(),self:true,sales,summary:summarize(sales)}];
  for(const r of Object.values(received)){if(r.dev===device.id)continue;list.push({...r,summary:r.sales?summarize(r.sales):r.summary});}
  return list;
}
// Googleシートの全記録に、まだ送れていないこの端末の分を重ねる
function remoteSales(){
  if(!remote)return null;
  const map=new Map(remote.sales.map(r=>[r.id,r]));
  for(const r of sales)map.set(r.id,r);
  return [...map.values()];
}
const gasOn=()=>!!config.gasUrl;

// ---------- 画面 ----------
let view='sale',statusTimer=null;
function go(v){view=v;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.view===v));
  $('#title').textContent={sale:'販売',status:'販売状況',total:'集計・Excel',settings:'設定'}[v];
  clearInterval(statusTimer);statusTimer=null;render();window.scrollTo(0,0);
  if(v==='status'&&gasOn()){pullRemote(true);statusTimer=setInterval(()=>pullRemote(true),20000);}}
function render(){
  $('#eventName').textContent=config.eventName+(device.name?' ／ '+device.name:'');
  updateBadge();
  ({sale:renderSale,status:renderStatus,total:renderTotal,settings:renderSettings})[view]();
}
function updateBadge(){
  const b=$('#badge');
  if(!gasOn()){b.textContent='';b.className='';b.style.display='none';return;}
  b.style.display='';const n=sales.filter(r=>!r.synced).length;
  b.textContent=n?`未送信 ${n}件`:'送信済み';b.className=n?'ng':'';
}
function toast(msg,ms=2200){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.h);toast.h=setTimeout(()=>t.classList.remove('show'),ms);}
function dialog(html,onReady){const d=$('#dialog');d.innerHTML=html;d.showModal();d.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>d.close());onReady&&onReady(d);return d;}
function confirmBox(title,msg,okLabel='はい',danger=false){return new Promise(res=>{dialog(`<h2>${esc(title)}</h2><p class="note" style="font-size:15px;color:var(--ink)">${msg}</p><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-no>やめる</button><button class="btn ${danger?'danger':'primary'}" data-yes>${esc(okLabel)}</button></div>`,d=>{
  d.querySelector('[data-no]').onclick=()=>{d.close();res(false);};d.querySelector('[data-yes]').onclick=()=>{d.close();res(true);};d.oncancel=()=>res(false);});});}

// ----- 販売 -----
function stockLeft(pid){
  const p=config.products.find(x=>x.id===pid);if(!p||!p.stock)return null;
  const list=gasOn()?remoteSales():null;if(!list)return null;
  const s=summarize(list);return p.stock-(s.products[pid]?.n||0);
}
function renderSale(){
  if(!device.name){app.innerHTML=`<section class="card"><h2>はじめに</h2><p class="note">このスマホの名前（例：受付A、山田）を「設定」で入れてください。集計のときに、どのスマホの記録か分かるようにするためです。</p><button class="btn primary wide" onclick="go('settings')">設定へ</button></section>`;return;}
  const c=calc(),mine=summarize(sales);
  const items=config.products.map(p=>{const n=cart.items[p.id]||0,left=stockLeft(p.id);
    const info=left!==null?`<span class="left ${left<=3?'low':''}">残り ${left-n}個</span>`:`<span class="left">この端末で ${mine.products[p.id]?.n||0}個 販売</span>`;
    return `<div class="item"><div><div class="name">${esc(p.name)}</div><div class="price">${yen(p.price)}　${info}</div></div>
    <div class="stepper"><button data-dec="${p.id}" aria-label="${esc(p.name)}を減らす">−</button><span class="n ${n?'':'zero'}">${n}</span><button class="plus" data-inc="${p.id}" aria-label="${esc(p.name)}を増やす">＋</button></div></div>`;}).join('');
  const vouchers=config.vouchers.map(v=>{const n=cart.vouchers[v.id]||0;
    return `<div class="item"><div><div class="name">${esc(v.name)}</div><div class="price">1枚 ${yen(v.value)}</div></div>
    <div class="stepper"><button data-vdec="${v.id}">−</button><span class="n ${n?'':'zero'}">${n}</span><button class="plus" data-vinc="${v.id}">＋</button></div></div>`;}).join('');
  const {state,big,label,sub}=changeView(c);
  app.innerHTML=`
  <section class="card"><h2>商品</h2>${items||'<p class="note">「設定」で商品を登録してください。</p>'}</section>
  ${config.vouchers.length?`<section class="card"><h2>受け取った商品券</h2>${vouchers}</section>`:''}
  <section class="card"><h2>お会計</h2>
    <dl class="sum"><dt>代金</dt><dd>${yen(c.total)}（${c.count}点）</dd>
    ${c.vv?`<dt>商品券</dt><dd>− ${yen(c.vv)}（${c.vcount}枚）</dd>`:''}
    <dt>現金でいただく額</dt><dd>${yen(Math.max(0,c.payable))}</dd></dl>
    <label class="f" for="cash">受け取った現金</label>
    <div class="cashline"><input id="cash" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(cart.cash)}"><span>円</span></div>
    <div class="quick"><button class="exact" data-cash="exact">ちょうど</button><button data-cash="1000">1,000</button><button data-cash="5000">5,000</button><button data-cash="10000">10,000</button>
      <button data-cash="100">+100</button><button data-cash="500">+500</button><button data-cash="+1000">+1,000</button><button data-cash="clear">クリア</button></div>
    <div class="change ${state}"><div class="label">${label}</div><div class="big">${big}</div>${sub?`<div class="sub">${esc(sub)}</div>`:''}</div>
    <div class="actions"><button class="btn" id="reset">やり直し</button><button class="btn primary" id="commit" ${c.total>0&&!c.short?'':'disabled'}>販売を記録</button></div>
  </section>
  ${sales.length?`<p class="note" style="text-align:center">この端末の記録 ${sales.filter(r=>!r.cancel).length}件・${yen(mine.total)}（取り消しは「状況」から）</p>`:''}`;
  const set=(fn)=>{fn();save(KEY.cart,cart);renderSale();};
  app.querySelectorAll('[data-inc]').forEach(b=>b.onclick=()=>set(()=>cart.items[b.dataset.inc]=(cart.items[b.dataset.inc]||0)+1));
  app.querySelectorAll('[data-dec]').forEach(b=>b.onclick=()=>set(()=>cart.items[b.dataset.dec]=Math.max(0,(cart.items[b.dataset.dec]||0)-1)));
  app.querySelectorAll('[data-vinc]').forEach(b=>b.onclick=()=>set(()=>cart.vouchers[b.dataset.vinc]=(cart.vouchers[b.dataset.vinc]||0)+1));
  app.querySelectorAll('[data-vdec]').forEach(b=>b.onclick=()=>set(()=>cart.vouchers[b.dataset.vdec]=Math.max(0,(cart.vouchers[b.dataset.vdec]||0)-1)));
  app.querySelectorAll('[data-cash]').forEach(b=>b.onclick=()=>set(()=>{const k=b.dataset.cash,cur=int(cart.cash);
    if(k==='exact')cart.cash=String(Math.max(0,calc().payable));else if(k==='clear')cart.cash='';
    else if(k==='100'||k==='500'||k==='+1000')cart.cash=String(cur+int(k));else cart.cash=k;}));
  const cash=$('#cash');
  cash.oninput=()=>{cart.cash=cash.value.replace(/[^\d]/g,'');save(KEY.cart,cart);updateChangeOnly();};
  cash.onchange=()=>renderSale();
  $('#reset').onclick=()=>set(()=>cart=emptyCart());
  $('#commit').onclick=commitSale;
}
// 現金を手入力している間は入力欄を作り直さずにお釣りだけ更新する
function changeView(c){
  if(!(c.total>0))return {state:'',big:'—',label:'お釣り',sub:''};
  const sub=c.over>0?`商品券が代金より ${yen(c.over)} 多いです（商品券にはお釣りを出しません）`:'';
  if(c.short)return {state:'ng',big:yen(-c.change),label:'足りません',sub};
  const label=c.payable<=0&&!c.cash?(c.change>0?'お釣り（商品券の差額）':'お釣り（現金は不要）'):'お釣り';
  return {state:'ok',big:yen(c.change),label,sub};
}
function updateChangeOnly(){
  const c=calc(),box=app.querySelector('.change'),btn=$('#commit');if(!box)return;
  const v=changeView(c);
  box.className='change '+v.state;box.querySelector('.label').textContent=v.label;box.querySelector('.big').textContent=v.big;
  btn.disabled=!(c.total>0&&!c.short);
}
function commitSale(){
  const c=calc();if(!(c.total>0)||c.short)return;
  const seq=(load('hanbai.seq',0)||0)+1;save('hanbai.seq',seq);
  const r={id:`${device.id}-${seq}`,t:Date.now(),dev:device.id,devName:device.name,
    items:config.products.filter(p=>cart.items[p.id]>0).map(p=>({pid:p.id,name:p.name,price:p.price,n:cart.items[p.id]})),
    vouchers:config.vouchers.filter(v=>cart.vouchers[v.id]>0).map(v=>({vid:v.id,name:v.name,value:v.value,n:cart.vouchers[v.id]})),
    total:c.total,vv:c.vv,cash:c.cash,change:c.change,over:c.over,cancel:false,synced:false};
  sales.push(r);save(KEY.sales,sales);cart=emptyCart();save(KEY.cart,cart);
  toast(`記録しました（お釣り ${yen(r.change)}）`);
  renderSale();pushSales();
}

// ----- 状況 -----
function renderStatus(){
  const mine=summarize(sales);
  let overall='';
  if(gasOn()){
    const list=remoteSales();
    if(list){const s=summarize(list),devs=new Set(list.filter(r=>!r.cancel).map(r=>r.devName||r.dev));
      overall=`<section class="card"><h2>全体（Googleシート）</h2><p class="note">最終取得 ${remote?fmtTime(remote.t):'—'}・${devs.size}台分。20秒ごとに自動更新。</p>
      ${kpis(s)}${productTable(s,true)}${voucherTable(s)}<button class="btn wide" id="pull">今すぐ更新</button></section>`;}
    else overall=`<section class="card"><h2>全体（Googleシート）</h2><p class="note">まだ読み込めていません。電波のある所で「今すぐ更新」を押してください。</p><button class="btn wide" id="pull">今すぐ更新</button></section>`;
  }else{
    overall=`<section class="card"><h2>全体の状況</h2><p class="note">スマホだけで使う設定なので、ここに出るのはこのスマホの分だけです。全体の売上・残り個数は「集計」で各スマホの結果を集めると分かります。販売中も全体を見たいときは、「設定」でGoogleシート連携をしてください。</p></section>`;
  }
  const recent=[...sales].reverse().slice(0,50).map(r=>`<tr class="${r.cancel?'cancel':''}"><td>${fmtTime(r.t).split(' ')[1]}</td><td>${esc(itemsText(r))}</td><td class="num">${yen(r.total)}</td><td class="num">${r.cancel?'<span class="pill">取消済</span>':`<button class="btn" style="min-height:34px;padding:4px 8px" data-cancel="${r.id}">取消</button>`}</td></tr>`).join('');
  app.innerHTML=`${overall}
  <section class="card"><h2>このスマホ（${esc(device.name||'名前未設定')}）</h2>${kpis(mine)}${productTable(mine,false)}${voucherTable(mine)}</section>
  <section class="card"><h2>このスマホの記録（新しい順）</h2>${recent?`<table><tr><th>時刻</th><th>内容</th><th class="num">代金</th><th></th></tr>${recent}</table>`:'<p class="note">まだありません。</p>'}</section>`;
  $('#pull')&&($('#pull').onclick=()=>pullRemote(false));
  app.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=async()=>{const r=sales.find(x=>x.id===b.dataset.cancel);
    if(!await confirmBox('記録の取り消し',`${fmtTime(r.t)}　${esc(itemsText(r))}　${yen(r.total)}<br>この販売を取り消しますか？（売上から外れます）`,'取り消す',true))return;
    r.cancel=true;r.synced=false;save(KEY.sales,sales);renderStatus();pushSales();});
}
function kpis(s){return `<div class="kpi"><div><b>${yen(s.total)}</b><span>売上</span></div><div><b>${yen(s.cashNet)}</b><span>現金（釣り銭除く）</span></div><div><b>${Object.values(s.vouchers).reduce((a,v)=>a+v.n,0)}枚</b><span>商品券（${yen(s.vv)}）</span></div></div><p class="note">販売 ${s.count}件${s.over?`・商品券のお釣りなし差額 ${yen(s.over)}`:''}</p>`;}
function productTable(s,withStock){
  const rows=config.products.map(p=>{const x=s.products[p.id]||{n:0,amount:0};return `<tr><td>${esc(p.name)}</td><td class="num">${x.n}</td>${withStock?`<td class="num">${p.stock?p.stock-x.n:'—'}</td>`:''}<td class="num">${yen(x.amount)}</td></tr>`;});
  for(const [k,x] of Object.entries(s.products))if(!config.products.some(p=>p.id===k))rows.push(`<tr><td>${esc(x.name)}（削除済み）</td><td class="num">${x.n}</td>${withStock?'<td class="num">—</td>':''}<td class="num">${yen(x.amount)}</td></tr>`);
  return `<table><tr><th>商品</th><th class="num">販売数</th>${withStock?'<th class="num">残り</th>':''}<th class="num">金額</th></tr>${rows.join('')}</table>`;
}
function voucherTable(s){
  const rows=Object.values(s.vouchers);if(!rows.length)return '';
  return `<h3>使われた商品券</h3><table>${rows.map(v=>`<tr><td>${esc(v.name)}（${yen(v.value)}）</td><td class="num">${v.n}枚</td><td class="num">${yen(v.amount)}</td></tr>`).join('')}</table>`;
}

// ----- Googleシート連携（任意） -----
// 電波が弱いと応答が返らないまま待ち続けるので、15秒で打ち切る（記録はスマホに残り、後で送り直す）
const gasFetch=(url,opt={})=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);return fetch(url,{...opt,signal:c.signal}).finally(()=>clearTimeout(t));};
let pushing=false;
async function pushSales(){
  if(!gasOn()||pushing||!navigator.onLine)return updateBadge();
  const todo=sales.filter(r=>!r.synced);if(!todo.length)return updateBadge();
  pushing=true;
  try{
    const res=await gasFetch(config.gasUrl,{method:'POST',body:JSON.stringify({action:'upsert',eventId:config.eventId,eventName:config.eventName,sales:todo})});
    const j=await res.json();if(!j.ok)throw Error(j.error||'送信エラー');
    const ids=new Set(todo.map(r=>r.id+':'+r.cancel));
    for(const r of sales)if(ids.has(r.id+':'+r.cancel))r.synced=true;
    save(KEY.sales,sales);
    if(sales.some(r=>!r.synced))setTimeout(pushSales,500);  // 送信中に増えた分
  }catch(e){console.warn('送信できませんでした',e);}
  finally{pushing=false;updateBadge();}
}
async function pullRemote(quiet){
  if(!gasOn())return;
  try{
    await pushSales();
    const res=await gasFetch(config.gasUrl+(config.gasUrl.includes('?')?'&':'?')+'action=list&eventId='+encodeURIComponent(config.eventId));
    const j=await res.json();if(!j.ok)throw Error(j.error||'読み込みエラー');
    remote={t:Date.now(),sales:j.sales};save(KEY.remote,remote);
    if(!quiet)toast('全体の記録を読み込みました');
  }catch(e){if(!quiet)toast('読み込めませんでした（電波・URLを確認）');console.warn(e);}
  if(view==='status')renderStatus();else if(view==='sale'&&!document.activeElement?.matches('input'))renderSale();
}
setInterval(pushSales,30000);
addEventListener('online',pushSales);

// ----- 集計 -----
function combined(){const src=sources();const s=src.reduce((a,x)=>addSummary(a,x.summary),emptySummary());return {src,s};}
function renderTotal(){
  const {src,s}=combined();
  const rows=src.map(x=>`<tr><td>${esc(x.name)}${x.self?' <span class="pill ok">この端末</span>':x.sales?' <span class="pill ok">明細あり</span>':' <span class="pill">QR</span>'}<br><span class="note">${x.self?'':'受取 '+fmtTime(x.t)}</span></td><td class="num">${x.summary.count}件</td><td class="num">${yen(x.summary.total)}</td><td class="num">${x.self?'':`<button class="btn danger" style="min-height:34px;padding:4px 8px" data-del="${esc(x.dev)}">外す</button>`}</td></tr>`).join('');
  app.innerHTML=`
  <section class="card"><h2>まとめ役のスマホで集計</h2>
    <p class="note">各スマホで「結果をQRで見せる」を押し、まとめ役のスマホの<b>カメラ</b>で読み取ると、ここに追加されます（電波は不要）。同じスマホを読み直すと新しい結果に置き換わります。</p>
    <table><tr><th>スマホ</th><th class="num">件数</th><th class="num">売上</th><th></th></tr>${rows}
    <tr class="total"><td>合計（${src.length}台）</td><td class="num">${s.count}件</td><td class="num">${yen(s.total)}</td><td></td></tr></table>
  </section>
  <section class="card"><h2>合計</h2>${kpis(s)}${productTable(s,true)}${voucherTable(s)}
    <div class="row" style="margin-top:10px"><button class="btn primary grow" id="excel">Excelに出力</button></div>
    ${gasOn()?'<div class="row" style="margin-top:8px"><button class="btn grow" id="excelRemote">Googleシートの全記録でExcel出力</button></div>':''}
  </section>
  <section class="card"><h2>このスマホの結果を渡す</h2>
    <div class="row"><button class="btn primary grow" id="showQr">結果をQRで見せる</button></div>
    <p class="note">ファイルで渡すと、1件ずつの明細もまとめ役のExcelに入ります（メール・Quick Share・Googleドライブなど）。</p>
    <div class="row"><button class="btn grow" id="sendFile">記録ファイルを送る</button><button class="btn grow" id="importFile">記録ファイルを取り込む</button></div>
    <input type="file" id="fileIn" accept=".json,application/json,text/plain" multiple hidden>
  </section>`;
  app.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{const r=received[b.dataset.del];if(!await confirmBox('集計から外す',`${esc(r.name)} の結果を集計から外しますか？（そのスマホの記録は消えません）`,'外す',true))return;delete received[b.dataset.del];save(KEY.received,received);renderTotal();});
  $('#excel').onclick=()=>exportExcel(src);
  $('#excelRemote')&&($('#excelRemote').onclick=async()=>{await pullRemote(false);const list=remoteSales();if(!list)return;
    const byDev={};for(const r of list){(byDev[r.dev]||(byDev[r.dev]={dev:r.dev,name:r.devName||r.dev,sales:[]})).sales.push(r);}
    exportExcel(Object.values(byDev).map(x=>({...x,summary:summarize(x.sales)})),'Googleシート');});
  $('#showQr').onclick=showResultQr;
  $('#sendFile').onclick=sendRecordFile;
  $('#importFile').onclick=()=>$('#fileIn').click();
  $('#fileIn').onchange=e=>importFiles([...e.target.files]);
}
function showResultQr(){
  const s=summarize(sales);
  const payload={k:'agg',e:config.eventId,d:device.id,n:device.name,t:Date.now(),c:s.count,a:s.total,m:s.cashNet,o:s.over,
    p:Object.entries(s.products).map(([k,x])=>[k,x.n,x.amount,x.name,x.price]),v:Object.entries(s.vouchers).map(([k,x])=>[k,x.n,x.name,x.value])};
  let svg;try{svg=QR.toSvg(baseUrl()+'#agg='+toCode(payload));}catch(e){return toast(e.message);}
  dialog(`<h2>${esc(device.name)} の結果</h2><div class="qrbox">${svg}</div><p class="note">販売 ${s.count}件・売上 ${yen(s.total)}・現金 ${yen(s.cashNet)}・商品券 ${yen(s.vv)}</p><p class="note">まとめ役のスマホのカメラで読み取り、表示されたリンクを開いてもらってください。</p><button class="btn wide" data-close>閉じる</button>`);
}
function receiveAgg(p){
  if(p.e!==config.eventId){toast('別のイベントの結果です。先に同じ設定を読み込んでください',4000);return;}
  if(p.d===device.id){toast('このスマホ自身の結果です');return;}
  const summary={count:p.c,total:p.a,cashNet:p.m,over:p.o||0,vv:0,products:{},vouchers:{}};
  for(const [k,n,amount,name,price] of p.p)summary.products[k]={n,amount,name,price};
  for(const [k,n,name,value] of p.v){summary.vouchers[k]={n,amount:n*value,name,value};summary.vv+=n*value;}
  const old=received[p.d];
  if(old&&old.sales&&old.t>p.t){toast(`${p.n} はもっと新しい明細ファイルがあるので、そちらを使います`,4000);return;}
  received[p.d]={dev:p.d,name:p.n,t:p.t,summary};save(KEY.received,received);
  toast(`${p.n} の結果を受け取りました（${p.c}件・${yen(p.a)}）`,3500);go('total');
}
async function shareFile(blob,name,title){
  const file=new File([blob],name,{type:blob.type});
  if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title});return;}catch(e){if(e.name==='AbortError')return;}}
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  toast('ダウンロードフォルダに保存しました');
}
function sendRecordFile(){
  const data={kind:'hanbai-records',version:1,eventId:config.eventId,eventName:config.eventName,dev:device.id,name:device.name,exported:Date.now(),sales};
  shareFile(new Blob([JSON.stringify(data)],{type:'application/json'}),`販売記録_${device.name||'端末'}_${stamp()}.json`,'販売記録');
}
async function importFiles(files){
  let ok=0;
  for(const f of files){
    try{const d=JSON.parse(await f.text());if(d.kind!=='hanbai-records')throw Error('販売記録のファイルではありません');
      if(d.eventId!==config.eventId&&!await confirmBox('別のイベントの記録',`${esc(f.name)} は「${esc(d.eventName)}」の記録で、今の設定と違います。取り込みますか？`,'取り込む'))continue;
      if(d.dev===device.id){toast('このスマホ自身の記録なので飛ばしました');continue;}
      received[d.dev]={dev:d.dev,name:d.name,t:d.exported,sales:d.sales};ok++;
    }catch(e){toast(`${f.name}：${e.message}`,4000);}
  }
  save(KEY.received,received);$('#fileIn').value='';if(ok)toast(`${ok}台分を取り込みました`);renderTotal();
}
function exportExcel(src,label='集計'){
  const s=src.reduce((a,x)=>addSummary(a,x.summary),emptySummary());
  const now=new Date(),when=`${now.getFullYear()}/${now.getMonth()+1}/${now.getDate()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  // 商品別
  const prodRows=[['商品','単価','準備数','販売数','残り','売上額']];
  const seen=new Set();
  for(const p of config.products){const x=s.products[p.id]||{n:0,amount:0};seen.add(p.id);prodRows.push([p.name,p.price,p.stock||'',x.n,p.stock?p.stock-x.n:'',x.amount]);}
  for(const [k,x] of Object.entries(s.products))if(!seen.has(k))prodRows.push([x.name+'（削除済み）',x.price,'',x.n,'',x.amount]);
  prodRows.push(['合計','','',Object.values(s.products).reduce((a,x)=>a+x.n,0),'',s.total]);
  // お金
  const moneyRows=[['項目','枚数・件数','金額'],['イベント',config.eventName,''],['出力日時',when,''],['集計した台数',src.length,''],['販売件数',s.count,''],['売上合計（商品代金）','',s.total]];
  for(const v of Object.values(s.vouchers))moneyRows.push([`商品券：${v.name}（${v.value}円）`,v.n,v.amount]);
  moneyRows.push(['商品券 計',Object.values(s.vouchers).reduce((a,v)=>a+v.n,0),s.vv],['現金（受取−お釣り）','',s.cashNet]);
  if(s.over)moneyRows.push(['商品券のお釣りなし差額（売上を超えた分）','',s.over]);
  moneyRows.push(['確認：現金＋商品券−差額＝売上','',s.cashNet+s.vv-s.over]);
  // 端末別
  const prodList=config.products;
  const devRows=[['スマホ','件数','売上','現金','商品券枚数','商品券金額',...prodList.map(p=>p.name),'元データ']];
  for(const x of src){const t=x.summary;devRows.push([x.name,t.count,t.total,t.cashNet,Object.values(t.vouchers).reduce((a,v)=>a+v.n,0),t.vv,...prodList.map(p=>t.products[p.id]?.n||0),x.self?'この端末':x.sales?'明細':'QR（合計のみ）']);}
  // 明細
  const detail=[['日時','スマホ','内容','代金','商品券','預かり現金','お釣り','取消',...prodList.map(p=>p.name)]];
  const all=src.filter(x=>x.sales).flatMap(x=>x.sales.map(r=>({...r,devName:r.devName||x.name}))).sort((a,b)=>a.t-b.t);
  for(const r of all){const d=new Date(r.t);detail.push([`${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,r.devName,itemsText(r),r.total,r.vv,r.cash,r.change,r.cancel?'取消':'',...prodList.map(p=>r.items.find(i=>i.pid===p.id)?.n||'')]);}
  const sheets=[{name:'商品別',rows:prodRows,widths:[22,10,10,10,10,12]},{name:'お金',rows:moneyRows,widths:[40,16,14]},{name:'スマホ別',rows:devRows,widths:[16,8,12,12,12,12,...prodList.map(()=>10),16]}];
  if(all.length)sheets.push({name:'明細',rows:detail,widths:[20,14,40,10,10,12,10,8,...prodList.map(()=>10)]});
  shareFile(XLSX.write(sheets),`販売${label}_${config.eventName}_${stamp()}.xlsx`,'販売集計');
}

// ----- 設定 -----
function renderSettings(){
  const pRows=config.products.map((p,i)=>`<div class="edit"><input data-p="${i}" data-k="name" value="${esc(p.name)}" placeholder="商品名"><input data-p="${i}" data-k="price" inputmode="numeric" value="${p.price}" placeholder="値段"><input data-p="${i}" data-k="stock" inputmode="numeric" value="${p.stock||''}" placeholder="個数"><button data-pdel="${i}" aria-label="削除">✕</button></div>`).join('');
  const vRows=config.vouchers.map((v,i)=>`<div class="edit v"><input data-v="${i}" data-k="name" value="${esc(v.name)}" placeholder="商品券の名前"><input data-v="${i}" data-k="value" inputmode="numeric" value="${v.value}" placeholder="額面"><button data-vdel="${i}" aria-label="削除">✕</button></div>`).join('');
  const staff=isStaff();
  app.innerHTML=`
  <section class="card"><h2>このスマホ</h2>
    <label class="f" for="devName">このスマホの名前（集計で使います）</label><input id="devName" value="${esc(device.name)}" placeholder="例：受付A、山田">
    <p class="note">このスマホの役割：<b>${staff?'担当':'まとめ役'}</b></p>
  </section>
  ${staff?staffSettings():`<section class="card"><h2>販売会</h2>
    <label class="f" for="evName">販売会の名前</label><input id="evName" value="${esc(config.eventName)}">
    <h3>商品（名前・値段・準備した個数）</h3>
    <div class="edit"><span class="h">商品名</span><span class="h">値段(円)</span><span class="h">個数</span><span></span></div>
    ${pRows}<button class="btn" id="addP">＋ 商品を追加</button>
    <h3>商品券（名前・1枚の額面）</h3>${vRows}<button class="btn" id="addV">＋ 商品券を追加</button>
    <label class="check"><input type="checkbox" id="vChange" ${config.voucherChange?'checked':''}><span>商品券にもお釣りを出す<br><span class="note">ふつうはオフ（商品券が代金より多くても、差額は返しません）</span></span></label>
    <button class="btn primary wide" id="saveCfg">保存</button>
  </section>
  <section class="card"><h2>ほかのスマホに同じ設定を入れる</h2>
    <p class="note">まとめ役のスマホで設定して保存し、このボタンでQRを出します。ほかのスマホのカメラで読み取ると、商品・商品券・連携先がそのまま入ります。</p>
    <button class="btn primary wide" id="cfgQr">設定をQRで見せる</button>
  </section>
  ${pinCard()}
  <section class="card"><h2>Googleシート連携（任意）</h2>
    <p class="note">入れると、販売のたびに記録がGoogleシートへ送られ、「状況」で<b>全スマホ合計の売上・残り個数・商品券の枚数</b>が見られます。電波が切れても記録はスマホに残り、つながったときに送られます。作り方は「使い方」の資料を見てください。空欄ならスマホだけで動きます。</p>
    <label class="f" for="gas">ウェブアプリのURL（https://script.google.com/macros/s/…/exec）</label><input id="gas" value="${esc(config.gasUrl)}" placeholder="使わないときは空欄">
    <div class="row" style="margin-top:8px"><button class="btn grow" id="saveGas">URLを保存</button><button class="btn grow" id="testGas">つながるか試す</button></div>
  </section>`}
  <section class="card"><h2>記録の整理</h2>
    <p class="note">この端末の記録：${sales.length}件（未取消 ${sales.filter(r=>!r.cancel).length}件）／受け取った結果：${Object.keys(received).length}台</p>
    <p class="note">${staff?'販売会が終わり、まとめ役に結果を渡し終えたときに使います。次の販売会の設定は、まとめ役のQRで受け取ります。':'次の販売会を始めるときに使います。消す前に「集計」でExcel出力・記録ファイル送信を済ませてください。'}</p>
    <button class="btn danger wide" id="newEvent">${staff?'このスマホの記録を消す':'記録を消して新しい販売会にする'}</button>
    <p class="note" style="margin-top:12px">販売会ID：${esc(config.eventId)}　スマホID：${esc(device.id)}　アプリの版：${APP_VERSION}</p>
  </section>
  ${installCard()}`;
  const readForm=()=>{
    app.querySelectorAll('[data-p]').forEach(el=>{const p=config.products[el.dataset.p],k=el.dataset.k;p[k]=k==='name'?el.value.trim():Math.max(0,int(el.value));});
    app.querySelectorAll('[data-v]').forEach(el=>{const v=config.vouchers[el.dataset.v],k=el.dataset.k;v[k]=k==='name'?el.value.trim():Math.max(0,int(el.value));});
    if($('#evName')){config.eventName=$('#evName').value.trim()||'自治会 物品販売';config.voucherChange=$('#vChange').checked;}
    device.name=$('#devName').value.trim();
  };
  $('#devName').onchange=()=>{device.name=$('#devName').value.trim();save(KEY.device,device);render();};
  $('#becomeMaster')&&($('#becomeMaster').onclick=becomeMaster);
  if(!staff){
  $('#addP').onclick=()=>{readForm();config.products.push({id:rid(4),name:'',price:0,stock:0});renderSettings();app.querySelector(`[data-p="${config.products.length-1}"]`).focus();};
  $('#addV').onclick=()=>{readForm();config.vouchers.push({id:rid(4),name:'商品券',value:500});renderSettings();};
  app.querySelectorAll('[data-pdel]').forEach(b=>b.onclick=()=>{readForm();config.products.splice(+b.dataset.pdel,1);renderSettings();});
  app.querySelectorAll('[data-vdel]').forEach(b=>b.onclick=()=>{readForm();config.vouchers.splice(+b.dataset.vdel,1);renderSettings();});
  $('#saveCfg').onclick=()=>{readForm();
    config.products=config.products.filter(p=>p.name);config.vouchers=config.vouchers.filter(v=>v.name&&v.value>0);
    if(config.products.some(p=>!(p.price>0)))return toast('値段が0円の商品があります');
    save(KEY.config,config);save(KEY.device,device);toast('保存しました');render();};
  $('#cfgQr').onclick=()=>{readForm();save(KEY.config,config);save(KEY.device,device);
    const payload={k:'cfg',i:config.eventId,e:config.eventName,p:config.products.map(p=>[p.id,p.name,p.price,p.stock||0]),v:config.vouchers.map(v=>[v.id,v.name,v.value]),c:config.voucherChange?1:0,g:config.gasUrl||'',h:config.pinHash||''};
    let svg;try{svg=QR.toSvg(baseUrl()+'#cfg='+toCode(payload));}catch(e){return toast(e.message);}
    dialog(`<h2>設定のQR</h2><div class="qrbox">${svg}</div><p class="note">${esc(config.eventName)}：商品${config.products.length}種・商品券${config.vouchers.length}種${config.gasUrl?'・Googleシート連携あり':''}</p><p class="note">ほかのスマホのカメラで読み取って、表示されたリンクを開いてください。読み取った後、そのスマホで名前を入れます。</p><button class="btn wide" data-close>閉じる</button>`);};
  $('#saveGas').onclick=()=>{const u=$('#gas').value.trim();if(u&&!/^https:\/\/script\.google(usercontent)?\.com\//.test(u))return toast('Google Apps ScriptのURLではないようです');config.gasUrl=u;save(KEY.config,config);toast(u?'保存しました':'連携をやめました');render();pushSales();};
  $('#testGas').onclick=async()=>{const u=$('#gas').value.trim();if(!u)return toast('URLを入れてください');
    try{const j=await (await gasFetch(u)).json();toast(j.ok?'つながりました':'応答がおかしいです');}catch{toast('つながりません（URL・公開設定を確認）',3500);}};
  $('#savePin').onclick=async()=>{const v=$('#pin').value.trim();
    if(v&&!/^\d{4,8}$/.test(v))return toast('数字4〜8けたで入れてください');
    config.pinHash=v?await pinHash(v):'';save(KEY.config,config);toast(v?'暗証番号を決めました。設定のQRを配り直してください':'暗証番号をなしにしました',3500);renderSettings();};
  }
  $('#newEvent').onclick=async()=>{
    if(!await confirmBox(staff?'このスマホの記録を消す':'新しい販売会',`この端末の記録 ${sales.length}件と、受け取った結果 ${Object.keys(received).length}台分を消します。元に戻せません。<br>商品・商品券の登録は残ります。`,'消す',true))return;
    if(!staff)config.eventId=rid(8);sales=[];received={};remote=null;cart=emptyCart();
    save(KEY.config,config);save(KEY.sales,sales);save(KEY.received,received);save(KEY.cart,cart);localStorage.removeItem(KEY.remote);
    toast(staff?'記録を消しました':'新しい販売会にしました');renderSettings();};
  $('#installApp')&&($('#installApp').onclick=async()=>{if(!installPrompt)return;installPrompt.prompt();const r=await installPrompt.userChoice;installPrompt=null;if(r.outcome==='accepted')toast('ホーム画面にアプリを入れました');renderSettings();});
  $('#wipeAll').onclick=wipeAll;
}

// ----- まとめ役と担当 -----
// まとめ役のスマホだけが商品・値段などを変えられる。設定のQRを読み込んだスマホは担当になる。
// （記録の前からあるスマホは role がないので、まとめ役として扱う）
const isStaff=()=>device.role==='staff';
async function pinHash(pin){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hanbai-pin:'+pin));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function staffSettings(){
  const pRows=config.products.map(p=>`<tr><td>${esc(p.name)}</td><td class="num">${yen(p.price)}</td><td class="num">${p.stock||'—'}</td></tr>`).join('');
  const vRows=config.vouchers.map(v=>`<tr><td>${esc(v.name)}</td><td class="num">${yen(v.value)}</td></tr>`).join('');
  return `<section class="card"><h2>販売会：${esc(config.eventName)}</h2>
    <p class="note">このスマホは<b>担当</b>なので、商品・値段などは変えられません（まとめ役のスマホで決めたものを使います）。変わったときは、まとめ役に「設定のQR」をもう一度見せてもらい、読み取ってください。</p>
    <table><tr><th>商品</th><th class="num">値段</th><th class="num">個数</th></tr>${pRows}</table>
    ${vRows?`<h3>商品券</h3><table>${vRows}</table>`:''}
    <p class="note">商品券のお釣り：${config.voucherChange?'出す':'出さない'}／Googleシート連携：${config.gasUrl?'あり':'なし'}</p>
    <h3>まとめ役が来られないとき</h3>
    <p class="note">このスマホをまとめ役に切り替えると、商品・値段を変えたり、設定のQRを出したりできます${config.pinHash?'（まとめ役の暗証番号が要ります）':''}。</p>
    <button class="btn wide" id="becomeMaster">まとめ役に切り替える</button></section>`;
}
function pinCard(){
  return `<section class="card"><h2>まとめ役の暗証番号（任意）</h2>
    <p class="note">担当のスマホを「まとめ役に切り替える」ときに必要になる番号です。決めたら、設定のQRを配り直してください。いまは<b>${config.pinHash?'決めてあります':'決めていません'}</b>${config.pinHash?'':'（担当のスマホでも、確認のあと誰でも切り替えられます）'}。</p>
    <label class="f" for="pin">数字4〜8けた（空欄で保存すると、なしにします）</label><input id="pin" type="password" inputmode="numeric" autocomplete="off">
    <button class="btn wide" id="savePin" style="margin-top:8px">暗証番号を保存</button></section>`;
}
async function becomeMaster(){
  if(config.pinHash){
    const pin=await new Promise(res=>dialog(`<h2>まとめ役に切り替える</h2><p class="note">まとめ役の暗証番号を入れてください。</p><input id="pinIn" type="password" inputmode="numeric" autocomplete="off"><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-no>やめる</button><button class="btn primary" data-yes>切り替える</button></div>`,d=>{
      d.querySelector('[data-no]').onclick=()=>{d.close();res(null);};d.querySelector('[data-yes]').onclick=()=>{const v=d.querySelector('#pinIn').value.trim();d.close();res(v);};d.oncancel=()=>res(null);setTimeout(()=>d.querySelector('#pinIn').focus(),50);}));
    if(pin===null)return;
    if(await pinHash(pin)!==config.pinHash)return toast('暗証番号が違います',3000);
  }else if(!await confirmBox('まとめ役に切り替える','このスマホで商品・値段を変えたり、設定のQRを出したりできるようになります。<br>ほかにまとめ役のスマホがある場合は、その人と相談してから切り替えてください。','切り替える'))return;
  device.role='master';save(KEY.device,device);toast('このスマホをまとめ役にしました');renderSettings();
}

// ----- このスマホにアプリを入れる／消す -----
let installPrompt=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;if(view==='settings')renderSettings();});
addEventListener('appinstalled',()=>{installPrompt=null;if(view==='settings')renderSettings();});
const isApple=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isInstalled=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function installCard(){
  let how;
  if(isApple())how=`<p class="note">iPhone・iPadは「ホーム画面に追加」をせず、Safariのまま使ってください（QRで受け取る設定や結果が届かなくなるため）。</p>`;
  else if(isInstalled())how=`<p class="note">このスマホには<b>アプリとして入っています</b>。使い終わったら、下のボタンでデータを消してから、ホーム画面のアイコンを長押しして「アンインストール」してください。</p>`;
  else if(installPrompt)how=`<p class="note">Androidは、ホーム画面にアプリとして入れられます。ほかのアプリと同じように、アイコンから開けて、使い終わったらアイコンの長押しで消せます。</p><button class="btn primary wide" id="installApp">ホーム画面にアプリとして入れる</button>`;
  else how=`<p class="note">Androidでアプリとして入れるには、Chromeの「︙」→「ホーム画面に追加」→「インストール」を押します。使い終わったら、アイコンの長押しで消せます。</p>`;
  return `<section class="card"><h2>このスマホにアプリを入れる・消す</h2>${how}
    <h3>使い終わったとき</h3>
    <p class="note">このスマホに残っている物品販売の記録・設定をすべて消します。<b>結果をまとめ役に渡し終えてから</b>押してください。ほかのアプリ（棚卸など）のデータは消えません。</p>
    <button class="btn danger wide" id="wipeAll">このスマホから物品販売のデータを全部消す</button></section>`;
}
async function wipeAll(){
  const live=sales.filter(r=>!r.cancel).length,unsent=sales.filter(r=>!r.synced).length;
  let msg=`このスマホの販売記録 ${live}件、受け取った結果 ${Object.keys(received).length}台分、商品などの設定をすべて消します。<b>元に戻せません。</b>`;
  if(live)msg+=gasOn()&&!unsent?'<br><br>Googleシートへは全部送信済みです。':`<br><br><b>結果をまとめ役に渡しましたか？</b>（「集計」→「結果をQRで見せる」）${gasOn()&&unsent?`<br>Googleシートへまだ送れていない記録が ${unsent}件 あります。`:''}`;
  if(!await confirmBox('データを全部消す',msg,'全部消す',true))return;
  for(const k of Object.keys(localStorage))if(k.startsWith('hanbai.'))localStorage.removeItem(k);
  try{for(const k of await caches.keys())if(k.startsWith('hanbai-'))await caches.delete(k);}catch{}
  try{const reg=await navigator.serviceWorker?.getRegistration();if(reg)await reg.unregister();}catch{}
  clearInterval(statusTimer);
  document.querySelector('nav').style.display='none';$('#badge').style.display='none';
  $('#eventName').textContent='自治会 物品販売';$('#title').textContent='削除しました';
  app.innerHTML=`<section class="card"><h2>このスマホから物品販売のデータを消しました</h2>
    ${isInstalled()||!isApple()?'<p class="note" style="font-size:15px;color:var(--ink)">ホーム画面にアプリのアイコンがあれば、<b>アイコンを長押し →「アンインストール」</b>（または「削除」）で消してください。</p>':''}
    <p class="note" style="font-size:15px;color:var(--ink)">この画面は閉じてかまいません。また使うときは、アプリのアドレスを開き直してください。</p></section>`;
  sales=[];received={};
}

async function receiveCfg(p){
  const same=p.i===config.eventId,live=sales.filter(r=>!r.cancel).length;
  let msg=`「${esc(p.e)}」の設定（商品${p.p.length}種・商品券${p.v.length}種${p.g?'・Googleシート連携あり':''}）を読み込みますか？<br>読み込むと、このスマホは<b>担当</b>になり、商品・値段は変えられなくなります。`;
  if(!same&&live)msg+=`<br><br><b>このスマホには別の販売会の記録が ${live}件 あります。</b>読み込むとその記録は消えます。必要なら先に「やめる」を押して、集計でファイル保存してください。`;
  if(!await confirmBox('設定の読み込み',msg,'読み込む',!same&&live>0))return;
  Object.assign(config,{eventId:p.i,eventName:p.e,products:p.p.map(([id,name,price,stock])=>({id,name,price,stock})),vouchers:p.v.map(([id,name,value])=>({id,name,value})),voucherChange:!!p.c,gasUrl:p.g||'',pinHash:p.h||''});
  device.role='staff';save(KEY.device,device);
  if(!same){sales=[];received={};remote=null;save(KEY.sales,sales);save(KEY.received,received);localStorage.removeItem(KEY.remote);}
  cart=emptyCart();save(KEY.cart,cart);save(KEY.config,config);
  toast('設定を読み込みました');go(device.name?'sale':'settings');
}
function handleHash(){
  const m=location.hash.match(/^#(cfg|agg)=([\w-]+)/);if(!m)return;
  history.replaceState(null,'',baseUrl());
  let p;try{p=fromCode(m[2]);}catch{return toast('QRの内容が読めませんでした');}
  if(m[1]==='cfg')receiveCfg(p);else receiveAgg(p);
}

document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>go(b.dataset.view));
addEventListener('hashchange',handleHash);
go(device.name?'sale':'settings');
handleHash();
pushSales();
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js');
