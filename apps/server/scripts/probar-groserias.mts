/** Ninguna mala palabra sale a una clienta (29/12). */
import { malasPalabras, sacarMalasPalabras } from '../src/core/policies/groserias.ts';
let mal = 0;
for (const [t, sale, clienta = ''] of [
  ['Ay, boluda, me encantaría 💕 pero no puedo hacerlo.', 'Ay, me encantaría 💕 pero no puedo hacerlo.'],
  ['No te mandé una foto en particular, boluda 😅 Te mostré los tres box.', 'No te mandé una foto en particular 😅 Te mostré los tres box.'],
  ['Boluda, qué lindo! Contame', 'Qué lindo! Contame'],
  ['Viene bien completo con boludeces de terror', 'Viene bien completo con cositas de terror'],
  ['Qué cagada. El Uber lo mandás vos.', 'El Uber lo mandás vos.'],
  ['La tarjeta dice "Feliz cumple boludo!"', null, 'que diga feliz cumple boludo'],
  ['La tarjeta puede decir "Dale con todo, boludo!"', 'x'],
  ['Apellido: Gil. Va con una disputa de sabores, reputación y computadora', null],
  ['Che, hoy no nos queda. Tarta de frutos rojos y tarada no', 'x'],
] as [string, string | null, string?][]) {
  const m = malasPalabras(t, clienta).length > 0, s = sacarMalasPalabras(t, clienta);
  const ok = sale === null ? !m && s === t : m && !malasPalabras(s, clienta).length && (sale === 'x' || s === sale);
  if (!ok) mal++; console.log(ok ? 'ok ' : 'MAL', t, m ? `→ ${s}` : '');
}
console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
