// Original schematic drawings. Mnemonics are memory aids, not etymology.
const AIDS = {
  '木': {label:'Дерево: ствол и ветви',path:'M32 55V17M32 38L17 27M32 31L45 21M25 56H39M13 28Q5 14 19 10Q27 0 35 9Q52 2 54 18Q63 32 48 36'},
  '山': {label:'Горные вершины',path:'M4 51L23 12L35 35L44 21L60 51ZM17 24L23 30L28 24'},
  '日': {label:'Солнце',path:'M43 32A11 11 0 1 1 21 32A11 11 0 1 1 43 32M32 5V13M32 51V59M5 32H13M51 32H59M12 12L18 18M46 46L52 52M12 52L18 46M46 18L52 12'},
  '月': {label:'Лунный серп',path:'M43 7C11 4 4 42 28 55C39 61 51 53 56 45C29 50 16 24 43 7Z'},
  '水': {label:'Капля воды',path:'M32 6C26 20 12 30 12 42A20 20 0 0 0 52 42C52 30 38 20 32 6ZM21 40Q19 49 29 52'},
  '火': {label:'Языки пламени',path:'M34 5C40 21 20 25 27 36C35 35 41 29 44 22C66 50 43 62 28 57C4 51 8 33 19 22C17 38 31 30 34 5Z'},
  '人': {label:'Фигура человека',path:'M38 9A5 5 0 1 1 28 9A5 5 0 1 1 38 9M33 16L29 35L17 56M29 35L45 55M31 24L16 33M31 24L47 30'},
  '田': {label:'Поле, разделённое на участки',path:'M8 12H56V53H8ZM32 12V53M8 32H56M12 17L26 27M37 37L51 48M37 17L51 27M12 37L26 48'},
};
export function visualAids(hanzi) {
  return [...new Set([...hanzi])].filter(c=>AIDS[c]).slice(0,2).map(character=>({character,...AIDS[character]}));
}
