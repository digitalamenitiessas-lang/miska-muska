/*
  Prueba las revisiones de policies/revisiones.ts y las notas para sí mismo de
  policies/consultas.ts con los casos reales de la revisión del 16 al 18/12.
  Uso: npx tsx scripts/probar-revisiones.mts [charlas.tsv]
  El .tsv (conv, hora, CLIENTE|BOT|LOCAL, texto con ⏎) es opcional: si está,
  cuenta cuántos mensajes del bot habrían disparado cada revisión.
*/
import { readFileSync } from 'node:fs';
import { esNotaParaSiMismo } from '../src/core/policies/consultas.js';
import {
  diceQueConsulta,
  fechasMal,
  hablaDeAlergia,
  preguntaElPrecio,
  tienePrecio,
} from '../src/core/policies/revisiones.js';

let fallas = 0;
const esperar = (nombre: string, dio: unknown, esperado: unknown) => {
  if (JSON.stringify(dio) !== JSON.stringify(esperado)) {
    fallas++;
    console.log(`MAL ${nombre}: dio ${JSON.stringify(dio)}, se esperaba ${JSON.stringify(esperado)}`);
  }
};

for (const s of [
  'Entendido, espero la respuesta de Analia con los datos 🫶🏼',
  'Entendido! Espero el próximo mensaje de Guadalupe entonces 😊',
  'Perfecto, estoy listo para continuar. Espero la respuesta de Lucía sobre cuál box le gusta 😊',
  'Querés que atienda un cliente? Pasame el mensaje que mandó y veo cómo te ayudo',
]) esperar(`nota: ${s}`, esNotaParaSiMismo(s), true);
for (const s of ['Espero tu respuesta 😊', 'Quedo atenta a tu respuesta!', 'Esperando tu comprobante 🙌🏼']) {
  esperar(`no es nota: ${s}`, esNotaParaSiMismo(s), false);
}

esperar('envío no', preguntaElPrecio('El envío más o menos? Cuanto seria??'), false);
for (const s of ['¿Cuánto cuesta el BOX FELICES FIESTAS?', 'Precio?', 'cuanto sale el budin', 'Precoo del box']) {
  esperar(`pregunta precio: ${s}`, preguntaElPrecio(s), s !== 'Precoo del box');
}
esperar('no pregunta precio', preguntaElPrecio('hola, tienen pan dulce?'), false);
esperar('tiene precio', tienePrecio('Sale $45.000'), true);

const hoy = '2026-12-17';
esperar('domingo 21', fechasMal('Lo podés retirar el domingo 21 de diciembre a las 18:30 hs', hoy).length, 1);
esperar('sábado 20', fechasMal('El sábado 20 de diciembre es domingo', hoy).length, 1);
esperar('mañana martes 15', fechasMal('desde mañana (martes 15/12) a partir de las 12 hs', '2026-12-16').length, 1);
esperar('miércoles 23 bien', fechasMal('el miércoles 23 de diciembre de 14 a 21 hs', hoy).length, 0);
esperar('lunes 21 bien', fechasMal('para el lunes 21 a las 17', hoy).length, 0);
esperar('mañana viernes 18 bien', fechasMal('mañana viernes 18/12 tipo 10', hoy).length, 0);

esperar('alergia', hablaDeAlergia('mi amiga es alérgica al chocolate'), true);
esperar('consulta', diceQueConsulta('Lo consulto con el local y te confirmo'), true);

console.log(fallas ? `${fallas} FALLAS` : 'todo bien');

const tsv = process.argv[2];
if (tsv) {
  const filas = readFileSync(tsv, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
  let ultimoCliente = '';
  let conv = '';
  const cuenta: Record<string, number> = { precio: 0, fechas: 0, notas: 0, alergia: 0, bot: 0 };
  const ejemplos: string[] = [];
  for (const [c, hora, quien, crudo] of filas) {
    if (c !== conv) { conv = c; ultimoCliente = ''; }
    const texto = (crudo ?? '').replace(/ ⏎ /g, '\n');
    if (quien === 'CLIENTE') { ultimoCliente = texto; continue; }
    if (quien !== 'BOT') continue;
    cuenta.bot++;
    const dia = `2026-${hora.slice(0, 5)}`;
    if (preguntaElPrecio(ultimoCliente) && !tienePrecio(texto) && !texto.startsWith('[')) {
      cuenta.precio++;
      if (ejemplos.length < 12) ejemplos.push(`precio ${c} ${hora}: «${ultimoCliente.slice(0, 50)}» → «${texto.slice(0, 80)}»`);
    }
    const f = fechasMal(texto, dia);
    if (f.length) { cuenta.fechas++; ejemplos.push(`fecha ${c} ${hora}: ${f.join('; ')}`); }
    if (esNotaParaSiMismo(texto)) cuenta.notas++;
    if (hablaDeAlergia(ultimoCliente)) cuenta.alergia++;
    ultimoCliente = '';
  }
  console.log(cuenta);
  for (const e of ejemplos) console.log(' -', e);
}
