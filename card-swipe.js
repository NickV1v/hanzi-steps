// Animate only compositor properties; batch pointer updates once per frame.
export function bindCardSwipe(card, {canMove, onMove, onPreview}) {
  const events=new AbortController(), motion=matchMedia('(prefers-reduced-motion: reduce)');
  const deck=card.closest('.card-deck'), underneath=[deck.querySelector('.stack-preview'),deck.querySelector('.stack-far')];
  let drag=null,busy=false,disposed=false,blockClick=false,frame=0,width=card.clientWidth,previewStep=1;
  let animations=[];
  const listen=(type,handler,options={})=>card.addEventListener(type,handler,{...options,signal:events.signal});
  const pose=x=>`translate3d(${x}px,0,0) rotate(${Math.max(-9,Math.min(9,x/40))}deg)`;
  const layerPose=(depth,progress)=>`translate3d(0,${(depth-progress)*18}px,0) scale(${1-(depth-progress)*.045})`;
  function preview(step){if(step!==previewStep){previewStep=step;onPreview?.(step);}}
  function paint(){
    frame=0;if(!drag || motion.matches)return;
    const step=drag.dx<0?1:-1,allowed=canMove(step),x=allowed?drag.dx:drag.dx*.12;
    if(allowed)preview(step);
    const progress=allowed?Math.min(1,Math.abs(x)/(width*.75)):0;
    card.style.transform=pose(x);
    underneath.forEach((layer,i)=>{layer.style.transform=layerPose(i+1,progress);});
  }
  function release(){
    const id=drag?.id;drag=null;
    if(id!==undefined && card.hasPointerCapture(id))card.releasePointerCapture(id);
    card.classList.remove('dragging');
    cancelAnimationFrame(frame);frame=0;
  }
  function clear(){
    animations.forEach(a=>a.cancel());animations=[];
    card.style.transform='';underneath.forEach(layer=>{layer.style.transform='';});
  }
  async function settle(step=0){
    if(busy)return;
    if(frame){cancelAnimationFrame(frame);paint();}
    if(step && !canMove(step))step=0;
    if(step)preview(step);
    busy=true;release();
    if(!motion.matches){
      const duration=step?300:260,easing=step?'cubic-bezier(.22,.7,.25,1)':'cubic-bezier(.2,.85,.25,1)';
      const fly=step?-step*(innerWidth/2+width):0;
      animations=[card,...underneath].map((el,i)=>el.animate([
        {transform:getComputedStyle(el).transform},
        {transform:i===0?(step?pose(fly):'none'):layerPose(i,step?1:0)}
      ],{duration,easing,fill:'forwards'}));
      await Promise.all(animations.map(a=>a.finished.catch(()=>{})));
    }
    if(disposed || !card.isConnected)return;
    // Keep the preview in its final pose until the next card replaces it.
    if(step)onMove(step);
    if(!disposed){clear();busy=false;preview(1);}
  }
  // A trackpad/wheel over the deck must not scroll the card or its page.
  deck.addEventListener('wheel',event=>{if(!event.ctrlKey)event.preventDefault();},{passive:false,signal:events.signal});
  listen('pointerdown',event=>{
    if(!event.isPrimary){if(drag)void settle();return;}
    if(busy || event.button!==0)return;
    blockClick=false;
    if(event.target.closest('button,a,input,textarea,select,summary'))return;
    width=card.clientWidth;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,axis:null,dx:0};
    card.setPointerCapture(event.pointerId);
  });
  listen('pointermove',event=>{
    if(!drag || event.pointerId!==drag.id)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.axis){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
      if(Math.abs(dy)>=Math.abs(dx)){release();return;}
      drag.axis='x';blockClick=true;card.classList.add('dragging');
    }
    drag.dx=dx;
    if(!frame)frame=requestAnimationFrame(paint);
  });
  listen('pointerup',event=>{
    if(!drag || event.pointerId!==drag.id)return;
    const {axis,dx}=drag,threshold=Math.max(48,Math.min(96,width*.22));
    if(!axis){release();return;}
    void settle(Math.abs(dx)>=threshold?(dx<0?1:-1):0);
  });
  listen('pointercancel',()=>{if(drag)void settle();});
  listen('lostpointercapture',()=>{if(drag)void settle();});
  listen('click',event=>{if(blockClick){event.preventDefault();event.stopPropagation();}},{capture:true});
  listen('keydown',event=>{
    if(event.target!==card || event.altKey || event.ctrlKey || event.metaKey || event.repeat)return;
    if(event.key==='ArrowLeft' || event.key==='ArrowRight'){
      event.preventDefault();void settle(event.key==='ArrowLeft'?1:-1);
    }
  });
  return ()=>{disposed=true;release();clear();events.abort();};
}
