/** Los errores del 30/12 a la tarde, con las frases reales. */
import { preciosSueltosMal } from '../src/core/policies/precio-suelto.ts';
import { corregirPreciosMal } from '../src/core/policies/precios.ts';
import { corregirPreciosPanDulce } from '../src/core/policies/pan-dulce.ts';
import { corregirTortasDeHoy, ofreceTortasDeHoy } from '../src/core/policies/tortas-de-hoy.ts';
import { prometeConsultar } from '../src/core/policies/promesas.ts';
import { retiroMalDeAnioNuevo } from '../src/core/policies/anio-nuevo.ts';
let mal = 0;
const es = (n: string, a: unknown, b: unknown) => { const ok = a === b; if (!ok) mal++; console.log(ok ? 'ok ' : 'MAL', n, ok ? '' : JSON.stringify(a)); };
const p = (name: string, price: number, category: string, availableToday = true) => ({ id: name, name, price, category, availableToday, limitedEdition: false, pickupOnly: false, notes: null });
const cat = [
  p('Box requete feliz', 25000, 'Desayunos'), p('Box Degustación', 48000, 'Navidad y Año Nuevo'), p('Cookie nutella', 5500, 'Cookies'), p('Cookie nutella y oreo', 5500, 'Cookies'),
  p('Pote helado americana', 4000, 'Helados'), p('Pan dulce relleno de Nutella y Ferrero 1/4 kg', 20000, 'Navidad y Año Nuevo'), p('Pan dulce relleno de Nutella y Ferrero 1/2 kg', 35000, 'Navidad y Año Nuevo', false),
  p('Pan dulce relleno de dulce de leche y garrapiñadas 1/2 kg', 32000, 'Navidad y Año Nuevo'), p('Pan dulce relleno de dulce de leche y garrapiñadas 1/4 kg', 18000, 'Navidad y Año Nuevo'),
  p('Torta Matilda 20 porciones', 50000, 'Tortas', false), p('Torta kinder 20 porciones', 50000, 'Tortas', false), p('Torta franui 10 porciones', 40000, 'Tortas', false), p('Mini torta Matilda', 11500, 'Mini tortas'),
] as never[];
const precio = (t: string) => preciosSueltosMal(t, cat).map((m) => `${m.producto}=${m.dijo}`).join();
es('requete con coma', precio('Box Requete Feliz, $23.000 🎁'), 'Box requete feliz=23000');
es('se corrige', corregirPreciosMal('Box Requete Feliz, $23.000 🎁', preciosSueltosMal('Box Requete Feliz, $23.000 🎁', cat)), 'Box Requete Feliz, $25.000 🎁');
es('en una frase', precio('El Box Requete Feliz te queda en $23.000 y trae cookie'), 'Box requete feliz=23000');
for (const t of ['Box Requete Feliz, $25.000 🎁', '2 Box Degustación por $96.000', 'Cookie nutella + pote son $9.500', '🍪 Cookie nutella → $9.500', 'Cookie nutella y oreo y Cookie nutella, $11.000 en total', 'Cookie nutella sin TACC $6.900']) es('no toca: ' + t, precio(t), '');
const amira = 'Tenemos disponible el de 1/4 kg ($20.000) o el pan dulce de dulce de leche y garrapiñadas en 1/2 kg ($32.000) o 1/4 kg ($18.000).';
es('pan dulce de Amira', corregirPreciosPanDulce(amira, cat) ?? amira, amira);
const carolina = 'Esa se encarga con anticipación. Sino, hoy tenemos otras opciones de tortas disponibles: Matilda, Franui y Kinder (en diferentes tamaños).';
es('tortas para hoy', ofreceTortasDeHoy(carolina, cat) !== null, true);
es('tortas corregido', ofreceTortasDeHoy(corregirTortasDeHoy(carolina, cat), cat), null);
for (const t of ['Hoy tenemos mini tortas de Matilda', 'Hoy no tenemos tortas enteras, se encargan con 24 hs', 'La torta Matilda la podés encargar hoy para mañana', 'Tenemos Torta Matilda, se hace por encargo']) es('no toca: ' + t, ofreceTortasDeHoy(t, cat), null);
for (const t of ['Perfecto Vanesa, ahora te confirmo la disponibilidad y te aviso 🙌🏼', 'Dame un minuto que confirmo que tengamos todo eso listo y te paso el alias 🙌🏼', 'Y sí, sobre agregar 2 cookies, ahora lo chequeo y te confirmo']) es('promete: ' + t, prometeConsultar(t), true);
for (const t of ['Cuando mandes el comprobante te confirmo el pedido', 'Listo, ya te lo confirmo: son $25.000']) es('no promete: ' + t, prometeConsultar(t), false);
es('popurrí para el 31, año nuevo', retiroMalDeAnioNuevo('Para año nuevo el Box Popurrí Navideño lo retirás mañana 31 de 11 a 16', '2026-12-30'), null);
console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
