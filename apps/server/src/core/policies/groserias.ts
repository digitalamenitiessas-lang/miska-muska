/*
  UNA MALA PALABRA NO SALE, NI CON CARIÑO (Agus, 29/12).

  "Ay, boluda, me encantaría 💕" le escribió el bot a una clienta que pedía un
  helado de regalo, y el local tuvo que pedir disculpas. No era la primera: el
  23/12 "no te mandé una foto en particular, boluda", y en octubre "boludeces de
  terror". Entre amigas pasa; a una clienta no se le dice.

  Se rehace el mensaje; si vuelve, la palabra se saca acá. Si la escribió la
  clienta y el bot la está citando entre comillas (la dedicatoria de una
  tarjeta), se deja.
*/
const plano = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const RAIZ =
  'bolud[a-záéíóúñ]*|pelotud[a-záéíóúñ]*|tarad[oa]s?|idiotas?|est[uú]pid[oa]s?|imb[eé]cil(?:es)?|forr[oa]s?|mierdas?|carajo|' +
  'put[oa]s?|culiad[oa]s?|culead[oa]s?|cagad[oa]s?|hdp|vergas?|joder|coño|pendej[oa]s?|mog[oó]lic[oa]s?';
const MALA = new RegExp(`(?<![\\p{L}\\d])(?:${RAIZ})(?![\\p{L}\\d])`, 'giu');
const COMILLAS = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g;

/** Las malas palabras del mensaje. `clienta` es lo que escribió ella: lo que se le cita no cuenta. */
export function malasPalabras(texto: string, clienta = ''): string[] {
  const suyo = plano(clienta);
  const mirar = texto.replace(COMILLAS, (c) => c.replace(MALA, (m) => (suyo.includes(plano(m)) ? '' : m)));
  return [...new Set([...mirar.matchAll(MALA)].map((m) => m[0].toLowerCase()))];
}

/** Último recurso: "Ay, boluda, me encantaría" queda "Ay, me encantaría"; lo que no es un trato se va con su oración. */
export function sacarMalasPalabras(texto: string, clienta = ''): string {
  if (!malasPalabras(texto, clienta).length) return texto;
  const suelta = (r: string, flags = 'giu') => new RegExp(r.replace('MALA', `(?:${RAIZ})(?![\\p{L}\\d])`), flags);
  return texto
    .replace(/(?<![\p{L}])boludeces(?![\p{L}])/giu, 'cositas')
    .split(/(\n+|(?<=[.!?])\s+)/)
    .map((o, k) => {
      if (k % 2 || !malasPalabras(o, clienta).length) return o;
      const sinTrato = o
        .replace(suelta('^\\s*MALA\\s*,\\s*'), '')
        .replace(suelta(',\\s*MALA(?=\\s*(?:,|[.!?]|$|[^\\p{L}\\d\\s,.!?]))'), '');
      return malasPalabras(sinTrato, clienta).length ? '' : sinTrato && sinTrato !== o && /^\p{Lu}/u.test(o) ? sinTrato[0]!.toUpperCase() + sinTrato.slice(1) : sinTrato;
    })
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
