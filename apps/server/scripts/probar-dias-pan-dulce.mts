/** Los días de los pan dulces, dichos claros (Agus, 26/12). Con un JSON de mensajes, muestra qué cambiaría. */
import { readFileSync } from 'node:fs';
import { aclararDiasPanDulce } from '../src/core/policies/pan-dulce.js';
const HOY = '2026-12-26';
let mal = 0;
const ok = (n: string, c: boolean, v: unknown) => { if (!c) { mal++; console.log('MAL', n, '=>', v); } };
const f = (t: string, an = false, hoy = HOY) => aclararDiasPanDulce([t], hoy, an)?.join('\n---\n') ?? null;
const caro = 'Hoy no nos queda 🫧 pero se pueden encargar para el 29, 30 o 31 de diciembre y los retirás el miércoles 30 de 14 a 21 hs.\n\nCuál te gustaría?';
ok('caro', f(caro) === 'Hoy no nos queda 🫧 pero a partir del martes 29 tendremos pan dulce.\n\nTe gustaría encargar para algún día?', f(caro));
const lista = 'Claro! Se pueden encargar para el 29, 30 o 31 de diciembre 🎄\n\n🍰 Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg $20.000\n\nPara año nuevo se retiran el miércoles 30 de 14 a 21 hs 🫶🏼 Cuál te llama?';
ok('lista', f(lista) === 'Claro! A partir del martes 29 tendremos pan dulce 🎄\n\n🍰 Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg $20.000\n\nTe gustaría encargar para algún día?', f(lista));
ok('año nuevo', /retirar el miércoles 30 de diciembre de 14 a 21 hs\.\n\nCuál/.test(f(caro, true) ?? ''), f(caro, true));
ok('pregunta', f('Para qué día lo querés: martes 29, miércoles 30 o jueves 31?') === null, '');
ok('pregunta 2', f('Lo querés encargar para el 29, 30 o 31?') === null, '');
ok('box', /para el día que necesites \(los pan dulces sueltos, a partir/.test(f('Hoy no hay, pero se encargan para el 29, 30 o 31 de diciembre:\n\n🎁 Box Felices Fiestas ($45.000)') ?? ''), '');
ok('idempotente', f(f(lista)!) === null, '');
ok('el 29', /retirar el miércoles 30 \(de 14 a 21 hs\) o el jueves 31/.test(f(caro, false, '2026-12-29') ?? ''), f(caro, false, '2026-12-29'));
ok('el 31', f(caro, false, '2026-12-31') === null, '');
console.log(mal ? `${mal} MAL` : 'TODO OK');
if (process.argv[2]) {
  let n = 0;
  for (const m of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
    const r = f(m.t);
    console.log(r ? `\n##### CAMBIA ${++n}\n${m.t}\n>>>>>\n${r}` : `\n##### igual: ${m.t.replace(/\n/g, ' / ').slice(0, 260)}`);
  }
}
process.exit(mal ? 1 : 0);
