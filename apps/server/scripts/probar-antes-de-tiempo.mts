/** Los tres errores del 27/12: pan dulce antes del 29, un precio para todos, "para el 23". Con dos JSON (mensajes, catálogo) recorre charlas reales. */
import { readFileSync } from 'node:fs';
import { corregirAntesDeTiempo, diaQueDioElLocal, ofreceAntesDeTiempo } from '../src/core/policies/antes-de-tiempo.js';
import { corregirPreciosPanDulce } from '../src/core/policies/pan-dulce.js';
import { ofreceFechaPasada } from '../src/core/policies/anio-nuevo.js';
const HOY = '2026-12-27';
let mal = 0;
const ok = (n: string, c: boolean, v: unknown = '') => { if (!c) { mal++; console.log('MAL', n, '=>', v); } };
const m = (quien: 'in' | 'bot' | 'local', text: string) => ({ direction: quien === 'in' ? 'in' : 'out', author: quien === 'bot' ? 'bot' : 'human', text });
const yanet = [m('in', '[imagen]'), m('in', 'Hola quiero encargar para mañana a la tarde dos de esos'), m('local', 'buenas! como estas? para el martes podrias encargar amor'), m('in', 'A la mañana ?')];
const dijo = 'Claro, a la mañana no hay problema! Pasás cuando quieras entre las 8 y las 13:30 del lunes 28 🙌🏼\n\nDe cuál sabor querés los dos?';
ok('yanet', ofreceAntesDeTiempo(dijo, yanet, HOY)?.desde === '2026-12-29', ofreceAntesDeTiempo(dijo, yanet, HOY));
ok('yanet corregido', !ofreceAntesDeTiempo(corregirAntesDeTiempo(dijo, yanet, HOY), yanet, HOY), corregirAntesDeTiempo(dijo, yanet, HOY));
ok('martes bien', ofreceAntesDeTiempo('Pasás el martes 29 entre las 8 y las 13:30 🙌🏼', yanet, HOY) === null);
ok('pan dulce mañana', !!ofreceAntesDeTiempo('Te lo dejamos listo para mañana!', [m('in', 'Quiero un pan dulce')], HOY));
ok('box mañana', ofreceAntesDeTiempo('El Box Felices Fiestas queda listo para mañana!', [m('in', 'Quiero un pan dulce')], HOY) === null);
ok('box de antes', ofreceAntesDeTiempo('Queda listo para mañana!', [m('in', 'pan dulce?'), m('in', 'mejor el box popurri')], HOY) === null);
ok('niega', ofreceAntesDeTiempo('Para mañana no podemos encargar pan dulce', [], HOY) === null);
ok('local pregunta', diaQueDioElLocal([m('local', 'lo podes retirar para el martes?')], HOY) === null);
ok('23', !!ofreceFechaPasada('Apenas me mandés el comprobante queda anotado para el 23 🫶🏼', HOY));
ok('23 de enero', ofreceFechaPasada('Queda anotado para el 23 de enero', HOY) === null);
ok('23 ya paso', ofreceFechaPasada('Uy, el 23 ya pasó 🙈', HOY) === null);
const P = [['Kinder', 35000, 20000], ['relleno de Nutella y Ferrero', 35000, 20000], ['relleno de dulce de leche y garrapiñadas', 32000, 18000]].flatMap(([n, a, b]) => [{ name: `Pan dulce ${n} 1/2 kg`, price: a as number }, { name: `Pan dulce ${n} 1/4 kg`, price: b as number }]);
const guada = 'Los pan dulces van a estar disponibles a partir del martes 29. Vienen en dos tamaños:\n\n🥖 1/2 kg $35.000 · 1/4 kg $20.000\n\nLos tenemos en tres sabores:\n- Pan dulce Kinder\n- Pan dulce relleno de Nutella y Ferrero\n- Pan dulce relleno de dulce de leche y garrapiñadas';
const g = corregirPreciosPanDulce(guada, P) ?? '';
ok('guada', g.includes('1/4 kg $20.000 (el de dulce de leche y garrapiñadas: 1/2 kg $32.000 · 1/4 kg $18.000)'), g);
ok('guada una vez', corregirPreciosPanDulce(g, P) === null, corregirPreciosPanDulce(g, P));
ok('sabor mal', corregirPreciosPanDulce('Pan dulce relleno de dulce de leche y garrapiñadas: 1/2 kg $35.000 · 1/4 kg $20.000', P)?.endsWith('1/2 kg $32.000 · 1/4 kg $18.000') === true);
ok('sabor bien', corregirPreciosPanDulce('Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg $20.000\nPan dulce de dulce de leche: 1/2 kg $32.000 · 1/4 kg $18.000', P) === null);
for (const t of ['Son 2 pan dulces de dulce de leche y garrapiñadas de 1/4 kg = $36.000', 'Dos pan dulces Kinder de 1/4 kg son $40.000 en total.', 'Los 2 pan dulces de Nutella y Ferrero de 1/2 kg serían $70.000.']) ok('cuenta', corregirPreciosPanDulce(t, P) === null, corregirPreciosPanDulce(t, P));
ok('precio antes', corregirPreciosPanDulce('Pan dulce Kinder — $20.000 (1/4 kg) o $35.000 (1/2 kg)\nPan dulce de dulce de leche — $18.000 (1/4 kg) o $32.000 (1/2 kg)', P) === null);
console.log(mal ? `${mal} MAL` : 'TODO OK');
if (process.argv[2]) {
  type M = { t: string; c: string; h: string; d: string; a: string };
  const todos: M[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const prods = JSON.parse(readFileSync(process.argv[3]!, 'utf8')).map((p: { price: string }) => ({ ...p, price: Number(p.price) }));
  const charlas = new Map<string, M[]>();
  let n = 0;
  for (const x of todos) {
    const previa = charlas.get(x.c) ?? [];
    if (x.d === 'out' && x.a === 'bot') {
      n++;
      const hoy = x.h.slice(0, 10);
      const a = ofreceAntesDeTiempo(x.t, previa.map((y) => ({ direction: y.d, author: y.a, text: y.t })), hoy);
      // Hasta el 24/12 los pan dulces se encargaban para cualquier día.
      if (a && (hoy >= '2026-12-24' || !a.panDulce)) console.log(`\n[ANTES] ${x.h} ${x.c} dijo ${a.dijo} desde ${a.desde} ${a.panDulce ? 'PAN' : 'LOCAL'}\n   ${a.oracion}\n   previo: ${previa.slice(-4).map((y) => `${y.d}/${y.a}: ${y.t.slice(0, 110)}`).join(' | ').replace(/\n/g, ' / ')}`);
      const p = corregirPreciosPanDulce(x.t, prods);
      if (p) console.log(`\n[PRECIO] ${x.h} ${x.c}\n   ${x.t.replace(/\n/g, ' / ').slice(0, 500)}\n   >>> ${p.replace(/\n/g, ' / ').slice(0, 600)}`);
      const f = ofreceFechaPasada(x.t, hoy);
      if (f) console.log(`\n[PASADA] ${x.h} ${x.c}: ${f}`);
    }
    previa.push(x);
    charlas.set(x.c, previa);
  }
  console.log(`\n${n} mensajes del bot`);
}
process.exit(mal ? 1 : 0);
