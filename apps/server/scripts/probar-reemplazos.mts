/**
 * Lo que se ofrece en lugar de algo que se acabó sale de lo encendido.
 *
 * El 10/12/2026 el bot le ofreció a Flor la cookie nutella y oreo (apagada
 * desde el 8/12) en lugar de la kinder, que se apagó después de que la pidió.
 *
 *   npx tsx scripts/probar-reemplazos.mts
 */
import { reemplazosDeHoy } from '../src/core/policies/rules.js';
import type { Product } from '../src/core/types/domain.js';

const p = (id: string, name: string, category: string, price: number, on: boolean) =>
  ({ id, name, category, price, availableToday: on, limitedEdition: false, pickupOnly: false, notes: null, imageUrl: null, sortOrder: 999 }) as unknown as Product;

const CATALOGO = [
  p('cookie-ferrero-nutella', 'Cookie ferrero nutella', 'cookies', 5500, true),
  p('cookie-nutella', 'Cookie nutella', 'cookies', 5500, true),
  p('cookie-pistacho', 'Cookie pistacho', 'cookies', 5500, true),
  p('cookie-vainilla-chips', 'Cookie vainilla con chips', 'cookies', 4500, true),
  p('cookie-kinder', 'Cookie kinder', 'cookies', 5500, false),
  p('cookie-nutella-oreo', 'Cookie nutella y oreo', 'cookies', 5500, false),
  p('cookie-dubai', 'Cookie dubai', 'cookies', 5500, false),
  p('brownie', 'Brownie clásico', 'cuadrados', 4000, true),
  p('muffin-maracuya', 'Muffin maracuyá', 'muffins', 4000, false),
];
const byId = new Map(CATALOGO.map((x) => [x.id, x]));

let fallas = 0;
const chequear = (nombre: string, ok: boolean) => {
  if (!ok) fallas++;
  console.log(`${ok ? 'ok ' : 'MAL'} ${nombre}`);
};

const flor = reemplazosDeHoy([byId.get('cookie-kinder')!], byId);
console.log('  ->', flor);
chequear('EL CASO DE FLOR: no ofrece la nutella y oreo apagada', !flor.includes('oreo'));
chequear('tampoco la dubai apagada', !flor.includes('dubai'));
chequear('ni la kinder que se acabó', !flor.includes('kinder'));
chequear('sí la pistacho, con precio', flor.includes('Cookie pistacho ($5.500)'));
chequear('sí la vainilla con chips', flor.includes('Cookie vainilla con chips ($4.500)'));
chequear('no mezcla otra categoría', !flor.includes('Brownie'));

const muffin = reemplazosDeHoy([byId.get('muffin-maracuya')!], byId);
console.log('  ->', muffin);
chequear('categoría sin nada encendido: lo dice', muffin.includes('De muffins hoy no queda nada encendido.'));

const dos = reemplazosDeHoy([byId.get('cookie-kinder')!, byId.get('cookie-nutella-oreo')!], byId);
chequear('dos agotados de la misma categoría: una sola lista', dos.split('De cookies').length === 2);

console.log(fallas ? `\n${fallas} fallas` : '\nPasa todo');
process.exit(fallas ? 1 : 0);
