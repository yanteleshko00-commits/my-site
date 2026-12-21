'use strict';
const $=s=>document.querySelector(s);
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const amount=n=>n.toLocaleString('ru-RU')+' ₽';
const day=s=>s.split('-').reverse().join('.');
const localTime=(n,withDate=false)=>new Date(n).toLocaleString('ru-RU',{
  timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',...(withDate?{day:'2-digit',month:'2-digit',year:'numeric'}:{second:'2-digit'})
});
const names={new:'Новая',confirmed:'Подтверждена',done:'Завершена',cancelled:'Отменена'};
const tabs={all:'Все',new:'Новые',confirmed:'Подтверждённые',done:'Завершённые',cancelled:'Отменённые'};
const dialog=$('dialog');
const badge=o=>'<span class="badge '+o.status+'">'+names[o.status]+'</span>';
let status='all', page=1, selection, data, sequence=0, debounce;
for(const [key,label] of Object.entries(names))$('#status').add(new Option(label,key));
for(const [key,label] of Object.entries(tabs)){
  const button=document.createElement('button');
  button.innerHTML=label+' <b></b>';
  button.dataset.key=key;
  button.onclick=()=>{status=key;start()};
  $('#tabs').append(button);
}
async function api(path,method='GET',payload){
  const options={method,cache:'no-store',signal:AbortSignal.timeout(12000)};
  if(payload){
    options.headers={'Content-Type':'application/json'};
    options.body=JSON.stringify(payload);
  }
  const response=await fetch('/api/'+path,options);
  if(!response.ok)throw Object.assign(new Error(),{code:response.status});
  return response.json();
}
function lock(){
  sequence++;
  clearTimeout(debounce);
  dialog.close();
  data=selection=null;
  status='all';page=1;
  $('#rows').replaceChildren();
  $('#details').replaceChildren();
  $('#dashboard').hidden=true;
  $('#login').hidden=false;
  for(const id of ['q','date','kind','password'])$('#'+id).value='';
  $('#password').type='password';
  $('#show').setAttribute('aria-pressed','false');
  $('#show').setAttribute('aria-label','Показать пароль');
}
$('#show').onclick=()=>{
  const visible=$('#password').type==='password';
  $('#password').type=visible?'text':'password';
  $('#show').setAttribute('aria-pressed',String(visible));
  $('#show').setAttribute('aria-label',visible?'Скрыть пароль':'Показать пароль');
};
$('#enter').onsubmit=async e=>{
  e.preventDefault();
  $('#signin').disabled=true;
  $('#loginError').textContent='';
  try {
    await api('login','POST',{password:$('#password').value});
    $('#password').value='';
    await refresh();
  }catch(e){
    $('#loginError').textContent=e.code===401?'Неверный пароль.':e.code===429?
      'Слишком много попыток. Попробуйте через 10 минут.':'Нет связи с сервером. Попробуйте снова.';
  }finally{$('#signin').disabled=false}
};
$('#logout').onclick=async()=>{
  try{await api('logout','POST',{});lock()}
  catch{$('#error').textContent='Не удалось выйти. Проверьте сеть и повторите попытку.'}
};
function render(){
  page=data.page;
  for(const b of $('#tabs').children){
    b.setAttribute('aria-pressed',String(b.dataset.key===status));
    b.querySelector('b').textContent=data.counts[b.dataset.key];
  }
  $('#pager').hidden=data.pages===1;
  $('#prev').disabled=page===1;
  $('#next').disabled=page===data.pages;
  $('#counter').textContent=page+' из '+data.pages;
  const rows=$('#rows');
  const focus=document.activeElement?.dataset.order;
  if(!data.orders.length){
    const filtered=status!=='all'||$('#q').value||$('#date').value||$('#kind').value;
    rows.innerHTML='<div class="empty"><svg><use href="#receipt"/></svg><h3>'+
      (filtered?'Заявок не найдено</h3><p>Измените фильтры или сбросьте поиск.':
      'Пока нет заявок</h3><p>Здесь появятся заявки с сайта на столики и самовывоз.')+'</p></div>';
    return;
  }
  rows.replaceChildren(...data.orders.map(o=>{
    const button=document.createElement('button');
    button.className='grid';
    button.dataset.order=o.id;
    button.innerHTML='<span>'+o.time+'<small>'+(o.date===data.today?'Сегодня':day(o.date))+'</small></span>'+
      '<span>'+esc(o.name)+'<small>'+esc(o.phone)+'</small></span>'+
      '<span>'+(o.kind==='visit'?'Столик · '+o.guests+' чел.<small>'+esc(o.place)+'</small>':'Самовывоз')+'</span>'+
      '<span>'+(o.total?amount(o.total):'Без блюд')+'</span>'+badge(o);
    button.onclick=()=>openOrder(o);
    return button;
  }));
  if(focus)[...rows.children].find(el=>el.dataset.order===focus)?.focus({preventScroll:true});
}
async function refresh(){
  const seq=++sequence;
  const params=new URLSearchParams({page,status,q:$('#q').value,date:$('#date').value,kind:$('#kind').value});
  try{
    const result=await api('orders/search','POST',Object.fromEntries(params));
    if(seq!==sequence)return;
    data=result;
    $('#login').hidden=true;
    $('#dashboard').hidden=false;
    $('#sync').textContent='Обновлено в '+localTime(Date.now());
    $('#error').textContent='';
    render();
  }catch(e){
    if(seq!==sequence)return;
    if(e.code===401){lock();return}
    $($('#login').hidden?'#error':'#loginError').textContent='Не удалось обновить заявки. Проверьте соединение.';
  }
}
function start(){page=1;refresh()}
$('#prev').onclick=()=>{page--;refresh()};
$('#next').onclick=()=>{page++;refresh()};
$('#refresh').onclick=refresh;
$('#q').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(start,300)};
$('#kind').onchange=$('#date').onchange=start;
$('#today').onclick=()=>{$('#date').value=data.today;start()};
$('#reset').onclick=()=>{
  $('#q').value=$('#date').value=$('#kind').value='';
  status='all';start();
};
function openOrder(o){
  selection=o;
  $('#saveError').textContent='';
  $('#status').value=o.status;
  $('#save').disabled=true;
  $('#details').innerHTML=`
    <small>№ ${o.id} · Получена ${localTime(o.created,true)}</small>
    <section>
      <div class="row"><h3>${esc(o.name)}</h3>${badge(o)}</div>
      <a href="tel:${o.phone}">${o.phone}</a>
    </section>
    <section><strong>${o.kind==='visit'?'Столик':'Самовывоз'} · ${day(o.date)} в ${o.time}</strong>
      ${o.kind==='visit'?'<div>'+esc(o.place)+' · Гостей '+o.guests+(o.chair?' · Детский стул':'')+'</div>':''}
      ${o.note?'<div><small>Пожелания</small>'+esc(o.note)+'</div>':''}
    </section>
    <section>${o.food.length?o.food.map(i=>`
      <div class="row"><span>${esc(i.name)} × ${i.count}
      ${i.additions?'<small>+ '+esc(i.additions)+'</small>':''}</span><b>${amount(i.count*i.price)}</b></div>`).join('')+
      '<div class="row"><strong>Итого</strong><b>'+amount(o.total)+'</b></div>':'Без предзаказа'}</section>`;
  dialog.showModal();
}
$('#hide').onclick=()=>dialog.close();
$('#status').onchange=()=>{$('#save').disabled=$('#status').value===selection.status};
$('#change').onsubmit=async e=>{
  e.preventDefault();
  const selected=selection;
  $('#save').disabled=$('#hide').disabled=$('#status').disabled=true;
  try{
    await api('orders/'+selected.id,'PATCH',{status:$('#status').value,revision:selected.revision});
    dialog.close();
    await refresh();
  }catch(e){
    if(e.code===401)return lock();
    $('#saveError').textContent=e.code===409?'Заявка уже изменена. Откройте её снова.':'Не удалось сохранить статус. Повторите попытку.';
    $('#save').disabled=false;
    if(e.code===409)refresh();
  }finally{$('#hide').disabled=$('#status').disabled=false}
};
dialog.oncancel=e=>{if($('#hide').disabled)e.preventDefault()};
function poll(){if(!document.hidden&&!$('#dashboard').hidden)refresh()}
document.addEventListener('visibilitychange',poll);
setInterval(poll,15000);
refresh();
