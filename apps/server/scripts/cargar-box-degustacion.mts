/**
 * Carga el Box Degustación (18/12/2026): producto navideño por encargo, solo se
 * retira el 23 o el 24 de diciembre de 11 a 16 hs. Sube la foto y crea el producto.
 *
 *   npx tsx --env-file=../../.env scripts/cargar-box-degustacion.mts foto.jpg
 */
import { readFileSync } from 'node:fs';
import { openDb, closeDb } from '../src/core/store/db.js';
import { createRepositories } from '../src/core/store/repositories.js';

openDb({ connectionString: process.env.DATABASE_URL!, password: process.env.DATABASE_PASSWORD, max: 2 });
const repos = createRepositories();
const base = (process.env.PUBLIC_URL ?? '').replace(/\/$/, '');
if (!base) throw new Error('Falta PUBLIC_URL');

const { id } = await repos.media.insert({
  mimeType: 'image/jpeg',
  filename: 'box-degustacion.jpg',
  bytes: readFileSync(process.argv[2]),
});
const p = await repos.products.upsert({
  id: 'box-degustacion',
  name: 'Box Degustación',
  category: 'Navidad y Año Nuevo',
  price: 48000,
  availableToday: false,
  limitedEdition: false,
  pickupOnly: true,
  notes:
    'Por encargo. Se retira SOLO el 23 o el 24 de diciembre, de 11 a 16 hs. ' +
    'Trae 4 brownies con dulce de leche, crema y avellanas, 4 lemon, 4 mini chocotortas ' +
    'y 4 cheesecakes con frutos rojos.',
  imageUrl: `${base}/media/${id}`,
  sortOrder: 999,
});
console.log(p.id, p.price, p.imageUrl);
await closeDb();
