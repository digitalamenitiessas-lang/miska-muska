/* Los errores del 30/12 a la noche: cada frase real, y las que no hay que tocar. */
import { rotuloDeCita, toApiMessages } from '../src/core/agent/brain.js';
import { confundePopurri, corregirCambioEnBox, ofreceCambioEnBox } from '../src/core/policies/cambios-en-box.js';
import { cierraUnDiaAbierto, corregirCierraDeMas, diaDichoConElAlias } from '../src/core/policies/dias-cerrados.js';
import { afirmaQueYaSalio } from '../src/core/policies/envios.js';
import { corregirPreciosPanDulce } from '../src/core/policies/pan-dulce.js';
import { corregirDiaDeLaSemana, fechasMal } from '../src/core/policies/revisiones.js';

const HOY = '2026-12-30';
let mal = 0;
const es = (que: string, dio: unknown, espero: unknown): void => {
  const ok = JSON.stringify(dio) === JSON.stringify(espero);
  if (!ok) mal++;
  console.log(ok ? 'ok ' : 'MAL', que, ok ? '' : `\n     dio ${JSON.stringify(dio)}`);
};

es('va en camino, con Sí', afirmaQueYaSalio('Hola! Sí, el cadete ya va en camino con el desayuno para Guada 🎂 Te debe llamar en un ratito'), true);
es('Si, sin tilde', afirmaQueYaSalio('Si, ya está en camino'), true);
es('condicional se deja', afirmaQueYaSalio('Si ya está en camino te avisan del local'), false);
es('te aviso cuando', afirmaQueYaSalio('Sí! Te aviso cuando esté en camino'), false);
es('del horno', afirmaQueYaSalio('Sí, ya salió del horno'), false);

const cierre = 'El 1 y 2 de enero el local está cerrado, así que esos días no se puede. Pero si querés festejar el 3 de enero (que es sábado) o el 4 (domingo), podemos guardar tu mesa sin problema 🎈';
es('cierra el 2', cierraUnDiaAbierto(cierre, HOY), '2027-01-02');
es('corregido', corregirCierraDeMas(cierre, HOY).split(' Pero')[0], 'Cerramos solo el viernes 1/1. El sábado 2/1 abrimos.');
es('el 1 está bien', cierraUnDiaAbierto('El 1 de enero estamos cerrados. El 2 de enero abrimos de 8 a 21.', HOY), null);
es('1/1 está bien', cierraUnDiaAbierto('El viernes 1/1 estamos cerrados 🙈 Volvemos a abrir el sábado 2/1.', HOY), null);
es('fechas al revés', fechasMal(cierre, HOY).length, 2);
es('día corregido', corregirDiaDeLaSemana(cierre, HOY).includes('el 3 de enero (que es domingo) o el 4 (lunes)'), true);
es('bien dicho', fechasMal('El 2 de enero (sábado) abrimos, y el 3 (domingo) también', HOY), []);

es('ofrece cambio', !!ofreceCambioEnBox('Sí! El Box Popurrí de desayuno está disponible 🎉\n\nLo querés con el pan dulce de dulce de leche en lugar de uno de los productos que trae normalmente?'), true);
es('cuál sacar', !!ofreceCambioEnBox('Cuál de los que trae el box te parece que podría reemplazar? Son:\n\n🍰 Budín de limón'), true);
es('corregido', corregirCambioEnBox('Sí! El Box Popurrí está disponible 🎉\n\nLo querés con pan dulce en lugar de uno de los que trae?').endsWith('Los box vienen armados así, tal cual. Lo querés?'), true);
es('pregunta del local', ofreceCambioEnBox('Una cosa: el local pregunta si el alfajor del box lo reemplazamos por chipá. Vos querés así?'), null);
es('otra opción', ofreceCambioEnBox('El box se agotó. Querés que te muestre otra opción?'), null);

const inn = (text: string) => ({ direction: 'in', text });
const desayuno = 'Sí! El Box Popurrí de desayuno está disponible 🎉';
const flor = [inn('Hola, por las dudas, en el box popurrí puede ser uno de los pan dulce de dulce de leche?'), inn('Hola!! vi que sumaron más box popurrí'), inn('podría ser?')];
es('confunde el popurrí', confundePopurri(desayuno, flor), true);
es('nombra los dos', confundePopurri('Box Popurrí Navideño o Box Popurrí de desayuno?', flor), false);
es('pidió el de desayuno', confundePopurri(desayuno, [inn('el box popurri de desayuno')]), false);

const pan = [
  { name: 'Pan dulce relleno de Nutella y Ferrero 1/2 kg', price: 35000, availableToday: false },
  { name: 'Pan dulce relleno de Nutella y Ferrero 1/4 kg', price: 20000, availableToday: true },
  { name: 'Pan dulce relleno de dulce de leche y garrapiñadas 1/2 kg', price: 32000, availableToday: true },
  { name: 'Pan dulce relleno de dulce de leche y garrapiñadas 1/4 kg', price: 18000, availableToday: true },
];
const kary = 'Los pan dulces van por tamaño:\n\n1/2 kg $32.000 · 1/4 kg $18.000\n\n🎄 Pan dulce relleno de dulce de leche y garrapiñadas\n🎄 Pan dulce relleno de Nutella y Ferrero';
es('tamaño agotado', corregirPreciosPanDulce(kary, pan)?.split('\n')[2], '1/2 kg $32.000 · 1/4 kg $18.000 (el de Nutella y Ferrero: 1/2 kg agotado · 1/4 kg $20.000)');

const ahora = new Date().toISOString();
const con = (text: string) => [{ direction: 'out', text, createdAt: ahora }, { direction: 'in', text: '[imagen]', createdAt: ahora }];
es('era para mañana', diaDichoConElAlias(con('Box Popurrí Navideño para mañana jueves 31 de diciembre. Te paso el alias: miskapedidos'), 'miskapedidos', HOY), '2026-12-31');
es('era para hoy', diaDichoConElAlias(con('Lo retirás hoy de 14 a 21. Alias: miskapedidos'), 'miskapedidos', HOY), null);
es('no dice día', diaDichoConElAlias(con('El total es $48.000. Alias: miskapedidos'), 'miskapedidos', HOY), null);

const m = { id: '1', conversationId: 'c', channel: 'whatsapp', channelMessageId: 'x', direction: 'in', author: 'human', contentKind: 'text', text: 'Este box quiero', createdAt: ahora, payload: { kind: 'text', text: 'Este box quiero', cita: { de: 'local', texto: '[imagen] Box Popurrí Navideño' } } };
es('cita', String(toApiMessages([m as never])[0]?.content).split('\n')[1], '[responde marcando este mensaje nuestro: "[imagen] Box Popurrí Navideño"] Este box quiero');
es('sin cita', rotuloDeCita({ direction: 'in', payload: { kind: 'text' } }), '');

console.log(mal ? `\n${mal} MAL` : '\nTodo bien');
process.exit(mal ? 1 : 0);
