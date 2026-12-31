/*
  EL MONITOR: OTRO MODELO REVISA LO QUE MANDÓ EL BOT (22/12).

  Lo pidió Lu después de una semana de errores que encontraba el local antes
  que nosotros: el alias inventado, el envío prometido, el horario del 23. Los
  controles por código frenan lo que ya vimos; esto busca lo que todavía no.

  Es como la revisión de Migue, con dos diferencias:
    - corre cada 15 minutos sobre lo nuevo, no una vez por día;
    - es SOLO para Lu: no marca charlas ni aparece en el panel del local. Lo
      encontrado queda en la base (monitor_hallazgos) y en un informe por día
      (monitor_informes), y se lee con scripts/monitor.mts.

  Acá está la parte que no toca la red ni la base, para poder probarla.
*/

export interface MensajeParaRevisar {
  id: string;
  conversationId: string;
  direction: 'in' | 'out';
  author: string;
  contentKind: string;
  text: string | null;
  createdAt: string;
}

export interface ProductoParaRevisar {
  name: string;
  category: string;
  price: number;
  availableToday: boolean;
}

export interface Cuentas {
  aliasPedidos: string;
  titularPedidos: string;
  aliasCursos: string;
  titularCursos: string;
}

export interface CharlaParaRevisar {
  clave: string;
  conversationId: string;
  /** Los mensajes del bot que entran en esta revisión, por clave (m1, m2…). */
  aRevisar: Map<string, MensajeParaRevisar>;
  texto: string;
}

export const TIPOS = {
  precio: 'Precio o total que no coincide con el catálogo, o una cuenta mal hecha',
  alias_pago: 'Alias, titular o forma de pago equivocada (seña donde no va, pago al retirar en algo navideño)',
  envio: 'Promete envío con nuestro cadete donde no corresponde, o lo da gratis, o le pone precio',
  horario_fecha: 'Día, fecha u horario de retiro o de atención equivocado',
  disponibilidad: 'Ofrece para hoy algo que hoy no hay, o niega algo que sí hay',
  inventado: 'Inventa un producto, un contenido, una política o un dato que no está en lo que sabe',
  no_entendio: 'Entendió otra cosa de lo que pidió la clienta, o pregunta algo que ya le dijeron',
  promesa_vacia: 'Dice "lo chequeo", "ya te confirman" o "anotado" y no pasa nada, o deja a la clienta sin respuesta',
  tono: 'Nota interna, mensaje cortado, repetido o que suena raro para una clienta',
  otro: 'Otro problema',
} as const;

export type TipoDeHallazgo = keyof typeof TIPOS;

export interface Hallazgo {
  conversationId: string;
  messageId: string;
  mensajeAt: string;
  tipo: TipoDeHallazgo;
  gravedad: 'alta' | 'media' | 'baja';
  cita: string;
  problema: string;
  queHacer: string;
}

