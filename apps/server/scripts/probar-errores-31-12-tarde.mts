/* Los errores del 31/12 a la tarde, con los mensajes reales. Sin base ni red. */
import { repreguntaElDia } from '../src/core/policies/errores-del-31.js';
import { listaDeItems } from '../src/core/agent/tools.js';
import * as E from '../src/core/policies/errores-del-31-tarde.js';

let mal = 0;
const es = (que: string, dio: unknown, espera: unknown) => {
  if (JSON.stringify(dio) === JSON.stringify(espera)) return;
  mal++;
  console.log(`MAL ${que}: dio ${JSON.stringify(dio)}, esperaba ${JSON.stringify(espera)}`);
};
const AHORA = new Date('2026-12-31T13:30:00-03:00');
const c = (...m: [string, string, string?][]) =>
  m.map(([d, text, author]) => ({
    direction: d,
    text,
    author: author ?? (d === 'in' ? 'human' : 'bot'),
    contentKind: /^\[imagen/.test(text) ? 'image' : /^\[archivo/.test(text) ? 'document' : 'text',
    createdAt: '2026-12-31T13:20:00-03:00',
  }));
const hoy = (...m: [string, string, string?][]) => E.dijoQueEsParaHoy(c(...m), AHORA) !== null;

es('lo retiro hoy', hoy(['in', 'lo retiro hoy por favor']), true);
es('sisi a "es para hoy"', hoy(['out', 'Es para hoy, 31 de diciembre, verdad?'], ['in', 'Sisi']), true);
es('si a una opción', hoy(['out', 'Es para hoy o para mañana?'], ['in', 'Si']), false);
es('si a otra cosa', hoy(['out', 'Te lo anoto a nombre de Vicky?'], ['in', 'si por favor']), false);
es('para hoy + pregunta', hoy(['in', 'Para hoy lo necesitaría. Hacen envios?']), true);
es('pregunta si hay', hoy(['in', 'Tenés para hoy?']), false);
es('pregunta la hora', hoy(['in', 'Hasta que hora abren hoy?']), false);
es('cambió de día', hoy(['in', 'para hoy'], ['in', 'mejor el sábado']), false);
es('hoy a la mañana', hoy(['in', 'lo retiro hoy a la mañana']), true);
es('dedicatoria', hoy(['in', 'Dedicatoria: Hoy voy a extrañarte mamá']), false);
es('viejo', E.dijoQueEsParaHoy([{ direction: 'in', text: 'para hoy', createdAt: '2026-12-30T13:00:00-03:00' }], AHORA), null);
es('repregunta', repreguntaElDia('Los Box Degustación los retirás hoy o para otro día?', c(['in', 'lo retiro hoy por favor']), AHORA) !== null, true);
es('no repregunta', repreguntaElDia('Qué querés que esté listo para cuando llegues?', c(['in', 'voy hoy a su local']), AHORA), null);

const uber = (t: string, ...m: [string, string, string?][]) => E.pideDireccionParaSuUber(t, c(...m)) !== null;
es('uber de ella', uber('Ahora pasame la dirección a dónde lo querés que lo lleve el Uber 📍', ['in', 'Mando uber']), true);
es('le damos la nuestra', uber('Cuando esté confirmado te paso la dirección del local para que mandes el Uber', ['in', 'Mando uber']), false);
es('con cadete', uber('Pasame tu dirección así chequeo el envío con nuestro cadete', ['in', 'mando uber o tienen cadete?']), false);
es('desayuno con envío', uber('Pasame la dirección con alguna referencia', ['in', 'quiero un desayuno con envio']), false);

const tarj = (t: string, ...m: [string, string, string?][]) => E.ofreceTarjetaParaLoNavideno(t, c(...m)) !== null;
es('tarjeta pan dulce', tarj('Sí, con tarjeta naranja sí! Pero en el local nada más, y lleva 10% de recargo.', ['in', 'Me gustarían dos budines y un pan dulce']), true);
es('tarjeta cookies', tarj('Con tarjeta sí, pero en el local, que tiene 10% de recargo', ['in', 'quiero dos cookies de nutella']), false);
es('tarjeta que no', tarj('Con tarjeta no se puede: los box navideños van por transferencia'), false);

const RECIBIDO = 'Recibido! 🙌🏼 Ya nos ponemos a armar tu pedido, puede demorar unos minutos.';
const rec = (t: string, ...m: [string, string, string?][]) => E.recibidoSinComprobante(t, c(...m), 'miskapedidos');
es('sin comprobante', rec(RECIBIDO, ['in', 'hoy'], ['out', 'Te paso el alias: miskapedidos']), true);
es('con imagen', rec(RECIBIDO, ['out', 'alias: miskapedidos'], ['in', '[imagen]']), false);
es('con archivo', rec(RECIBIDO, ['out', 'alias: miskapedidos'], ['in', '[archivo comprobante.pdf]']), false);
es('dijo que transfirió', rec(RECIBIDO, ['out', 'alias: miskapedidos'], ['in', 'listo, ya transferí']), false);
es('intervino el local', rec(RECIBIDO, ['out', 'alias: miskapedidos'], ['out', 'ya lo vi, gracias', 'human']), false);
es('recibido y alias', rec('Recibido! El total es $11.500. Te paso el alias', ['out', 'alias: miskapedidos']), false);

const man = (t: string, h = '2026-12-31') => E.ofreceMananaCerrado(t, h) !== null;
es('o para mañana', man('Hoy mismo (antes de las 16 hs) o para mañana?'), true);
es('encargar para mañana', man('De 10 porciones hoy no nos quedan, pero podés encargar cualquiera de estas para mañana'), true);
es('dice cerrado', man('Mañana viernes estamos cerrados, pero podés encargar para el sábado'), false);
es('a la mañana', man('Lo podés retirar el sábado a la mañana'), false);
es('mañana abierto', man('Hoy mismo o para mañana?', '2027-01-02'), false);
es('corrige', E.corregirMananaCerrado('Hoy mismo o para mañana?', '2026-12-31'), 'Hoy mismo o para el sábado 2 de enero?');

const CAT = [{ name: 'Tarta de frutilla' }, { name: 'Torta Franui 20 porciones' }];
const tarta = (...m: [string, string, string?][]) => E.tartaQueNoEstaCargada(c(...m), CAT);
es('franui', tarta(['in', 'la tarta de franui que subieron te queda disponible??']), { nombre: 'Franui', recien: true });
es('ya contestada', tarta(['in', 'la tarta de franui?'], ['out', 'Lo consulto'], ['in', 'dale'])?.recien, false);
es('torta franui', tarta(['in', 'quiero la torta franui']), null);
es('la cargaron', E.tartaQueNoEstaCargada(c(['in', 'tarta de durazno?']), [{ name: 'Tarta de durazno' }]), null);
es('niega 1', E.niegaLaTarta('La única tarta que hacemos es la de frutilla'), true);
es('niega 2', E.niegaLaTarta('Tarta de durazno no tenemos, pero sí otras'), true);
es('niega 3', E.niegaLaTarta('Las tartas que hacemos son solo de frutilla'), true);
es('no niega', E.niegaLaTarta('Lo consulto con el local y en un ratito te confirman. También está la Torta Franui'), false);

es('items en texto', listaDeItems('[{"producto_id": "mini-kinder", descripcion": "Mini torta Kinder", "cantidad": 1}]'), [
  { producto_id: 'mini-kinder', descripcion: 'Mini torta Kinder', cantidad: 1 },
]);
es('items bien', listaDeItems([{ a: 1 }]), [{ a: 1 }]);
es('items rotos', listaDeItems('nada'), []);

console.log(mal ? `${mal} MAL` : 'TODO BIEN');
process.exit(mal ? 1 : 0);
