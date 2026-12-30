/*
  EL PRECIO QUE ESCRIBE EL MODELO EN `crear_pedido`.

  Solo se usa para lo que no está en el catálogo; lo demás sale del catálogo.

  29/12, Valentina: una matcha, un ice latte y una cookie. El modelo mandó las
  bebidas como `precio_unitario: 4.4`, porque acá $4.400 se escribe con punto y
  en JSON eso es cuatro coma cuatro. El total dio 5508.8, la base espera un
  entero, el pedido no se guardó y la clienta quedó esperando.

  Redondear lo habría guardado, pero a $5.509 en vez de $14.300. No hay nada que
  salga menos de $100, así que un número así de chico, o uno menor a mil con
  decimales, son miles escritos con punto.
*/
export function precioDeclarado(valor: unknown): number {
  let n: number;
  if (typeof valor === 'string') {
    const limpio = valor.replace(/[^0-9.,]/g, '');
    // "4.400", "14.300,50", "1.250.000": puntos de miles y coma decimal.
    n = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpio)
      ? Number(limpio.replace(/\./g, '').replace(',', '.'))
      : Number(limpio.replace(',', '.'));
    if (!limpio) return 0;
  } else {
    n = Number(valor);
  }
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 100 || (n < 1000 && !Number.isInteger(n))) n *= 1000;
  return Math.round(n);
}
