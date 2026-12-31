/* Los errores de la noche del 30 al 31/12: cada frase real, y las que no hay que tocar. */
import { corregirAnioNuevo, niegaElPopurri, ofreceFechaPasada, retiroMalDeAnioNuevo } from '../src/core/policies/anio-nuevo.js';
import { preguntaPorUnProducto } from '../src/core/policies/foto-de-producto.js';
import { corregirHoraEspecial, hablaDeBoxNavideno, horaFueraDelEspecial } from '../src/core/policies/horario-especial.js';
import { avisaQueLlego, conFotoPegada } from '../src/core/policies/llegadas.js';
import type { Product } from '../src/core/types/domain.js';

const HOY = '2026-12-31';
let mal = 0;
const es = (que: string, dio: unknown, espero: unknown): void => {
  const ok = JSON.stringify(dio) === JSON.stringify(espero);
  if (!ok) mal++;
  console.log(ok ? 'ok ' : 'MAL', que, ok ? '' : `\n     dio ${JSON.stringify(dio)}`);
};
const popurri = [{ id: 'box-popurri-navideno', name: 'Box Popurrí Navideño', category: 'Navidad y Año Nuevo', availableToday: true }] as unknown as Product[];

// Sabri: un Degustación para hoy no se retira hasta las 18.
const sabri1 = 'Ese día el local está cerrado 😅 \n\nTe quedan dos opciones: lo retirás hoy antes de las 18 hs (que ya es en un rato), o para el sábado 2 de enero. Cuál te viene bien?';
const sabri2 = 'A partir de las 08:00 cuando abrimos te lo tomo y te confirmo. Tenés hasta las 18 hs para retirarlo por acá en Marcos Paz 473 🩷';
es('Sabri 1', horaFueraDelEspecial(sabri1, HOY, true), HOY);
es('Sabri 1 corregido', corregirHoraEspecial(sabri1, HOY, true).includes('lo retirás hoy de 11 a 16 hs (que ya es en un rato), o para el sábado 2'), true);
es('Sabri 2', horaFueraDelEspecial(sabri2, HOY, true), HOY);
es('Sabri 2 corregido', corregirHoraEspecial(sabri2, HOY, true), 'A partir de las 08:00 cuando abrimos te lo tomo y te confirmo. El jueves 31/12 se retira de 11 a 16 hs.');
es('sin box se deja', horaFueraDelEspecial(sabri2, HOY, false), null);
es('bien dicho', horaFueraDelEspecial('El Box Degustación se retira hoy de 11 a 16 hs en Marcos Paz 473. A las 08:00 alguien del local te confirma.', HOY, true), null);
es('horario del local', horaFueraDelEspecial('Hoy abrimos de 8 a 18 hs, de corrido. El box lo retirás de 11 a 16 hs.', HOY, true), null);
es('pan dulce del mostrador', horaFueraDelEspecial('El pan dulce lo podés retirar hoy hasta las 18 hs.', HOY, true), null);
es('charla de box', hablaDeBoxNavideno('Tenés hasta las 18 hs', ['Hola quiero box degustación', 'Bien gracias']), true);
es('charla de cookies', hablaDeBoxNavideno('Tenés hasta las 18 hs', ['El Box Degustación sale $48.000', 'quiero cookies']), false);

// Nano: hablar del envío no es decir que no hay.
const nano = 'Del Box Popurrí Navideño no tenemos envío con cadete propio 🙈 Lo que sí podés hacer es mandar un Uber a retirarlo.';
es('Nano, envío', niegaElPopurri(nano, popurri, '2026-12-30'), null);
es('Nano, envío hoy', corregirAnioNuevo(nano, popurri, HOY), nano);
es('dice que se agotó', corregirAnioNuevo('El Box Popurrí Navideño se agotó.', popurri, HOY), 'Sí tenemos el Box Popurrí Navideño 🎄 Se retira hoy de 11 a 16 hs.');
es('no queda', !!niegaElPopurri('Box Popurrí Navideño no tenemos', popurri, HOY), true);
es('el 30, para mañana', corregirAnioNuevo('El Box Popurrí Navideño se agotó.', popurri, '2026-12-30').includes('mañana jueves 31'), true);

// El 30 ya pasó.
es('manda al 30', !!ofreceFechaPasada('Si es para año nuevo, lo retirás el miércoles 30 de 14 a 21 hs.', HOY), true);
es('manda al 30, corregido', corregirAnioNuevo('Lo retirás el miércoles 30 de diciembre de 14 a 21 hs.', popurri, HOY), 'Se retira hoy jueves 31 de diciembre de 11 a 16 hs.');
es('el 30 era ayer', ofreceFechaPasada('Tu pedido lo retiraste el miércoles 30.', HOY), null);
es('el 30, el mismo 30', ofreceFechaPasada('Lo retirás el miércoles 30 de 14 a 21 hs.', '2026-12-30'), null);
es('precio con 30', ofreceFechaPasada('El box sale $30.000 y lo retirás hoy.', HOY), null);
es('para año nuevo hoy', retiroMalDeAnioNuevo('Para año nuevo lo retirás hoy jueves 31 de 11 a 16 hs.', HOY), null);

// Cami: "Ahí está" pegado a la foto es el comprobante.
const t0 = '2026-12-31T00:31:50.000Z';
const charla = [{ direction: 'in', contentKind: 'image', createdAt: t0 }];
es('foto pegada', conFotoPegada(charla, '2026-12-31T00:32:20.000Z'), true);
es('foto de hace rato', conFotoPegada(charla, '2026-12-31T00:40:20.000Z'), false);
for (const x of ['Ahí está', 'ahi esta!', 'Ahí está amor 🥰', 'Listo, ahí está']) es(`comprobante: ${x}`, avisaQueLlego(x, true), false);
for (const x of ['Ahí está afuera', 'Ahí está el Uber', 'Ahí está llegando']) es(`llegó: ${x}`, avisaQueLlego(x, true), true);
es('sin foto sigue igual', avisaQueLlego('Ahí está'), true);

// Nano: la foto de un box.
for (const x of ['[imagen] De este tenes?', '[imagen] Este box todavía se lo puede pedir ?', '[imagen] Y esta box tendrá para vender ahora?', '[imagen] Hola, precio?']) es(`producto: ${x}`, preguntaPorUnProducto(x), true);
for (const x of ['[imagen]', '[imagen] Listo gracias ☺️', '[imagen] Listo Gordis… cuánto era el total ?? 48500??', '[imagen] A nombre de Mathias lovey ?', '[imagen] Está es la cuenta?', '[imagen] Es este?']) es(`no: ${x}`, preguntaPorUnProducto(x), false);

console.log(mal ? `\n${mal} MAL` : '\ntodo ok');
process.exit(mal ? 1 : 0);
