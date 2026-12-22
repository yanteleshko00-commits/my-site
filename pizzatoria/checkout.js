'use strict';
// A direct submission URL is configured only for a public intake service.
const intakeURL = 'https://pizzatoria-admin-production.up.railway.app/api/requests';
const visitDraft = {seat:'',guests:2,name:'',phone:'',note:'',date:'',time:'',chair:false};
let sending=false;
// Keep only the pending submission in memory when the guest reopens the form.
let pendingRequest=null;
const lineLabel = i=>i.group+' / '+i.name+(i.additions?' (добавки — '+i.additions+')':'');
function bookingFields(kind){
  const visit=kind==='visit';
  return {kind,
    date:visitDraft.date,time:visitDraft.time,
    name:visitDraft.name.trim(),phone:visitDraft.phone.replace(/[^+0-9]/g,''),
    guests:visit?visitDraft.guests:0,chair:visit&&visitDraft.chair,seat:visit?visitDraft.seat:'',
    note:visitDraft.note.trim().replace(/\s+/g,' '),
    food:cartEntries().map(([i,count])=>({key:i.key,label:lineLabel(i),price:i.price,count})),
    total:order().total,consent:true};
}
function bookingData(kind){
  const data=bookingFields(kind);
  const body=JSON.stringify(data);
  if(pendingRequest?.body!==body){
    pendingRequest={body,id:crypto.randomUUID().replaceAll('-','').slice(0,14).toUpperCase()};
  }
  return {id:pendingRequest.id,...data};
}
async function submitRequest(data){
  // Both attempts must be byte-identical. The server may have saved the
  // first request even if we didn't receive the response.
  const body=JSON.stringify(data);
  for(let attempt=0;attempt<2;attempt++){
    if(attempt)await new Promise(resolve=>setTimeout(resolve,750));
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const response=await fetch(intakeURL,{method:'POST',credentials:'omit',
        headers:{'Content-Type':'application/json'},body,signal:controller.signal});
      if(!attempt&&[500,502,503,504].includes(response.status))continue;
      if(response.status===409 && (await response.json()).code==='seat_busy')return 'seat_busy';
      if(!response.ok)return response.status;
      const result=await response.json();
      return result?.id===data.id ? response.status : 0;
    }catch(error){
      if(attempt||error instanceof SyntaxError)return 0;
    }finally{clearTimeout(timer)}
  }
}
// Occupancy is public. The server rechecks the table while saving the order.
function seatView(form){
  const d=visitDraft;
  const panel=$('#seating'), message=$('#availability'), label=$('#table-choice');
  const photoBox=$('#room-photo'), photoButton=$('#look');
  const zoneButtons=$$('[data-zone]');
  let zone=seats[d.seat]?.zone||'Зал', states=null, notice='', conflict='', request;
  let offline=false;
  const plan=seatingPlan(panel,{onSelect(id){
    if(sending)return;
    d.seat=id;
    conflict='';
    $('#problem').replaceChildren();
    render();
  }});
  function render(){
    plan.update({zone,selected:d.seat,states});
    for(const button of zoneButtons)button.setAttribute('aria-pressed',String(button.dataset.zone===zone));
    const terrace=zone==='Веранда';
    const chosen=seats[d.seat];
    const ids=Object.keys(seats).filter(id=>seats[id].zone===zone);
    const free=states&&ids.filter(id=>states[id]==='free').length;
    const period=d.time?d.time+'–'+visitEnd(d.time):'';
    const caption=notice||(free===0?'Нет мест. Измените время или зону.':period+' · Свободно '+free+' из '+ids.length);
    const summary=$('#visit-summary');
    summary.hidden=!chosen||!d.date||!d.time;
    if(!summary.hidden)summary.textContent=prettyDate(d.date)+' · '+period+' · '+d.guests+' чел.';
    if(message.textContent!==caption)message.textContent=caption;
    $('#season').hidden=!terrace;
    $('#check-places').hidden=!offline;
    const text=conflict||(chosen?'Столик '+chosen.number+' · '+chosen.title:
      free===0?'Все столики заняты':'Выберите столик на схеме');
    if(label.textContent!==text)label.textContent=text;
    label.classList.toggle('picked',!!chosen);
    label.classList.toggle('warning',!!conflict);
  }
  function showPhoto(open){
    photoBox.hidden=!open;
    panel.hidden=open;
    photoButton.setAttribute('aria-pressed',String(open));
    photoButton.innerHTML=open?svg('plan')+'К схеме':svg('camera')+'Фото';
    if(open){
      photoBox.querySelector('img').src=photo(zone==='Зал'?38:36);
      photoBox.querySelector('img').alt=zone+' Пиццатории';
    }
  }
  photoButton.onclick=()=>showPhoto(photoBox.hidden);
  photoBox.onclick=()=>{showPhoto(false);photoButton.focus({preventScroll:true})};
  for(const button of zoneButtons)button.onclick=()=>{
    if(zone===button.dataset.zone)return;
    zone=button.dataset.zone;
    d.seat='';
    conflict='';
    showPhoto(!photoBox.hidden);
    render();
  };
  function taken(){
    conflict='Столик '+seats[d.seat].number+' уже занят. Выберите другой.';
    if(states)states[d.seat]='busy';
    d.seat='';
    showPhoto(false);
    render();
  }
  async function load(reset=false){
    request?.abort();
    request=null;
    offline=false;
    const {date,time}=d;
    if(reset){
      states=null;
      conflict='';
      notice='Проверяем места…';
      render();
    }
    if(!date||!form.elements.date.validity.valid||!hours(date).includes(time)){
      states=null;
      notice='Выберите дату и время';
      render();
      return;
    }
    const controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),8000);
    try{
      const url=new URL('/api/availability',intakeURL);
      url.search=new URLSearchParams({date,time});
      const response=await fetch(url,{credentials:'omit',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error('availability');
      const {busy}=await response.json();
      if(!Array.isArray(busy))throw Error('availability');
      if(request!==controller||!form.isConnected||sending)return;
      states=Object.fromEntries(Object.keys(seats).map(id=>[id,busy.includes(id)?'busy':'free']));
      notice='';
      // The preceding submission may already have succeeded despite a lost
      // reply. Keep the original payload available for an idempotent retry.
      if(d.seat&&states[d.seat]==='busy'){
        if(pendingRequest?.body===JSON.stringify(bookingFields('visit'))){
          notice='Возможно, заявка уже принята. Повторите отправку для проверки.';
        }else taken();
      }
    }catch{
      if(request!==controller||!form.isConnected||sending)return;
      states=null;
      offline=true;
      notice='Нет связи. Занятость неизвестна.';
    }finally{clearTimeout(timeout)}
    render();
  }
  $('#check-places').onclick=()=>load(true);
  function refresh(){
    if(!form.isConnected){clearInterval(timer);return}
    if(!sending&&!document.hidden)load();
  }
  const timer=setInterval(refresh,15000);
  // A dialog can switch to the cart or a receipt without closing.
  const closed=new MutationObserver(()=>{
    if(form.isConnected)return;
    closed.disconnect();
    clearInterval(timer);
    request?.abort();
    document.removeEventListener('visibilitychange',refresh);
  });
  closed.observe(modal,{childList:true});
  document.addEventListener('visibilitychange',refresh);
  return {load,taken,render,prompt(){
    showPhoto(false);
    label.classList.add('warning');
    (panel.querySelector('[aria-disabled="false"]')||form.elements.time).focus();
    panel.scrollIntoView({block:'center'});
  }};
}
function editReservation(kind){
  if(sending)return;
  const visit=kind==='visit';
  if(!visit&&!cart.size)return openCart();
  const d=visitDraft, now=simferopol();
  const firstDay=hours(now.date).length?now.date:simferopol(Date.now()+86400000).date;
  if(!d.date||d.date<firstDay){d.date=firstDay; d.time=''}
  const when=`<div class="when">
    <label>Дата<input type="date" name="date" min="${firstDay}" max="9999-12-31" required value="${d.date}"></label>
    <label>Время<select name="time" required></select></label>
    ${visit?`<div class="guests"><strong>Гостей</strong>
      <div class="qty"><button type="button" id="fewer" aria-label="На одного меньше">${svg('minus')}</button>
      <output id="party" aria-live="polite"></output>
      <button type="button" id="more" aria-label="На одного больше">${svg('plus')}</button></div>
    </div>`:''}
  </div>`;
  modal.innerHTML=`
   <h2 id="modal-heading">${visit?'Выбрать <em>столик</em>':'Самовывоз'}</h2>
   <p class="location-note">Симферополь, ул. Маршала Жукова, 2 <span>· 10:00–23:00</span></p>
   <form id="reservation" class="${visit?'visit':'takeaway'}">
    ${visit?`<div class="room-side">
      ${when}
      <div class="plan-bar">
        <div class="switcher" role="group" aria-label="Где хотите сесть">
          <button type="button" data-zone="Зал">Зал</button>
          <button type="button" data-zone="Веранда">Веранда</button>
        </div>
        <button type="button" id="look" aria-pressed="false">${svg('camera')}Фото</button>
      </div>
      <div id="seating"></div>
      <button type="button" id="room-photo" aria-label="Вернуться к схеме" hidden><img alt=""></button>
      <div class="plan-info"><span id="availability" role="status"></span>
        <button type="button" id="check-places" hidden>Обновить</button>
      </div>
      <p class="hint" id="season" hidden>Веранда работает в тёплое время года. Уточним доступность по телефону.</p>
    </div>`:''}
    <div class="contact-side">
      ${visit?`<div id="table-choice" role="status"></div>
      <div id="visit-summary" hidden></div>
      <p class="hint">Схема и номера условные. Администратор подтвердит место по телефону.</p>`:
      when+'<p class="hint">Местное время Симферополя</p>'}
      <div class="person">
        <label>Имя<input name="name" autocomplete="given-name" maxlength="60" required placeholder="Ваше имя"></label>
        <label>Телефон<input type="tel" name="phone" autocomplete="tel" required maxlength="24" placeholder="+7 (___) ___-__-__"></label>
      </div>
      <label>Пожелания<textarea name="note" maxlength="350" rows="2" placeholder="${visit?'Например, у нас день рождения':'Например, без лука'}"></textarea></label>
      ${visit?`<label class="tick chair"><input type="checkbox" name="chair" ${d.chair?'checked':''}> Нужен детский стул</label>
      <p class="hint" id="party-note" hidden>Для большой компании согласуем рассадку по телефону.</p>`:''}
      ${cart.size?`<details class="food-check"><summary>Блюда в заказе <strong>${rub(order().total)}</strong></summary>
        ${cartEntries().map(([i,n])=>`<p>${lineLabel(i)} × ${n} <b>${rub(i.price*n)}</b></p>`).join('')}
        <p class="hint">Цены по меню от 01.02.2025. Итог уточнит ресторан.</p>
        <button type="button" data-cart>Изменить заказ</button></details>`:
        '<div class="no-food">Без предзаказа <button type="button" data-reset>Добавить блюда</button></div>'}
      <label class="tick consent"><input name="consent" type="checkbox" required>
        <span>Согласен на обработку имени, телефона и деталей заявки для связи со мной и оформления заказа.</span>
      </label>
      ${visit?'':'<p class="hint">Дождитесь подтверждения времени выдачи.</p>'}
      <p id="problem" role="alert"></p>
      <button type="submit" class="pill" id="submit-order">Отправить заявку</button>
      <div class="checkout-links">
        <button type="button" ${cart.size?'data-cart':'data-reset'}>${cart.size?'К корзине':'К меню'}</button>
        ${cart.size?`<button type="button" ${visit?'data-takeaway':'data-reserve'}>${visit?'Самовывоз':'Выбрать столик'}</button>`:''}
      </div>
    </div>
   </form>`;
  const form=$('#reservation'), f=form.elements;
  const map=visit?seatView(form):null;
  if(visit){
    function adjust(step) {
      d.guests=Math.max(1,Math.min(99,d.guests+step));
      $('#party').value=String(d.guests);
      $('#party-note').hidden=d.guests<=4;
      if(step)map.render();
      $('#fewer').disabled=d.guests<=1;
      $('#more').disabled=d.guests>=99;
    }
    $('#fewer').onclick=()=>adjust(-1);
    $('#more').onclick=()=>adjust(1);
    adjust(0);
    f.chair.onchange=()=>d.chair=f.chair.checked;
  }
  function times(suggest=false){
    const options=hours(d.date);
    f.time.replaceChildren(new Option('Выберите',''),...options.map(t=>new Option(t,t)));
    f.time.value=options.includes(d.time)?d.time:(visit&&suggest&&options.length?options[0]:'');
    d.time=f.time.value;
    map?.load(true);
  }
  for(const key of ['name','phone','note']){
    f[key].value=d[key];
    f[key].oninput=()=>{f[key].setCustomValidity(''); d[key]=f[key].value};
  }
  f.date.oninput=()=>{d.date=f.date.value;times(true)};
  f.time.onchange=()=>{d.time=f.time.value;map?.load(true)};
  times(true);
  show('booking');
  form.onsubmit=async e=>{
    e.preventDefault();
    if(sending)return;
    for(const key of ['name','phone','note','date','time']) d[key]=f[key].value;
    if(!d.name.trim()){f.name.setCustomValidity('Укажите имя');return f.name.reportValidity()}
    if(!/^\+?[0-9\s()\-]+$/.test(d.phone.trim())||!/^\+?\d{10,15}$/.test(d.phone.replace(/[^\d+]/g,''))){
      f.phone.setCustomValidity('Проверьте номер телефона, включая код города или оператора');
      return f.phone.reportValidity();
    }
    if(!hours(d.date).includes(d.time)){
      $('#problem').textContent='Выберите другую дату или время. Это время уже прошло.';times();return;
    }
    if(visit&&!d.seat)return map.prompt();
    const data=bookingData(kind);

    sending=true;
    const pending=$('#submit-order');
    pending.disabled=true;
    pending.textContent='Отправляем…';
    $('.close').disabled=true;
    form.inert=true;
    const problem=$('#problem');
    problem.replaceChildren();
    try{
      const status=await submitRequest(data);
      if(status>=200&&status<300){
        pendingRequest=null;
        receipt(data);
      }else if(status==='seat_busy'&&visit){
        pendingRequest=null;
        map.taken();
        problem.textContent='Выберите другой столик или время.';
      }else if(status===409){
        problem.innerHTML=`Под номером ${data.id} уже есть другая заявка. Уточните заказ по телефону <a href="tel:${tel}">+7 (978) 680-78-78</a>.`;
      }else if(status===422){
        problem.textContent='Проверьте дату и состав заказа. Если меню изменилось, обновите страницу.';
      }else{
        const message=status===429?'Слишком много попыток. Попробуйте позже или свяжитесь с кафе.':
          'Не удалось проверить приём заявки. Повторите попытку или свяжитесь с рестораном.';
        problem.innerHTML=message+' <button type="button" id="other">Открыть текст для WhatsApp</button>';
        $('#other').onclick=()=>whatsappReview(data);
      }
    }finally{
      sending=false;
      pending.disabled=false;
      pending.textContent='Отправить заявку';
      $('.close').disabled=false;
      form.inert=false;
      if(visit&&form.isConnected&&!d.seat){map.prompt();map.load()}
    }
  };
}
function whatsappReview(data){
  const message=bookingText(data);
  modal.innerHTML=`<h2 id="modal-heading">Проверьте заявку</h2>
    <p class="small">Отправьте сообщение в WhatsApp и дождитесь подтверждения ресторана. Если заявка уже отправлена, уточните её статус по телефону.</p>
    <pre class="ticket"></pre>
    <a id="send" class="pill" target="_blank" rel="noopener noreferrer">Открыть WhatsApp</a>
    <div class="links"><button id="copy">Скопировать заявку</button><a href="tel:${tel}">Позвонить</a></div>
    <button class="text-link" id="revise">Изменить заявку</button>`;
  $('.ticket').textContent=message;
  $('#send').href='https://wa.me/'+tel.slice(1)+'?text='+encodeURIComponent(message);
  $('#copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(message);$('#copy').textContent='Скопировано'}
    catch{const range=document.createRange();range.selectNodeContents($('.ticket'));window.getSelection().removeAllRanges();window.getSelection().addRange(range);$('#copy').textContent='Текст выделен'}
  };
  $('#revise').onclick=()=>editReservation(data.kind);
  show('review');
}
function receipt(d){
  modal.innerHTML=`<h2 id="modal-heading">Заявка передана</h2>
    <p class="small">№ ${d.id}</p>
    <div class="ticket"><strong>${prettyDate(d.date)} · ${d.time}${d.kind==='visit'?'–'+visitEnd(d.time):''}</strong><br>
    ${d.kind==='visit'?'Столик '+seats[d.seat].number+' · '+seats[d.seat].title+' · Гостей '+d.guests:'Самовывоз'}
    ${d.total?'<br>Предварительно '+rub(d.total):''}</div>
    <p>Дождитесь подтверждения ресторана по телефону. Если планы изменились, сообщите номер заявки администратору.</p>
    <a class="text-link" href="tel:${tel}">${svg('phone')} +7 (978) 680-78-78</a>
    <button class="pill" data-reset>Вернуться к меню</button>`;
  cart.clear(); persist(); countCart(); renderMenu();
  Object.assign(visitDraft,{name:'',phone:'',note:'',date:'',time:'',guests:2,chair:false,seat:''});
  show('receipt');
}
dialog.addEventListener('cancel',e=>{if(sending)e.preventDefault()});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-reserve]'))editReservation('visit');
  if(e.target.closest('[data-takeaway]'))editReservation('takeaway');
});
if(location.hash==='#booking')editReservation('visit');
