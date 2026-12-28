/*
  SÍ SE PUEDE MERENDAR EN EL LOCAL (27/12/2026).

  Cami preguntó qué merendar para ir con 3 o 4 personas y el bot le contestó
  "somos pastelería, no tenemos lugar para merendar acá". Hay mesas: la merienda
  es por orden de llegada, lo que no hay es reserva.
*/
const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oraciones = (t: string): string[] => t.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());

export const FRASE_MERENDAR = 'Sí, podés venir a merendar al local 🙌🏼 Las mesas son por orden de llegada.';

const NO_HAY_LUGAR = [
  /\bno (?:tenemos|hay|contamos con|disponemos de)\s+(?:un |ningun )?(?:lugar|espacio|mesas?|mesitas?|salon|sillas)\b(?!\s+(?:libres?|disponibles?|reservad))/,
  /\bno (?:se puede|pueden|podes|podrias)\s+(?:venir a )?(?:merendar|sentar\w*|comer|consumir|tomar)\b[^.!?\n]{0,25}\b(?:aca|en el local|adentro)\b/,
  /\b(?:somos|es|vendemos|atendemos) (?:solo|solamente|unicamente) para llevar\b/,
];
const OTRA_COSA = /\breserv|\bsorrentin|\bcongelad|\bcumple/;

/** La oración que dice que no se puede merendar en el local, o null. */
export function niegaMerendar(texto: string): string | null {
  for (const o of oraciones(texto)) {
    const p = plano(o);
    if (!OTRA_COSA.test(p) && NO_HAY_LUGAR.some((re) => re.test(p))) return o.trim();
  }
  return null;
}

export function corregirMerendar(texto: string): string {
  const mal = niegaMerendar(texto);
  return mal ? texto.replace(mal, FRASE_MERENDAR) : texto;
}
