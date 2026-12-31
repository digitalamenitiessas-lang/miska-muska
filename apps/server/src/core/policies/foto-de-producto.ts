/*
  LA FOTO DE UN BOX NO ES UN COMPROBANTE (monitor, 30/12).

  Nano mandó la captura de un box con "De este tenes?" y el panel pidió cargar el
  pedido "porque mandó la transferencia". Lo que la clienta escribe con la foto
  alcanza para saberlo: pregunta si hay, cuánto sale o qué trae. "¿Cuánto era el
  total?" o "¿a ese nombre?" se escriben pagando, y no cuentan.
*/
const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const PIDE =
  /\b(?:tenes|tienen|tenen|tendras?|tendran|hay|queda|quedan|venden|vendes|hacen|precio|valor)\b|\bcuanto (?:me )?(?:sale|salen|cuesta|vale|esta|saldria)\b|\bque (?:trae|incluye)\b|\bse (?:lo |la )?puede pedir\b/;
const PAGO = /\b(?:transfer\w*|comprobante|pago|pague|alias|cuenta|titular|total)\b/;

export function preguntaPorUnProducto(texto: string | null | undefined): boolean {
  const t = plano(texto ?? '').replace(/^\[[^\]]*\]\s*/, '');
  return t.includes('?') && PIDE.test(t) && !PAGO.test(t);
}
