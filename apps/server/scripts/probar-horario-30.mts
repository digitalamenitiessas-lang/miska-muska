/** El 30 es de 14 a 21, y el 31, los envíos y los desayunos no se tocan (29/12). */
import { conFechaDeHoy, corregirHorario23, mensajeConHorarioMal23, sinFechaDeHoy } from '../src/core/policies/retiro-navidad.ts';
let mal = 0;
for (const [t, x, hoy = '2026-12-29'] of [
  ['Los podés encargar para el miércoles 30 (retira de 14 a 21 hs) o el jueves 31 (retira de 11 a 16 hs). Cuál te gusta?', false],
  ['El Pan dulce Kinder lo podés encargar para el miércoles 30 de 14 a 21 hs o el jueves 31 de 11 a 16 hs', false],
  ['El jueves 31 de 11 a 16 hs o el miércoles 30 de 14 a 21 hs', false],
  ['Lo retirás el 30 a las 10 hs', true],
  ['El Box Felices Fiestas lo retirás el miércoles 30 a la mañana', true],
  ['Lo retirás el miércoles 30 de 8 a 13:30 o el jueves 31 de 11 a 16 hs', true],
  ['Lo retirás el miércoles 30 o el jueves 31 de 11 a 16 hs', true],
  ['Tu Desayuno Miska Muska quedó encargado para mañana, miércoles 30 de diciembre 🎉\n\nEl envío llega a tu casa de 9:30 a 10 hs el miércoles 30', false],
  ['Listo! Tu Box Requete Feliz quedó encargado para mañana miércoles 30 de 9 a 10 hs 🥰 Lo recibe María', false],
  ['Tu Torta Matilda la retirás el miércoles 30 a las 10 hs', false],
  ['Hoy abrimos hasta las 21:30. El Box Degustación lo retirás el miércoles 30 de diciembre de 14 a 21 hs', false],
  ['El Box Felices Fiestas lo podés retirar hoy hasta las 21:30 o el miércoles 30 de 14 a 21 hs', false],
  ['De 9 a 13 hs podés pasar el miércoles 30 por tu box', true],
  ['El miércoles 30 es de 14 a 21 hs, a la mañana no', false],
  ['El Box Popurrí Navideño sale $30.000 y se retira hoy hasta las 21:30', false],
  ['El Box Felices Fiestas lo retirás hoy de 8 a 13:30', true, '2026-12-30'],
  ['El Box Felices Fiestas lo retirás hoy de 14 a 21 hs o mañana de 11 a 16 hs', false, '2026-12-30'],
] as [string, boolean, string?, string?][]) {
  const m = mensajeConHorarioMal23(conFechaDeHoy(t, hoy));
  const c = sinFechaDeHoy(corregirHorario23(conFechaDeHoy(t, hoy)));
  const ok = m === x && (x ? !mensajeConHorarioMal23(conFechaDeHoy(c, hoy)) : c === t);
  if (!ok) mal++;
  console.log(ok ? 'ok ' : 'MAL', t.replace(/\n/g, ' / '), x || !ok ? `\n   → ${c.replace(/\n/g, ' / ')}` : '');
}
console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
