/** "Que insinúe comprar el Degustación o los pan dulces y budines" (Agus, 30/12). Casos reales de esa tarde. */
import { fraseDeAgotado, ponerAntesDeLaPregunta, sugerirAlternativas } from '../src/core/policies/box-popurri.ts';
import type { Product } from '../src/core/types/domain.ts';
let mal = 0;
const p = (name: string, price: number, availableToday: boolean) => ({ id: name, name, price, availableToday, category: 'navidad' }) as unknown as Product;
const cat = [p('Box Felices Fiestas', 45000, false), p('Box Popurrí Navideño', 30000, false), p('Box Degustación', 48000, true), p('Pan dulce relleno de dulce de leche y garrapiñadas 1/4 kg', 18000, true), p('Pan dulce Kinder 1/2 kg', 35000, false), p('Budín relleno de Nutella y Ferrero', 20000, true)];
const D = /Degustaci/, S = /pan dulces y budines rellenos/i;
const ver = (t: string, antes: string[], box: boolean, sueltos: boolean, c = cat) => {
  const r = sugerirAlternativas(t, antes, c) ?? ''; const ok = D.test(r) === box && S.test(r) === sueltos; if (!ok) mal++;
  console.log(ok ? '  ✓' : '  ✗', t.replace(/\n/g, ' / ').slice(0, 95), '=>', r || 'nada');
  if (ok && r) console.log('      ', ponerAntesDeLaPregunta([t], r)[0]!.replace(/\n/g, ' / ').slice(-190));
};
ver('El Box Felices Fiestas se agotó 🙈\n\nSi ya lo tenías encargado, trae:\n🧁 3 mini pan dulces rellenos (Nutella, Kinder y dulce de leche)\n🧁 2 budines rellenos (dulce de leche y Nutella)\n\nQuerés ver otras opciones que tenemos disponibles?', [], true, true);
ver('El Box Felices Fiestas se agotó 🙈\n\nPero te paso lo que sí tenemos disponible: el Box Degustación sale $48.000 y trae 16 porciones de postres.\n\nTe gusta? Para cuándo lo querés?', [], false, true);
ver('El Box Felices Fiestas se agotó 🙈\n\nLo que sí tenemos hoy es el Box Degustación ($48.000). Te interesa?', [], false, true);
ver('El Box Popurrí Navideño se agotó 🙈 pero te tengo el Box Degustación ($48.000).\n\nTambién tenemos budines rellenos ($20.000 cada uno) y pan dulces de varios sabores.', [], false, false);
ver('Ese Box Popurrí Navideño se agotó 🙈\n\n🧁 Budín relleno de dulce de leche - $20.000\n🍰 Pan dulce relleno: 1/4 kg - $18.000\n\nTe gustaría?', [], true, false);
ver('El Box Felices Fiestas se agotó 🙈', ['🎄 Box Degustación ($48.000)\n🍞 Pan dulces rellenos y budines rellenos, desde $18.000'], false, false);
ver('El Box Popurrí Navideño se agotó 🙈 Tu total por el Degustación es $48.000, te paso el alias', [], false, false);
ver('Hoy no nos queda la cookie pistacho 🙈', [], false, false);
ver('El Pan dulce Kinder se agotó 🙈 pero tenemos el de dulce de leche', [], false, false);
ver('Perfecto, el Box Degustación para mañana', [], false, false);
ver('El Box Felices Fiestas se agotó 🙈', [], false, true, cat.map((x) => /Degusta/.test(x.name) ? { ...x, availableToday: false } : x));
ver(fraseDeAgotado('Box Felices Fiestas', cat), [], false, false);
console.log(mal ? `\n${mal} MAL` : '\nTODO OK'); process.exit(mal ? 1 : 0);
