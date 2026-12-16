/**
 * El buscador del catálogo contra el catálogo real: la frase entera de antes
 * contra las palabras de ahora.
 *
 *   npx tsx --env-file=../../.env.produccion scripts/probar-busqueda.mts
 */
import { openDb, q, closeDb } from '../src/core/store/db.js';
import { buscarPorPalabras } from '../src/core/store/repositories.js';
openDb({ connectionString: process.env.DATABASE_URL!, password: process.env.DATABASE_PASSWORD, max: 2 });
const productos = (await q('SELECT name, category FROM products ORDER BY sort_order, name')) as { name: string; category: string }[];
console.log('productos en el catálogo:', productos.length);
const antes = (c: string) => productos.filter((p) => p.name.toLowerCase().includes(c.toLowerCase()));
const CONSULTAS = [
  'budín nutella', 'budin de nutella', 'budines', 'Box Felices Fiestas', 'precio box felices fiestas',
  'box navideño', 'box navideno', 'popurri', 'pan dulce kinder', 'pan dulces', 'cookie nutella',
  'cookies', 'torta matilda', 'torta', 'chipa', 'sanguchito chipa', 'brownie', 'desayuno',
  'box papa noel', 'alfajor', 'helado', 'cafe', 'medialunas', 'franui', 'red velvet', 'tres leches',
];
for (const c of CONSULTAS) {
  const a = antes(c).length;
  const n = buscarPorPalabras(productos, c);
  console.log(`${c.padEnd(28)} antes ${String(a).padStart(3)}  ahora ${String(n.length).padStart(3)}  ${n.slice(0, 4).map((p) => p.name).join(' | ')}`);
}
await closeDb();
