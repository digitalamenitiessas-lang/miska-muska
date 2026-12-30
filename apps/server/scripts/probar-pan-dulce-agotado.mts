/** "Pan dulce y budines hay en stock; únicamente pan de 1/4 Kinder no hay" (Sofi, 30/12). Ver policies/pan-dulce.ts. */
import { agotadosQueNombra, alternativasDe, fraseDeAgotado } from '../src/core/policies/box-popurri.ts';
import { estadoPanDulce, marcarPanDulceAgotado, panDulceDeHoyMal } from '../src/core/policies/pan-dulce.ts';
import { seAgoto, seEncargaProducto } from '../src/core/policies/rules.ts';
import type { Product } from '../src/core/types/domain.ts';
let mal = 0;
const ver = (ok: boolean, t: string) => { if (!ok) mal++; console.log(ok ? '  ✓' : '  ✗', t.replace(/\n/g, ' / ').slice(0, 170)); };
const p = (name: string, price: number, availableToday: boolean) => ({ id: name, name, price, availableToday, category: 'navidad' }) as unknown as Product;
const k14 = p('Pan dulce Kinder 1/4 kg', 20000, false);
const cat = [
  p('Box Popurrí Navideño', 30000, false), p('Box Degustación', 48000, true),
  p('Pan dulce Kinder 1/2 kg', 35000, true), k14,
  p('Pan dulce relleno de Nutella y Ferrero 1/2 kg', 35000, true), p('Pan dulce relleno de Nutella y Ferrero 1/4 kg', 20000, true),
  p('Pan dulce relleno de dulce de leche y garrapiñadas 1/2 kg', 32000, true), p('Pan dulce relleno de dulce de leche y garrapiñadas 1/4 kg', 18000, true),
  p('Budín relleno de Nutella y Ferrero', 20000, true), p('Budín relleno de dulce de leche', 20000, false),
];
ver(seAgoto(k14) && !seEncargaProducto(k14), 'Kinder 1/4 apagado = agotado');
ver(!seAgoto(cat[2]!) && !seAgoto(cat[9]!), 'Kinder 1/2 y budín de dulce de leche siguen');
console.log('\nListas de hoy');
for (const [t, x] of [
  ['🧁 Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg (hoy no hay, pero lo podés encargar para el jueves 31)', '🧁 Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg agotado'],
  ['Pan dulces:\n- Nutella y Ferrero: 1/2 kg $35.000 · 1/4 kg $20.000\n- Kinder: 1/2 kg $35.000 · 1/4 kg $20.000', 'Pan dulces:\n- Nutella y Ferrero: 1/2 kg $35.000 · 1/4 kg $20.000\n- Kinder: 1/2 kg $35.000 · 1/4 kg agotado'],
  ['Pan dulce Kinder:\n1/2 kg $35.000\n1/4 kg $20.000', 'Pan dulce Kinder:\n1/2 kg $35.000\n1/4 kg agotado'],
  ['1/4 kg:\nPan dulce de Nutella y Ferrero — $20.000\nPan dulce Kinder — $20.000', '1/4 kg:\nPan dulce de Nutella y Ferrero — $20.000\nPan dulce Kinder — agotado'],
  ['1/2 kg:\nPan dulce Kinder — $35.000\n\n1/4 kg:\nPan dulce de Nutella y Ferrero — $20.000', null],
  ['Pan dulce de Nutella y Ferrero 1/4 kg $20.000 o Kinder 1/2 kg $35.000', null],
  ['El Box Popurrí trae 2 mini pan dulces (Nutella y Kinder) de 1/4 kg $20.000', null],
] as const) { const r = marcarPanDulceAgotado(t, cat); ver(r === x, `${t}${r === x ? '' : ' → ' + r}`); }
console.log('\nFrases');
for (const [t, x] of [
  ['El Pan dulce Kinder de 1/4 kg sale $20.000. Te lo anoto?', true],
  ['El Pan dulce Kinder 1/4 kg hoy no nos queda, pero lo podés encargar para el jueves 31', true],
  ['Tu Pan dulce Kinder 1/4 kg quedó encargado', true],
  ['El Pan dulce Kinder 1/4 kg se agotó 🙈 pero tenemos el de 1/2 kg ($35.000)', false],
  ['Pan dulce Kinder: 1/2 kg $35.000 · 1/4 kg agotado', false],
  ['El Pan dulce Kinder 1/2 kg sale $35.000', false],
  ['Pan dulce de Nutella y Ferrero 1/4 kg $20.000', false],
  ['El budín relleno de dulce de leche sale $20.000', false],
  [fraseDeAgotado('Pan dulce Kinder 1/4 kg', cat), false], [fraseDeAgotado('Box Popurrí Navideño', cat), false],
] as const) ver((agotadosQueNombra(t, cat).length > 0) === x, `${x ? 'frena' : 'pasa'}: ${t}`);
ver(panDulceDeHoyMal('El Pan dulce Kinder 1/4 kg se agotó 🙈 pero tenemos el de 1/2 kg', cat, '2026-12-30') === null, 'decir que se agotó está bien');
console.log('\n' + fraseDeAgotado('Pan dulce Kinder 1/4 kg', cat) + '\n\n' + fraseDeAgotado('Box Popurrí Navideño', cat) + '\n\n' + estadoPanDulce(cat, '2026-12-30') + '\n' + alternativasDe([k14], cat));
console.log(mal ? `\n${mal} MAL` : '\nTODO OK'); process.exit(mal ? 1 : 0);
