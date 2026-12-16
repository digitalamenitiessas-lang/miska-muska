/**
 * La guarda de precios que corrige (`preciosMalEnLista`), con casos fijos y, si
 * se le pasa, contra un volcado {msgs:[{c,t,x}], prods:[{name,price,category,availableToday}]}.
 *
 * Ojo con el volcado: los precios del catálogo son los de HOY, y un mensaje de
 * hace un mes pudo estar bien con el precio de ese momento. Cada aviso se mira.
 *
 *   npx tsx scripts/probar-precios-mal.mts [volcado.json]
 */
import { readFileSync } from 'node:fs';
import { corregirPreciosMal, preciosMalEnLista } from '../src/core/policies/precios.js';
import { corregirTotal } from '../src/core/policies/totales.js';
import type { Product } from '../src/core/types/domain.js';

const p = (name: string, price: number): Product =>
  ({ id: name, name, price, category: 'x', availableToday: true }) as unknown as Product;

const catalogo = [
  p('Cookie Nutella', 5500),
  p('Cookie Kinder', 5500),
  p('Cookie Red Velvet', 4500),
  p('Cookie red velvet sin TACC', 6200),
  p('Budín relleno de Nutella y Ferrero', 20000),
  p('Budín chocolate', 5000),
  p('Box Felices Fiestas', 45000),
];

let mal = 0;
const chequear = (ok: boolean, nota: string): void => {
  if (!ok) mal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nota}`);
};

const damaris =
  'Vamos con:\n- Cookie Nutella $5.500\n- Cookie Kinder $5.500\n- Cookie Red Velvet $4.500\n' +
  '- Budín relleno de Nutella y Ferrero $5.000\n\nTotal: $20.500\n\nEs para retiro en el local?';

console.log('\n  Lo que SÍ está mal\n');
const d = preciosMalEnLista(damaris, catalogo);
chequear(d.length === 1 && d[0].dijo === 5000 && d[0].catalogo === 20000, 'el resumen de Damaris (16/12)');
const arreglado = corregirTotal(corregirPreciosMal(damaris, d)).texto;
chequear(arreglado.includes('Ferrero $20.000') && arreglado.includes('$35.500'), `el arreglo y la suma: ${JSON.stringify(arreglado.split('\n').slice(4, 7))}`);
chequear(preciosMalEnLista('🍪 Cookie red velvet — $5.000', catalogo).length === 1, 'renglón con emoji y raya');
chequear(preciosMalEnLista('**Cookie Kinder:** $6.000', catalogo).length === 1, 'renglón con negrita y dos puntos');
chequear(preciosMalEnLista('La cookie nutella sale $5.000, la querés?', catalogo).length === 1, '"la cookie nutella sale $5.000"');

console.log('\n  Lo que NO hay que tocar\n');
chequear(!preciosMalEnLista('Pote + Cookie red velvet $8.500', catalogo).length, 'combo con pote');
chequear(!preciosMalEnLista('🍪 Cookie red velvet sin TACC — $6.200', catalogo).length, 'la variante sin TACC');
chequear(!preciosMalEnLista('Son 2 Box Felices Fiestas, $90.000 total 🎄', catalogo).length, '"2 box, $90.000 total"');
chequear(!preciosMalEnLista('Cookie Nutella x2 $11.000', catalogo).length, 'renglón con cantidad');
chequear(!preciosMalEnLista('2 cookie nutella cuestan $11.000', catalogo).length, 'cantidad en la oración');
chequear(!preciosMalEnLista('Cookie de Nutella + Brownie Oreo 🤤\n\nEl total es $9.500.', catalogo).length, 'total suelto');
chequear(!preciosMalEnLista('Budines por porción a $5.000 (chocolate, limón)', catalogo).length, 'porciones genéricas');
chequear(!preciosMalEnLista('- Cookie Nutella $5.500', catalogo).length, 'precio correcto');

const archivo = process.argv[2];
if (archivo) {
  const { msgs, prods } = JSON.parse(readFileSync(archivo, 'utf8')) as {
    msgs: { c: string; t: string; x: string }[];
    prods: Product[];
  };
  let avisos = 0;
  console.log(`\n  ${msgs.length} mensajes del bot con plata, catálogo de ${prods.length} productos\n`);
  for (const m of msgs) {
    const hallados = preciosMalEnLista(m.x, prods);
    if (!hallados.length) continue;
    avisos++;
    console.log(
      `  ${m.t.slice(0, 16)} ${m.c}  ` +
        hallados.map((h) => `${h.producto}: ${h.escrito} (catálogo $${h.catalogo})`).join(' | '),
    );
  }
  console.log(`\n  ${avisos} mensajes se habrían rehecho`);
}

console.log(mal ? `\n  ${mal} MAL\n` : '\n  todo bien\n');
process.exit(mal ? 1 : 0);
