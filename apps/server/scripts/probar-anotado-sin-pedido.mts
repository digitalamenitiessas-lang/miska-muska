/**
 * El detector de "quedó anotado", con casos fijos y, si se le pasa, contra un
 * volcado de mensajes reales del bot: [{t, c, x, pedido}], donde `pedido` dice
 * si la charla tenía un pedido cargado alrededor de ese mensaje.
 *
 *   npx tsx scripts/probar-anotado-sin-pedido.mts [volcado.json]
 */
import { readFileSync } from 'node:fs';
import { afirmaQueQuedoAnotado } from '../src/core/policies/anotado-sin-pedido.js';
import { TEXTO_NO_SE_SI_SALIO } from '../src/core/policies/envios.js';

let mal = 0;
const chequear = (ok: boolean, nota: string): void => {
  if (!ok) mal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nota}`);
};

console.log('\n  Lo que SÍ afirma que quedó anotado\n');
chequear(
  !!afirmaQueQuedoAnotado(
    'Quedó anotada la dedicatoria con el corazón rojo y las estrellitas amarillas ❤️✨\n\nMañana jueves 17/12...',
  ),
  'la tarjeta de Uber Eats del 16/12',
);
chequear(!!afirmaQueQuedoAnotado('Dale, perfecto! Ya está anotado por acá. En un ratito te confirmamos'), '"ya está anotado por acá"');
chequear(!!afirmaQueQuedoAnotado('Listo, te lo anoté para que lo retires el miércoles 16'), '"te lo anoté"');
chequear(!!afirmaQueQuedoAnotado('Perfecto Sol, quedó anotado todo 🙌🏼'), '"quedó anotado todo"');

console.log('\n  Lo que NO hay que marcar\n');
chequear(!afirmaQueQuedoAnotado('Te lo anoto a nombre de Lu Cabrera?'), 'la pregunta del nombre');
chequear(!afirmaQueQuedoAnotado('Cuando hagas la transferencia me mandás la captura y ya queda anotado 💕'), 'condición: cuando transfieras');
chequear(!afirmaQueQuedoAnotado('Recién cuando llegue el comprobante queda anotado el pedido.'), 'condición: recién cuando');
chequear(!afirmaQueQuedoAnotado('Dale, perfecto 😊 Mañana me confirmas la hora y ya lo anotamos!'), 'futuro: "ya lo anotamos"');
chequear(!afirmaQueQuedoAnotado('Lo dejamos anotado así?'), 'pregunta');
chequear(!afirmaQueQuedoAnotado('Tranquila que con tu transferencia confirmada, el Box queda anotado'), 'condición: con tu transferencia');

const archivo = process.argv[2];
if (archivo) {
  const filas = JSON.parse(readFileSync(archivo, 'utf8')) as { t: string; c: string; x: string; pedido: boolean }[];
  // El texto fijo de la guarda de envíos sale con la charla ya escalada: en vivo no se mira.
  const marcadas = filas.filter((f) => !f.pedido && f.x !== TEXTO_NO_SE_SI_SALIO && afirmaQueQuedoAnotado(f.x));
  const charlas = new Set(marcadas.map((f) => f.c));
  console.log(`\n  Contra ${filas.length} mensajes: ${marcadas.length} alertas en ${charlas.size} charlas\n`);
  for (const f of marcadas) console.log(`  ${f.t} ${f.c} | ${f.x.replace(/\s+/g, ' ').slice(0, 150)}`);
}

console.log(mal ? `\n  ${mal} MAL\n` : '\n  Todo bien\n');
process.exit(mal ? 1 : 0);
