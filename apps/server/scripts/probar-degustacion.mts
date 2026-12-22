/** Casos del Box Degustación (23 o 24 de diciembre, 11 a 16 hs). npx tsx scripts/probar-degustacion.mts */
import {
  corregirHorarioDegustacion,
  fechaValidaDegustacion,
  horaFueraDeDegustacion,
  mensajeConDegustacionMal,
} from '../src/core/policies/box-degustacion.js';
import { corregirHorario23, esBoxDel23, mensajeConHorarioMal23 } from '../src/core/policies/retiro-navidad.js';

let fallas = 0;
const es = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado);
  if (!ok) fallas++;
  console.log(ok ? '✓' : '✗', nombre, ok ? '' : `→ ${JSON.stringify(real)}`);
};

es('fecha 23', fechaValidaDegustacion('2026-12-23'), true);
es('fecha 24', fechaValidaDegustacion('2026-12-24'), true);
es('fecha 22', fechaValidaDegustacion('2026-12-22'), false);
es('hora 11 a 16', horaFueraDeDegustacion('11:00 a 16:00'), false);
es('hora 14', horaFueraDeDegustacion('14'), false);
es('hora 18', horaFueraDeDegustacion('18:00'), true);
es('hora a la tarde', horaFueraDeDegustacion('a la tarde'), true);
es('es box del 23 (desde el 21/12)', esBoxDel23({ name: 'Box Degustación', category: 'Navidad y Año Nuevo' }), true);
es('felices sigue siendo del 23', esBoxDel23({ name: 'Box Felices Fiestas', category: 'Navidad y Año Nuevo' }), true);

es('bien', mensajeConDegustacionMal('El Box Degustación sale $48.000 y se retira el 23 o el 24 de diciembre de 11 a 16 hs.', true), []);
es('bien con días', mensajeConDegustacionMal('Lo podés retirar el miércoles 23 o el jueves 24 de 11 a 16 hs 🎄', true), []);
es('otro día', mensajeConDegustacionMal('Tu Box Degustación quedó para el lunes 21 de diciembre.', true).length > 0, true);
es('el 24 a las 18: la guarda del 24 lo frena', mensajeConHorarioMal23('Lo retirás el 24 de diciembre a las 18 hs.'), true);
es('hoy', mensajeConDegustacionMal('El Box Degustación lo podés retirar hoy mismo.', true).length > 0, true);
es('precio no es hora', mensajeConDegustacionMal('El Box Degustación sale $48.000.', true), []);
es('otra charla, hora de otra cosa', mensajeConDegustacionMal('Abrimos a las 9 hs.', false), []);
es('explica que no', mensajeConDegustacionMal('Las 18 hs ya no se puede, es de 11 a 16 hs.', true), []);
es('compara con los otros', mensajeConDegustacionMal('El Box Degustación es de 11 a 16 hs, distinto al de los otros box que son de 14 a 21.', false), []);
es('corrige hora del 24', corregirHorario23('Lo retirás el 24 de diciembre a las 18 hs.'), 'Lo retirás el 24 de diciembre de 11 a 16 hs.');
es('el 23 de 11 a 16 ahora está mal', mensajeConHorarioMal23('El Box Degustación se retira el 23 de diciembre de 11 a 16 hs.'), true);
es('el 23 de 14 a 21 y el 24 de 11 a 16 está bien', mensajeConHorarioMal23('Se retira el 23 de diciembre de 14 a 21 hs o el 24 de diciembre de 11 a 16 hs.'), false);
es('el 24 de 11 a 16 está bien', mensajeConHorarioMal23('El jueves 24 lo retirás de 11 a 16 hs.'), false);
es('el 23 a las 18 está bien', mensajeConHorarioMal23('El Degustación lo retirás el 23 de diciembre a las 18 hs.'), false);
es('el Degustación a las 18 del 23 no lo frena su guarda', mensajeConDegustacionMal('El Degustación lo retirás el 23 de diciembre a las 18 hs.', true).length, 0);
es('corrige hora del 23', corregirHorario23('Lo retirás el 23 de diciembre a las 10 hs.'), 'Lo retirás el 23 de diciembre de 14 a 21 hs.');
es('el felices a las 10 sigue mal', mensajeConHorarioMal23('El Box Felices Fiestas lo retirás el 23 de diciembre a las 10 hs.'), true);

console.log(fallas ? `\n${fallas} fallas` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
