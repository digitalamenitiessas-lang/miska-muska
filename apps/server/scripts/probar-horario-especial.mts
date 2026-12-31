/** El 31/12 abren de 8 a 16 (Agus había dicho 18; el local lo cambió ese día). */
import { avisoHorarioEspecial, corregirHoraEspecial, franjaEspecial, horaFueraDelEspecial } from '../src/core/policies/horario-especial.ts';
import { isOutsideBusinessHours, proximaHoraDePedidos, sePuedenTomarPedidos } from '../src/core/policies/rules.ts';
let mal = 0;
const es = (t: string, a: unknown, b: unknown) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) mal++; console.log(ok ? 'ok ' : 'MAL', t, ok ? '' : JSON.stringify(a)); };
const H = '2026-12-26', D = '2026-12-31';
for (const [t, hoy, x] of [
  ['Lo retirás el jueves 31 de 8:00 a 13:30 o de 16:00 a 21:30', H, true],
  ['Lo retirás el jueves 31 🎄\nDe 8:00 a 13:30 o de 16:00 a 21:30', H, true],
  ['El 31 de diciembre abrimos hasta las 21:30', H, true],
  ['Dale, el 31 a las 19 te espera', H, true],
  ['Te lo llevamos el 31/12 a las 7 de la tarde', H, true],
  ['Hoy abrimos de 8 a 13:30 y de 16 a 21:30', D, true],
  ['Mañana jueves 31 te esperamos a las 20 hs', '2026-12-30', true],
  ['El jueves 31 abrimos de 8 a 16 hs', H, false],
  ['Lo retirás el jueves 31 de 8 a 16 hs', H, true],
  ['El 31 podés pasar a las 9:30', H, true],
  ['El jueves 31 abrimos de 8 a 16. Podés pasar a las 17 hs', H, true],
  ['Lo retirás el jueves 31 de 11 a 16 hs', H, false],
  ['El jueves 31 el local abre de 8 a 16 hs y los pedidos se retiran de 11 a 16', H, false],
  ['Lo retirás el jueves 31 de 11 a 16 hs. El local abre de 8 a 16', H, false],
  ['Te lo llevamos el jueves 31 a las 9:30', H, false],
  ['Hoy podés pasar a las 17 hs', D, true],
  ['Hoy podés pasar a las 15 hs', D, false],
  ['Hoy estamos de 8 a 18 hs de corrido 🫶🏼', D, true],
  ['Estamos hasta las 18 hs!', D, true],
  ['Cerramos a las 18', D, true],
  ['Abrimos de lunes a sábado de 8 a 13:30 y de 16 a 21:30', D, false],
  ['El sábado 2 estamos hasta las 21:30', D, false],
  ['El 31 a las 12:30 podés pasar', H, false],
  ['El 31 no abrimos a las 19, cerramos a las 16', H, false],
  ['Hoy abrimos de 8 a 13:30 y de 16 a 21:30', H, false],
  ['El miércoles 30 de diciembre de 14 a 21 hs', H, false],
  ['Los encargás para el 29, 30 o 31 de diciembre. Si es para año nuevo se retira el 30 de 14 a 21 hs', H, false],
  ['El martes 29, miércoles 30 o jueves 31 de diciembre', H, false],
  ['El Box Degustación sale $48.000, para el jueves 31', H, false],
  ['El jueves 31 de 8 a 16. El miércoles 30 es de 14 a 21 hs', H, false],
  ['Lo retirás el 31 de 11 a 16 hs. El sábado 2 abrimos hasta las 21:30', H, false],
  ['Hoy abrimos hasta las 21:30', '2027-01-02', false],
  // Dos días en la misma oración (29/12).
  ['Los podés encargar para el miércoles 30 (retira de 14 a 21 hs) o el jueves 31 (retira de 14 a 21 hs). Cuál te gusta?', '2026-12-29', true],
  ['Lo retirás el 30 o el 31 de 14 a 21 hs', '2026-12-29', true],
  ['Lo retirás el miércoles 30 de diciembre o el jueves 31 de diciembre de 14:00 a 21:00', '2026-12-29', true],
  ['Podés retirarlo mañana de 14 a 21 hs o el jueves de 8 a 16 hs', '2026-12-29', true],
  ['Retirás hoy de 14 a 21 hs o mañana de 14 a 21 hs', '2026-12-30', true],
  ['El miércoles 30 abrimos hasta las 21:30 y el jueves 31 hasta las 21:30', '2026-12-29', true],
  ['Lo retirás el miércoles 30 de 14 a 21 hs o el jueves 31 de 11 a 16 hs', '2026-12-29', false],
  ['El 31 de 11 a 16 hs, o mañana de 14 a 21 hs', '2026-12-29', false],
  ['El miércoles 30 abrimos de 8 a 13:30 y de 16 a 21:30, y el jueves 31 de 8 a 16 hs. Retirás cuando quieras', '2026-12-29', false],
  ['Se encargan para el 29, 30 o 31 de diciembre y para año nuevo se retira de 14 a 21 hs', '2026-12-29', false],
  ['Se encargan para el 29, 30 o 31 y los retirás el miércoles 30 de 14 a 21 hs', '2026-12-29', false],
  ['Pan dulce $31.000, lo retirás el 30 de 14 a 21 hs', '2026-12-29', false],
  ['Para el 31 no hay a las 19, el 30 sí', '2026-12-29', false],
] as const) {
  es(t.replace(/\n/g, ' / '), horaFueraDelEspecial(t, hoy) !== null, x);
  if (x) { const c = corregirHoraEspecial(t, hoy); console.log('   →', c.replace(/\n/g, ' / ')); es('corregido', horaFueraDelEspecial(c, hoy), null); }
}
es('franjas', ['08:00 a 21:30', '16:00 a 21:30', '19:00', '18:00 a 20:00', '10:30', 'a coordinar'].map((h) => { const f = franjaEspecial(D, h); return f.tarde ? 'TARDE' : f.hora; }), ['08:00 a 16:00', 'TARDE', 'TARDE', 'TARDE', '10:30', 'a coordinar']);
es('franjas de retiro', ['08:00 a 21:30', '08:00 a 18:00', '16:00 a 21:30', '10:00', '11:00', '12:00 a 13:00', '16:00', '17:00'].map((h) => { const f = franjaEspecial(D, h, true); return f.tarde ? 'NO' : f.hora; }), ['11:00 a 16:00', '11:00 a 16:00', 'NO', 'NO', '11:00', '12:00 a 13:00', '16:00', 'NO']);
es('otro día no se toca', franjaEspecial('2026-12-29', '16:00 a 21:30').hora, '16:00 a 21:30');
const s = { openHour: 8, openHourDomingo: 14, closeHour: 22, pedidosDesde: '08:00', pedidosHasta: '21:30' } as never;
const a = (x: string) => new Date(`${x}:00-03:00`);
es('toma pedidos', ['2026-12-31T07:50', '2026-12-31T14:30', '2026-12-31T15:55', '2026-12-31T16:05', '2026-12-30T19:00', '2027-01-02T19:00'].map((x) => sePuedenTomarPedidos(s, a(x))), [false, true, true, false, true, true]);
es('cerrado', ['2026-12-31T15:55', '2026-12-31T16:05', '2026-12-30T19:00'].map((x) => isOutsideBusinessHours(s, a(x))), [false, true, false]);
es('vuelve', proximaHoraDePedidos(s, a('2026-12-31T18:30')), '08:00 del sábado 2/1');
es('aviso', [avisoHorarioEspecial(H) !== null, avisoHorarioEspecial('2027-01-01')], [true, null]);
console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
