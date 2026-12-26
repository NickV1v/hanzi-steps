import {escapeText as esc,lessonTasks} from './learning-ui.js';
export const MAP_THEMES=['Сад первых слов','Бамбуковая роща','Вдоль реки','За облаками','Золотые террасы','Город фонарей'];
const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M 11.713 3.383 Q 12 2.8 12.287 3.383 L 14.563 7.997 Q 14.85 8.58 15.493 8.674 L 20.587 9.416 Q 21.23 9.51 20.764 9.964 L 17.076 13.556 Q 16.61 14.01 16.720 14.651 L 17.590 19.719 Q 17.7 20.36 17.125 20.057 L 12.575 17.663 Q 12 17.36 11.425 17.663 L 6.875 20.057 Q 6.3 20.36 6.410 19.719 L 7.280 14.651 Q 7.39 14.01 6.924 13.556 L 3.236 9.964 Q 2.77 9.51 3.413 9.416 L 8.507 8.674 Q 9.15 8.58 9.437 7.997 Z"/></svg>';
const plus='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>';
const check='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 12 4 4L19 6"/></svg>';
export function lessonMap(state,catalog,pack,lessons,selection){
  const stops=lessons.map(l=>({lesson:l,tasks:lessonTasks(state,catalog,pack,l).filter(t=>t.available || t.done)}));
  const current=stops.find(s=>s.tasks.some(t=>!t.done))?.lesson.id;
  const x=i=>[50,66,50,34][i%4],y=i=>84.5+i*260,height=lessons.length*260+24;
  // SVG and HTML share percentage x coordinates and fixed row heights, including across book parts.
  // Connect the edges of lesson circles without drawing through their interiors.
  const path=stops.slice(1).map((_,j)=>{const i=j+1;return `M ${x(i-1)} ${y(i-1)+70} C ${x(i-1)} ${y(i-1)+130}, ${x(i)} ${y(i)-130}, ${x(i)} ${y(i)-70}`;}).join(' ');
  const earned=stops.reduce((n,s)=>n+s.tasks.filter(t=>t.done).length,0),total=stops.reduce((n,s)=>n+s.tasks.length,0);
  return {earned,total,html:`<div class="lesson-landscape"><div class="lesson-map" style="--map-height:${height}px">
    <svg class="map-trail" viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="map-trail-bed" d="${path}"/><path class="map-trail-dashes" d="${path}"/></svg>
    <ol class="map-stops" aria-label="Уроки на карте">${stops.map(({lesson:l,tasks},i)=>{
      const marked=state.completed.includes(l.id),checked=selection?selection.has(l.id):marked,count=tasks.filter(t=>t.done).length;
      // Equal angular steps give equal distances along the same arc for every task.
      const positions=tasks.map((_,index)=>{const angle=(index-(tasks.length-1)/2)*40*Math.PI/180;return {x:70*Math.sin(angle),y:68.5+70*Math.cos(angle)};});
      return `<li class="map-stop ${count===tasks.length && count?'all-stars':''} ${l.id===current?'current':''} ${marked?'marked':''}" data-lesson="${l.id}" style="--stop-x:${x(i)}%;--stop-y:${y(i)-68.5}px">
        <button class="map-lesson" ${l.id===current?'aria-current="step"':''} data-action="lesson" data-id="${l.id}" aria-label="Слова урока ${l.number}" aria-describedby="map-caption-${l.id} map-progress-${l.id}"><span class="map-lesson-word">Урок</span><strong>${l.number}</strong></button>
        <button class="map-mark ${checked?'checked':''}" aria-label="${selection?'Выбрать':marked?'Снять отметку':'Отметить'}: урок ${l.number}" aria-pressed="${checked}" data-action="${selection?'select-lesson':'toggle'}" data-id="${l.id}" title="${selection?'Выбрать урок':marked?'Убрать слова из личного словаря':'Добавить слова в личный словарь'}">${checked?check:plus}</button>
        <p class="map-caption" id="map-caption-${l.id}" title="${esc(l.ru)}">${esc(l.ru)}</p>
        <span class="sr-only" id="map-progress-${l.id}">Заданий завершено: ${count} из ${tasks.length}${marked?'. Отмечен как пройденный':''}</span>
        <div class="map-stars" role="group" aria-label="Задания урока ${l.number}">${tasks.map((t,index)=>{
          const {x:starX,y:starY}=positions[index];
          return `<button style="--star-x:${starX}px;--star-y:${starY}px" class="map-star ${t.done?'earned':''} ${t.active?'started':''}" data-action="route-node" data-node="${t.node}" data-id="${l.id}" ${t.available?'':'disabled'} aria-label="Урок ${l.number}: ${t.label} — ${t.done?'выполнено':t.active?'продолжить':'начать'}" title="${t.label}${t.done?' · выполнено':''}">${star}</button>`;}).join('')}</div>
      </li>`;
    }).join('')}</ol>
  </div></div>`};
}
