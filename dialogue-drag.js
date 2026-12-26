import {tokenRects,animateTokenMoves} from './token-drag.js';

// Pointer events work for mouse, pen and touch. No HTML drag API on mobile.
export function bindDialogueDrag(root,onPlace){
  const abort=new AbortController();let drag=null,ghost=null,hover=null,swallow=false,pending=false;
  const clear=()=>{
    const active=drag;drag=null;ghost?.remove();ghost=null;
    hover?.classList.remove('drop-target');hover=null;
    if(active){active.button.classList.remove('dialogue-drag-source');if(root.hasPointerCapture(active.pointer))root.releasePointerCapture(active.pointer);}
  };
  const target=(x,y)=>[...root.querySelectorAll('[data-slot],.dialogue-bank')].find(el=>{const b=el.getBoundingClientRect();return x>=b.left && x<=b.right && y>=b.top && y<=b.bottom;});
  const cancel=()=>{const before=tokenRects(root);if(drag && ghost)before.set(drag.id,ghost.getBoundingClientRect());swallow=!!drag?.moving;clear();animateTokenMoves(root,before);};
  root.addEventListener('pointerdown',e=>{
    const button=e.target.closest('[data-token]');if(drag || pending || !button || !e.isPrimary || e.button!==0)return;
    swallow=false;drag={button,id:button.dataset.token,pointer:e.pointerId,x:e.clientX,y:e.clientY,moving:false};
  },{signal:abort.signal});
  root.addEventListener('pointermove',e=>{
    if(!drag || pending || e.pointerId!==drag.pointer)return;
    if(!drag.moving && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return;
    if(!drag.moving){
      drag.moving=true;root.setPointerCapture(e.pointerId);
      const box=drag.button.getBoundingClientRect();drag.dx=drag.x-box.left;drag.dy=drag.y-box.top;
      ghost=document.createElement('span');ghost.className='sentence-token token-ghost';ghost.lang='zh';ghost.textContent=drag.button.textContent;ghost.setAttribute('aria-hidden','true');ghost.style.width=box.width+'px';ghost.style.height=box.height+'px';document.body.append(ghost);
      drag.button.classList.add('dialogue-drag-source');
    }
    e.preventDefault();ghost.style.transform=`translate3d(${e.clientX-drag.dx}px,${e.clientY-drag.dy}px,0)`;
    const next=target(e.clientX,e.clientY);if(next!==hover){hover?.classList.remove('drop-target');hover=next;hover?.classList.add('drop-target');}
  },{signal:abort.signal});
  root.addEventListener('pointerup',e=>{
    if(!drag || pending || e.pointerId!==drag.pointer)return;
    if(!drag.moving){clear();return;}
    const drop=target(e.clientX,e.clientY);if(!drop){cancel();return;}
    const before=tokenRects(root);before.set(drag.id,ghost.getBoundingClientRect());
    const id=drag.id,index=drop.dataset.slot===undefined?null:Number(drop.dataset.slot);swallow=true;pending=true;
    Promise.resolve(onPlace(id,index,before)).finally(()=>{pending=false;if(drag){clear();animateTokenMoves(root,before);}});
  },{signal:abort.signal});
  root.addEventListener('pointercancel',cancel,{signal:abort.signal});
  root.addEventListener('lostpointercapture',e=>{if(e.target===root && drag)cancel();},{signal:abort.signal});
  root.addEventListener('keydown',e=>{if(e.key==='Escape' && drag){e.preventDefault();cancel();}},{signal:abort.signal});
  root.addEventListener('click',e=>{if(swallow){swallow=false;e.preventDefault();e.stopPropagation();}},{capture:true,signal:abort.signal});
  return ()=>{abort.abort();clear();};
}
