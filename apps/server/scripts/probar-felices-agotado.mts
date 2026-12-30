/**
 * El Box Felices Fiestas se agotó (Agus, 30/12): no se ofrece ni se encarga.
 *
 *   npx tsx scripts/probar-felices-agotado.mts [mensajes.json productos.json]
 */
import { readFileSync } from 'node:fs';
import { agotadosQueNombra, fraseDeAgotado, preguntaPopurri, yaLoCompro } from '../src/core/policies/box-popurri.js';
import { niegaElPopurri } from '../src/core/policies/anio-nuevo.js';
import { fotosDeBoxQueFaltan } from '../src/core/policies/fotos-de-box.js';
import { seAgoto, seEncargaProducto } from '../src/core/policies/rules.js';
import type { Order, Product } from '../src/core/types/domain.js';

let mal = 0;
const ver = (bien: boolean, que: string) => {
  if (!bien) mal++;
  console.log(`  ${bien ? '✓' : '✗ MAL'} ${que}`);
};
const p = (name: string, price: number, availableToday: boolean) =>
  ({ id: name, name, price, availableToday, category: 'Navidad y Año Nuevo', imageUrl: name }) as Product;
const ff = p('Box Felices Fiestas', 45000, false);
const cat = [ff, p('Box Popurrí Navideño', 30000, true), p('Box Degustación', 48000, true), p('Box Papá Noel', 25000, false), p('Pan dulce Kinder 1/2 kg', 35000, true)];
const n = (t: string, c = cat) => agotadosQueNombra(t, c).map((x) => x.name).join();

ver(seAgoto(ff) && !seEncargaProducto(ff), 'apagado: agotado y no se encarga');
ver(!seAgoto(p('Box Felices Fiestas', 45000, true)), 'si lo prenden en el panel, vuelve');
for (const t of [
  'Sí, claro! El Box Felices Fiestas se puede encargar para mañana (jueves 31).',
  'El Box Felices Fiestas es $45.000.\n\nPara confirmarlo te paso el alias: miskapedidos',
  'El Box Felices Fiestas hoy no nos queda, pero se encargan para el día que necesites.',
  'Hoy no nos queda el Box Felices Fiestas, pero lo podés encargar.',
  'Querés el Felices Fiestas o el Popurrí Navideño?',
  '- Box Felices Fiestas $45.000 (mini pan dulces)\n- Box Popurrí Navideño $30.000',
]) ver(n(t) === 'Box Felices Fiestas', `frena: ${t.replace(/\n/g, ' / ').slice(0, 90)}`);
for (const t of [
  'El Box Felices Fiestas se agotó 🙈 pero podés encargar el Popurrí Navideño',
  'El Box Popurrí Navideño viene en la caja de "Felices Fiestas" y sale $30.000',
  'Felices fiestas! Te esperamos 🎄',
  'Que tengas unas felices fiestas 🥰',
  fraseDeAgotado('Box Felices Fiestas', cat),
  fraseDeAgotado('Box Papá Noel', cat),
]) ver(n(t) === '', `pasa: ${t.replace(/\n/g, ' / ').slice(0, 90)}`);
ver(n('Te paso el Box Papá Noel a $25.000') === 'Box Papá Noel', 'el Papá Noel sigue igual');
for (const [t, x] of [
  ['El Box Felices Fiestas se agotó 🙈 pero te puedo ofrecer el Box Popurrí Navideño ($30.000)', false],
  [fraseDeAgotado('Box Felices Fiestas', cat), false],
  ['El Box Popurrí Navideño se agotó 🙈 pero te ofrezco el Degustación', true],
  ['Se agotó el Box Popurrí Navideño 🙈', true],
] as const) ver((niegaElPopurri(t, cat, '2026-12-30') !== null) === x, `${x ? 'niega' : 'no niega'} el Popurrí: ${t.slice(0, 60)}`);
const o = (x: Partial<Order>) => ({ status: 'entregado', paid: 45000, deliveryDate: '2026-12-31', items: [{ productId: ff.id, description: ff.name }], ...x }) as unknown as Order;
ver(yaLoCompro([o({})], ff, '2026-12-30'), 'el que ya lo pagó para el 31 no se toca');
ver(!yaLoCompro([o({ status: 'borrador', paid: 0 })], ff, '2026-12-30'), 'un borrador sin pagar no cuenta');
ver(!yaLoCompro([o({ status: 'cancelado', paid: 0 })], ff, '2026-12-30') && !yaLoCompro([o({ deliveryDate: '2026-12-23' })], ff, '2026-12-30'), 'ni uno cancelado ni el que ya retiró');
const fotos = fotosDeBoxQueFaltan({ textos: ['Te paso las opciones 🎁'], fotosDelTurno: 0, products: cat, history: [{ direction: 'in', text: 'qué box te queda?', contentKind: 'text', author: 'human' }] as never, hayPedido: false, hoy: '2026-12-30' }).map((x) => x.name);
ver(fotos.join() === 'Box Popurrí Navideño,Box Degustación,Pan dulce Kinder 1/2 kg', `las fotos salen sin ese: ${fotos.join(', ')}`);

