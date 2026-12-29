/** "Hoy no nos queda" de algo prendido, y precios cruzados entre tamaños (29/12). */
import { niegaLoQueHay } from '../src/core/policies/niega-lo-que-hay.ts';
import { corregirPreciosDeTamano, preciosDeTamanoMal } from '../src/core/policies/precios-por-tamano.ts';

const p = (name: string, price: number, availableToday = true) => ({ id: name, name, price, availableToday, category: 'x' }) as any;
const prods = [
  p('Box Popurrí Navideño', 30000),
  p('Box Felices Fiestas', 45000, false),
  p('Box Degustación', 48000),
  p('Cookie nutella', 5500),
  p('Cookie nutella y oreo', 5500, false),
  p('Mini torta Kinder', 11500),
  p('Chocotorta cuadrada 10 porciones', 45000, false),
  p('Chocotorta cuadrada 20 porciones', 58000, false),
  p('Chocotorta redonda 10 porciones', 43000, false),
  p('Chocotorta redonda 20 porciones', 55000, false),
  p('Torta kinder 10 porciones', 40000, false),
  p('Pan dulce Kinder 1/2 kg', 35000),
  p('Pan dulce Kinder 1/4 kg', 20000),
];
let mal = 0;
const ver = (ok: boolean, t: string, r = '') => {
  if (!ok) mal++;
  console.log(ok ? 'ok ' : 'MAL', t.replace(/\n/g, ' / ').slice(0, 130), r && `→ ${r.replace(/\n/g, ' / ')}`);
};
const bot = (texto: string) => ({ deLaClienta: false, texto });
const ella = (texto: string) => ({ deLaClienta: true, texto });
const melisa = [
  ella('Holii el Box de 30 mil podrías reservar??'),
  bot('Perfecto, es el Box Popurrí Navideño: 2 mini pan dulces rellenos y 2 budines rellenos.'),
  bot('Para qué día lo necesitás?'),
  ella('Retiro más tarde puede ser'),
  bot('Es para hoy o para otro día?'),
  ella('Para hoy'),
  ella('Tenes disponible??'),
];
const NO = 'Hoy no nos queda 🙈 pero lo podés encargar para otro día.';
for (const [t, charla, espera] of [
  [NO, melisa, 'Box Popurrí Navideño'],
  [NO, [...melisa, ella('Y cookie nutella y oreo tenes?')], ''],
  [NO, [...melisa, ella('Y tabletas tenes?')], ''],
  ['Hoy no nos queda el Box Degustación, pero se puede encargar', [], 'Box Degustación'],
  ['El Box Felices Fiestas hoy no nos queda 🙈 pero tengo Box Degustación ($48.000)', melisa, ''],
  ['La cookie nutella y oreo hoy no nos queda', [], ''],
  ['Tenemos la Cookie nutella, la kinder hoy no nos queda', [], ''],
  ['La tableta de chocolate con leche y pistacho, lamentablemente hoy no nos queda 🫣', [bot('Cookie nutella $5.500')], ''],
  ['Uy, la de Oreo hoy no nos queda 🫣', [bot('Mini torta Kinder $11.500')], ''],
  ['Hoy no tenemos lugar para reservas', melisa, ''],
  ['Hoy no hay envío con cadete', melisa, ''],
  ['Sí, hoy tenemos el Box Popurrí Navideño', melisa, ''],
] as [string, any[], string][]) {
  const r = niegaLoQueHay(t, charla, prods).map((x) => x.producto.name).join();
  ver(r === espera, t, r);
}
const cruzada =
  '🍰 Chocotorta cuadrada (10 porciones $43.000 / 20 porciones $55.000)\n🍰 Chocotorta redonda (10 porciones $45.000 / 20 porciones $58.000)';
for (const [t, espera] of [
  [cruzada, cruzada.replace('43.000', 'a').replace('55.000', 'b').replace('45.000', '43.000').replace('58.000', '55.000').replace('a /', '45.000 /').replace('$b)', '$58.000)')],
  ['Pan dulce Kinder:\n1/2 kg $20.000 · 1/4 kg $35.000', 'Pan dulce Kinder:\n1/2 kg $35.000 · 1/4 kg $20.000'],
  ['La chocotorta redonda de 20 porciones sale $58.000', 'La chocotorta redonda de 20 porciones sale $55.000'],
  ['Chocotorta redonda: 10 porciones $43.000 · 20 porciones $55.000\nChocotorta cuadrada: 10 porciones $45.000 · 20 porciones $58.000', ''],
  ['Mini torta kinder $11.500. Torta kinder de 10 porciones $40.000', ''],
  ['Chocotorta redonda de 10 porciones y una vela, total $44.000', ''],
  ['Chocotorta cuadrada con frutillas 10 porciones $47.000', ''],
  ['2 Chocotorta redonda de 10 porciones: $43.000 cada una', ''],
] as [string, string][]) {
  const r = corregirPreciosDeTamano(t, prods);
  ver(r === (espera || t) && !preciosDeTamanoMal(r, prods).length, t, r === t ? '' : r);
}
console.log(mal ? `${mal} MAL` : 'TODO OK');
process.exit(mal ? 1 : 0);
