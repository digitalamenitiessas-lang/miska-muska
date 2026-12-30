/**
 * El comprobante de un pedido viejo con algo apagado, y un solo precio para
 * varios sabores (30/12).
 *
 *   npx tsx scripts/probar-comprobante-viejo.mts [mensajes.json productos.json]
 */
import { readFileSync } from 'node:fs';
import {
  daElPedidoPorHecho,
  motivoPedidoViejo,
  pagoAlgoAgotado,
  pedidoViejoSinStock,
  respuestaPedidoViejo,
} from '../src/core/policies/comprobante-viejo.js';
import { corregirPreciosDeGrupo, preciosDeGrupoMal } from '../src/core/policies/precios-por-grupo.js';
import type { Order, Product } from '../src/core/types/domain.js';

let mal = 0;
const ver = (bien: boolean, que: string) => {
  if (!bien) mal++;
  console.log(`  ${bien ? '✓' : '✗ MAL'} ${que}`);
};
const p = (name: string, price: number, availableToday = true, category = 'cookies') =>
  ({ id: name, name, price, availableToday, category }) as Product;
const cat = [
  p('Cookie nutella', 5500), p('Cookie nutella y oreo', 5500), p('Cookie ferrero nutella', 5500),
  p('Cookie red velvet', 4500), p('Cookie vainilla con chips', 4500), p('Cookie kinder', 5500),
  p('Mini torta Matilda', 11500), p('Mini torta Chocotorta', 11500),
  p('Muffin pistacho', 5500, true, 'muffins'),
  p('Box Felices Fiestas', 45000, false, 'Navidad y Año Nuevo'),
  p('Torta Matilda 10 porciones', 40000, false, 'tortas'),
];
const orden = (x: Partial<Order>, ids: string[]) =>
  ({ number: 7051, status: 'cancelado', paid: 0, total: 68000, createdAt: '2026-12-21T22:22:00Z', deliveryDate: '2026-12-31', items: ids.map((id) => ({ productId: id })), ...x }) as unknown as Order;
const HOY = '2026-12-30';

console.log('\nPedido viejo');
const v = pedidoViejoSinStock([orden({}, ['Box Felices Fiestas', 'Muffin pistacho'])], cat, HOY);
ver(v?.faltan.join() === 'Box Felices Fiestas', 'el de Fernando: falta el box');
if (v) console.log('     ', motivoPedidoViejo(v));
ver(!pedidoViejoSinStock([orden({}, ['Muffin pistacho'])], cat, HOY), 'si hay todo, sigue normal');
ver(!pedidoViejoSinStock([orden({}, ['Torta Matilda 10 porciones'])], cat, HOY), 'una torta apagada se hace para la fecha');
ver(!pedidoViejoSinStock([orden({ createdAt: '2026-12-30T12:00:00Z' }, ['Box Felices Fiestas'])], cat, HOY), 'el de hoy no es viejo');
ver(!pedidoViejoSinStock([orden({ status: 'listo', paid: 68000 }, ['Box Felices Fiestas'])], cat, HOY), 'el que ya está pago no se toca');
ver(!pedidoViejoSinStock([orden({ createdAt: '2026-12-30T12:00:00Z', number: 9 } as never, ['Muffin pistacho']), orden({}, ['Box Felices Fiestas'])], cat, HOY), 'manda el último pedido de la charla');
ver(daElPedidoPorHecho('Perfecto, tu pedido quedó encargado 🎄\n\nLo retirás el jueves 31 de diciembre'), 'reconoce "quedó encargado"');
ver(daElPedidoPorHecho('Recibido! Ya nos ponemos a armar tu Box'), 'y "nos ponemos a armar"');
const r = pagoAlgoAgotado([orden({ status: 'borrador', createdAt: '2026-12-30T15:50:00Z' }, ['Box Felices Fiestas'])], cat);
ver(r?.faltan.join() === 'Box Felices Fiestas', 'el de Rocío: borrador de hoy, box agotado, mandó el comprobante');
if (r) console.log('     ', motivoPedidoViejo(r));
ver(!pagoAlgoAgotado([orden({ status: 'listo', paid: 45000 }, ['Box Felices Fiestas'])], cat), 'si el local ya lo cobró, no se toca');
ver(!pagoAlgoAgotado([orden({ status: 'borrador' }, ['Muffin pistacho'])], cat), 'un pedido con todo en stock se confirma igual');
ver(![v, r].some((x) => x && daElPedidoPorHecho(respuestaPedidoViejo(x))), 'la respuesta nueva no da nada por hecho');
ver(!daElPedidoPorHecho('Buen día! Recibido 🙌🏼 Te sirve ese horario?'), 'un acuse de recibo pasa');

console.log('\nUn precio para varios');
const fer = '🍪 Cookie (rojo velvet, nutella, nutella y oreo o ferrero nutella) — $4.500 cada una\n🧁 Mini torta (Matilda, Chocotorta) — $11.500 cada una';
const g = preciosDeGrupoMal(fer, cat);
ver(g.map((x) => x.producto).sort().join() === 'Cookie ferrero nutella,Cookie nutella,Cookie nutella y oreo', 'agarra las tres de $5.500 y no la red velvet ni las mini tortas');
console.log('     ', corregirPreciosDeGrupo(fer, cat).split('\n')[0]);
ver(!preciosDeGrupoMal('Cookies de nutella, kinder y ferrero nutella — $5.500 cada una', cat).length, 'grupo con el precio bien');
ver(!preciosDeGrupoMal('Cookies (red velvet, nutella) — $4.500 a $5.500', cat).length, 'un rango no se mira');
ver(!preciosDeGrupoMal('2 cookies (nutella y kinder) $11.000', cat).length, 'una suma no se mira');
ver(!preciosDeGrupoMal('Pote de helado con cookie nutella o kinder $9.500', cat).length, 'el combo con helado no se mira');
ver(!preciosDeGrupoMal('Cookie nutella — $5.500', cat).length, 'una sola la ve el otro control');

const [arch, prods] = process.argv.slice(2);
if (arch && prods) {
  const j = JSON.parse(readFileSync(arch, 'utf8')) as { h: string; a: string; t: string | null }[];
  const productos = JSON.parse(readFileSync(prods, 'utf8').trim().split('\n')[0]) as Product[];
  const bot = j.filter((x) => x.a === 'bot' && x.t);
  let n = 0;
  for (const x of bot) {
    const e = preciosDeGrupoMal(x.t!, productos);
    if (!e.length) continue;
    n++;
    console.log(' $', x.h.slice(0, 11), e.map((q) => `${q.producto} ${q.catalogo}`).join(' | '), '::', x.t!.split('\n')[e[0].linea!].slice(0, 190));
  }
  console.log(`${bot.length} mensajes, ${n} con un precio de grupo mal; dan el pedido por hecho: ${bot.filter((x) => daElPedidoPorHecho(x.t!)).length}`);
}
console.log(mal ? `\n${mal} MAL\n` : '\nTODO OK\n');
process.exit(mal ? 1 : 0);