console.log('\nCon el Popurrí Navideño y las cookies también apagados (12:58)');
const off = [ff, p('Box Popurrí Navideño', 30000, false), p('Box Degustación', 48000, true), p('Box Papá Noel', 25000, false), p('Box cookies edición navideña', 22000, false), { ...p('Box popurrí desayuno', 36000, true), category: 'desayunos' }];
ver(seAgoto(off[1]!) && !seEncargaProducto(off[1]!) && seAgoto(off[4]!) && !seAgoto(off[2]!) && !seAgoto(off[5]!), 'apagado = agotado; el Degustación y el de desayuno siguen');
ver(seAgoto(p('Box Degustación', 48000, false)), 'si apagan el Degustación, se frena solo');
for (const [t, x] of [
  ['Para mañana sí! Querés encargar el Box Popurrí Navideño para mañana a ese horario?', 'Box Popurrí Navideño'],
  ['Tu Box Popurrí Navideño quedó encargado 🎄 Lo podés retirar el jueves 31', 'Box Popurrí Navideño'],
  ['El Box Felices Fiestas se agotó 🙈 pero podés encargar el Box Popurrí Navideño ($30.000)', 'Box Popurrí Navideño'],
  ['El Box Popurrí Navideño hoy no nos queda, pero lo podés encargar para el día que necesites', 'Box Popurrí Navideño'],
  ['El Box Popurrí Navideño hoy no nos queda, pero se encargan para otro día. El Box Degustación sale $48.000', 'Box Popurrí Navideño'],
  ['2 Box Popurrí Navideño 🎄\n\nCada uno sale $30.000', 'Box Popurrí Navideño'],
  ['El Box cookies edición navideña sale $22.000', 'Box cookies edición navideña'],
  ['El Box Popurrí Navideño se agotó 🙈 pero te puedo ofrecer el Box Degustación ($48.000)', ''],
  ['El Box Popurrí Navideño no nos queda, pero podés encargar el Box Degustación', ''],
  ['El Box Popurrí Navideño y el Felices Fiestas se agotaron 🙈', ''],
  ['Box popurrí desayuno - $36.000', ''],
  ['El Box Degustación ($48.000) trae 16 porciones', ''],
  [fraseDeAgotado('Box Popurrí Navideño', off), ''],
  [preguntaPopurri(off) ?? 'x', ''],
] as const) ver(n(t, off) === x, `${x ? 'frena' : 'pasa'}: ${t.replace(/\n/g, ' / ').slice(0, 90)}${n(t, off) === x ? '' : ' → ' + n(t, off)}`);
ver(niegaElPopurri('El Box Popurrí Navideño se agotó 🙈', off, '2026-12-30') === null, 'decir que el Popurrí se agotó está bien');
console.log('\n' + fraseDeAgotado('Box Popurrí Navideño', off) + '\n\n' + preguntaPopurri(off));

const [arch, prods] = process.argv.slice(2);
if (arch && prods) {
  const j = JSON.parse(readFileSync(arch, 'utf8')) as { a: string; t: string | null }[];
  const productos = (JSON.parse(readFileSync(prods, 'utf8').trim().split('\n')[0]) as Product[]).map((x) => (/felices/i.test(x.name) ? { ...x, availableToday: false } : x));
  const bot = j.filter((x) => x.a === 'bot' && x.t && /felices fiestas/i.test(x.t) && !x.t.startsWith('[imagen]'));
  const marcados = bot.filter((x) => agotadosQueNombra(x.t!, productos).some((q) => /Felices/.test(q.name)));
  console.log(`\n${bot.length} mensajes lo nombran, ${marcados.length} lo venden. Los que pasan:`);
  const pasan = [...new Set(bot.filter((x) => !marcados.includes(x)).map((x) => x.t!.split('\n').filter((l) => /felices fiestas/i.test(l)).join(' / ').slice(0, 170)))];
  console.log(pasan.length, 'distintos'); for (const t of pasan.slice(0, 45)) console.log('  -', t);
}
console.log(mal ? `\n${mal} MAL\n` : '\nTODO OK\n');
process.exit(mal ? 1 : 0);
