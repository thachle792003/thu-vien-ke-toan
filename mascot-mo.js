(function () {
'use strict';
if (window.__finhubMo3D) return;
window.__finhubMo3D = true;
var KEY='finhub_mo_collapsed_v1',LAST_PHRASE_KEY='finhub_mo_last_phrase_v1',root,bubble,timer,hoverTimer,lastCard,englishPhrases=[],phraseReady=false,lobbyRequestPending=false;
var lines=['Hello! Have a great day! — Xin chào! Chúc bạn một ngày tốt lành!','You are doing great! — Bạn đang làm rất tốt!','Keep going! — Tiếp tục cố gắng nhé!','Take your time. — Cứ thong thả, không cần vội.'];
function node(tag,cls,html){var el=document.createElement(tag);if(cls)el.className=cls;if(html)el.innerHTML=html;return el;}
function say(message,duration){if(!bubble)return;bubble.textContent=message;bubble.classList.add('show');clearTimeout(timer);if(duration)timer=setTimeout(function(){bubble.classList.remove('show');},duration);}
function isLobbyVisible(){var page=document.getElementById('lobbyPage');return !!page&&!page.classList.contains('hidden')}
function showRandomPhrase(){
 if(!englishPhrases.length){say(lines[Math.floor(Math.random()*lines.length)],10000);return}
 var previous=-1;
 try{previous=Number(localStorage.getItem(LAST_PHRASE_KEY))}catch(_){}
 if(!Number.isInteger(previous)||previous<0||previous>=englishPhrases.length)previous=-1;
 var index;
 if(englishPhrases.length>1&&previous>=0){index=Math.floor(Math.random()*(englishPhrases.length-1));if(index>=previous)index++}
 else{index=Math.floor(Math.random()*englishPhrases.length)}
 var phrase=englishPhrases[index];
 try{localStorage.setItem(LAST_PHRASE_KEY,String(index))}catch(_){}
 say(phrase.sentence+(phrase.meaning?'\n'+phrase.meaning:'')+(phrase.usage?'\n'+phrase.usage:''),10000);
}
var placementFrame=0;
function placeMascot(){
 if(!root)return;
 var slot=document.querySelector('.mascot-slot');
 if(!slot)return;
 if(root.parentElement!==slot)slot.appendChild(root);
 root.style.left='50%';root.style.top='50%';root.style.right='auto';root.style.bottom='auto';
 root.style.transform='translate(-50%,-50%) scale(.43)';
 root.style.transformOrigin='center center';
 root.dataset.position='sidebar-footer';
}
function schedulePlacement(){
 if(placementFrame)return;
 placementFrame=requestAnimationFrame(function(){placementFrame=0;placeMascot()});
}
function init(){
 if(root||!document.body)return;
 var css=String.raw`
#finhub-mo{position:fixed;left:0;top:0;z-index:40;width:92px;height:108px;font-family:Arial,sans-serif;pointer-events:none;isolation:isolate;animation:none;will-change:left,top}
#finhub-mo *{box-sizing:border-box}
#finhub-mo.mo-obstructed{opacity:0!important;visibility:hidden!important;pointer-events:none!important}
#finhub-mo .mo-main{position:absolute;inset:0;width:92px;height:108px;padding:0;border:0;background:transparent;cursor:pointer;pointer-events:auto;filter:drop-shadow(0 8px 7px rgba(25,28,35,.18));transform-origin:50% 82%;transition:transform .2s ease}
#finhub-mo .mo-main:hover{transform:translateY(-4px) scale(1.025)}
#finhub-mo .mo-scene{position:absolute;inset:0;perspective:440px;display:block}
#finhub-mo .mo-cat{position:absolute;inset:0;transform-style:preserve-3d;animation:mo-float 3.2s ease-in-out infinite}
#finhub-mo .mo-shadow{position:absolute;left:20px;bottom:4px;width:54px;height:10px;border-radius:50%;background:rgba(28,31,37,.17);filter:blur(4px)}
#finhub-mo .mo-body{position:absolute;left:22px;bottom:9px;width:49px;height:48px;border-radius:48% 48% 42% 42%;background:radial-gradient(ellipse at 32% 20%,#fffdf6 0 12%,#f4e4c9 42%,#c5a17c 100%);box-shadow:inset -5px -5px 9px rgba(91,62,39,.2),inset 4px 4px 8px rgba(255,255,255,.9),0 5px 8px rgba(69,49,32,.16);transform:translateZ(-5px)}
#finhub-mo .mo-belly{position:absolute;left:11px;bottom:2px;width:28px;height:32px;border-radius:50%;background:radial-gradient(ellipse at 35% 25%,#fffef9,#e9d6b9);box-shadow:inset -2px -3px 5px rgba(110,78,49,.12)}
#finhub-mo .mo-tail{position:absolute;right:9px;bottom:24px;width:28px;height:13px;border:5px solid #b98e69;border-left-color:#f0dec2;border-bottom-color:#d7b894;border-radius:14px 16px 16px 14px;transform:rotate(-28deg);box-shadow:inset 0 2px 2px rgba(255,255,255,.65),0 2px 3px rgba(65,43,25,.15);transform-origin:5px 50%;animation:mo-tail 2.8s ease-in-out infinite}
#finhub-mo .mo-paw-front{position:absolute;bottom:8px;width:19px;height:14px;border-radius:50%;background:linear-gradient(145deg,#fff8e9,#d9bd99);box-shadow:inset -2px -2px 3px rgba(105,76,49,.2),0 2px 3px rgba(64,43,25,.13)}
#finhub-mo .mo-paw-front.left{left:22px}#finhub-mo .mo-paw-front.right{right:17px}
#finhub-mo .mo-head{position:absolute;left:12px;top:14px;width:68px;height:62px;border-radius:48% 48% 46% 46%;background:radial-gradient(ellipse at 32% 22%,#fffef9 0 13%,#f6e8d0 48%,#c9a47f 100%);box-shadow:inset -6px -7px 10px rgba(93,63,39,.2),inset 5px 5px 9px rgba(255,255,255,.95),0 5px 8px rgba(64,45,29,.2);transform:translateZ(18px);transition:transform .2s}
#finhub-mo .mo-ear{position:absolute;top:-9px;width:25px;height:31px;background:linear-gradient(145deg,#fff9eb,#d8b894);border-radius:7px 17px 5px 15px;box-shadow:inset -3px -3px 5px rgba(99,67,41,.2),inset 2px 2px 4px #fff;z-index:-1}
#finhub-mo .mo-ear:after{content:"";position:absolute;left:6px;top:8px;width:12px;height:16px;background:linear-gradient(145deg,#dca9a0,#b97873);clip-path:polygon(50% 0,100% 100%,0 100%);opacity:.85}
#finhub-mo .mo-ear.left{left:4px;transform:rotate(-19deg)}#finhub-mo .mo-ear.right{right:4px;transform:rotate(19deg) scaleX(-1)}
#finhub-mo .mo-patch{position:absolute;right:1px;top:1px;width:29px;height:27px;border-radius:55% 45% 60% 35%;background:radial-gradient(circle at 30% 25%,#cda581,#936b50);box-shadow:inset -2px -2px 4px rgba(54,36,24,.2);transform:rotate(18deg)}
#finhub-mo .mo-patch-two{position:absolute;left:0;bottom:5px;width:20px;height:18px;border-radius:55% 40% 50% 45%;background:linear-gradient(135deg,#9ca4a1,#66716f);opacity:.9}
#finhub-mo .mo-eye{position:absolute;top:27px;width:8px;height:10px;border-radius:50%;background:radial-gradient(circle at 35% 25%,#fff 0 12%,#3e3832 24% 100%);box-shadow:0 1px 2px rgba(0,0,0,.2)}
#finhub-mo .mo-eye i{position:absolute;right:1px;top:1px;display:block;width:3px;height:3px;border-radius:50%;background:#fff;box-shadow:0 0 1px #fff}
#finhub-mo .mo-eye.left{left:19px}#finhub-mo .mo-eye.right{right:18px}
#finhub-mo .mo-glasses{position:absolute;top:24px;left:11px;width:46px;height:17px;display:flex;justify-content:space-between;pointer-events:none}
#finhub-mo .mo-glasses i{display:block;width:18px;height:16px;border:2px solid rgba(91,75,61,.82);border-radius:50%;box-shadow:inset 1px 1px 2px rgba(255,255,255,.55),0 1px 2px rgba(54,42,32,.15)}
#finhub-mo .mo-glasses:after{content:"";position:absolute;left:19px;top:7px;width:8px;border-top:2px solid rgba(91,75,61,.82)}
#finhub-mo .mo-cheek{position:absolute;top:40px;width:12px;height:7px;border-radius:50%;background:rgba(225,145,137,.42);filter:blur(1px)}#finhub-mo .mo-cheek.left{left:8px}#finhub-mo .mo-cheek.right{right:8px}
#finhub-mo .mo-nose{position:absolute;left:31px;top:41px;width:7px;height:5px;border-radius:50% 50% 60% 60%;background:linear-gradient(145deg,#d99591,#a95f60);box-shadow:inset 1px 1px 1px rgba(255,255,255,.6)}
#finhub-mo .mo-mouth{position:absolute;left:29px;top:46px;width:12px;height:7px;border-bottom:1.5px solid #806457;border-radius:0 0 50% 50%}
#finhub-mo .mo-whisker{position:absolute;top:42px;width:15px;height:1px;background:rgba(126,105,87,.6)}#finhub-mo .mo-whisker.l1{left:-1px;transform:rotate(9deg)}#finhub-mo .mo-whisker.l2{left:0;top:47px;transform:rotate(-8deg)}#finhub-mo .mo-whisker.r1{right:-1px;transform:rotate(-9deg)}#finhub-mo .mo-whisker.r2{right:0;top:47px;transform:rotate(8deg)}
#finhub-mo .mo-scarf{position:absolute;left:19px;bottom:-4px;width:31px;height:9px;border-radius:5px;background:linear-gradient(90deg,#1769aa,#55a9d8 50%,#14578e);box-shadow:inset 0 2px 2px rgba(255,255,255,.45),0 2px 3px rgba(35,55,72,.2);transform:translateZ(3px)}
#finhub-mo .mo-bubble{position:absolute;left:0;right:auto;bottom:112px;width:max-content;max-width:280px;padding:12px 15px;border:1px solid #e1e6eb;border-radius:14px;background:#fff;color:#30343b;font-size:15px;line-height:1.5;white-space:pre-line;box-shadow:0 6px 22px rgba(22,29,38,.17);opacity:0;visibility:hidden;transform:translateY(6px);transition:opacity .16s,transform .16s;pointer-events:none;overflow-wrap:anywhere}
#finhub-mo .mo-bubble:after{content:"";position:absolute;right:19px;bottom:-6px;width:10px;height:10px;background:#fff;border-right:1px solid #e1e6eb;border-bottom:1px solid #e1e6eb;transform:rotate(45deg)}
#finhub-mo .mo-bubble.show{opacity:1;visibility:visible;transform:translateY(0)}
#finhub-mo .mo-close{position:absolute;right:0;top:4px;width:19px;height:19px;min-width:19px;padding:0;border:1px solid #d7dce2;border-radius:50%;background:#fff;color:#58616d;font-size:14px;line-height:16px;cursor:pointer;pointer-events:auto;box-shadow:0 2px 5px rgba(0,0,0,.12)}
#finhub-mo .mo-paw-button{display:none;position:absolute;right:2px;bottom:2px;width:40px;height:40px;padding:6px;border:1px solid #e4d4c2;border-radius:50%;background:linear-gradient(145deg,#fffdf8,#e9d8c3);color:#89694e;box-shadow:0 3px 9px rgba(0,0,0,.16);place-items:center;cursor:pointer;pointer-events:auto}
#finhub-mo.collapsed{width:44px;height:44px}#finhub-mo.collapsed .mo-main,#finhub-mo.collapsed .mo-close,#finhub-mo.collapsed .mo-bubble{display:none}#finhub-mo.collapsed .mo-paw-button{display:grid}
#finhub-mo .mo-main.jump .mo-cat{animation:mo-jump .55s ease}#finhub-mo .mo-main.wink .mo-eye.right{transform:scaleY(.14)}
@keyframes mo-roam{0%,100%{translate:0 0}50%{translate:5px 0}}
@keyframes mo-float{0%,100%{transform:translateY(0) rotateX(0)}50%{transform:translateY(-2px) rotateX(2deg)}}
@keyframes mo-tail{0%,100%{transform:rotate(-28deg)}50%{transform:rotate(7deg)}}
@keyframes mo-jump{0%,100%{transform:translateY(0) rotate(0)}30%{transform:translateY(-13px) rotate(-5deg)}65%{transform:translateY(1px) rotate(4deg)}}

/* Mèo đen: lông than đen bóng, mắt hổ phách và tai hồng */
#finhub-mo .mo-body{background:radial-gradient(ellipse at 30% 18%,#62636a 0 5%,#292b31 38%,#111318 100%);box-shadow:inset -5px -5px 9px rgba(0,0,0,.48),inset 4px 4px 8px rgba(255,255,255,.16),0 5px 8px rgba(0,0,0,.28)}
#finhub-mo .mo-belly{background:radial-gradient(ellipse at 35% 25%,#777980,#41434a 68%,#292b31);box-shadow:inset -2px -3px 5px rgba(0,0,0,.3)}
#finhub-mo .mo-tail{border-color:#202228;border-left-color:#555861;border-bottom-color:#30333a;box-shadow:inset 0 2px 2px rgba(255,255,255,.16),0 2px 3px rgba(0,0,0,.25)}
#finhub-mo .mo-paw-front{background:linear-gradient(145deg,#555861,#202228);box-shadow:inset -2px -2px 3px rgba(0,0,0,.35),0 2px 3px rgba(0,0,0,.22)}
#finhub-mo .mo-head{background:radial-gradient(ellipse at 31% 20%,#65666e 0 4%,#303239 42%,#111318 100%);box-shadow:inset -6px -7px 10px rgba(0,0,0,.5),inset 5px 5px 9px rgba(255,255,255,.17),0 5px 8px rgba(0,0,0,.3)}
#finhub-mo .mo-ear{background:linear-gradient(145deg,#555861,#17191e);box-shadow:inset -3px -3px 5px rgba(0,0,0,.38),inset 2px 2px 4px rgba(255,255,255,.15)}
#finhub-mo .mo-ear:after{background:linear-gradient(145deg,#e8a6ad,#ad6878)}
#finhub-mo .mo-patch,#finhub-mo .mo-patch-two{display:none}
#finhub-mo .mo-eye{background:radial-gradient(circle at 35% 25%,#fff 0 10%,#f5c75e 24% 54%,#8b541b 76% 100%);box-shadow:0 0 5px rgba(255,193,75,.25)}
#finhub-mo .mo-glasses i{border-color:rgba(210,181,119,.95);box-shadow:inset 1px 1px 2px rgba(255,255,255,.25),0 1px 2px rgba(0,0,0,.4)}
#finhub-mo .mo-glasses:after{border-color:rgba(210,181,119,.95)}
#finhub-mo .mo-whisker{background:rgba(205,207,214,.62)}
@media(max-width:600px){#finhub-mo .mo-bubble{bottom:105px;max-width:205px}}
@media(prefers-reduced-motion:reduce){#finhub-mo *,#finhub-mo *:before{animation:none!important;transition:none!important}}
`;
 document.head.appendChild(node('style',null,css+'\n'+"\n/* Mèo Mỡ phiên bản sáng: lông kem, mảng cam mật ong, mắt hổ phách */\n#finhub-mo .mo-body{background:radial-gradient(ellipse at 30% 18%,#fffdf8 0 8%,#f7e9d3 43%,#d9ad79 100%);box-shadow:inset -5px -5px 9px rgba(91,62,39,.16),inset 4px 4px 8px rgba(255,255,255,.95),0 5px 8px rgba(69,49,32,.13)}\n#finhub-mo .mo-belly{background:radial-gradient(ellipse at 35% 25%,#fffef9,#f1dfc4);box-shadow:inset -2px -3px 5px rgba(110,78,49,.1)}\n#finhub-mo .mo-tail{border-color:#e7a44e;border-left-color:#fff0d9;border-bottom-color:#f3c47f;box-shadow:inset 0 2px 2px rgba(255,255,255,.7),0 2px 3px rgba(65,43,25,.13)}\n#finhub-mo .mo-paw-front{background:linear-gradient(145deg,#fffdf6,#f0d8b6);box-shadow:inset -2px -2px 3px rgba(105,76,49,.12),0 2px 3px rgba(64,43,25,.1)}\n#finhub-mo .mo-head{background:radial-gradient(ellipse at 31% 20%,#fffefa 0 12%,#f8e8cf 48%,#d6a875 100%);box-shadow:inset -6px -7px 10px rgba(93,63,39,.14),inset 5px 5px 9px rgba(255,255,255,.98),0 5px 8px rgba(64,45,29,.14)}\n#finhub-mo .mo-ear{background:linear-gradient(145deg,#fff9eb,#e8bf8e);box-shadow:inset -3px -3px 5px rgba(99,67,41,.12),inset 2px 2px 4px #fff}\n#finhub-mo .mo-ear:after{background:linear-gradient(145deg,#f3b4ae,#d77e78)}\n#finhub-mo .mo-patch{display:block;background:radial-gradient(circle at 30% 25%,#f6c16e,#df8b35);box-shadow:inset -2px -2px 4px rgba(110,65,22,.12)}\n#finhub-mo .mo-patch-two{display:block;background:linear-gradient(135deg,#eeb35d,#cf7d32);opacity:.95}\n#finhub-mo .mo-eye{background:radial-gradient(circle at 35% 25%,#fff 0 12%,#4b3828 24% 100%)}\n#finhub-mo .mo-glasses{display:none}\n#finhub-mo .mo-whisker{background:rgba(133,101,72,.55)}\n#finhub-mo .mo-scarf{background:linear-gradient(90deg,#e96b58,#f19a79 50%,#cf5145)}\n#finhub-mo .mo-main{filter:drop-shadow(0 7px 8px rgba(112,75,38,.2))}\n#finhub-mo .mo-main:hover{transform:translateY(-5px) scale(1.05)}\n#finhub-mo .mo-bubble{border-color:#eadcc8;box-shadow:0 8px 24px rgba(93,67,39,.16);font-family:\"Be Vietnam Pro\",Arial,sans-serif}\n"));
 lobbyRequestPending=isLobbyVisible();
window.addEventListener('finhub:lobby-enter',function(){lobbyRequestPending=true;if(phraseReady&&isLobbyVisible()){lobbyRequestPending=false;showRandomPhrase()}});
fetch('./data/daily-english.json').then(function(r){if(!r.ok)throw Error('English phrases unavailable');return r.json()}).then(function(d){englishPhrases=Array.isArray(d.phrases)?d.phrases.filter(function(p){return p&&p.sentence}):[];phraseReady=englishPhrases.length>0;if(lobbyRequestPending&&isLobbyVisible()){lobbyRequestPending=false;showRandomPhrase()}}).catch(function(){});
 root=node('div');root.id='finhub-mo';
 var art='<span class="mo-scene" aria-hidden="true"><span class="mo-shadow"></span><span class="mo-cat"><span class="mo-tail"></span><span class="mo-body"><span class="mo-belly"></span></span><span class="mo-paw-front left"></span><span class="mo-paw-front right"></span><span class="mo-head"><span class="mo-ear left"></span><span class="mo-ear right"></span><span class="mo-patch"></span><span class="mo-patch-two"></span><span class="mo-eye left"><i class="mo-pupil"></i></span><span class="mo-eye right"><i class="mo-pupil"></i></span><span class="mo-glasses"><i></i><i></i></span><span class="mo-cheek left"></span><span class="mo-cheek right"></span><span class="mo-nose"></span><span class="mo-mouth"></span><span class="mo-whisker l1"></span><span class="mo-whisker l2"></span><span class="mo-whisker r1"></span><span class="mo-whisker r2"></span><span class="mo-scarf"></span></span></span></span>';
 var main=node('button','mo-main',art);main.type='button';main.setAttribute('aria-label','Mèo Mỡ 3D – nhấn để nhận một câu tiếng Anh ngẫu nhiên');main.title='Nhấn để tương tác với Mèo Mỡ';
 bubble=node('div','mo-bubble');bubble.setAttribute('role','status');bubble.setAttribute('aria-live','polite');
 var close=node('button','mo-close','×');close.type='button';close.setAttribute('aria-label','Thu gọn Mèo Mỡ');
 var paw=node('button','mo-paw-button','<svg viewBox="0 0 28 28" width="25" height="25" aria-hidden="true"><ellipse cx="14" cy="18" rx="7" ry="5.5" fill="currentColor"/><ellipse cx="6.5" cy="10" rx="3" ry="4" fill="currentColor"/><ellipse cx="13" cy="6.5" rx="3" ry="4" fill="currentColor"/><ellipse cx="20" cy="7.5" rx="3" ry="4" fill="currentColor"/><ellipse cx="24" cy="13" rx="2.5" ry="3.5" fill="currentColor"/></svg>');paw.type='button';paw.setAttribute('aria-label','Mở Mèo Mỡ');
 root.append(bubble,main,close,paw);var slot=document.querySelector('.mascot-slot');(slot||document.body).appendChild(root);
 try{if(localStorage.getItem(KEY)==='1')root.classList.add('collapsed')}catch(_){}
 main.addEventListener('click',function(){main.classList.remove('jump','wink');void main.offsetWidth;main.classList.add('jump','wink');setTimeout(function(){main.classList.remove('wink')},450);showRandomPhrase()});
 close.addEventListener('click',function(e){e.stopPropagation();root.classList.add('collapsed');try{localStorage.setItem(KEY,'1')}catch(_){}});
 paw.addEventListener('click',function(){root.classList.remove('collapsed');try{localStorage.setItem(KEY,'0')}catch(_){}showRandomPhrase()});
 document.addEventListener('pointermove',function(e){if(!main||root.classList.contains('collapsed'))return;var r=main.getBoundingClientRect(),dx=Math.max(-1.4,Math.min(1.4,(e.clientX-r.left-r.width/2)/95)),dy=Math.max(-1.2,Math.min(1.2,(e.clientY-r.top-r.height*.42)/95));main.querySelectorAll('.mo-pupil').forEach(function(p){p.style.transform='translate('+dx.toFixed(2)+'px,'+dy.toFixed(2)+'px)'})},{passive:true});
 var search=document.getElementById('searchInput');if(search){search.addEventListener('focus',function(){main.querySelector('.mo-head').style.transform='translateZ(18px) rotate(-3deg)'});search.addEventListener('blur',function(){main.querySelector('.mo-head').style.transform=''})}
 document.addEventListener('pointerover',function(e){var card=e.target.closest&&e.target.closest('.tool-entry');if(!card||card===lastCard||root.classList.contains('collapsed'))return;clearTimeout(hoverTimer);lastCard=card;hoverTimer=setTimeout(function(){var name=card.querySelector('.tool-name-toggle'),desc=card.querySelector('.tool-short-desc');if(name)say(name.textContent.trim()+(desc&&desc.textContent.trim()?' — '+desc.textContent.trim():''),2500)},180)},true);
 document.addEventListener('pointerout',function(e){if(e.target.closest&&e.target.closest('.tool-entry')&&!(e.relatedTarget&&e.relatedTarget.closest&&e.relatedTarget.closest('.tool-entry'))){clearTimeout(hoverTimer);lastCard=null;bubble.classList.remove('show')}},true);
 placeMascot();
 window.addEventListener('resize',schedulePlacement,{passive:true});
 window.addEventListener('scroll',schedulePlacement,{passive:true,capture:true});
 if(window.MutationObserver){var observer=new MutationObserver(function(records){if(records.some(function(record){return !root.contains(record.target)}))schedulePlacement()});observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']});}
 if(window.ResizeObserver){var resizeObserver=new ResizeObserver(schedulePlacement);resizeObserver.observe(document.body);}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();