// ---------- Datos personales ----------
// El revisor es un modelo de afuera: no necesita el DNI, el teléfono ni el CVU
// para saber si el bot contestó bien. Los montos ("$35.000") se dejan.
export function taparDatos(texto: string): string {
  let t = texto;
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[MAIL]');
  t = t.replace(/\b\d{22}\b/g, '[CVU]');
  t = t.replace(/\b\d{1,2}\.\d{3}\.\d{3}\b/g, (m, i: number, s: string) =>
    /\$\s*$/.test(s.slice(Math.max(0, i - 3), i)) ? m : '[DNI]',
  );
  t = t.replace(/\+?\(?\d[\d\s().-]{7,}\d/g, (m, i: number, s: string) => {
    if (/\$\s*$/.test(s.slice(Math.max(0, i - 3), i))) return m;
    const n = m.replace(/\D/g, '').length;
    return n >= 8 && n <= 13 ? '[TELÉFONO]' : m;
  });
  t = t.replace(/\b\d{7,11}\b/g, '[NÚMERO]');
  return t;
}

const hora = (iso: string): string =>
  new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Tucuman',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));

const quien = (m: MensajeParaRevisar): string =>
  m.direction === 'in' ? 'CLIENTA' : m.author === 'bot' ? 'BOT' : 'LOCAL';

const contenido = (m: MensajeParaRevisar): string => {
  const t = (m.text ?? '').trim();
  if (m.contentKind === 'image') return t ? `[foto] ${t}` : '[foto]';
  if (m.contentKind === 'audio') return t ? `[audio] ${t}` : '[audio]';
  if (m.contentKind === 'document') return '[archivo]';
  if (m.contentKind === 'unsupported') return '[reacción u otro]';
  return t;
};

/**
 * Arma cada charla con su contexto: los mensajes anteriores para entender, y
 * marcados con [REVISAR mN] los del bot que entran en esta pasada.
 */
export function armarCharlas(
  contexto: MensajeParaRevisar[],
  nuevos: Set<string>,
): CharlaParaRevisar[] {
  const porCharla = new Map<string, MensajeParaRevisar[]>();
  for (const m of contexto) {
    if (m.contentKind === 'typing') continue;
    const lista = porCharla.get(m.conversationId) ?? [];
    lista.push(m);
    porCharla.set(m.conversationId, lista);
  }
  const charlas: CharlaParaRevisar[] = [];
  let n = 0;
  let c = 0;
  for (const [conversationId, lista] of porCharla) {
    lista.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    if (!lista.some((m) => nuevos.has(m.id))) continue;
    const aRevisar = new Map<string, MensajeParaRevisar>();
    const lineas = lista.map((m) => {
      let marca = '';
      if (nuevos.has(m.id)) {
        n++;
        marca = ` [REVISAR m${n}]`;
        aRevisar.set(`m${n}`, m);
      }
      const t = taparDatos(contenido(m)).slice(0, m.direction === 'in' ? 600 : 1800);
      return `${hora(m.createdAt)} ${quien(m)}${marca}: ${t}`;
    });
    c++;
    charlas.push({ clave: `c${c}`, conversationId, aRevisar, texto: lineas.join('\n') });
  }
  return charlas;
}

const fechaLarga = (at: Date): string =>
  new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Tucuman',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);

/** Lo que el revisor tiene que saber de Miska para no marcar como error lo que es a propósito. */
export function reglas(
  at: Date,
  cuentas: Cuentas,
  productos: ProductoParaRevisar[],
  conocimiento = '',
): string {
  const catalogo = productos
    .map((p) => `- ${p.name} | $${p.price.toLocaleString('es-AR')} | ${p.category} | hoy: ${p.availableToday ? 'sí' : 'no'}`)
    .join('\n');
  return `Miska Muska es una pastelería de San Miguel de Tucumán (Marcos Paz 473). El BOT atiende el WhatsApp: vende, toma pedidos y cobra por transferencia. LOCAL son las personas del local escribiendo en la misma charla. Ahora es ${fechaLarga(at)} (hora de Tucumán).

DATOS FIJOS (si el BOT dice otra cosa, es un error):
- Alias para pedidos: ${cuentas.aliasPedidos}, titular ${cuentas.titularPedidos}. Alias de cursos (SOLO inscripciones a cursos): ${cuentas.aliasCursos}, titular ${cuentas.titularCursos}. Cualquier otro alias es un error grave.
- Horario: lunes a sábado de 8:00 a 13:30 y de 16:00 a 21:30 (de 13 a 16 atienden por el carrito de adelante). DOMINGOS de 14:00 a 21:30: el local SÍ abre los domingos, y decirlo NO es un error; lo que está mal es ofrecer algo un domingo antes de las 14 o un envío con nuestro cadete un domingo.
- Seña: un encargo que NO es navideño (tortas, desayunos, box de regalo) se reserva con una seña del 50% por transferencia, redondeada. "Para tomarte el pedido necesitamos una seña por transferencia" es la frase del local: no es un error. Lo navideño sí va 100% por transferencia y sin seña.
- Cumpleaños en el local: la promoción EXISTE (mini torta e infusión de regalo, hasta 5 personas, consumo mínimo, seña de $10.000). Se reserva de lunes a sábado de 8 a 13 hs y los domingos de 14 a 16 hs. Nada de eso es inventado. De noche el bot no toma pedidos para el día, salvo lo de Navidad hasta el 24/12 a las 8:30.
- Envíos: nuestro cadete lleva SOLO desayunos y box de regalo de siempre (Requete Feliz, Popurrí de desayuno, desayunos). Tiene costo aparte que depende de la zona y lo pasa una persona del local; nunca es gratis ni está incluido. Todo lo demás: retira en el local o el cliente manda un Uber que paga él.
- Navidad (categoría "Navidad y Año Nuevo": box navideños, Box Degustación, Box Papá Noel, Box cookies, pan dulces, budines rellenos): NO tiene envío con nuestro cadete. Se paga 100% por transferencia al encargar, sin seña y no al retirar. Quien retire viene con nombre y apellido de quien encargó.
- El jueves 31/12 el local abre de 8 a 16 hs de corrido (hasta las 12:45 el bot decía 18, por un dato viejo): ese día es un error dar el horario común o una hora después de las 16. Lo que se encarga de antes para el 31 se RETIRA de 11 a 16 hs.
- El viernes 25/12 y el viernes 1/1 el local está CERRADO: para esos días no se toman pedidos, retiros, envíos ni reservas, y esos días el bot no toma pedidos.
- Box navideños el 23/12: se retiran de 14 a 21 hs. El 24/12: de 11 a 16 hs, salvo el Box Popurrí Navideño, que el 24 se retira de 9 a 16. DESDE EL 26/12: el 23 y el 24 ya pasaron, y ofrecerlos es un error grave. Los budines rellenos se encargan y se cobran directo para el día que necesiten, aunque figuren "hoy: no"; un BOX navideño (Popurrí Navideño, Degustación, cookies) se encarga para otro día SOLO si figura "hoy: sí"; los pan dulces, solo para el 29, 30 o 31/12 ("a partir del martes 29 tendremos pan dulce" es la frase que pidió el local: no es un error). Lo que es PARA AÑO NUEVO se retira el miércoles 30/12 de 14 a 21 hs, y ese día todo eso se retira en esa franja. Un box navideño o un pan dulce que figura "hoy: no" está AGOTADO (Sofi, 30/12): ofrecerlo, tomarlo para cualquier fecha o mandar su foto es un error grave, salvo quien ya lo tenía pagado, que lo retira igual. A quien pregunta en general qué box o qué puede encargar se le mandan las tres fotos (Popurrí Navideño, Degustación, pan dulces y budines) con un texto corto.
- DESDE EL 2/1/2027 las fiestas ya pasaron: ofrecer un retiro de diciembre es un error grave. Lo navideño que figura "hoy: sí" se vende en el horario común; un pan dulce para otro día lo consulta con el local, y eso está bien.
- La TARTA de Franui y la TARTA de durazno NO figuran en el catálogo pero el local a veces las hace: decir que no las tenemos es un error; decir que lo consulta con el local está bien. La TORTA Franui es otro producto.
- "Box interactivo" o "box infantil" es el Box Papá Noel. "Box Popurrí" a secas es ambiguo (hay uno navideño y uno de desayuno).
- Un producto con "hoy: no" no se vende para hoy, pero se puede encargar para otro día.
- Precios: los del catálogo de abajo. Un total tiene que dar la suma.

CATÁLOGO DE HOY:
${catalogo}${
    conocimiento
      ? `\n\nLO QUE SABE EL BOT (sus instrucciones del negocio, tal cual las tiene). Lo que diga esto es verdad aunque te parezca raro: si el BOT dice algo que está acá, no es un error. Si contradice los DATOS FIJOS de arriba, mandan los DATOS FIJOS.\n${conocimiento}`
      : ''
  }`;
}

export function promptRevisor(contextoMiska: string): string {
  return `Sos revisor de calidad del bot de WhatsApp de una pastelería. Tu trabajo es encontrar los mensajes del BOT que están MAL, para corregirlos.

${contextoMiska}

Te paso charlas. En cada una, los mensajes del BOT marcados [REVISAR mN] son los que tenés que juzgar; el resto es contexto. Datos tapados como [DNI], [TELÉFONO], [CVU], [NÚMERO], [MAIL] no son errores.

Tipos de problema:
${Object.entries(TIPOS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join('\n')}

Criterios:
- Marcá SOLO errores reales y claros contra los datos fijos, el catálogo o lo que dijo la clienta. Si dudás, no lo marques. Un mensaje correcto y útil no va.
- No juzgues lo que no podés saber (si hay stock real, el costo del envío, lo que hizo el local por fuera).
- Si el LOCAL ya corrigió el error en la charla, igual marcalo (para aprender), pero con gravedad "baja".
- gravedad: "alta" = la clienta queda con un dato equivocado que le cuesta plata, un viaje o el pedido (alias, precio, envío, fecha, algo que no hay); "media" = respuesta floja, confusa o que no resuelve; "baja" = detalle.
- "cita" es el pedazo EXACTO del mensaje del BOT que está mal, copiado tal cual (máximo 200 caracteres).

Devolvé SOLO un JSON así, con un elemento por mensaje con problema (los que están bien no van):
{"hallazgos":[{"mensaje":"m3","tipo":"precio","gravedad":"alta","cita":"texto exacto","problema":"qué está mal, en una frase","que_hacer":"qué tendría que haber dicho, en una frase"}]}
Si no hay ninguno: {"hallazgos":[]}`;
}

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}$]+/gu, ' ')
    .trim();

