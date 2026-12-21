'use strict';
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const svg = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const photo = id => 'assets/'+id+'.jpg';
const rub = n => n.toLocaleString('ru-RU')+' ₽';
const tel = '+79786807878';
const normalize = s => s.toLowerCase().replaceAll('ё','е').replace(/[^a-zа-я0-9]+/g,' ').trim();
const items = [];
const categories = ['Популярное'];
let section = "";
for (const row of menuData.trim().split('\n')) {
  if (row.startsWith('##')) {
    section=row.slice(2);
    continue;
  }
  if (row.startsWith('#')) {
    section='';
    categories.push(row.slice(1));
    continue;
  }
  const [name,price,desc='',sourcePhoto,rank,img] = row.split('|');
  const group = categories.at(-1);
  items.push({id:items.length,group,section,name,price:Number(price),desc,img,sourcePhoto,rank:Number(rank),
    key:group+'|'+name,search:normalize([group,section,name,desc].join(' '))});
}
const byKey = new Map(items.map(item=>[item.key,item]));
// Only reconstruct variations from known product and topping IDs.
const variants = new Map();
function pizzaVariant(base, codes) {
  if(!codes.length) return base;
  const key=base.key+'|'+codes.join(',');
  if(!byKey.has(key)) {
    const toppings=codes.map(code=>extras[code]);
    const item={...base,key,id:'pizza-'+variants.size,base,
      desc:base.desc, additions:toppings.map(t=>t[0]).join(', '),
      price:base.price+toppings.reduce((sum,t)=>sum+t[1],0)};
    byKey.set(key,item);
    variants.set(item.id,item);
  }
  return byKey.get(key);
}
function restoreProduct(key) {
  if(byKey.has(key))return true;
  if(typeof key!=='string')return false;
  const [group,name,selection]=key.split('|');
  const base=byKey.get(group+'|'+name);
  if(!base||group!=='Пицца'||!selection)return false;
  const codes=Object.keys(extras).filter(code=>selection.split(',').includes(code));
  return pizzaVariant(base,codes).key===key;
}
function dishPhoto(item,kind) {
  return `<img class="${kind}" src="dishes/${item.img}.webp" alt="${item.name} — иллюстрация" loading="lazy" decoding="async">`;
}
function sourceImage(item) {
  const img=item.sourcePhoto;
  if(img.startsWith('tg')){
    return `<span class="dish-crop ${img}" role="img" aria-label="${item.name}, фото из меню" style="background-image:url(${photo(img)})"></span>`;
  }
  return `<img src="${photo(img)}" alt="${item.name}, фото из Яндекс Карт">`;
}
const storageKey = 'pizzatoria-v1';
let cart = new Map(), saved = new Set();
try {
  const data = JSON.parse(localStorage.getItem(storageKey));
  if (data) {
    // Bread used to be grouped with sides. Keep existing baskets and favorites.
    const migrate=key=>byKey.has(key)?key:key.replace(/^Гарниры[|]/,'Хлеб|');
    cart = new Map(data.cart.map(([key,n])=>[migrate(key),n]).filter(([key,count])=>restoreProduct(key)&&Number.isInteger(count)&&count>0&&count<=99));
    saved = new Set(data.saved.map(migrate).filter(key=>byKey.has(key)));
  }
} catch {}
function persist() {
  try {
    localStorage.setItem(storageKey,JSON.stringify({cart:[...cart],saved:[...saved]}));
  } catch {}
}
function countCart() {
  const n = [...cart.values()].reduce((a,b)=>a+b,0);
  $('#count').textContent = n;
  $('#cart').setAttribute('aria-label','Корзина, товаров: '+n);
}
let subcategory='', category = 0, mode='', comment='', page=0, gallery=[];
const search = $('input[type=search]');
const modal = $('#modal');
const dialog = $('dialog');
const nav = $('nav');
const toggle = $('.toggle');
function closeNav(){
  nav.classList.remove('open');
  toggle.setAttribute('aria-expanded','false');
  toggle.innerHTML=svg('bars');
}
toggle.onclick=()=>{
  if(nav.classList.contains('open'))return closeNav();
  nav.classList.add('open');
  toggle.setAttribute('aria-expanded','true');
  toggle.innerHTML=svg('close');
};
document.addEventListener('click',e=>{if(!e.composedPath().includes(toggle))closeNav()});
const slides=$$('.slide');
let current=0;
function selectSlide(n) {
  current=(n+slides.length)%slides.length;
  slides.forEach((s,i)=>{
    s.classList.toggle('active',i===current);
    s.setAttribute('aria-hidden',i!==current);
    $('.dots').children[i].setAttribute('aria-current',i===current);
  });
}
slides.forEach((slide,i)=>{
  const button=document.createElement('button');
  button.setAttribute('aria-label',slide.alt);
  button.onclick=()=>selectSlide(i);
  $('.dots').append(button);
});
selectSlide(0);
$('.slider-controls .prev').onclick=()=>selectSlide(current-1);
$('.slider-controls .next').onclick=()=>selectSlide(current+1);
function swipe(el,move) {
  let start;
  el.addEventListener('touchstart',e=>{start=e.touches[0]},{passive:true});
  el.addEventListener('touchend',e=>{
    if(!start||e.changedTouches.length!==1)return;
    const dx=e.changedTouches[0].clientX-start.clientX, dy=e.changedTouches[0].clientY-start.clientY;
    if(Math.abs(dx)>55&&Math.abs(dx)>2*Math.abs(dy))move(dx<0?1:-1);
  });
}
swipe($('.hero'),d=>selectSlide(current+d));
swipe(dialog,d=>{if(mode==='gallery')changePhoto(d)});

