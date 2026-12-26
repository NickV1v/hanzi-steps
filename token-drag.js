// One placement operation for pointer, tap and keyboard; motion never changes saved order.
const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
export function tokenRects(root){
  return new Map([...root.querySelectorAll('[data-token]')].map(el=>[el.dataset.token,el.getBoundingClientRect()]));
}
export function animateTokenMoves(root,before){
  const tiles=[...root.querySelectorAll('[data-token]')];
  tiles.forEach(el=>el.getAnimations().forEach(a=>a.cancel()));
  if(reducedMotion())return;
  for(const el of tiles){
    const from=before.get(el.dataset.token),to=el.getBoundingClientRect();
    if(!from || !to.width || el.classList.contains('token-drag-source'))continue;
    const x=from.left-to.left,y=from.top-to.top;
    if(Math.abs(x)+Math.abs(y)<1)continue;
    el.animate([{transform:`translate(${x}px,${y}px)`},{transform:'translate(0,0)'}],{duration:220,easing:'cubic-bezier(.2,.8,.2,1)'});
  }
}
export function showSentenceFeedback(root,correct){
  const area=root.querySelector('.sentence-answer');
  area.classList.toggle('sentence-answer-error',!correct);
  area.classList.toggle('sentence-answer-correct',correct);
  root.querySelector('#sentence-live').textContent=root.classList.contains('dialogue-page')?(correct?'Все пропуски заполнены верно.':'Есть ошибки. Попробуйте поменять слова местами.'):correct?'Порядок слов верный.':'Порядок слов неверный. Попробуйте переставить слова.';
  if(correct || reducedMotion())return;
  for(const el of area.querySelectorAll('[data-token]')){
    el.getAnimations().forEach(a=>a.cancel());
    el.animate([0,-6,5,-4,3,0].map(x=>({transform:`translateX(${x}px)`})),{duration:340,easing:'ease-in-out'});
  }
}
// Hit testing uses final layout, not the animated visual positions of neighbouring tiles.
function layoutRect(el){
  const box=el.getBoundingClientRect(),matrix=new DOMMatrixReadOnly(getComputedStyle(el).transform);
  return {left:box.left-matrix.m41,top:box.top-matrix.m42,right:box.right-matrix.m41,bottom:box.bottom-matrix.m42,width:box.width};
}
export function bindTokenDrag(root,onPlace){
  const abort=new AbortController(),area=root.querySelector('.sentence-answer');
  let drag=null,ghost=null,placeholder=null,swallow=false;
  const clear=()=>{
    const active=drag;drag=null;
    if(active){active.button.classList.remove('token-drag-source');if(root.hasPointerCapture(active.pointer))root.releasePointerCapture(active.pointer);}
    ghost?.remove();placeholder?.remove();area.classList.remove('sentence-drag-active');ghost=null;placeholder=null;drag=null;
  };
  const position=(x,y)=>{
    const box=area.getBoundingClientRect(),before=tokenRects(root);
    if(x<box.left || x>box.right || y<box.top || y>box.bottom){
      if(placeholder.isConnected){placeholder.remove();animateTokenMoves(root,before);}return null;
    }
    if(placeholder.isConnected){const b=placeholder.getBoundingClientRect();if(x>=b.left && x<=b.right && y>=b.top && y<=b.bottom)return drag.index;}
    const buttons=[...area.querySelectorAll('[data-token]')].filter(el=>el!==drag.button);
    let index=buttons.findIndex(el=>{const b=layoutRect(el);return y<b.top || (y<=b.bottom && x<b.left+b.width/2);});
    if(index<0)index=buttons.length;
    if(!placeholder.isConnected || index!==drag.index){
      area.insertBefore(placeholder,buttons[index] || area.querySelector('.punctuation'));
      drag.index=index;animateTokenMoves(root,before);
    }
    return index;
  };
  root.addEventListener('pointerdown',e=>{
    const b=e.target.closest('[data-token]');if(drag || !b || !e.isPrimary || e.button!==0)return;
    swallow=false;
    drag={id:b.dataset.token,pointer:e.pointerId,x:e.clientX,y:e.clientY,button:b,moving:false};
  },{signal:abort.signal});
  root.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.pointer)return;
    if(!drag.moving && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return;
    if(!drag.moving){
      const b=drag.button,box=b.getBoundingClientRect();drag.moving=true;root.setPointerCapture(e.pointerId);
      placeholder=document.createElement('span');placeholder.className='sentence-token token-placeholder';placeholder.textContent=b.textContent;placeholder.lang='zh';placeholder.setAttribute('aria-hidden','true');
      placeholder.style.width=`${box.width}px`;placeholder.style.height=`${box.height}px`;
      ghost=placeholder.cloneNode(true);ghost.className='sentence-token token-ghost';document.body.append(ghost);
      drag.offsetX=drag.x-box.left;drag.offsetY=drag.y-box.top;
      // Preserve the bank's space; an answer tile is replaced by the insertion slot.
      if(area.contains(b)){area.insertBefore(placeholder,b);drag.index=[...area.querySelectorAll('[data-token]')].indexOf(b);}
      b.classList.add('token-drag-source');area.classList.add('sentence-drag-active');
    }
    e.preventDefault();ghost.style.transform=`translate3d(${e.clientX-drag.offsetX}px,${e.clientY-drag.offsetY}px,0)`;
    position(e.clientX,e.clientY);
  },{signal:abort.signal});
  root.addEventListener('pointerup',e=>{
    if(!drag || e.pointerId!==drag.pointer)return;
    const {id,moving}=drag;if(!moving){clear();return;}
    const index=position(e.clientX,e.clientY),before=tokenRects(root);before.set(id,ghost.getBoundingClientRect());swallow=true;
    if(index!==null){
      // Keep the preview in place while the progress lock is acquired.
      Promise.resolve(onPlace(id,index,before)).finally(()=>{if(drag){clear();animateTokenMoves(root,before);}});
    }else{clear();animateTokenMoves(root,before);}
  },{signal:abort.signal});
  const cancel=()=>{
    const before=tokenRects(root);if(drag && ghost)before.set(drag.id,ghost.getBoundingClientRect());
    swallow=Boolean(drag?.moving);clear();animateTokenMoves(root,before);
  };
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && drag){e.preventDefault();cancel();}},{signal:abort.signal});
  root.addEventListener('pointercancel',cancel,{signal:abort.signal});
  root.addEventListener('lostpointercapture',e=>{if(e.target===root && drag?.pointer===e.pointerId && !swallow)cancel();},{signal:abort.signal});
  root.addEventListener('click',e=>{if(swallow){e.preventDefault();e.stopPropagation();swallow=false;}},{capture:true,signal:abort.signal});
  root.addEventListener('keydown',e=>{
    const b=e.target.closest('[data-token]');if(!b || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const answer=[...area.querySelectorAll('[data-token]')],i=answer.indexOf(b);if(i<0)return;e.preventDefault();
    onPlace(b.dataset.token,e.key==='Home'?0:e.key==='End'?answer.length-1:Math.max(0,Math.min(answer.length-1,i+(e.key==='ArrowLeft'?-1:1))));
  },{signal:abort.signal});
  return ()=>{abort.abort();clear();root.querySelectorAll('[data-token]').forEach(el=>el.getAnimations().forEach(a=>a.cancel()));};
}