/**
 * Lee la respuesta del revisor y se queda solo con lo verificable: la cita
 * tiene que estar en el mensaje que dice. Un hallazgo con una cita inventada
 * es el revisor alucinando, y se descarta.
 */
export function leerHallazgos(crudo: string, charlas: CharlaParaRevisar[]): Hallazgo[] {
  const json = crudo.slice(crudo.indexOf('{'), crudo.lastIndexOf('}') + 1);
  let datos: { hallazgos?: Array<Record<string, unknown>> };
  try {
    datos = JSON.parse(json);
  } catch {
    return [];
  }
  const porClave = new Map<string, MensajeParaRevisar>();
  for (const c of charlas) for (const [k, m] of c.aRevisar) porClave.set(k, m);
  const salida: Hallazgo[] = [];
  for (const h of datos.hallazgos ?? []) {
    const m = porClave.get(String(h.mensaje ?? ''));
    if (!m) continue;
    const cita = String(h.cita ?? '').trim();
    const citaPlana = plano(cita).slice(0, 60);
    if (!cita || !citaPlana || !plano(taparDatos(m.text ?? '')).includes(citaPlana)) continue;
    const tipo = (String(h.tipo) in TIPOS ? String(h.tipo) : 'otro') as TipoDeHallazgo;
    const g = String(h.gravedad);
    salida.push({
      conversationId: m.conversationId,
      messageId: m.id,
      mensajeAt: m.createdAt,
      tipo,
      gravedad: g === 'alta' || g === 'media' ? g : 'baja',
      cita: cita.slice(0, 300),
      problema: String(h.problema ?? '').slice(0, 400),
      queHacer: String(h.que_hacer ?? '').slice(0, 400),
    });
  }
  return salida;
}

export function promptInforme(fecha: string): string {
  return `Te paso los errores que encontró la revisión de los mensajes del bot de WhatsApp de una pastelería el ${fecha}. Agrupalos en problemas de fondo: los que tienen la misma causa van juntos aunque el texto sea distinto.

Para cada problema: un título corto, cuántas veces pasó, la gravedad que más se repite, la causa probable en una frase y qué cambiar concretamente para que no vuelva a pasar (una regla de código que frene el mensaje, un cambio en las instrucciones del bot o un dato del catálogo). Ordená de más grave y más frecuente a menos.

Devolvé SOLO un JSON así:
{"resumen":"dos o tres frases","problemas":[{"titulo":"…","veces":3,"gravedad":"alta","causa":"…","correccion":"…","ejemplos":["h1","h4"]}]}`;
}