const tabs = $('.categories');
const filters = $('.subcategories');
const icons = {'Популярное':'flame','Пицца':'pizza','Паста':'pasta','Салаты':'salad','Закуски':'snacks','Горячее':'hot','Супы':'soup','Гарниры':'fries','Хлеб':'bread','Детское':'kids','Десерты':'dessert','Напитки':'drink'};
categories.forEach((name,i)=>{
  const b=document.createElement('button');
  b.innerHTML=svg(icons[name])+name;
  b.onclick=()=>chooseCategory(i);
  tabs.append(b);
});
function chooseCategory(i) {
  subcategory='';
  category=i;
  search.value='';
  renderMenu();
  if($('#results').getBoundingClientRect().top>window.innerHeight-180) {
    tabs.scrollIntoView({block:'start'});
  }
}
function showFilters(group) {
  const options=[...new Set(group.map(i=>i.section).filter(Boolean))];
  filters.replaceChildren();
  if(options.length<2)return;
  for(const name of ['',...options]){
    const b=document.createElement('button');
    b.textContent=name||'Все';
    b.setAttribute('aria-pressed',name===subcategory);
    b.onclick=()=>{
      subcategory=name;
      const index=[...filters.children].indexOf(b);
      renderMenu();
      filters.children[index].focus({preventScroll:true});
    };
    filters.append(b);
  }
}
search.addEventListener('input',renderMenu);
$('.favorites').onclick=()=>chooseCategory(category===-1?0:-1);
function quantity(item) {
  const n=cart.get(item.key)||0;
  if (!n) return '<button class="circle add" data-change="1" aria-label="Добавить в корзину: '+item.name+'">'+svg('plus')+'</button>';
  return '<div class="qty"><button data-change="-1" aria-label="Уменьшить количество: '+item.name+'">'+svg('minus')+'</button><span>'+n+'</span><button data-change="1" aria-label="Увеличить количество: '+item.name+'" '+(n===99?'disabled':'')+'>'+svg('plus')+'</button></div>';
}
function product(item) {
  const {name,price,desc,id,key}=item;
  return `<article class="card" data-id="${id}">
    <button class="photo" data-detail aria-label="Подробнее: ${name}">${dishPhoto(item,'food')}</button>
    <button class="description" data-detail><h3>${name}</h3>${item.group==='Пицца'?'<span class="customize">30 см · Выбрать добавки</span>':''}${desc?'<p>'+desc+'</p>':''}</button>
    <button class="circle save" aria-label="В избранное: ${name}" aria-pressed="${saved.has(key)}">${svg('heart')}</button>
    <div class="actions"><span class="price">${rub(price)}</span><div class="control">${quantity(item)}</div></div>
  </article>`;
}
function renderMenu() {
  const query=normalize(search.value);
  const favorite=category===-1&&!query;
  $('.favorites').setAttribute('aria-pressed',favorite);
  [...tabs.children].forEach((b,i)=>b.setAttribute('aria-pressed',!query&&category===i));
  let selection;
  if(query) selection=items.filter(item=>query.split(' ').every(q=>item.search.includes(q)));
  else if(favorite) selection=items.filter(item=>saved.has(item.key));
  else if(!category) selection=items.filter(item=>item.rank).sort((a,b)=>a.rank-b.rank);
  else selection=items.filter(item=>item.group===categories[category]);
  showFilters(category>0&&!query?selection:[]);
  if(category>0&&!query&&subcategory)selection=selection.filter(item=>item.section===subcategory);
  const title=query?'Результаты поиска':favorite?'Избранное':categories[category];
  let html=category===0&&!query?'':`<div class="section-title"><h3>${title}</h3><span>${selection.length}</span></div>`;
  if(selection.length)html+='<div class="grid">'+selection.map(product).join('')+'</div>';
  if(!selection.length)html+='<div class="empty"><h3>'+(favorite?'Сохраняйте любимые блюда нажатием на сердце':'Блюд не найдено')+'</h3><button class="pill" data-reset>Вернуться к меню</button></div>';
  $('#results').innerHTML=html;
}
function change(item,delta) {
  const n=Math.min(99,(cart.get(item.key)||0)+delta);
  if(n>0)cart.set(item.key,n);
  else cart.delete(item.key);
  persist();
  countCart();
  const control=$('#results [data-id="'+item.id+'"] .control');
  if(control)control.innerHTML=quantity(item);
  if(mode==='cart')renderCart();
  if(mode==='detail'){
    updateDetail(item);
    dialog.scrollTop=dialog.scrollHeight;
  }
}
function show(next) {
  mode=next;
  dialog.classList.toggle('gallery',mode==='gallery');
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
dialog.addEventListener('close',()=>{mode='';modal.innerHTML=''});
$('.close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
});
function updateDetail(item) {
  const panel=$('.detail');
  panel.dataset.id=item.id;
  $('.detail .price').textContent=rub(item.price);
  $('.detail .control').innerHTML=cart.has(item.key)?quantity(item):'<button class="pill" data-change="1">В корзину '+svg('plus')+'</button>';
  $('#go-cart').hidden=!cart.has(item.key);
}
function renderDetail(item) {
  const {name,desc,group}=item;
  const pizza=group==='Пицца';
  const options=pizza?`<details class="toppings">
    <summary>Добавки к пицце <span></span></summary>
    <div class="options">${Object.entries(extras).map(([code,[title,cost]])=>
      `<label><input type="checkbox" value="${code}">${title}<b>+${rub(cost)}</b></label>`).join('')}</div>
    </details>`:'';
  modal.innerHTML=`<div class="detail-photo">${dishPhoto(item,'illustration')}</div>
    <div class="photo-caption"><span>ИИ-иллюстрация</span>
      ${item.sourcePhoto?'<button type="button" class="view-source">Посмотреть фото</button>':''}
    </div>
    <h2 id="modal-heading">${name}</h2><p class="small">${group}${pizza?' · 30 см':''}</p>
    <div class="detail">${desc?'<p>'+desc+'</p>':''}
    <p class="small">Точный состав и наличие аллергенов уточняйте в ресторане.</p>
    ${options}
    <div class="actions"><span class="price"></span><div class="control"></div></div></div>
    <button class="pill" data-cart id="go-cart">Перейти в корзину</button>`;
  if(item.sourcePhoto){
    let original=false;
    $('.view-source').onclick=()=>{
      original=!original;
      $('.detail-photo').innerHTML=original?sourceImage(item):dishPhoto(item,'illustration');
      $('.photo-caption span').textContent=original?(item.sourcePhoto.startsWith('tg')?'Фото из меню':'Фото с Яндекс Карт'):'ИИ-иллюстрация';
      $('.view-source').textContent=original?'К иллюстрации':'Посмотреть фото';
    };
  }
  if(pizza) $('.toppings').ontoggle=()=>{
    if($('.toppings')?.open)dialog.scrollTop=dialog.scrollHeight;
  };
  if(pizza) $('.options').onchange=()=>{
    const codes=$$('.options input:checked').map(el=>el.value);
    const variant=pizzaVariant(item,codes);
    $('.toppings summary span').textContent=codes.length?'+'+rub(variant.price-item.price):'';
    updateDetail(variant);
    dialog.scrollTop=dialog.scrollHeight;
  };
  updateDetail(item);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.hasAttribute('data-reset')){dialog.close();chooseCategory(0);$('#menu').scrollIntoView();return}
  if(b.hasAttribute('data-cart'))return openCart();
  const parent=b.closest('[data-id]');
  if(!parent)return;
  const item=items[parent.dataset.id]||variants.get(parent.dataset.id);
  if(b.hasAttribute('data-change')) {
    const keyboard=e.detail===0;
    const root=dialog.open?modal:$('#results');
    change(item,Number(b.dataset.change));
    if(keyboard){
      const row=root.querySelector('[data-id="'+item.id+'"]');
      (row?.querySelector('[data-change="'+b.dataset.change+'"]')||row?.querySelector('[data-change]')||$('.close')).focus({preventScroll:true});
    }
  } else if(b.hasAttribute('data-detail')) {
    renderDetail(item);show('detail');
  } else if(b.classList.contains('save')) {
    if(saved.has(item.key))saved.delete(item.key);else saved.add(item.key);
    b.setAttribute('aria-pressed',saved.has(item.key));
    if(category===-1&&!search.value)renderMenu();
    persist();
  }
});
function order() {
  let total=0;
  const lines=['Здравствуйте! Хочу заказать с собой в Пиццатории на ул. Маршала Жукова, 2:'];
  for(const [key,n] of cart) {
    const item=byKey.get(key);
    total+=n*item.price;
    lines.push('• '+item.group+' / '+item.name+(item.additions?' (добавки на каждую: '+item.additions+')':'')+' × '+n+' — '+rub(item.price*n));
  }
  lines.push('Предварительно: '+rub(total));
  if(comment.trim())lines.push('Комментарий: '+comment.trim());
  lines.push('Подтвердите, пожалуйста, заказ, сумму и время самовывоза.');
  return {total,message:lines.join('\n')};
}
function syncOrder() {
  $('#send').href='https://wa.me/'+tel.slice(1)+'?text='+encodeURIComponent(order().message);
  if($("#copy"))$("#copy").textContent="Скопировать заказ";else $("#copyFallback").value=order().message;
}
async function copyOrder(){
  const text=order().message;
  try {
    await navigator.clipboard.writeText(text);
    if($("#copy"))$("#copy").textContent='Заказ скопирован';
  }catch{
    const area=document.createElement('textarea');
    area.readOnly=true;area.id="copyFallback";
    area.setAttribute('aria-label','Текст заказа');
    area.value=text;
    $('#copy').replaceWith(area);
    area.select();
    try{document.execCommand('copy')}catch{}
  }
}
function renderCart() {
  const heading='<h2 id="modal-heading">Корзина</h2>';
  if(!cart.size){
    comment='';
    modal.innerHTML=heading+'<div class="empty">'+svg('bag')+'<h3>В корзине пока пусто</h3><p>Добавьте блюда для самовывоза с ул. Маршала Жукова, 2.</p><button class="pill" data-reset>Смотреть меню</button></div>';
    return;
  }
  const scroll=dialog.scrollTop;
  const rows=[...cart].map(([key,n])=>{
    const item=byKey.get(key);
    return `<div class="line" data-id="${item.id}">
    ${dishPhoto(item,'cart-photo')}
    <div class="title"><strong>${item.name}</strong>${item.additions?'<small>+ '+item.additions+'</small>':''}<small>${rub(item.price*n)}</small></div>${quantity(item)}</div>`;
  }).join('');
  modal.innerHTML=heading+`<p class="small">Самовывоз · ул. Маршала Жукова, 2</p>${rows}
  <div class="summary"><span>Предварительно</span><span>${rub(order().total)}</span></div>
  <label>Комментарий к заказу<textarea maxlength="350" rows="2" placeholder="Например, заберу к 18:30"></textarea></label>
  <p class="small">Цены по меню от 01.02.2025. Отправьте готовое сообщение в WhatsApp. Дождитесь ответа ресторана с итоговой суммой и временем самовывоза.</p>
  <a id="send" class="pill send" target="_blank" rel="noopener">Заказать в WhatsApp ${svg('arrow')}</a>
  <div class="links"><button id="copy">Скопировать заказ</button><a href="tel:${tel}">Позвонить в ресторан</a></div>
  <button class="clear">Очистить корзину</button>`;
  const input=$('#modal textarea');
  input.value=comment;
  input.oninput=()=>{comment=input.value;syncOrder()};
  $('#copy').onclick=copyOrder;
  $('.clear').onclick=()=>{
    modal.innerHTML='<h2 id="modal-heading">Очистить корзину?</h2><button class="pill" id="cancel">Оставить блюда</button><button class="text-link" id="confirm">Удалить все блюда</button>';
    $('#cancel').onclick=renderCart;
    $('#confirm').onclick=()=>{cart.clear();persist();renderCart();renderMenu();countCart()};
  };
  syncOrder();
  dialog.scrollTop=scroll;
}
function openCart(){renderCart();show('cart')}
$('#cart').onclick=openCart;
$('#how').onclick=$('#pickup').onclick=()=>{
  modal.innerHTML=`<div class="help"><h2 id="modal-heading">Заказ с собой</h2>
  <p>Выберите блюда, откройте корзину и укажите в комментарии, когда хотите забрать заказ.</p>
  <p>Нажмите «Заказать в WhatsApp» и отправьте сообщение. Ресторан подтвердит наличие, стоимость и время выдачи. Заказ также можно оформить по телефону.</p>
  <p>Симферополь, ул. Маршала Жукова, 2<br>Ежедневно с 10:00 до 23:00</p>
  <a class="text-link" href="tel:${tel}">${svg('phone')} +7 (978) 680-78-78</a>
  <button class="pill" ${cart.size?'data-cart>Открыть корзину':'data-reset>Выбрать блюда'}</button></div>`;
  show('help');
};
function changePhoto(delta){
  page=(page+delta+gallery.length)%gallery.length;
  const [id,title]=gallery[page];
  modal.innerHTML=`<img src="${photo(id)}" alt="${title}">
  <div class="gallery-bar"><button class="circle prev" aria-label="Предыдущее фото">${svg('arrow')}</button>
  <h2 id="modal-heading">${title} · ${page+1}/${gallery.length}</h2><a href="${photo(id)}" target="_blank" rel="noopener">Увеличить</a>
  <button class="circle next" aria-label="Следующее фото">${svg('arrow')}</button></div>`;
  $('#modal .prev').onclick=()=>changePhoto(-1);
  $('#modal .next').onclick=()=>changePhoto(1);
}
function openGallery(data){
  gallery=data;page=0;changePhoto(0);show('gallery');
}
$('.room').onclick=()=>openGallery([[3,'Зал'],[42,'Веранда'],[36,'Веранда'],[41,'Бар'],[97,'Вход']]);
const albumTitles=['Обложка','О кафе','Классическая пицца','Фирменная пицца','Добавки','Холодные закуски','Горячие закуски','Супы','Салаты','Паста','Равиоли и лазанья','Горячие блюда','Детское и гарниры','Десерты','Кофе','Чай и какао','Напитки','Контакты'];
$('#paper').onclick=()=>openGallery(albumTitles.map((title,i)=>['tg'+(165+i),title]));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape')closeNav();
  if(mode==='gallery'&&['ArrowLeft','ArrowRight'].includes(e.key))changePhoto(e.key==='ArrowLeft'?-1:1);
});
countCart();
renderMenu();
