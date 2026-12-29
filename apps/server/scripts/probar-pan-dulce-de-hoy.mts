/** Desde el 29/12 el pan dulce de hoy lo dice el catálogo; y las promesas y los combos del 29/12. */
import { corregirPanDulceDeHoy, estadoPanDulce, panDulceDeHoyMal, sacarCualquierOtraFecha, sinPanDulceHoy } from '../src/core/policies/pan-dulce.ts';
import { prometeConsultar } from '../src/core/policies/promesas.ts';
import { diceQueNoHayCombos, sacarNoHayCombos } from '../src/core/policies/lo-que-dijo-la-clienta.ts';
let mal = 0;
const es = (t: string, a: unknown, b: unknown) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) mal++; console.log(ok ? 'ok ' : 'MAL', t.replace(/\n/g, ' / ').slice(0, 150), ok ? '' : JSON.stringify(a)); };
const cat = (n: boolean, k: boolean, d: boolean) => [
  ['Pan dulce relleno de Nutella y Ferrero 1/2 kg', n], ['Pan dulce relleno de Nutella y Ferrero 1/4 kg', n],
  ['Pan dulce Kinder 1/2 kg', k], ['Pan dulce Kinder 1/4 kg', k],
  ['Pan dulce relleno de dulce de leche y garrapiñadas 1/2 kg', d], ['Budín relleno de Nutella y Ferrero', true],
].map(([name, availableToday]) => ({ name: name as string, availableToday: availableToday as boolean }));
const NADA = cat(false, false, false), SIN_KINDER = cat(true, false, true), TODO = cat(true, true, true);
const D = '2026-12-29', M = '2026-12-30', J = '2026-12-31';
const AGOS = 'Sí! Tenemos pan dulce relleno:\n\n🥜 Pan dulce relleno de Nutella y Ferrero: 1/2 kg $35.000\n🍫 Pan dulce Kinder: 1/2 kg $35.000\n🧁 Pan dulce relleno de dulce de leche y garrapiñadas: 1/2 kg $32.000\n\nPodés retirarlo hoy o encargarlo para cualquier día hasta el 31. Cuál te gusta y para cuándo lo necesitás?';
const PABLO = 'Los pan dulces y el budín de dulce de leche los vamos a tener a partir del martes 29 — podés encargar para ese día, el 30 o el 31 de diciembre, o para cualquier otra fecha que necesites.\n\nCuál te gusta y para cuándo lo querés?';
for (const [t, c, hoy, x] of [
  [AGOS, NADA, D, true], [AGOS, SIN_KINDER, D, true], [AGOS, TODO, D, false],
  [PABLO, NADA, D, true],
  ['A partir del martes 29 tendremos pan dulce. Te gustaría encargar para algún día?', NADA, D, true],
  ['A partir del martes 29 tendremos pan dulce. Te gustaría encargar para algún día?', NADA, '2026-12-28', false],
  ['Para el Pan dulce y los Budines rellenos, a partir de mañana tendremos stock.', SIN_KINDER, D, true],
  ['El pan dulce de Nutella lo podés retirar hoy hasta las 21:30', SIN_KINDER, D, false],
  ['El pan dulce Kinder lo podés retirar hoy hasta las 21:30', SIN_KINDER, D, true],
  ['Sí, hoy tenemos pan dulce relleno de dulce de leche.\n\nLos otros sabores (Nutella y Ferrero, y Kinder) hoy no nos quedan, pero podés encargarlos para el miércoles 30', SIN_KINDER, D, true],
  ['Hoy tenemos pan dulce de Nutella, el Kinder no nos queda', SIN_KINDER, D, false],
  ['El pan dulce de Nutella de 1/4 kg hoy no nos queda', SIN_KINDER, D, false],
  ['El budín relleno de dulce de leche y los Pan dulce Kinder hoy no nos quedan, pero los podés encargar para el miércoles 30', SIN_KINDER, D, false],
  ['Con los pan dulces igual: hoy no quedan, pero los podés encargar para esos mismos días.', SIN_KINDER, D, true],
  ['Hoy no nos quedan pan dulces, pero los podés encargar para el jueves 31', NADA, D, false],
  ['Hoy no nos queda pan dulce Kinder, pero lo podés encargar para mañana', SIN_KINDER, D, false],
  ['El pan dulce Kinder sale $35.000. Para hoy o para encargar?', SIN_KINDER, D, false],
  ['El pan dulce Kinder se encarga para el 30 o el 31. El Box Felices Fiestas lo podés retirar hoy', SIN_KINDER, D, false],
  ['El Box Felices Fiestas trae 3 mini pan dulces rellenos (Nutella, Kinder y dulce de leche). Lo podés retirar hoy', NADA, D, false],
  ['El pan dulce lo retirás el martes 29', TODO, M, true],
  ['Hoy tenemos pan dulce de Nutella y de dulce de leche', SIN_KINDER, J, false],
] as const) {
  es(`${hoy.slice(8)} ${t}`, panDulceDeHoyMal(t, c, hoy) !== null, x);
  if (x) { const n = corregirPanDulceDeHoy(t, c, hoy); console.log('   →', n.replace(/\n/g, ' / ')); es('corregido', panDulceDeHoyMal(n, c, hoy), null); }
}
es('otra fecha', sacarCualquierOtraFecha('El pan dulce se encarga para el 30 o el 31, o para cualquier otra fecha que necesites.', D), 'El pan dulce se encarga para el 30 o el 31.');
es('otra fecha de box', sacarCualquierOtraFecha('El box lo encargás para el 30, el 31 o cualquier otra fecha', D), null);
console.log(sinPanDulceHoy(D), '|', sinPanDulceHoy(M), '|', sinPanDulceHoy(J), '\n', estadoPanDulce(SIN_KINDER, D));
for (const [t, x] of [
  ['Uy, dejame chequear cuál es así no te paso un precio equivocado 🙈 en un ratito te confirmo!', true],
  ['Ahora lo chequeo y en un rato te confirman! 🙌🏼', true],
  ['Cuando mandes el comprobante te confirmo', false],
  ['Perfecto, en qué horario pasás?', false],
] as const) es(t, prometeConsultar(t), x);
for (const [t, x] of [['Uy, combos no armamos 🙈 pero te tengo opciones para postre!', true], ['No armamos combos', true], ['Los box los armamos en el día', false]] as const) {
  es(t, diceQueNoHayCombos(t), x); if (x) console.log('   →', sacarNoHayCombos(t));
}
console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
