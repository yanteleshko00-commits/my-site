'use strict';
// A direct submission URL is configured only for a public intake service.
const intakeURL = 'https://pizzatoria-admin-production.up.railway.app/api/requests';
const visitDraft = {seat:'window',guests:2,name:'',phone:'',note:'',date:'',time:'',chair:false};
let sending=false;
// Keep only the pending submission in memory when the guest reopens the form.
let pendingRequest=null;
const escapeText = text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const lineLabel = i=>i.group+' / '+i.name+(i.additions?' (добавки — '+i.additions+')':'');
function bookingData(kind){
  const visit=kind==='visit';
  const data={kind,
    date:visitDraft.date,time:visitDraft.time,
    name:visitDraft.name.trim(),phone:visitDraft.phone.replace(/[^+0-9]/g,''),
    guests:visit?visitDraft.guests:0,chair:visit&&visitDraft.chair,seat:visit?visitDraft.seat:'',
    note:visitDraft.note.trim().replace(/\s+/g,' '),
    food:cartEntries().map(([i,count])=>({key:i.key,label:lineLabel(i),price:i.price,count})),
    total:order().total,consent:true};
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
      if(!response.ok)return response.status;
      const result=await response.json();
      return result?.id===data.id ? response.status : 0;
    }catch(error){
      if(attempt||error instanceof SyntaxError)return 0;
    }finally{clearTimeout(timer)}
  }
}
function seatView(){
  const target=$('#seating');
  const current=seats[visitDraft.seat];
  const terrace=current.zone==='Веранда';
  const choices=Object.entries(seats).filter(([,i])=>i.zone===current.zone);
  target.innerHTML=`
    <div class="switcher" role="group" aria-label="Где хотите сесть">
      <button type="button" data-place="window" aria-pressed="${!terrace}">Зал</button>
      <button type="button" data-place="terrace" aria-pressed="${terrace}">Веранда</button>
    </div>
    <div class="hall-view">
      <div class="hall-photo">
        <img alt="${current.zone} Пиццатории" src="${photo(terrace?36:38)}">
        ${choices.map(([id,item],i)=>`<button type="button" class="spot" data-place="${id}" style="top:${item.y}%;left:${item.x}%" aria-label="${item.title}" aria-pressed="${current===item}">${i+1}</button>`).join('')}
      </div>
    </div>
    <div class="places">${choices.map(([id,item],i)=>`<button type="button" data-place="${id}" aria-pressed="${current===item}"><b>${i+1}</b>${item.short}</button>`).join('')}</div>
    <p class="selected-seat" role="status">${svg('pin')}${current.title}</p>
    <p class="hint">Нажмите на метку на фото или выберите место из списка. ${terrace?'Веранда работает в тёплое время года. ':''}Свободные места и конкретный столик уточнит администратор.</p>`;
  target.querySelectorAll('[data-place]').forEach((b,index)=>b.onclick=e=>{
    visitDraft.seat=b.dataset.place;
    seatView();
    if(!e.detail) target.querySelectorAll('[data-place]')[index]?.focus({preventScroll:true});
  });
}
function editReservation(kind){
  if(sending)return;
  const visit=kind==='visit';
  if(!visit&&!cart.size)return openCart();
  const d=visitDraft, now=simferopol();
  const firstDay=hours(now.date).length?now.date:simferopol(Date.now()+86400000).date;
  if(!d.date||d.date<firstDay){d.date=firstDay; d.time=''}
  modal.innerHTML=`
   <h2 id="modal-heading">${visit?'Выбрать столик':'Самовывоз'}</h2>
   <p class="location-note">Симферополь, ул. Маршала Жукова, 2</p>
   <form id="reservation" class="${visit?'visit':'takeaway'}">
    ${visit?`<div class="room-side">
      <div id="seating"></div>
      <div class="guests"><strong>Сколько гостей?</strong>
        <div class="qty"><button type="button" id="fewer" aria-label="На одного меньше">${svg('minus')}</button>
          <output id="party" aria-live="polite"></output>
          <button type="button" id="more" aria-label="На одного больше">${svg('plus')}</button>
        </div>
      </div>
      <label class="tick"><input type="checkbox" name="chair" ${d.chair?'checked':''}> Нужен детский стул</label>
    </div>`:''}
    <div class="contact-side">
      <div class="when">
        <label>Дата<input type="date" name="date" min="${firstDay}" max="9999-12-31" required value="${d.date}"></label>
        <label>Время<select name="time" required></select></label>
      </div>
      <p class="hint">Местное время, с 10:00 до 23:00</p>
      <div class="person">
        <label>Имя<input name="name" autocomplete="given-name" maxlength="60" required placeholder="Как к вам обращаться"></label>
        <label>Телефон<input type="tel" name="phone" autocomplete="tel" required maxlength="24" placeholder="+7 (___) ___-__-__"></label>
      </div>
      <label>Пожелания<textarea name="note" maxlength="350" rows="2" placeholder="${visit?'Например, у нас день рождения':'Например, без лука'}"></textarea></label>
      ${cart.size?`<details class="food-check"><summary>Блюда в заказе <strong>${rub(order().total)}</strong></summary>
        ${cartEntries().map(([i,n])=>`<p>${lineLabel(i)} × ${n} <b>${rub(i.price*n)}</b></p>`).join('')}
        <p class="hint">Цены по меню от 01.02.2025. Итог уточнит ресторан.</p>
        <button type="button" data-cart>Изменить заказ</button></details>`:
        '<div class="no-food">Без предзаказа <button type="button" data-reset>Добавить блюда</button></div>'}
      <label class="tick consent"><input name="consent" type="checkbox" required>
        <span>Согласен на обработку имени, телефона и деталей заявки для связи со мной и оформления заказа.</span>
      </label>
      <p class="hint">Отправим заявку администратору ресторана. ${visit?'Бронь действует только после ответа ресторана.':'Дождитесь подтверждения времени выдачи.'}</p>
      <p id="problem" role="alert"></p>
      <button type="submit" class="pill" id="submit-order">Отправить заявку</button>
      <div class="checkout-links">
        <button type="button" ${cart.size?'data-cart':'data-reset'}>${cart.size?'К корзине':'К меню'}</button>
        ${cart.size?`<button type="button" ${visit?'data-takeaway':'data-reserve'}>${visit?'Самовывоз':'Выбрать столик'}</button>`:''}
      </div>
    </div>
   </form>`;
  const form=$('#reservation'), f=form.elements;
  if(visit){
    seatView();
    function adjust(step) {
      d.guests=Math.max(1,Math.min(99,d.guests+step));
      $('#party').value=String(d.guests);
      $('#fewer').disabled=d.guests<=1;
      $('#more').disabled=d.guests>=99;
    }
    $('#fewer').onclick=()=>adjust(-1);
    $('#more').onclick=()=>adjust(1);
    adjust(0);
    f.chair.onchange=()=>d.chair=f.chair.checked;
  }
  function times(){
    const options=hours(d.date);
    f.time.replaceChildren(new Option('Выберите',''),...options.map(t=>new Option(t,t)));
    f.time.value=options.includes(d.time)?d.time:'';
    d.time=f.time.value;
  }
  for(const key of ['name','phone','note']){
    f[key].value=d[key];
    f[key].oninput=()=>{f[key].setCustomValidity(''); d[key]=f[key].value};
  }
  f.date.oninput=()=>{d.date=f.date.value;times()};
  f.time.onchange=()=>d.time=f.time.value;
  times();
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
    <div class="ticket"><strong>${prettyDate(d.date)} · ${d.time}</strong><br>
    ${d.kind==='visit'?seats[d.seat].title+' · Гостей '+d.guests:'Самовывоз'}
    ${d.total?'<br>Предварительно '+rub(d.total):''}</div>
    <p>Дождитесь подтверждения ресторана по телефону. Если планы изменились, сообщите номер заявки администратору.</p>
    <a class="text-link" href="tel:${tel}">${svg('phone')} +7 (978) 680-78-78</a>
    <button class="pill" data-reset>Вернуться к меню</button>`;
  cart.clear(); persist(); countCart(); renderMenu();
  Object.assign(visitDraft,{name:'',phone:'',note:'',date:'',time:'',guests:2,chair:false,seat:'window'});
  show('receipt');
}
dialog.addEventListener('cancel',e=>{if(sending)e.preventDefault()});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-reserve]'))editReservation('visit');
  if(e.target.closest('[data-takeaway]'))editReservation('takeaway');
});
