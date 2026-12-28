/** Cadete en domingo, merendar en el local y "sin dulce de leche" (27/12). Con un JSON de mensajes recorre charlas reales. */
import { readFileSync } from 'node:fs';
import { corregirCadeteEnDomingo, ofreceCadeteEnDomingo } from '../src/core/policies/domingo-sin-cadete.js';
import { corregirMerendar, niegaMerendar } from '../src/core/policies/merendar.js';
import { aclararDulceDeLeche, ofreceConDulceDeLeche } from '../src/core/policies/sin-dulce-de-leche.js';
const DOM = '2026-12-27';
let mal = 0;
const ok = (n: string, c: boolean, v: unknown = '') => { if (!c) { mal++; console.log('MAL', n, '=>', v); } };
const i = (text: string) => ({ direction: 'in', text });
const cami = 'Hoy atendemos hasta las 21:30. Y sí hacemos envíos: con nuestro cadete si es un desayuno o un box, o podés mandar un Uber a retirar lo que necesites.';
ok('cami', !!ofreceCadeteEnDomingo(cami, [i('hoy hacen envios?')], DOM));
ok('cami corregido', !ofreceCadeteEnDomingo(corregirCadeteEnDomingo(cami, [], DOM), [], DOM), corregirCadeteEnDomingo(cami, [], DOM));
ok('gift', ofreceCadeteEnDomingo('La enviamos digital por el chat, así que es al toque.', [], DOM) === null);
ok('no tiene', ofreceCadeteEnDomingo('No tiene envío con cadete nuestro, lo podés retirar o mandar un Uber', [], DOM) === null);
const siSolo = 'Sí! Contame qué estabas buscando 🙌🏼';
const preg = [i('Hola están haciendo envíos ?')];
ok('si a secas', !!ofreceCadeteEnDomingo(siSolo, preg, DOM) && !ofreceCadeteEnDomingo(corregirCadeteEnDomingo(siSolo, preg, DOM), preg, DOM), corregirCadeteEnDomingo(siSolo, preg, DOM));
ok('si con uber', ofreceCadeteEnDomingo('Sí! Podés mandar un Uber', preg, DOM) === null);
ok('si a otra cosa', ofreceCadeteEnDomingo('Sí, tenemos cookies', [i('tienen cookies?')], DOM) === null);
ok('lunes', ofreceCadeteEnDomingo(cami, [], '2026-12-28') === null);
ok('meli', !!ofreceCadeteEnDomingo('Holaa Meli! Sí, estamos haciendo envíos hoy 🚗', [], DOM));
ok('uber', ofreceCadeteEnDomingo('Sí, hacemos envíos. Te recomiendo mandar un Uber Moto a retirarlo.', [], DOM) === null);
ok('otro dia', ofreceCadeteEnDomingo('Perfecto, así el cadete sabe cuándo llegar', [i('el desayuno es para el martes')], DOM) === null);
ok('bien dicho', ofreceCadeteEnDomingo('Hoy es domingo y no tenemos cadete, pero podés mandar un Uber', [], DOM) === null);
const mer = 'Somos pastelería 🙈 no tenemos lugar para merendar acá, pero sí puedo recomendarte qué llevar.';
ok('merendar', !!niegaMerendar(mer) && !niegaMerendar(corregirMerendar(mer)), corregirMerendar(mer));
ok('no reserva', niegaMerendar('La merienda es por orden de llegada, no se reservan mesas 🙈') === null);
ok('sorrentinos', niegaMerendar('Los sorrentinos van congelados, no se pueden comer en el local') === null);
const pide = [i('Yo quiero algo q sea rico pero q no tenga dulce de leche')];
const oferta = '🧁 Muffins: chocolate, maracuyá o pistacho\n🍰 Mini tortas: Matilda, Kinder o Tres leches\n🥤 Pote de helado + cookie: americana o dulce de leche';
ok('ddl', ofreceConDulceDeLeche(oferta, pide).length === 3, ofreceConDulceDeLeche(oferta, pide));
ok('ddl sin pedirlo', ofreceConDulceDeLeche(oferta, [i('que tienen?')]).length === 0);
ok('ddl aclarado', ofreceConDulceDeLeche(aclararDulceDeLeche('Muffin pistacho', ['la Tres leches']), pide).length === 0);
ok('ddl aclara', ofreceConDulceDeLeche('La tres leches lleva dulce de leche, te conviene la Matilda', pide).length === 0);
console.log(mal ? `${mal} MAL` : 'TODO OK');
if (process.argv[2]) {
  type M = { t: string; c: string; h: string; d: string; a: string };
  const charlas = new Map<string, M[]>();
  let n = 0;
  for (const x of JSON.parse(readFileSync(process.argv[2], 'utf8')) as M[]) {
    const previa = charlas.get(x.c) ?? [];
    if (x.d === 'out' && x.a === 'bot') {
      n++;
      const h = previa.map((y) => ({ direction: y.d, text: y.t }));
      const a = ofreceCadeteEnDomingo(x.t, h, x.h.slice(0, 10));
      const b = niegaMerendar(x.t);
      const c = ofreceConDulceDeLeche(x.t, h);
      const clienta = previa.filter((y) => y.d === 'in').slice(-2).map((y) => y.t.slice(0, 90)).join(' / ').replace(/\n/g, ' ');
      if (a) console.log(`[DOMINGO] ${x.h} ${x.c} «${clienta}» => ${a}`);
      if (b) console.log(`[MERENDAR] ${x.h} ${x.c} «${clienta}» => ${b}`);
      if (c.length) console.log(`[DDL] ${x.h} ${x.c} «${clienta}» => ${c.join(', ')} :: ${x.t.replace(/\n/g, ' / ').slice(0, 260)}`);
    }
    previa.push(x);
    charlas.set(x.c, previa);
  }
  console.log(`${n} mensajes del bot`);
}
process.exit(mal ? 1 : 0);
