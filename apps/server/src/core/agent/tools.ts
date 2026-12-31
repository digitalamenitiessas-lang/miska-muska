/**
 * Herramientas que el modelo puede invocar. Cada una es una función sobre los
 * repositorios: nada de HTTP, nada de canales.
 *
 * El formato es el de "function calling" de OpenAI, que es el que habla
 * OpenRouter para todos los modelos (Claude, GPT, Gemini, Llama…). Los nombres y
 * descripciones están en español porque el modelo conversa en español y eso
 * mejora la elección de herramienta.
 */

import type { Repositories } from '../store/repositories.js';
import type {
  BotSettings,
  Conversation,
  Contact,
  Order,
  PendingReview,
  Product,
} from '../types/domain.js';
import {
  aliasDeCursos,
  claveDeCategoria,
  desayunoNoSaleAntesDe,
  DOMINGO_ABRE,
  esDomingo,
  MARGEN_MINIMO_DESAYUNO,
  NOCHE_DESDE,
  esDesayunoOBox,
  primeraHora,
  itemsQueTocanLaConsulta,
  nombreDeWhatsApp,
  normalizarNombre,
  notaDeUsoMensajeRapido,
  proximaHoraDePedidos,
  sePuedenTomarPedidos,
  seAgoto,
  validateOrder,
  type OrderDraft,
} from '../policies/rules.js';
import {
  FRANJA_23,
  FRANJA_24,
  esBoxDel23,
  esEl23,
  esEl24,
  horaFueraDeFranja,
  horaFueraDeFranja24,
} from '../policies/retiro-navidad.js';
import {
  FRANJA_DEGUSTACION,
  esBoxDegustacion,
  fechaValidaDegustacion,
  horaFueraDeDegustacion,
} from '../policies/box-degustacion.js';
import { precioDeclarado } from '../policies/precio-declarado.js';
import { nombreUsable, telefonoUsable } from '../policies/nombres.js';
import {
  comprometeLaManana,
  esDeNavidad,
  ventaNocturnaNavidadActiva,
} from '../policies/venta-nocturna-navidad.js';
import {
  DESDE_24_POPURRI,
  DIA_CON_POPURRI,
  DIA_SIN_POPURRI,
  MANANA_POPURRI,
  FRANJA_24_POPURRI,
  autorizadoParaManana,
  conStockDelDia,
  esPopurriNavideno,
  popurriSinStockHoy,
} from '../policies/popurri-manana.js';
import { esPanDulce, fechaMalDePanDulce, sinPanDulceHoy } from '../policies/pan-dulce.js';
import {
  FRASE_ANIO_NUEVO,
  RETIRO_ANIO_NUEVO,
  esPanDulceOBudinRelleno,
  rigeAnioNuevo,
} from '../policies/anio-nuevo.js';
import { llegoComprobante } from '../policies/comprobantes.js';
import { localMinutes, localToday } from '../store/db.js';
import { renderQuickReply } from './persona.js';
import { esSoloUnSaludo, sinSaludoInicial } from '../policies/writing.js';
import { bus, log } from '../events/bus.js';

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

import { diaCorto, esDiaCerrado, proximoDiaAbierto } from '../policies/dias-cerrados.js';
import { franjaEspecial, horarioEspecial } from '../policies/horario-especial.js';
import { esPopurri, preguntaPopurri, alternativasDe, reemplazosDeAgotado } from '../policies/box-popurri.js';
import { faltaLaFruta } from '../policies/rules.js';

export interface ToolContext {
  /** El local ya le acordó a esta clienta otra hora para el 23/12: no se pisa. */
  excepcionHorario23?: boolean;
  /**
   * La fecha que la clienta escribió con día y mes ("23 12 26", "23/12"), si fue una
   * sola. Un pedido con otra fecha no se carga la primera vez: ver
   * policies/lo-que-dijo-la-clienta.ts.
   */
  fechaQueDijo?: { fecha: string; cita: string } | null;
  fechaAvisada?: boolean;
  /** El día que ella ya dijo ("es para hoy"): completa el pedido si el modelo no lo puso. */
  diaQueDijo?: string | null;
  /** Cuántos box dijo la clienta que quería. Ver policies/errores-del-31.ts. */
  cantidadQueDijo?: { cantidad: number; cita: string } | null;
  cantidadAvisada?: boolean;
  /** Alguien del local ya habló del envío en esta charla. */
  envioConfirmado?: boolean;
  /** Lo quiere para año nuevo y no eligió el 31 a propósito: se retira el 30. Ver policies/anio-nuevo.ts. */
  paraAnioNuevo?: boolean;
  /** Pidió "box popurrí" y no se sabe cuál de los dos: ver policies/box-popurri.ts. */
  popurriSinDefinir?: boolean;
  repos: Repositories;
  conversation: Conversation;
  contact: Contact;
  settings: BotSettings;
  /**
   * REGISTRAR NO ES CONFIRMAR.
   *
   * Lo prende el rescate del comprobante, que carga el pedido sin mandarle
   * ningún mensaje al cliente. Cuatro guardas de `crear_pedido` existen para
   * que el bot no le DIGA que sí a algo —una torta a las nueve de la noche,
   * un desayuno agotado, un pedido fuera de horario—, y ahí siguen valiendo.
   * Pero cuando la plata ya entró y no se le contesta nada a nadie, esas
   * guardas dejan de proteger algo: la alternativa a registrar una torta de
   * $50.000 ya transferida es no registrarla, que es peor.
   *
   * No apaga las validaciones de verdad: los ítems sin precio, los productos
   * que no existen y el pedido vacío se siguen rechazando igual.
   */
  forzado?: boolean;
  /** Efectos que el pipeline aplica después del turno. */
  effects: {
    /*
      `soloAvisar`: refrescá la alerta pero NO le saques la charla al bot. Es para
      la escalada repetida por un asunto del que el equipo YA está avisado.
      `escalar_a_humano` no lo setea nunca: un reclamo siempre toma la charla.
    */
    escalate?: { reason: string; summary: string; soloAvisar?: boolean };
    quickReplyUsed?: string;
    createdOrder?: Order;
    /**
     * Consulta abierta en ESTE turno. La guarda de `crear_pedido` la mira primero,
     * porque el modelo puede pedir la consulta y el pedido en el mismo turno y el
     * modo 'human' recién se escribe cuando el turno terminó.
     */
    pendingReview?: PendingReview;
    /**
     * Fotos que el modelo pidió mandar en este turno. El pipeline las convierte
     * en contenido de imagen después de las burbujas de texto.
     *
     * Van como efecto y no dentro del texto porque una foto NO es un link: el
     * modelo canónico tiene un contenido `image` propio, y cada canal lo manda
     * como corresponde (Telegram con sendPhoto, WhatsApp con image.link). Si
     * mañana aparece un canal sin imágenes, el degradado la convierte en texto
     * solo ahí, sin tocar nada de esto.
     */
    /** Salen ANTES del texto del turno: la foto es la respuesta, no la ilustración. */
    photos?: Array<{ url: string; caption?: string; alt?: string }>;
    /** Lo que crear_pedido corrigió solo (la hora del 23/12) y el modelo tiene que decir. */
    avisoHorario?: string;
  };
}

/**
 * Cuántas fotos como mucho por turno: más que esto es spam, no atención.
 *
 * Eran 2. El 14/12/2026 el local pidió que a "qué tenés para Navidad" el bot
 * conteste con sus tres flyers (los dos box y el de pan dulces y budines):
 * "te dan más ganas de comprar" que una lista larga. Tres sigue siendo poco.
 * El 18/12 se sumó el Box Degustación a esa respuesta: cuatro flyers.
 */
const MAX_FOTOS_POR_TURNO = 4;

/*
  Meta solo descarga imágenes por HTTPS público, y falla en silencio con
  cualquier otra cosa: sin esto, una URL http:// o un archivo local se vería bien
  en el panel y no le llegaría nunca al cliente de WhatsApp. Telegram es más
  permisivo, pero se valida igual para que el mismo dato sirva en los dos canales.
*/
const FOTO_VALIDA = /^https:\/\/\S+$/i;

/** Cuánto tiempo el pedido de esta charla sigue siendo "el pedido de esta charla". */
const PEDIDO_ABIERTO_MS = 24 * 60 * 60 * 1000;

/*
  Cómo se escribe cada canal en la planilla de inscriptos. Es la misma lista que
  el panel usa para las etiquetas: el día que se enchufe Instagram, se agrega acá
  y en `ui.tsx`, y la planilla ya lo dice sola.
*/
const CANAL_EN_LA_PLANILLA: Record<string, string> = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
};

/**
 * De dónde viene la inscripción, para la columna de la planilla.
 *
 * No es algo que haya que pedirle a la persona: ya está escribiendo desde su
 * cuenta, así que preguntarle el celular es hacerle tipear un dato que el
 * sistema ya tiene —y que puede tipear mal—. Lo que el local necesita para
 * volver a encontrarla es la FUENTE: hoy siempre WhatsApp, con el número
 * adelante, y el día que entre otro canal, ese canal con su usuario.
 */
const origenDeLaInscripcion = (contact: Contact): string => {
  const canal = CANAL_EN_LA_PLANILLA[contact.channel] ?? contact.channel;
  const quien = contact.username ? `@${contact.username}` : (contact.phone ?? contact.externalId);
  return quien ? `${canal} · ${quien}` : canal;
};

const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[] = [],
): ToolDefinition => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
  },
});

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  tool(
    'no_contestar',
    'Termina el turno SIN escribir nada, y sin que eso cuente como una falla. Es la ÚNICA forma ' +
      'de no decir nada. ' +
      'Usala cuando de verdad no hace falta contestar: una reacción con un emoji sobre algo que ' +
      'escribiste, un "gracias" cuando la charla ya se cerró y ya le contestaste, un mensaje que no ' +
      'pide nada. ' +
      /*
        EL LOCAL LO PIDIÓ ASÍ: "que no responda si ya no hace falta para la
        venta". Desde octubre cada mensaje que sale cuesta plata, y un "de
        nada" al final de una charla cerrada no mueve nada.
      */
      'LA PREGUNTA ES SI LO QUE IBAS A DECIR HACE FALTA PARA LA VENTA. Si lo único que queda por ' +
      'escribir es una cortesía —"de nada", "a vos", "un gusto", "que lo disfrutes"— y ya le ' +
      'contestaste todo, no la escribas: llamá esta herramienta. ' +
      /*
        Y LA DISTINCIÓN QUE HAY QUE NO PERDER. Medido sobre 41.000 mensajes de
        catorce días: de los mensajes cortos de la clienta, los "gracias" son
        cierre, pero "ok", "dale", "listo", "sí" y "sisi" casi nunca lo son —son
        el SÍ a algo que el bot acaba de preguntar—. Callar esos rompe la venta
        en la mitad:
          «Si»    → "para tomar el pedido necesito tu nombre y apellido"
          «Dale»  → "cuando transfieras los $23.000 restantes…"
          «Sisi»  → "¿con Uber o en el local?"
          «Listo» → "recibido, ya nos ponemos a armar tu pedido"
      */
      'OJO CON LA DIFERENCIA: "gracias" cierra, pero "ok", "dale", "listo", "sí" y "sisi" casi ' +
      'siempre son la respuesta a algo que VOS preguntaste. Si quedaba un paso —pedir un dato, ' +
      'pasar el alias, confirmar cómo lo retira— eso se contesta, no se calla. ' +
      'NUNCA escribas una acotación explicando que no vas a contestar. Eso le llega al cliente: ya ' +
      'pasó, y una persona recibió el texto "(sin respuesta adicional, la conversación quedó ' +
      'cerrada con el agradecimiento)". Si no hay nada que decir, llamá esta herramienta y listo. ' +
      'NO la uses para esquivar algo difícil: si te preguntaron algo, se contesta o se escala. ' +
      'Y no la uses en el primer mensaje de una charla: ahí siempre se saluda.',
    {
      motivo: {
        type: 'string',
        description: 'Por qué no hace falta contestar. Queda en el registro, no lo ve el cliente.',
      },
    },
    ['motivo'],
  ),
  tool(
    'buscar_catalogo',
    'Busca productos por nombre o por categoría y devuelve precio y disponibilidad de hoy. ' +
      'Usala SIEMPRE antes de decir un precio. Nunca cites precios de memoria.',
    {
      consulta: {
        type: 'string',
        description: 'Texto libre a buscar en el nombre del producto, ej. "kinder", "brownie".',
      },
      categoria: {
        type: 'string',
        description:
          'Filtra por categoría, escrita como figura en DISPONIBLE HOY (ej. "cookies", ' +
          '"mini-tortas"). Si no estás seguro de que la categoría exista, no la mandes y ' +
          'buscá por nombre con `consulta`.',
      },
      incluir_no_disponibles: {
        type: 'boolean',
        description: 'true para ver también lo agotado (útil para saber si existe pero se acabó).',
      },
    },
  ),

  tool(
    'disponibilidad_hoy',
    'Lista todo lo que está disponible hoy, agrupado por categoría, con precios. ' +
      'Usala cuando pregunten "qué cookies hay", "qué minis tenés", "qué hay hoy".',
    {
      categoria: {
        type: 'string',
        description:
          'Opcional: una sola categoría, escrita como figura en DISPONIBLE HOY. Sin esto, ' +
          'devuelve todas.',
      },
    },
  ),

  tool(
    'mensaje_rapido',
    'Trae uno de los mensajes ya escritos y probados por el equipo (desayunos, datos para tomar ' +
      'un pedido, cómo mandar un Uber cuando quiere algo para ya, cursos, etc.), con los datos ' +
      'actuales ya interpolados. Usalo como base de tu respuesta. Si ya trae saludo, no le ' +
      'agregues otro arriba, y no cambies los datos duros ni los emojis que eligió el equipo. ' +
      'Si el resultado trae `nota_de_uso`, esa nota es para vos: te dice cuándo NO va.',
    {
      clave: {
        type: 'string',
        description: 'Clave del mensaje. Las disponibles te las paso en el contexto del día.',
      },
    },
    ['clave'],
  ),

  tool(
    'crear_pedido',
    'Carga un pedido en el sistema. Llamala APENAS tengas el nombre y los productos con su ' +
      'precio: con eso alcanza. NO esperes a tener la hora — cuando el pedido sale en un Uber ' +
      'esa hora no existe todavía, el Uber se manda después, cuando el local avisa que está ' +
      'listo. El teléfono lo completa el sistema solo, no hace falta que lo pidas. ' +
      'Si dudás entre cargarlo o esperar, CARGALO: un pedido cargado de más se corrige en dos ' +
      'clics, uno que falta es una venta cobrada que no está en ningún lado. ' +
      'Queda en estado "borrador" hasta que ' +
      'llegue el comprobante de la transferencia: avisale eso al cliente. ' +
      'Mandá SIEMPRE el pedido COMPLETO (todos los ítems acordados, el principal primero), no el ' +
      'último cambio. Cada producto tiene que llevar precio: el producto_id del catálogo, o ' +
      'a_medida con precio_unitario si no está en el catálogo. Un pedido sin precio se rechaza. ' +
      'Un pedido se carga UNA sola vez por charla: si después el cliente suma algo, volvé a ' +
      'llamarla con TODOS los ítems (los de antes y el nuevo) y sumar_al_pedido_existente en ' +
      'true, y se agregan al pedido que ya existe. Nunca la uses para sacar ni cambiar algo de un pedido ya cargado: eso lo decide ' +
      'una persona del local. Si en este mismo turno consultaste una modificación con ' +
      '`consultar_modificacion`, NO llames esta herramienta: el pedido está en pausa.',
    {
      nombre_apellido: { type: 'string', description: 'Nombre y apellido del cliente.' },
      dni: { type: 'string', description: 'DNI, si lo dio.' },
      telefono: {
        type: 'string',
        description:
          'Teléfono de contacto, solo el número. Si es el mismo de este WhatsApp o no lo dio, ' +
          'no lo mandes: se usa el del chat.',
      },
      items: {
        type: 'array',
        description: 'Productos del pedido.',
        items: {
          type: 'object',
          properties: {
            producto_id: {
              type: 'string',
              description:
                'Id del catálogo (lo devuelve buscar_catalogo). Es OBLIGATORIO para todo lo que ' +
                'esté en el catálogo: es lo que hace que se apliquen el precio real y las ' +
                'reglas de envío. Omitilo solo con a_medida en true.',
            },
            descripcion: { type: 'string', description: 'Cómo lo pidió el cliente.' },
            cantidad: { type: 'integer', minimum: 1 },
            precio_unitario: {
              type: 'number',
              description:
                'Precio por unidad, en pesos. Con producto_id no hace falta: sale del catálogo. ' +
                'Para algo a medida es OBLIGATORIO, porque es el único lugar donde queda ' +
                'registrado el precio que acordaste con el cliente.',
            },
            a_medida: {
              type: 'boolean',
              description:
                'true solo si el producto NO está en el catálogo (por ejemplo un SKU de ' +
                'campaña). Entonces precio_unitario es obligatorio.',
            },
            observacion: {
              type: 'string',
              description:
                'Modificación pedida sobre ESTE ítem ("sin jamón"). No cambia el producto ni el ' +
                'precio, y no la decidís vos: va por consultar_modificacion.',
            },
          },
          required: ['descripcion', 'cantidad'],
          additionalProperties: false,
        },
      },
      modalidad: {
        type: 'string',
        enum: ['retira-local', 'uber-cliente', 'cadete-miska'],
        description:
          'Cómo lo recibe. Son tres y ninguna necesita una hora para cargar el pedido:\n' +
          '· uber-cliente: el Uber lo pide y lo paga el cliente, y nosotros le entregamos el ' +
          'paquete al chofer en la puerta. Es el caso NORMAL: todo lo que no sea un desayuno o ' +
          'un box de regalo va por acá.\n' +
          '· retira-local: pasa a buscarlo por el local.\n' +
          '· cadete-miska: lo llevamos nosotros. SOLO desayunos y boxes de regalo, y solo si el ' +
          'cliente no prefiere mandar un Uber. Las tortas y tartas NUNCA van por acá, y lo de ' +
          'Navidad (box navideños, Degustación, Papá Noel, pan dulces, budines rellenos) TAMPOCO.',
      },
      fecha_retiro: { type: 'string', description: 'AAAA-MM-DD.' },
      hora_retiro: { type: 'string', description: 'Franja horaria libre, ej. "16:00 a 17:00".' },
      direccion: { type: 'string', description: 'Solo si es envío con cadete.' },
      quien_recibe: {
        type: 'string',
        description:
          'Nombre de quien recibe el pedido. Si lo recibe quien compra, repetí su nombre.',
      },
      dedicatoria: { type: 'string', description: 'Para desayunos y regalos.' },
      sumar_al_pedido_existente: {
        type: 'boolean',
        description:
          'true SOLO si estos ítems se SUMAN a lo que ya está cargado en esta charla. Si el ' +
          'cliente quiere reemplazar o sacar algo, no la pongas: eso lo decide una persona.',
      },
      observaciones: { type: 'string', description: 'Ej. "agregar velas", "no quiere foto".' },
    },
    ['nombre_apellido', 'items', 'modalidad'],
  ),

  tool(
    'buscar_cursos',
    'Lista los cursos abiertos, con su precio, sus turnos y cuántos lugares quedan en cada uno. ' +
      'Usala SIEMPRE que pregunten por cursos: los presenciales cambian cada semana, así que no ' +
      'los cites de memoria ni supongas que sigue abierto el de la vez pasada.',
    {},
  ),

  tool(
    'inscribir_a_curso',
    'Anota a una persona en un turno de un curso. VA ÚLTIMA, no primera: se llama recién ' +
      'CUANDO YA LLEGÓ EL COMPROBANTE de la transferencia. Si todavía no pagó, esta ' +
      'herramienta te va a rebotar, y con razón — no se anota a nadie antes de cobrar. ' +
      'El orden completo es: mandás el flyer, preguntás a qué turno quiere ir, pasás el alias ' +
      'de CURSOS con el total, esperás la captura, y recién ahí le pedís nombre y apellido y ' +
      'llamás a esta herramienta. NO le pidas el nombre antes, no le digas que la anotaste y ' +
      'no le digas que le guardás el lugar: eso hace que se vaya creyendo que ya está ' +
      'pre-inscripta. Tampoco le pidas teléfono ni Instagram: te escribe desde su cuenta.',
    {
      curso_id: { type: 'string', description: 'Id del curso (lo devuelve buscar_cursos).' },
      turno_id: {
        type: 'string',
        description: 'Id del turno elegido. Si el curso tiene un solo turno, igual mandalo.',
      },
      nombre_apellido: { type: 'string', description: 'Nombre y apellido de quien se anota.' },
    },
    ['curso_id', 'turno_id', 'nombre_apellido'],
  ),

  tool(
    'mandar_foto',
    'Le manda al cliente la foto de un producto del catálogo, como imagen de verdad. ' +
      'Usala cuando quiera VER algo antes de decidir: una torta, un box, o el curso ' +
      'presencial de esta semana. LLAMALA IGUAL AUNQUE tiene_foto SEA false: si no hay foto ' +
      'cargada, esta herramienta avisa al local para que una persona se la mande, que es lo ' +
      'que el cliente pidió. Describirla con palabras NO reemplaza una foto. Lo único que ' +
      'nunca se hace es inventar un link. Mandá una foto por vez, y no más de tres por turno.',
    {
      producto_id: {
        type: 'string',
        description: 'Id del producto cuya foto querés mandar (lo devuelve buscar_catalogo).',
      },
      curso_id: {
        type: 'string',
        description:
          'Id del curso cuyo flyer querés mandar (lo devuelve buscar_cursos). Mandá este o ' +
          'producto_id, no los dos.',
      },
      carta: {
        type: 'string',
        description:
          'Para mandar una CARTA entera, la imagen que arma el local. Hay DOS y no son la ' +
          'misma: "pasteleria" es la de cookies, muffins, cuadrados, alfajores y mini tortas, ' +
          'con los precios, y va cuando piden "la carta", "la lista" o "los precios" sin ' +
          'nombrar categoría. "cafeteria" es la de cafés, lattes, licuados, juguitos y ' +
          'bebidas, y va cuando preguntan por infusiones, café, algo para tomar o "la carta de ' +
          'bebidas". Mandar la de pastelería a quien preguntó por un café es contestarle otra ' +
          'cosa. Va sola: sin producto_id ni curso_id.',
      },
      texto: {
        type: 'string',
        description:
          'Lo que va escrito junto a la foto, una línea. Opcional: si el mensaje anterior ya ' +
          'lo explicó, dejalo vacío en vez de repetir.',
      },
    },
    [],
  ),

  tool(
    'consultar_modificacion',
    'Usala SIEMPRE que pidan cambiar algo de un producto: sacar o cambiar un ingrediente, ' +
      'cambiar el bizcochuelo, reemplazar algo de un desayuno, otro tamaño, otra presentación. ' +
      'No importa si te parece obvio que se puede o que no se puede: no lo decidís vos. Vale ' +
      'para TODOS los productos y también en fechas especiales. Después de llamarla, contale que ' +
      'lo estás chequeando —sin decir con quién— y NO sigas con el pedido: la herramienta te dice cómo ' +
      'seguir. NO son modificaciones y no van por acá: la cantidad, la fecha, el horario, la ' +
      'modalidad de entrega, la dedicatoria, ni AGREGAR otro producto al pedido — un agregado se ' +
      'suma al principal y se cobra aparte, no lo reemplaza. Si el contexto del día ya dice ' +
      'CONSULTA ABIERTA por ese mismo cambio, no la vuelvas a llamar: seguís esperando la ' +
      'respuesta.',
    {
      producto: {
        type: 'string',
        description: 'Producto sobre el que pide el cambio, como lo nombró el cliente.',
      },
      modificacion: {
        type: 'string',
        description: 'Qué cambio pide, en una línea. Ej. "sacarle el queso al sanguchito".',
      },
      texto_cliente: {
        type: 'string',
        description: 'La frase del cliente tal cual, para que la persona no lea todo el chat.',
      },
    },
    ['producto', 'modificacion'],
  ),

  tool(
    'consultar_pedido',
    'Busca pedidos ya cargados: por número, o los de esta conversación si no pasás número. ' +
      'Usala cuando el cliente pregunte por el estado de algo que ya encargó.',
    { numero: { type: 'integer', description: 'Número de pedido, ej. 3069.' } },
  ),

  tool(
    'registrar_nota_cliente',
    'Guarda contexto sobre esta persona para atenderla mejor la próxima vez: la ocasión, para ' +
      'quién es el regalo, que vive en el exterior, preferencias. Usala cada vez que te cuenten ' +
      'algo personal relevante. No guardes detalles de salud: alcanza con "está pasando un ' +
      'momento difícil".',
    {
      nota: { type: 'string', description: 'Una línea, en tus palabras.' },
      nombre_completo: { type: 'string', description: 'Si te dio su nombre y apellido.' },
      telefono: { type: 'string' },
    },
    ['nota'],
  ),

  tool(
    'escalar_a_humano',
    'Pasa la conversación a una persona del local y silencia al bot. Usala para excepciones de ' +
      'pago o precio, reclamos, pedidos corporativos, cuando pidan hablar con alguien, o cuando ' +
      'no sepas algo y no esté en las herramientas: un relleno, un alérgeno, las porciones ' +
      'de una torta, qué trae un box adentro. Eso va con motivo no_se, y no se contesta de ' +
      'memoria ni se esquiva cambiando de tema. Si lo que piden es CAMBIAR algo de un ' +
      'producto, no uses esta: usá `consultar_modificacion`, que además deja el pedido en pausa. ' +
      'Después de llamarla, avisale al cliente con naturalidad que ya le escribe alguien del local.',
    {
      motivo: {
        type: 'string',
        enum: ['excepcion_pago', 'reclamo', 'pedido_grande', 'pidio_humano', 'no_se', 'otro'],
      },
      resumen: {
        type: 'string',
        description: 'Dos o tres líneas de qué necesita, para que la persona no lea todo el chat.',
      },
    },
    ['motivo', 'resumen'],
  ),
];

// ---------------------------------------------------------------------------
// Ejecutores
// ---------------------------------------------------------------------------

type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

const productView = (p: Product) => ({
  id: p.id,
  nombre: p.name,
  categoria: p.category,
  precio: p.price,
  disponible_hoy: p.availableToday,
  edicion_limitada: p.limitedEdition,
  solo_retiro: p.pickupOnly,
  // Solo si la hay: la URL no le sirve al modelo (no la puede mandar como texto)
  // y ocuparía tokens en cada búsqueda.
  tiene_foto: Boolean(p.imageUrl),
  nota: p.soloManana
    ? `Hoy no hay stock, pero SÍ se encarga y se cobra directo para ${MANANA_POPURRI}.`
    : seAgoto(p)
    ? 'SE AGOTÓ: no se ofrece ni se encarga para ninguna fecha, y no se manda su foto.'
    : faltaLaFruta(p)
    ? 'No hay frutillas por temporada: no se ofrece ni se encarga para ninguna fecha.'
    : !p.availableToday && rigeAnioNuevo(localToday()) && esDeNavidad(p)
    ? esPanDulce(p)
      ? `Hoy no hay. Decilo así: ${sinPanDulceHoy(localToday())}. Se cobra directo.`
      : 'Hoy no hay, pero SÍ se encarga y se cobra directo para el día que necesite. Para año nuevo se retira hoy 31 de 11 a 16 hs, si lo hay.'
    : (p.notes ?? undefined),
});

const orderView = (o: Order) => ({
  numero: o.number,
  cliente: o.customerName,
  telefono: o.customerPhone ?? undefined,
  items: o.items.map((i) => ({
    descripcion: i.description,
    cantidad: i.quantity,
    precio: i.unitPrice,
    observacion: i.observation,
  })),
  total: o.total,
  pagado: o.paid,
  estado: o.status,
  modalidad: o.deliveryMode,
  fecha_retiro: o.deliveryDate,
  hora_retiro: o.deliveryTime,
  direccion: o.address ?? undefined,
  quien_recibe: o.recipientName ?? undefined,
  dedicatoria: o.dedication ?? undefined,
  observaciones: o.notes,
});

/**
 * Los productos del pedido. A veces el modelo manda la lista como texto, y alguna
 * vez con una comilla de menos (`descripcion": "Mini torta"`): sin esto el pedido
 * "no tenía ningún producto" y el alias salía sin nada cargado.
 */
export function listaDeItems(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return [];
  for (const texto of [v, v.replace(/([{,]\s*)([a-z_]+)"\s*:/g, '$1"$2":')]) {
    try {
      const lista: unknown = JSON.parse(texto);
      return Array.isArray(lista) ? lista : lista && typeof lista === 'object' ? [lista] : [];
    } catch {
      // Se prueba con la comilla puesta.
    }
  }
  return [];
}

/** La consulta que está esperando respuesta, o null si ya se contestó o no hay. */
const pendienteDe = (c: Conversation): PendingReview | null =>
  c.pendingReview && !c.pendingReview.resueltoEn ? c.pendingReview : null;

/**
 * La categoría del catálogo que el modelo quiso nombrar.
 *
 * Las categorías dejaron de ser una lista cerrada (el panel crea las que
 * necesite), así que el esquema de la herramienta ya no puede enumerarlas y el
 * filtro lo tiene que resolver esto. Se resuelve flojo —sin mayúsculas, sin
 * acentos, sin guiones— porque el modelo lee "Mini tortas" en el prompt y bien
 * puede mandar eso donde la base dice 'mini-tortas'.
 *
 * Si no resuelve, devuelve las que hay en vez de filtrar por una que no existe:
 * un filtro que no existe da cero resultados, y cero resultados se le cuenta al
 * cliente como "no tenemos", que es mentira.
 */
async function resolverCategoria(
  escrita: string,
  repos: Repositories,
): Promise<{ category: string } | { categorias: string[] }> {
  const existentes = await repos.products.categories();
  const clave = claveDeCategoria(escrita);
  const encontrada = existentes.find((c) => claveDeCategoria(c) === clave);
  return encontrada ? { category: encontrada } : { categorias: existentes };
}

const noExisteLaCategoria = (escrita: string, categorias: string[]): ToolResult => ({
  ok: false,
  error:
    `No hay ninguna categoría "${escrita}" en el catálogo. Las que hay son: ` +
    `${categorias.join(', ')}. Si buscabas un producto puntual, usá \`buscar_catalogo\` ` +
    'con `consulta` y su nombre.',
});

export async function executeTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const { repos, settings } = ctx;
  // Los cursos cobran en su propia cuenta, que no es la de los pedidos.
  const aliasCursos = aliasDeCursos(settings);

  try {
    switch (name) {
      case 'buscar_catalogo': {
        const consulta = typeof input.consulta === 'string' ? input.consulta : '';
        const pedida = typeof input.categoria === 'string' ? input.categoria.trim() : '';
        const onlyAvailable = input.incluir_no_disponibles !== true;
        let categoria: string | undefined;
        if (pedida) {
          const resuelta = await resolverCategoria(pedida, repos);
          if (!('category' in resuelta)) return noExisteLaCategoria(pedida, resuelta.categorias);
          categoria = resuelta.category;
        }
        let found: Product[];
        if (consulta) found = await repos.products.search(consulta, onlyAvailable);
        else found = await repos.products.list({ category: categoria, onlyAvailable });
        if (categoria && consulta) found = found.filter((p) => p.category === categoria);
        // El 23/12 el Popurrí Navideño no tiene stock, diga lo que diga el panel. Ver policies/popurri-manana.ts.
        found = conStockDelDia(found);
        /*
          SI POR NOMBRE NO HAY NADA DISPONIBLE, SE DEVUELVE LO APAGADO.

          Por defecto la búsqueda esconde lo que hoy no hay. Con un producto que
          existe y está apagado, eso devolvía cero resultados, y el modelo se lo
          contaba al cliente: "el Box Felices Fiestas no aparece con esa
          búsqueda… figura en HOY NO HAY" (16/12), "no figura en la búsqueda,
          déjame consultarlo para pasarte el precio" (15/12). El box existía, tenía
          precio, y apagado quiere decir que se encarga.

          Así el modelo lo ve con `disponible_hoy: false` y aplica la regla de lo
          que hoy no hay, que es la que corresponde.
        */
        if (consulta && onlyAvailable && found.length === 0) {
          let apagados = await repos.products.search(consulta, false);
          if (categoria) apagados = apagados.filter((p) => p.category === categoria);
          if (apagados.length) {
            return {
              ok: true,
              data: {
                productos: apagados.map(productView),
                total: apagados.length,
                aviso:
                  'Existen pero HOY NO ESTÁN DISPONIBLES (disponible_hoy: false). Seguí la regla de ' +
                  'cada producto para lo que hoy no hay. No le cuentes al cliente cómo los buscaste.',
              },
            };
          }
        }
        return { ok: true, data: { productos: found.map(productView), total: found.length } };
      }

      case 'disponibilidad_hoy': {
        const pedida = typeof input.categoria === 'string' ? input.categoria.trim() : '';
        let categoria: string | undefined;
        if (pedida) {
          const resuelta = await resolverCategoria(pedida, repos);
          if (!('category' in resuelta)) return noExisteLaCategoria(pedida, resuelta.categorias);
          categoria = resuelta.category;
        }
        const products = conStockDelDia(
          await repos.products.list({ category: categoria, onlyAvailable: true }),
        ).filter((p) => p.availableToday);
        const grouped: Record<string, Array<{ nombre: string; precio: number; id: string }>> = {};
        for (const p of products) {
          grouped[p.category] ??= [];
          grouped[p.category].push({ id: p.id, nombre: p.name, precio: p.price });
        }
        return { ok: true, data: { por_categoria: grouped } };
      }

      case 'mensaje_rapido': {
        const clave = String(input.clave ?? '');
        const qr = await repos.quickReplies.get(clave);
        if (!qr) {
          const all = await repos.quickReplies.list();
          return {
            ok: false,
            error: `No existe el mensaje rápido "${clave}". Disponibles: ${all.map((x) => x.key).join(', ')}`,
          };
        }
        /*
          El saludo inicial es para el saludo inicial. Sin esta guarda el modelo lo
          traía en el turno cinco y la charla arrancaba de nuevo, con la
          presentación incluida, que es exactamente lo que hay que sacar.
          `lastOutboundAt` alcanza para saber si la charla ya está empezada.
        */
        if (clave === 'saludo' && ctx.conversation.lastOutboundAt) {
          return {
            ok: false,
            error:
              'Esta charla ya está empezada: no vuelvas a saludar ni a presentarte. Contestá lo ' +
              'que te preguntaron, siguiendo desde donde venían.',
          };
        }

        /*
          Y el saludo es para quien SOLO dijo hola.

          La guarda de arriba mira si la charla ya empezó, y no alcanzaba: en el
          primer mensaje el saludo enlatado salía igual, aunque la persona
          hubiera preguntado un precio. Doce veces en tres días, y en seis tapó
          una pregunta concreta. Una clienta esperó una hora y escribió "??".

          Si llegamos hasta acá no hubo ningún saliente todavía, así que todo lo
          que escribió está sin contestar: alcanza con mirar si algo de eso es
          más que un hola.
        */
        if (clave === 'saludo') {
          const escritos = await repos.messages.history(ctx.conversation.id, 10);
          const pregunto = escritos.find(
            (m) => m.direction === 'in' && m.contentKind === 'text' && !esSoloUnSaludo(m.text),
          );
          if (pregunto) {
            return {
              ok: false,
              error:
                'No dijo solo hola: escribió "' +
                pregunto.text.slice(0, 120) +
                '". El saludo enlatado ahí le tapa la pregunta. Contestale ESO, con tus ' +
                'palabras. Podés arrancar con un hola tuyo, pero la respuesta va en el mismo ' +
                'mensaje.',
            };
          }
        }

        /*
          "No pedir la transferencia con una consulta abierta" también tiene guarda.
          Mira el CUERPO y no la clave, porque estos textos los edita el equipo
          desde el panel y mañana el alias puede estar en otro mensaje.
        */
        if (pendienteDe(ctx.conversation) && qr.body.includes('{{alias}}')) {
          return {
            ok: false,
            error:
              `"${clave}" pide la transferencia, y hay una consulta sin responder. Ese mensaje ` +
              'va recién cuando contesten de cocina. Por ahora contale que lo estás consultando.',
          };
        }

        /*
          Y NO SE PIDE EL COMPROBANTE QUE YA MANDÓ.

          El local: "le pasó el comprobante y le siguió pidiendo tres veces más".
          Salió textual el mismo mensaje rápido —el del alias— después de que la
          clienta ya había mandado la foto. Para quien está del otro lado eso no
          es un bot despistado: es que no le tomaron el pago.

          El detector ya existía y ya está probado: es el mismo con el que se
          arma la alerta de comprobante en el panel. Busca el primer mensaje
          nuestro que nombra el alias y después cualquier imagen o archivo que
          haya llegado, que es exactamente "ya te pagué".

          Se frena solo el mensaje que PIDE la transferencia. Si el pago todavía
          no está confirmado, eso lo dice la alerta y lo mira una persona; lo que
          no puede pasar es volver a pedirle a alguien algo que ya hizo.
        */
        if (qr.body.includes('{{alias}}')) {
          const charla = await repos.messages.history(ctx.conversation.id, 40);
          // Los dos alias: un mensaje rápido de cursos cobra en la otra cuenta.
          if (llegoComprobante(charla, [settings.transferAlias, aliasDeCursos(settings).alias])) {
            return {
              ok: false,
              error:
                `"${clave}" le pide la transferencia, y ya la mandó: hay un comprobante en la ` +
                'charla después de que le pasaste el alias. Pedírselo de nuevo le da a entender ' +
                'que no le tomamos el pago. Decile que ya lo tenés, que lo estás chequeando, y ' +
                'seguí con lo que falte.',
            };
          }
        }

        const products = await repos.products.list();
        await repos.quickReplies.countUse(clave);
        ctx.effects.quickReplyUsed = clave;
        const renderizado = renderQuickReply(qr.body, settings, products);
        return {
          ok: true,
          data: {
            clave,
            // Si la charla ya empezó, se le saca el saludo con el que arranca.
            // El equipo escribió estos textos para abrir una conversación, y a
            // mitad de charla ese "Holaa!" hace que el bot parezca reiniciarse.
            texto: ctx.conversation.lastOutboundAt ? sinSaludoInicial(renderizado) : renderizado,
            nota_de_uso: notaDeUsoMensajeRapido(clave),
          },
        };
      }

      case 'crear_pedido': {
        /*
          CON EL LOCAL CERRADO NO SE TOMAN PEDIDOS.

          El bot sigue atendiendo a la noche —contesta precios, cuenta qué hay,
          saca dudas— pero no cierra un pedido. Pedido de las once de la noche
          que recibe un "listo, quedó anotado" es alguien que a las ocho de la
          mañana está en la puerta esperando algo que nadie preparó.

          Solo los pedidos: una inscripción a un curso no tiene esta restricción
          porque no hay nada que producir a la mañana siguiente.
        */
        // Registrar no es confirmar: ver `forzado` en ToolContext.
        /*
          SALVO NAVIDAD, HASTA EL 23 A LA NOCHE. Ver policies/venta-nocturna-navidad.ts.
          Lo de Navidad se toma y se cobra de noche; lo que es para la mañana
          siguiente antes de las 11 lo confirma el local.
        */
        const fueraDeFranja = !ctx.forzado && !sePuedenTomarPedidos(settings);
        let nocheDeNavidad = false;
        if (fueraDeFranja && ventaNocturnaNavidadActiva()) {
          const delCatalogo = await repos.products.list();
          const crudos = listaDeItems(input.items) as Array<Record<string, unknown>>;
          const pedidos = crudos.map((it) => {
            const id = typeof it.producto_id === 'string' ? it.producto_id : null;
            const nombre = normalizarNombre(String(it.descripcion ?? ''));
            return (
              delCatalogo.find((p) => p.id === id) ??
              delCatalogo.find((p) => normalizarNombre(p.name) === nombre)
            );
          });
          nocheDeNavidad = pedidos.some((p) => esDeNavidad(p));
          const fecha = typeof input.fecha_retiro === 'string' ? input.fecha_retiro : null;
          const hora = typeof input.hora_retiro === 'string' ? input.hora_retiro : null;
          // El Popurrí para el 24 desde las 9 ya lo autorizó Agus: no espera confirmación.
          const yaAutorizado = pedidos.every((p) => esPopurriNavideno(p)) && autorizadoParaManana(fecha, hora);
          if (nocheDeNavidad && !yaAutorizado && comprometeLaManana(fecha, hora)) {
            ctx.effects.escalate = {
              reason: 'navidad_de_noche_para_la_manana',
              summary:
                `De noche encargó algo de Navidad para ${fecha ?? 'sin fecha'} ` +
                `${hora ?? 'sin hora'}, antes de las 11 de la mañana. Confirmale vos si ` +
                'llegan; el bot no lo cargó ni cobró.',
              soloAvisar: true,
            };
            log('info', `Navidad de noche para la mañana, derivado (${ctx.conversation.id})`);
            return {
              ok: true,
              data: {
                pendiente_de_validacion: true,
                instruccion:
                  'Es de noche y lo quiere para mañana antes de las 11 (o no dijo la hora). Eso ' +
                  'no lo confirmás vos: no cargues el pedido, no pases el alias y no vuelvas a ' +
                  'llamar esta herramienta. Decile que a la mañana el local le confirma si llega ' +
                  'para esa hora, y que si le sirve desde las 11 en adelante se lo tomás ahora ' +
                  'mismo. Ya avisé al local.',
              },
            };
          }
          if (nocheDeNavidad) {
            log('info', `Pedido de Navidad tomado de noche (${ctx.conversation.id})`);
          }
        }
        if (fueraDeFranja && !nocheDeNavidad) {
          const retoma = proximaHoraDePedidos(settings);
          return {
            ok: false,
            error:
              `Ahora no se toman pedidos: se vuelven a tomar a las ${retoma}. NO lo cargues, ` +
              'NO le digas que quedó anotado y NO le ' +
              'confirmes ningún horario de entrega ni de retiro. Contestale lo que pregunte ' +
              `—precios, qué hay, cómo funciona— y decile que a las ${retoma} ` +
              'alguien del local le confirma. Que quede clarísimo que todavía NO está tomado.',
          };
        }

        /*
          Con una modificación esperando respuesta, el pedido no se carga. La
          guarda va acá y no solo en el prompt porque es lo que costó plata: el
          caso real cerró un pedido de $7.800, con el desayuno perdido y el cambio
          nunca autorizado.

          Se mira PRIMERO el efecto del turno en curso: `consultar_modificacion` y
          `crear_pedido` pueden venir en el mismo turno, y el modo 'human' recién
          se escribe cuando el turno terminó.
        */
        const consulta = ctx.effects.pendingReview ?? pendienteDe(ctx.conversation);

        /*
          Antes era `(input.modalidad as Order['deliveryMode']) ?? 'retira-local'`.
          Dos problemas: un valor fuera del enum ("uber") esquivaba las guardas y
          moría en el CHECK de la base con un error que el modelo no entiende; y
          una modalidad omitida convertía un desayuno para enviar en un "retira en
          el local" que nadie iba a ir a buscar.
        */
        const MODALIDADES: Order['deliveryMode'][] = [
          'retira-local',
          'uber-cliente',
          'cadete-miska',
        ];
        const modalidad = MODALIDADES.find((m) => m === input.modalidad);
        if (!modalidad) {
          return {
            ok: false,
            error:
              'Falta la modalidad, o vino con un valor que no existe. Tiene que ser exactamente ' +
              'retira-local, uber-cliente o cadete-miska. Preguntale al cliente cómo lo recibe. ' +
              'cadete-miska es solo para desayunos y boxes; para el resto, uber-cliente o retiro.',
          };
        }

        const rawItems = listaDeItems(input.items);
        const catalogo = await repos.products.list();
        const productsById = new Map(catalogo.map((p) => [p.id, p]));

        /*
          Índice por nombre además de por id. El modelo manda muy seguido la
          descripción tal cual la dijo el cliente y omite producto_id, y hasta acá
          eso hacía que un producto que SÍ está en el catálogo entrara a precio 0
          sin que nadie se enterara.

          Ahora, además, si el ítem no resuelve a nada del catálogo y no viene
          declarado como a medida, se rechaza: sin producto_id no se aplican el
          precio real, "no enviamos tortas", "hoy no hay" ni la regla de que los
          desayunos los llevamos nosotros. Adivinar es cómo un desayuno se
          convirtió en un sanguchito.
        */
        const productsByName = new Map(catalogo.map((p) => [normalizarNombre(p.name), p]));
        const problemasItems: string[] = [];

        const items = rawItems.map((raw, index) => {
          const item = raw as Record<string, unknown>;
          const declaredId = typeof item.producto_id === 'string' ? item.producto_id : null;
          const description = String(item.descripcion ?? '').trim();
          const nombre = description || `ítem ${index + 1}`;

          if (declaredId && !productsById.has(declaredId)) {
            problemasItems.push(
              `"${nombre}": el producto_id "${declaredId}" no existe en el catálogo. ` +
                'Buscalo con buscar_catalogo y mandá el id que devuelve.',
            );
          }
          const product =
            (declaredId ? productsById.get(declaredId) : undefined) ??
            productsByName.get(normalizarNombre(description));
          if (!product && item.a_medida !== true) {
            problemasItems.push(
              `"${nombre}": no sé qué producto del catálogo es. Buscalo con buscar_catalogo y ` +
                'mandá su producto_id. Si de verdad no está en el catálogo, mandalo con ' +
                'a_medida en true y su precio_unitario.',
            );
          }

          const declaredPrice = precioDeclarado(item.precio_unitario);
          const cantidad = Math.trunc(Number(item.cantidad ?? 1));
          if (!Number.isFinite(cantidad) || cantidad < 1) {
            problemasItems.push(`"${nombre}": la cantidad tiene que ser un número entero de 1 o más.`);
          }
          const observation =
            typeof item.observacion === 'string' && item.observacion.trim()
              ? item.observacion.trim()
              : undefined;

          return {
            productId: product ? product.id : null,
            description: description || product?.name || 'producto',
            quantity: Number.isFinite(cantidad) && cantidad >= 1 ? cantidad : 1,
            // El catálogo manda: es el precio real y vigente. El declarado por el
            // modelo solo cubre lo que no está en el catálogo (tortas a medida).
            unitPrice: product?.price ?? declaredPrice,
            ...(observation ? { observation } : {}),
          };
        });

        if (problemasItems.length) {
          return {
            ok: false,
            error:
              'No pude cargar el pedido:\n' +
              problemasItems.map((p) => `- ${p}`).join('\n') +
              '\nCorregí eso y reintentá. No inventes precios ni cambies el producto.',
          };
        }

        /*
          La pausa por consulta frena SOLO el producto que se está consultando, no
          la charla entera. Empezó bloqueando todo, y con eso el cliente que dejó
          un desayuno esperando respuesta y quiso comprar una cookie para ese
          momento se encontró con que el bot no podía cargarle nada. Una consulta
          sobre un sanguchito no tiene por qué frenar la venta de una cookie.
        */
        if (consulta) {
          const frenados = itemsQueTocanLaConsulta(consulta.producto, items, productsById);
          if (frenados.length) {
            return {
              ok: false,
              error:
                `Hay una consulta sin responder sobre ${consulta.producto}: ${consulta.pedido}. ` +
                `Hasta que alguien del local la conteste no se puede cargar ` +
                `${frenados.map((i) => i.description).join(', ')}. No confirmes ese producto, no ` +
                'digas que quedó reservado, no pidas la transferencia por él y no vuelvas a ' +
                'llamar esta herramienta en este turno con ese ítem. Si el cliente quiere ' +
                'comprar OTRA cosa, eso sí se puede cargar: llamá de nuevo solo con esos ítems.',
            };
          }
        }

        /*
          Una modificación sobre un ítem NO la autoriza el bot. La descripción del
          campo `observacion` ya lo dice, pero un prompt puede fallar: sin esta
          guarda, "sacale el jamón y sumame una cookie" entraba como un ítem con la
          observación adentro, el local lo producía así y nadie había autorizado
          nada. Solo pasa si el equipo ya contestó una consulta en esta charla.
        */
        const consultaResuelta = ctx.conversation.pendingReview?.resueltoEn
          ? ctx.conversation.pendingReview
          : null;
        const conObservacion = items.filter((i) => i.observation);
        if (conObservacion.length && !consultaResuelta) {
          const primero = conObservacion[0];
          return {
            ok: false,
            error:
              `"${primero.description}" viene con una modificación ("${primero.observation}") que ` +
              'no autorizó nadie. Eso no lo decidís vos: llamá a consultar_modificacion, contale ' +
              'que lo estás consultando y no cargues el pedido.',
          };
        }

        /*
          Se copia la autorización al ítem. La consulta que la respalda se borra
          en cuanto el bot le transmite la respuesta al cliente, y el pedido se
          produce días después: sin esta copia, en la comanda queda "sin jamón"
          sin ninguna forma de saber si eso lo aprobó alguien o lo inventó el bot.

          Se sella solo lo que la consulta cubre y solo si trae observación: un
          ítem cualquiera del mismo pedido no queda marcado como autorizado.
        */
        if (consultaResuelta?.respuesta) {
          const alcanzados = new Set(
            itemsQueTocanLaConsulta(consultaResuelta.producto, items, productsById),
          );
          for (const item of items) {
            if (!item.observation || !alcanzados.has(item)) continue;
            (item as Order['items'][number]).authorization = {
              pedido: consultaResuelta.pedido,
              respuesta: consultaResuelta.respuesta,
              en: consultaResuelta.resueltoEn ?? new Date().toISOString(),
            };
          }
        }

        /*
          UN PEDIDO POR CHARLA, Y SOLO PUEDE CRECER.

          El modelo no tiene herramienta para modificar un pedido: `crear_pedido`
          es su único verbo de escritura. Así que cuando el cliente suma, saca o
          cambia algo, lo único que puede hacer es volver a llamar acá, y hasta
          ahora eso insertaba una fila nueva. El desayuno quedaba en un pedido y el
          sanguchito en otro: el local producía uno y cobraba el otro, y en el
          panel aparecían dos.

          La búsqueda va ANTES de validar porque el pedido abierto es la fuente de
          los datos que el modelo no repite. Validar primero hacía que un agregado
          sin la fecha rebotara con "todavía falta el día", y el bot volvía a
          preguntar algo que el cliente ya había dicho.
        */
        const claveItem = (i: { productId: string | null; description: string }) =>
          i.productId ?? normalizarNombre(i.description);

        const sumarPorClave = (lista: Order['items']) => {
          const mapa = new Map<
            string,
            { quantity: number; unitPrice: number; observation: string | null }
          >();
          for (const i of lista) {
            const previo = mapa.get(claveItem(i));
            mapa.set(claveItem(i), {
              quantity: (previo?.quantity ?? 0) + i.quantity,
              unitPrice: i.unitPrice,
              observation: i.observation ?? null,
            });
          }
          return mapa;
        };

        const fusionable = (o: Order) =>
          // Solo un borrador que cargó el bot. Si lo cargó una persona, o ya está
          // confirmado (o sea, pagado), el bot no lo toca.
          o.createdBy === 'bot' &&
          o.status === 'borrador' &&
          Date.now() - Date.parse(o.createdAt) < PEDIDO_ABIERTO_MS;

        const recientes = await repos.orders.list({
          conversationId: ctx.conversation.id,
          limit: 10,
        });
        const abierto = recientes.find(fusionable);

        const fechaDeclarada = typeof input.fecha_retiro === 'string' ? input.fecha_retiro : null;
        let horaDeclarada = typeof input.hora_retiro === 'string' ? input.hora_retiro : null;
        const direccionDeclarada = typeof input.direccion === 'string' ? input.direccion : null;
        const recibeDeclarado = typeof input.quien_recibe === 'string' ? input.quien_recibe : null;

        /*
          EL NOMBRE, Y POR QUÉ NO ALCANZA CON DESCARTAR EL RELLENO.

          El modelo manda `<UNKNOWN>` cuando el nombre no está en la charla. Eso
          terminaba escrito en el pedido Y en la ficha del contacto, tapando el
          nombre del perfil de WhatsApp: 28 pedidos y 26 contactos desde el
          13/09. Ver `nombreUsable`.

          Pero tirarlo a la basura y ya rompería el rescate del comprobante. El
          relleno tiene nueve caracteres, así que pasaba el mínimo de tres de
          `datosFaltantes`, y ES LO QUE DEJABA CARGAR esos 28 pedidos. Sin nada
          en su lugar, `validateOrder` los rechazaría y el rescate —que subió la
          carga del 21% al 86%— dejaría de funcionar justo cuando la plata ya
          entró.

          Así que el reemplazo depende de quién llama:
            - el rescate (`forzado`) no tiene con quién confirmar nada, la
              transferencia ya llegó: se usa el nombre del perfil de WhatsApp,
              que es un nombre de verdad y es lo mejor que hay.
            - el camino normal deja el nombre vacío a propósito, para que
              `validateOrder` le pida al bot que se lo confirme a la clienta,
              que es lo que corresponde cuando todavía se está hablando.
        */
        const deWhatsApp = nombreDeWhatsApp(ctx.contact.displayName);
        const nombreDeclarado = nombreUsable(String(input.nombre_apellido ?? ''));
        const nombreDelPedido =
          nombreDeclarado ?? (ctx.forzado ? (deWhatsApp?.nombre ?? '') : '');

        const draft: OrderDraft = {
          items,
          deliveryMode: modalidad,
          // Lo que el modelo omite se hereda del pedido abierto; lo declarado
          // manda. Los valores declarados se guardan aparte porque son los únicos
          // que sirven para decidir si esto es el mismo pedido o es otro.
          deliveryDate: fechaDeclarada ?? abierto?.deliveryDate ?? ctx.diaQueDijo ?? null,
          deliveryTime: horaDeclarada ?? abierto?.deliveryTime ?? null,
          customerName: nombreDelPedido,
          customerDni: typeof input.dni === 'string' ? input.dni : null,
          customerPhone:
            telefonoUsable(typeof input.telefono === 'string' ? input.telefono : null) ??
            ctx.contact.phone,
          address: direccionDeclarada ?? abierto?.address ?? null,
          recipientName: recibeDeclarado ?? abierto?.recipientName ?? null,
        };

        /*
          PARA AÑO NUEVO SE RETIRA EL 30, DE 14 A 21 (Agus, 26/12). Si dijo que es
          para año nuevo y el modelo lo carga para el 31 o el 1, no se carga. Si ya
          se le ofreció el 30 y eligió el 31, pasa. Ver policies/anio-nuevo.ts.
        */
        if (
          !ctx.forzado &&
          ctx.paraAnioNuevo &&
          (draft.deliveryDate === '2026-12-31' || draft.deliveryDate === '2027-01-01') &&
          items.some((i) => esDeNavidad(productsById.get(i.productId ?? ''))) &&
          // El 30 el Popurrí se encarga para el 31 (Agus, 30/12): mandarlo a hoy es mandarlo a que no haya.
          !(popurriSinStockHoy() && draft.deliveryDate === DIA_CON_POPURRI &&
            items.some((i) => esPopurriNavideno(productsById.get(i.productId ?? ''))))
        ) {
          log('warn', `AÑO NUEVO PARA EL ${draft.deliveryDate}, NO SE CARGA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              `No cargué el pedido: lo que es para año nuevo se retira ${FRASE_ANIO_NUEVO}, y quedó para ` +
              `el ${draft.deliveryDate}. No pases el alias todavía. Decíselo con buena onda y preguntale si ` +
              `le sirve; si dice que sí, cargalo con fecha ${RETIRO_ANIO_NUEVO} y hora 14:00 a 21:00.`,
          };
        }

        // Los box, y el 30 también los pan dulces y budines rellenos (Agus, 26/12).
        const seRetiraDe14a21 = (p: Product | undefined): boolean =>
          esBoxDel23(p) || (draft.deliveryDate === RETIRO_ANIO_NUEVO && esPanDulceOBudinRelleno(p));

        /*
          El 23/12 los box navideños se retiran de 14 a 21 y no hay otro horario
          (también si los busca un Uber: retira en el local igual).
          Si la clienta pidió "a la mañana" o "a las 10", el pedido no se anota
          así: se anota la franja y se le avisa al modelo, que si no se lo
          confirma tal cual. Ver policies/retiro-navidad.ts.
        */
        if (
          modalidad !== 'cadete-miska' &&
          !ctx.excepcionHorario23 &&
          esEl23(draft.deliveryDate) &&
          horaFueraDeFranja(draft.deliveryTime) &&
          items.some((i) => seRetiraDe14a21(productsById.get(i.productId ?? '')))
        ) {
          log('warn', `HORARIO DEL 23 FUERA DE FRANJA: "${draft.deliveryTime}" → ${FRANJA_23}`);
          ctx.effects.avisoHorario =
            `El ${draft.deliveryDate!.slice(8)}/12 lo de las fiestas (box, pan dulces y budines) se retira SOLO de 14 a 21 hs. La clienta pidió ` +
            `"${draft.deliveryTime}", y eso no se puede: el pedido quedó anotado de 14 a 21. ` +
            'Decíselo claro y con buena onda (que quien retire venga de 14 a 21 hs), y NO le ' +
            'confirmes ninguna hora de la mañana.';
          draft.deliveryTime = FRANJA_23;
          horaDeclarada = FRANJA_23;
        }

        /*
          El 24/12 el local abre solo de 11 a 16 (Agus, 21/12): un box para ese
          día se anota en esa franja. Y como el local no necesita una hora
          exacta ("no necesitamos saber horario específico"), un box del 23 o
          del 24 sin hora se anota con la franja del día.
        */
        const llevaBoxNavideno = items.some((i) => esBoxDel23(productsById.get(i.productId ?? '')));
        // El Popurrí Navideño se retira desde las 9 (Agus, 23/12); si va con otro box, manda el de las 11.
        const soloPopurri = items
          .map((i) => productsById.get(i.productId ?? ''))
          .filter((p) => esBoxDel23(p))
          .every((p) => esPopurriNavideno(p));
        const desde24 = soloPopurri ? DESDE_24_POPURRI : 11;
        const franja24 = soloPopurri ? FRANJA_24_POPURRI : FRANJA_24;
        if (modalidad !== 'cadete-miska' && llevaBoxNavideno && esEl24(draft.deliveryDate)) {
          if (horaFueraDeFranja24(draft.deliveryTime, desde24)) {
            log('warn', `HORARIO DEL 24 FUERA DE FRANJA: "${draft.deliveryTime}" → ${franja24}`);
            ctx.effects.avisoHorario =
              `El 24/12 ${soloPopurri ? 'el Box Popurrí Navideño se retira' : 'los box se retiran'} de ${desde24} a 16 hs. La ` +
              `clienta pidió "${draft.deliveryTime}": el pedido quedó anotado de ${desde24} a 16. Decíselo ` +
              'claro y con buena onda, y NO le confirmes otra hora.';
          }
          if (!draft.deliveryTime || horaFueraDeFranja24(draft.deliveryTime, desde24)) {
            draft.deliveryTime = franja24;
            horaDeclarada = franja24;
          }
        }
        if (
          modalidad !== 'cadete-miska' &&
          items.some((i) => seRetiraDe14a21(productsById.get(i.productId ?? ''))) &&
          esEl23(draft.deliveryDate) &&
          !draft.deliveryTime
        ) {
          draft.deliveryTime = FRANJA_23;
          horaDeclarada = FRANJA_23;
        }

        /*
          LO DE LAS FIESTAS SIN HORA SE ANOTA CON EL HORARIO DEL LOCAL (26/12). Al
          bot se le prohíbe preguntar la hora (Agus, 21/12: "a nosotros no nos
          importa"), pero acá sin hora se rechazaba: pasaba el alias sin pedido.
        */
        if (
          modalidad !== 'cadete-miska' &&
          draft.deliveryDate &&
          !draft.deliveryTime &&
          items.some((i) => {
            const p = productsById.get(i.productId ?? '');
            return !!p && esDeNavidad(p) && (draft.deliveryDate! > localToday() || esBoxDel23(p));
          })
        ) {
          draft.deliveryTime = esDomingo(draft.deliveryDate) ? '14:00 a 21:30' : '08:00 a 21:30';
          draft.deliveryTime = franjaEspecial(draft.deliveryDate, draft.deliveryTime, draft.deliveryDate > localToday()).hora ?? null;
          horaDeclarada = draft.deliveryTime;
        }

        /*
          El Box Degustación se retira SOLO el 23 o el 24 de diciembre, de 11 a
          16 hs. Otra fecha no se carga; otra hora se anota como la franja. Ver
          policies/box-degustacion.ts.
        */
        if (items.some((i) => esBoxDegustacion(productsById.get(i.productId ?? '')))) {
          if (!ctx.forzado && draft.deliveryDate && !fechaValidaDegustacion(draft.deliveryDate, localToday())) {
            log('warn', `BOX DEGUSTACIÓN PARA OTRA FECHA: ${draft.deliveryDate}, no se carga`);
            return {
              ok: false,
              error:
                `No pude cargar el pedido: el Box Degustación se retira SOLO el miércoles 23 o ` +
                `el jueves 24 de diciembre (el 23 de 14 a 21, el 24 de 11 a 16), y quedó para el ${draft.deliveryDate}. ` +
                'Preguntale si lo quiere para el 23 o para el 24, y volvé a cargarlo con esa fecha.',
            };
          }
        }

        /*
          EL POPURRÍ NAVIDEÑO, EL 23/12, NO TIENE STOCK: se toma para el 24. Un pedido
          que ya lo tenía para hoy no se toca. Ver policies/popurri-manana.ts.
        */
        if (
          !ctx.forzado &&
          popurriSinStockHoy() &&
          (draft.deliveryDate ?? DIA_SIN_POPURRI) === DIA_SIN_POPURRI &&
          items.some((i) => esPopurriNavideno(productsById.get(i.productId ?? ''))) &&
          !abierto?.items.some((i) => esPopurriNavideno(productsById.get(i.productId ?? '')))
        ) {
          log('warn', `POPURRÍ NAVIDEÑO PARA HOY SIN STOCK, NO SE CARGA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              'No cargué el pedido: del Box Popurrí Navideño HOY ya no hay stock. No pases el alias ' +
              `para hoy. Decile que hoy no queda, pero que se lo tomás para ${MANANA_POPURRI}, ` +
              `y preguntale si le sirve. Si dice que sí, cargalo con fecha ${DIA_CON_POPURRI} ` +
              'y cobralo como siempre, sin consultar a nadie.',
          };
        }

        // Pan dulces por encargo: solo el 29, 30 o 31 (Agus, 24/12). Ver policies/pan-dulce.ts.
        if (
          !ctx.forzado &&
          fechaMalDePanDulce(draft.deliveryDate, localToday()) &&
          items.some((i) => esPanDulce(productsById.get(i.productId ?? '')))
        ) {
          log('warn', `PAN DULCE PARA ${draft.deliveryDate}, NO SE CARGA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              'No cargué el pedido: los pan dulces se encargan SOLO para el martes 29, miércoles 30 o ' +
              'jueves 31 de diciembre. No pases el alias. Decíselo y preguntale cuál de esos días le sirve.',
          };
        }

        // Agotado no se carga para ninguna fecha; el que ya lo tenía pedido, sigue igual.
        if (
          !ctx.forzado &&
          items.some((i) => {
            const p = productsById.get(i.productId ?? '');
            return !!p && seAgoto(p);
          }) &&
          // Un borrador sin pagar no lo reserva (30/12).
          !(abierto && (abierto.paid > 0 || abierto.status !== 'borrador') &&
            abierto.items.some((i) => {
              const p = productsById.get(i.productId ?? '');
              return !!p && seAgoto(p);
            }))
        ) {
          log('warn', `AGOTADO, NO SE CARGA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              `No cargué el pedido: ${items.map((i) => productsById.get(i.productId ?? '')).filter((p) => p && seAgoto(p)).map((p) => p!.name).join(' y ')} ` +
              'SE AGOTÓ, no hay para hoy ni para otro día. No pases el alias. Decile con buena onda que ' +
              `se agotó y ofrecele lo que SÍ hay, con precio: ${alternativasDe(items.map((i) => productsById.get(i.productId ?? '')).filter((p): p is Product => !!p && seAgoto(p)), [...productsById.values()])}.`,
          };
        }

        // "Box popurrí" a secas: hay que saber cuál antes de cargarlo. Ver policies/box-popurri.ts.
        if (
          !ctx.forzado &&
          ctx.popurriSinDefinir &&
          items.some((i) => esPopurri(productsById.get(i.productId ?? '')))
        ) {
          log('warn', `POPURRÍ SIN DEFINIR, NO SE CARGA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              'No cargué el pedido: pidió "box popurrí" y hay DOS, el Navideño y el de desayuno. ' +
              'No elijas vos ni pases el alias: preguntale cuál quiere, así:\n' +
              (preguntaPopurri([...productsById.values()]) ?? ''),
          };
        }

        /*
          EL 25/12 Y EL 1/1 EL LOCAL NO ABRE (Agus, 23/12). Para esas fechas no se
          carga nada, ni retiro ni envío. Ver policies/dias-cerrados.ts.
        */
        if (!ctx.forzado && esDiaCerrado(draft.deliveryDate)) {
          log('warn', `PEDIDO PARA UN DÍA CERRADO: ${draft.deliveryDate} (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              `No cargué el pedido: el ${diaCorto(draft.deliveryDate!)} el local está CERRADO, no se ` +
              'entrega ni se retira nada. No digas que quedó anotado ni pases el alias. Decile que ' +
              'ese día está cerrado y preguntale si le sirve el día anterior o el ' +
              `${diaCorto(proximoDiaAbierto(draft.deliveryDate!))}.`,
          };
        }

        /*
          EL 31/12 ABREN DE 8 A 16 Y LO ENCARGADO SE RETIRA DE 11 A 16 (Agus,
          26/12). Fuera de eso no se carga; una franja que se pasa se recorta. Ver
          policies/horario-especial.ts.
        */
        const especial = horarioEspecial(draft.deliveryDate);
        if (!ctx.forzado && !ctx.excepcionHorario23 && especial) {
          // Un box navideño pedido el mismo 31 también va de 11 a 16 (Sabri, 31/12).
          const retira =
            modalidad !== 'cadete-miska' &&
            (draft.deliveryDate! > localToday() ||
              items.some((i) => esBoxDel23(productsById.get(i.productId ?? ''))));
          const franja = franjaEspecial(draft.deliveryDate, draft.deliveryTime, retira);
          if (franja.tarde) {
            log('warn', `PEDIDO DESPUÉS DEL CIERRE: ${draft.deliveryDate} ${draft.deliveryTime} (${ctx.conversation.id})`);
            return {
              ok: false,
              error:
                `No cargué el pedido: el ${diaCorto(draft.deliveryDate!)} ` +
                (retira
                  ? `los pedidos se retiran ${especial.retiro.texto}`
                  : `el local abre ${especial.texto}`) +
                ' y esa hora queda afuera. No digas que quedó anotado ni pases el alias. Decile ese ' +
                'horario y preguntale si le sirve.',
            };
          }
          if (franja.hora && franja.hora !== draft.deliveryTime) {
            draft.deliveryTime = franja.hora;
            horaDeclarada = franja.hora;
          }
        }

        /*
          LA FECHA QUE ESCRIBIÓ LA CLIENTA (monitor, 23/12). Santiago mandó el
          pedido de la web con "Nota: - 23 12 26 retiro de sucursal" y quedó
          cargado y confirmado para el 24. Si ella escribió una sola fecha con
          día y mes y el pedido sale con otra, no se carga la primera vez: el
          modelo ve lo que escribió. Si después eligió otra (le preguntaron y
          dijo que sí), vuelve a llamar con esa y pasa.
        */
        // "2 de enero" cargado con el año que termina: es el mismo día, se corrige solo.
        if (
          ctx.fechaQueDijo &&
          draft.deliveryDate &&
          draft.deliveryDate < localToday() &&
          draft.deliveryDate.slice(5) === ctx.fechaQueDijo.fecha.slice(5)
        ) {
          draft.deliveryDate = ctx.fechaQueDijo.fecha;
        }
        if (
          !ctx.forzado &&
          !ctx.fechaAvisada &&
          ctx.fechaQueDijo &&
          // Si pidió un día cerrado, tiene que ir con otra fecha sí o sí.
          !esDiaCerrado(ctx.fechaQueDijo.fecha) &&
          draft.deliveryDate &&
          draft.deliveryDate !== ctx.fechaQueDijo.fecha
        ) {
          ctx.fechaAvisada = true;
          log(
            'warn',
            `FECHA DISTINTA A LA QUE ESCRIBIÓ LA CLIENTA: ${draft.deliveryDate} vs ${ctx.fechaQueDijo.fecha} (${ctx.conversation.id})`,
          );
          return {
            ok: false,
            error:
              `No cargué el pedido: quedó para el ${draft.deliveryDate}, pero la clienta escribió ` +
              `"${ctx.fechaQueDijo.cita}", que es el ${ctx.fechaQueDijo.fecha}. Cargalo con la fecha ` +
              'que ella escribió. Solo si después ella eligió otra fecha en la charla, volvé a ' +
              'llamar con esa.',
          };
        }

        // "Te puedo dejar abonado 2?" y se cargó uno (31/12). Una sola vez, como la fecha.
        const losBox = items.filter((i) => /\bbox\b/i.test(i.description));
        const cuantosBox = losBox.reduce((n, i) => n + i.quantity, 0);
        if (
          !ctx.forzado &&
          !ctx.cantidadAvisada &&
          ctx.cantidadQueDijo &&
          cuantosBox === 1 &&
          ctx.cantidadQueDijo.cantidad > 1
        ) {
          ctx.cantidadAvisada = true;
          log('warn', `CANTIDAD DISTINTA A LA QUE DIJO LA CLIENTA: 1 vs ${ctx.cantidadQueDijo.cantidad} (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              `No cargué el pedido: pusiste 1 box y la clienta escribió "${ctx.cantidadQueDijo.cita}". ` +
              `Si son ${ctx.cantidadQueDijo.cantidad}, llamá AHORA de nuevo con esa cantidad, sin preguntárselo ` +
              'otra vez, y pasale el total de todos. ' +
              'Si eso era de otra cosa o después lo cambió, volvé a llamar igual.',
          };
        }

        /*
          LO DE NAVIDAD NO LO LLEVA NUESTRO CADETE (Sofi, 22/12): "no hay envíos
          con cadetería propia porque no tenemos. Lo que sí pueden hacer es
          mandar un Uber, pero sí o sí tienen que decir el nombre, el apellido y
          lo que retiran". Vale para toda la categoría, la Degustación incluida
          (antes no aceptaba ni Uber; ahora el Uber sí). Ver policies/envio-navidad.ts.
        */
        const navidenos = items.filter((i) => esDeNavidad(productsById.get(i.productId ?? '')));
        if (!ctx.forzado && modalidad === 'cadete-miska' && navidenos.length) {
          log('warn', `NAVIDAD CON NUESTRO CADETE (${ctx.conversation.id}), no se carga`);
          return {
            ok: false,
            error:
              `No pude cargar el pedido: ${navidenos.map((i) => i.description).join(', ')} es de ` +
              'Navidad, y lo de Navidad NO tiene envío con nuestro cadete (no tenemos cadetería ' +
              'propia para eso). Las opciones son retirarlo en el local (Marcos Paz 473) o que ' +
              'mande un Uber a buscarlo; quien retire tiene que venir sí o sí con el nombre y ' +
              'apellido de quien encargó y saber qué retira. Preguntale cuál de las dos prefiere ' +
              'y cargalo con retira-local o uber-cliente. No le hables de costo de envío.',
          };
        }

        // El nombre del perfil no completa el pedido, pero evita volver a pedirlo.
        const problems = validateOrder(
          draft,
          productsById,
          deWhatsApp?.pareceCompleto ? deWhatsApp.nombre : null,
        );
        if (problems.length) {
          return {
            ok: false,
            error:
              'No pude cargar el pedido:\n' +
              problems.map((p) => `- ${p.message}`).join('\n') +
              '\nExplicale al cliente con tus palabras y resolvé lo que falta antes de reintentar.',
          };
        }

        /*
          UNA TORTA GRANDE NO LA TOMA EL BOT.

          El local, después de un domingo malo: "lo de tortas ya definitivamente
          mejor le contestemos nosotros". El caso que lo decidió: encargaron una
          torta a las 21:30, cuando ya estaban apagando la computadora, para las
          9 de la mañana siguiente. Nadie lo vio hasta que fue tarde.

          Una torta es lo más caro que venden —nueve pedidos en la última semana,
          $418.500— y lo único que hay que producir sí o sí para una fecha. Que
          el bot la anote y nadie la mire es la peor combinación posible.

          NO se carga el pedido: se avisa y se corta. Es lo que pidieron, con
          estas palabras: "cuando digan que quieren encargar una torta,
          'perfecto, ahora te confirmo la disponibilidad', y ahí que lo derive".
          La contra es que si nadie contesta, la venta se cae en silencio; por
          eso escala, que es lo que la pone arriba en la bandeja el mismo minuto.
        */
        const tortas = items.filter((i) => {
          const p = i.productId ? productsById.get(i.productId) : undefined;
          return p ? claveDeCategoria(p.category) === 'tortas' : false;
        });
        // Con el pedido ya pago y sin mensaje al cliente, no hay nada que confirmar.
        if (tortas.length && !ctx.forzado) {
          ctx.effects.escalate = {
            reason: 'torta',
            summary:
              `Quiere encargar ${tortas.map((t) => `${t.quantity}x ${t.description}`).join(', ')}` +
              `${draft.deliveryDate ? ` para el ${draft.deliveryDate}` : ''}` +
              `${draft.deliveryTime ? ` (${draft.deliveryTime})` : ''}. ` +
              'No le confirmé nada: las tortas las toma una persona.',
            soloAvisar: true,
          };
          log('info', `Torta derivada a una persona (${ctx.conversation.id})`);
          return {
            ok: true,
            data: {
              pendiente_de_validacion: true,
              instruccion:
                'LAS TORTAS LAS CONFIRMA UNA PERSONA DEL LOCAL, no vos. No cargues el pedido y ' +
                'no vuelvas a llamar esta herramienta en este turno. Decile algo como "perfecto, ' +
                'ahora te confirmo la disponibilidad y te aviso" y nada más: no le confirmes la ' +
                'fecha, no le pases el alias y no le pidas la transferencia. Ya avisé al local. ' +
                'Si en el mismo pedido hay OTRAS cosas que no son torta, tampoco las cargues ' +
                'ahora: se resuelve todo junto cuando conteste el local.',
            },
          };
        }

        /*
          LOS DESAYUNOS NO SALEN ANTES DE LAS NUEVE.

          El local abre a las 8 y el desayuno se arma en el momento, así que
          antes de las 9 no hay nada que mandar. Textual: "podemos mandarlos a
          partir de las 9 de la mañana, porque nosotros abrimos a las 8,
          entonces a las 8 no lo podemos mandar".

          Esto sí lo puede decir el bot solo —es un dato nuestro, no depende de
          nadie—, así que rebota y se lo explica al cliente en vez de escalar.

          Medido sobre 30 días: habría rechazado 4 pedidos, los 4 mal
          ("7:00 a 8:00", "8:00 a 9:00", "8:00 a 12:00", "8:30hs"), y ni uno de
          los que no son desayuno.
        */
        const llevaDesayuno = items.some((i) => {
          const p = i.productId ? productsById.get(i.productId) : undefined;
          return p ? esDesayunoOBox(p.category) : false;
        });
        const arranca = primeraHora(draft.deliveryTime);
        const entrega = draft.deliveryDate ?? localToday();
        const domingo = esDomingo(entrega);

        /*
          EL DOMINGO A LA MAÑANA NO HAY NADIE. Ni para armar, ni para entregar,
          ni para abrir la puerta.

          No es una regla de desayunos y por eso va primero y suelta: el caso
          que la destapó fue una torta kinder de $50.000 que el bot tomó para
          RETIRAR un domingo de 12 a 13. La clienta iba a llegar a un local
          cerrado con la plata ya transferida.
        */
        /*
          LOS DOMINGOS NO HAY CADETE. La ficha lo decía y no alcanzó.

          El bot cargó un box con nuestro cadete para el domingo 13 y después le
          discutió a la empleada que ya le había avisado a la clienta que ese día
          no se envía. Perdió contra la regla del prompt que dice que los boxes
          van "SIEMPRE con nuestro cadete"; entre una línea de la ficha y una
          regla del sistema, gana la regla. Ahora las dos dicen lo mismo y además
          está esta guarda.

          Se rechaza y se ofrece la salida, que existe: retirar, o mandar un Uber
          —que ese día vale hasta para un box, ver validateOrder—.
        */
        if (domingo && modalidad === 'cadete-miska') {
          return {
            ok: false,
            error:
              'Ese día es DOMINGO y los domingos no tenemos cadete: no hacemos envío a ' +
              'domicilio, de nada. NO cargues el pedido con cadete-miska. Ofrecele las dos ' +
              'salidas que sí hay, en positivo: que mande un Uber a retirarlo del local ese ' +
              'mismo domingo (ese día el Uber vale hasta para un box), o que lo movamos a ' +
              'otro día para que se lo llevemos nosotros. Cuando elija, reintentá con la ' +
              'modalidad que corresponda.',
          };
        }

        if (domingo && arranca !== null && arranca < DOMINGO_ABRE) {
          return {
            ok: false,
            error:
              'Ese día es DOMINGO y los domingos abrimos a las 14: a esa hora no hay nadie en ' +
              'el local, ni para entregar ni para que pase a retirar. NO cargues el pedido con ' +
              'esa hora. Decíselo derecho —"los domingos abrimos a las 14"— y preguntale si le ' +
              'sirve de la tarde, o si prefiere el sábado. Cuando te diga la hora nueva, ' +
              'reintentá.',
          };
        }

        /*
          Y el desayuno necesita además que lo armen. De lunes a sábado eso solo
          frena los envíos nuestros —el local abre a las 8 y a las 8 se puede
          retirar—; el domingo frena todo, porque media hora después de abrir es
          lo antes que puede estar listo.
        */
        /*
          NUESTRO CADETE NO SALE ANTES DE LAS 9. NINGÚN ENVÍO, no solo los
          desayunos.

          Empezó siendo una regla de desayunos porque así se reportó. El local
          la corrigió con un caso que no era un desayuno: a las 08:20 pidieron
          unas cookies y un chipá "entre 8 y 8:30" y el bot contestó "anotado,
          entre las 8 y las 8:30 hacemos lo posible" — a las 08:20, o sea diez
          minutos. Textual: "no solo el desayuno es a partir de las 09, sino que
          todos los envíos con cadete nuestro son a partir de las 09hs".

          El desayuno además no está armado antes de esa hora, pero el motivo de
          fondo es el mismo para todo: el cadete no está.

          Solo aplica a NUESTRO cadete. Un retiro a las 8:15 está perfecto —el
          local abre a las 8— y un Uber que manda el cliente también.
        */
        const desde = desayunoNoSaleAntesDe(entrega);
        if (modalidad === 'cadete-miska' && arranca !== null && arranca < desde) {
          return {
            ok: false,
            error: domingo
              ? 'Ese día es DOMINGO: abrimos a las 14 y nuestro cadete no sale antes de las ' +
                '14:30. NO cargues el pedido con esa hora. Decíselo derecho y preguntale si le ' +
                'sirve de ahí en adelante, o si prefiere retirarlo o mandar un Uber. Cuando te ' +
                'diga la hora nueva, reintentá.'
              : 'Nuestro cadete no sale antes de las 9 de la mañana, sea lo que sea el pedido. ' +
                'NO lo cargues con esa hora. Decíselo así, sin vueltas y sin disculpas de ' +
                'más —"los envíos con nuestro cadete salen a partir de las 9"— y ofrecele las ' +
                'dos salidas que sí hay más temprano: retirarlo por el local, que abre a las 8, ' +
                'o mandar un Uber a buscarlo. Cuando te diga qué prefiere, reintentá.',
          };
        }

        /*
          TERMÓMETRO: nuestro cadete para algo que no es un desayuno.

          El local sacó el cadete de todo lo que no sea desayuno: "desde el vamos
          sacale la opción de que tenemos cadete; cadete solo ofrezcamos para
          desayunos". Son unos 0,7 pedidos por día, medido sobre 30.

          NO se bloquea, y es a propósito. Es una regla de NO OFRECER, no de no
          poder: si una persona del local autoriza el cadete para unas cookies,
          un bloqueo haría que el bot le discuta a la empleada, que es
          exactamente lo que pasó el domingo con los envíos. Las guardas duras
          son para lo que no puede pasar; esto es una preferencia comercial y va
          en la prosa.

          Se anota para poder ver en unos días si la regla escrita alcanzó.
        */
        if (modalidad === 'cadete-miska' && !llevaDesayuno) {
          log(
            'info',
            `CADETE PARA ALGO QUE NO ES DESAYUNO (${ctx.conversation.id}): ` +
              items.map((i) => `${i.quantity}x ${i.description}`).join(', '),
          );
        }

        /*
          UN BOX O DESAYUNO AGOTADO, PARA HOY, LO CONFIRMA UNA PERSONA.

          El local: "si quiere un box/desayuno para el mismo día o 'ya para ya'
          y figura sin stock, NO confirmar disponibilidad: derivar a una persona
          del local para que confirme".

          Es distinto de rechazarlo. Que el panel diga que no hay no significa
          que no se pueda armar: significa que no hay uno hecho. Eso lo sabe
          quien está en la cocina, no el bot.
        */
        const agotadosParaHoy = entrega === localToday()
          ? items.filter((i) => {
              const p = i.productId ? productsById.get(i.productId) : undefined;
              return p ? esDesayunoOBox(p.category) && !p.availableToday : false;
            })
          : [];
        // Registrar no es confirmar: ver `forzado` en ToolContext.
        if (agotadosParaHoy.length && !ctx.forzado) {
          ctx.effects.escalate = {
            reason: 'desayuno_sin_stock_hoy',
            summary:
              `Quiere ${agotadosParaHoy.map((i) => `${i.quantity}x ${i.description}`).join(', ')} ` +
              'para HOY y en el panel figuran sin stock. Confirmá si se puede armar. No se lo confirmé.',
            soloAvisar: true,
          };
          log('info', `Box/desayuno sin stock para hoy derivado (${ctx.conversation.id})`);
          return {
            ok: true,
            data: {
              pendiente_de_validacion: true,
              instruccion:
                'Eso hoy figura sin stock, pero eso NO quiere decir que no se pueda: quiere ' +
                'decir que no hay uno hecho, y si se llega a armar lo sabe la cocina. No ' +
                'cargues el pedido y no vuelvas a llamar esta herramienta. Decile que lo estás ' +
                'chequeando y que en un ratito le confirman. No le digas que no hay, no le ' +
                'confirmes que sí, y no le pidas la transferencia. Ya avisé al local.',
            },
          };
        }

        /*
          LA HORA DE UN DESAYUNO LA CONFIRMA UNA PERSONA. Siempre.

          El local: "podríamos sumar que los desayunos se entregan a partir de
          las 9 de la mañana, y que para confirmar horario de entrega derive un
          humano. Porque a veces piden a las 8 y no llegamos y él confirma".

          El piso de las 9 es un dato que el bot puede decir solo. Pero que se
          llegue a esa hora PUNTUAL depende de cuántos desayunos hay para armar
          esa mañana y de qué cadete está libre, y eso no lo sabe nadie más que
          el local. El bot toma la franja que le pidan, la anota, y NO la
          confirma.

          Va después del piso de las 9 a propósito: si la hora es imposible, eso
          se dice y se corrige sin molestar a nadie. Solo lo posible se consulta.
        */
        /*
          EL PEDIDO SE CARGA IGUAL. Lo que no sale es la confirmación de la hora.

          La primera versión de esto cortaba el turno sin cargar nada, y eso
          empujaba justo al problema más caro que tienen: una persona toma la
          venta a mano y se olvida de anotarla. El 21% de las ventas de la
          semana pasada terminó así.

          Cargándolo, el pedido está en la lista desde el primer minuto con su
          franja anotada, y lo único que falta es que alguien diga "llegamos" o
          "no llegamos". Si no llegan, se corrige o se cancela con un clic.
        */
        const horaDesayunoAConfirmar = llevaDesayuno && arranca !== null;

        /*
          Y DE NOCHE, UN DESAYUNO PARA MAÑANA TAMPOCO SE CONFIRMA SOLO.

          El local: "si el cliente escribe a la noche, desde las 20 hs en
          adelante, para encargar un desayuno para el día siguiente, también
          derivar a una persona para que confirme a la mañana". A esa hora ya
          nadie está mirando la producción del día siguiente, y confirmarlo es
          comprometer a quien entra a las 8.
        */
        const manana = new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', {
          timeZone: 'America/Argentina/Tucuman',
        });
        // Registrar no es confirmar: ver `forzado` en ToolContext.
        if (!ctx.forzado && llevaDesayuno && entrega === manana && localMinutes() >= NOCHE_DESDE) {
          ctx.effects.escalate = {
            reason: 'desayuno_de_noche_para_manana',
            summary:
              `Encargó ${items.map((i) => `${i.quantity}x ${i.description}`).join(', ')} para ` +
              'MAÑANA, y ya es de noche. Confirmalo a la mañana. No se lo confirmé.',
            soloAvisar: true,
          };
          log('info', `Desayuno de noche para mañana derivado (${ctx.conversation.id})`);
          return {
            ok: true,
            data: {
              pendiente_de_validacion: true,
              instruccion:
                'Es de noche y esto es para mañana: no lo confirmes vos. No cargues el pedido ' +
                'y no vuelvas a llamar esta herramienta. Decile que a la mañana temprano se lo ' +
                'confirman y que ahí le pasan todo. No le pidas la transferencia todavía. Ya ' +
                'avisé al local.',
            },
          };
        }

        /*
          UN DESAYUNO PARA DENTRO DE UN RATO LO CONFIRMA UNA PERSONA.

          El caso del local, tal cual: "decían '¿pueden mandarme un desayuno a
          las 9:30?' y él sí le confirmaba. Era dentro de media hora que quería
          que le llegue". Si hay cadete libre y si se llega a armar no lo sabe
          el bot; lo sabe el local, mirando la cocina.

          El pedido SÍ se carga. Un pedido que no queda en ninguna fila es el
          otro problema que ya costó plata —ventas cobradas y sin registrar—.
          Lo que cambia es lo que el bot dice: chequea, no confirma.

          Dos horas, y no "el mismo día". Medido sobre 30 días de pedidos
          reales: con "mismo día" se derivaban 13, y varios tenían horas de
          sobra (uno a las 15:11 para las 20:00). Con dos horas se derivan 9,
          uno cada tres días, y entran los que de verdad no cierran: tres de
          ellos tenían la franja YA EMPEZADA cuando el bot los tomó —"09:00 a
          11:00" pedido 09:37—.

          Sin hora también entra: en un desayuno para hoy, "lo antes posible"
          quiere decir ahora.
        */
        const paraHoy = (draft.deliveryDate ?? localToday()) === localToday();
        const margen = arranca === null ? -1 : arranca - localMinutes();
        const apuradoParaHoy = llevaDesayuno && paraHoy && margen < MARGEN_MINIMO_DESAYUNO;

        /** Cierre común a los dos caminos de escritura. */
        const cerrarPedido = async (): Promise<void> => {
          /*
            Completa la ficha del contacto con lo que acaba de dar. El nombre
            solo si sirve: `undefined` deja el que ya estaba, que es lo que
            corresponde cuando el pedido se cargó sin nombre propio.
          */
          await repos.contacts.update(ctx.contact.id, {
            fullName: nombreUsable(draft.customerName) ?? undefined,
            dni: draft.customerDni ?? undefined,
            phone: draft.customerPhone ?? undefined,
          });
          // La consulta murió con el pedido: si quedó una ya contestada, se limpia
          // para que el contexto del día no siga pidiendo anunciarla.
          if (ctx.conversation.pendingReview) {
            await repos.conversations.clearReview(ctx.conversation.id);
          }
        };

        if (abierto) {
          const previos = sumarPorClave(abierto.items);
          const entrantes = sumarPorClave(items);

          /*
            La fecha y la modalidad son identidad del pedido: otro día u otra forma
            de entrega es otro pedido, y ese lo carga una persona. La modalidad
            además no se puede relajar acá: en la rama de agregado suelto la lista
            fusionada no se vuelve a validar, así que un cambio de modalidad
            metería una torta en nuestro cadete.

            La franja horaria NO es identidad: cambiar el horario no es una
            modificación (lo dice la descripción de consultar_modificacion), así que
            se actualiza en vez de escalar. Se compara normalizado porque es texto
            libre y "16 a 17" no debería pelearse con "16:00 a 17:00".
          */
          const mismaLogistica =
            abierto.deliveryMode === modalidad &&
            (fechaDeclarada ?? abierto.deliveryDate) === abierto.deliveryDate;

          const perdidos = [...previos.keys()].filter((k) => !entrantes.has(k));
          /*
            La observación que autorizó una consulta ya resuelta NO es un cambio que
            decida una persona: la persona ya lo decidió. La excepción existía en la
            guarda de autorización pero no acá, así que el mismo cambio aprobado
            escalaba de nuevo y la charla se volvía sola a humano.

            Se acota al producto consultado y a pasar de "sin observación" a "con
            observación": cambiar una observación YA autorizada por otra sigue
            escalando, porque eso es un cambio nuevo. Queda un hueco conocido: si la
            consulta fue "sin jamón" y el modelo manda "sin jamón y sin tomate", el
            tomate entra sin que nadie lo autorice. Cerrarlo obliga a comparar prosa
            contra `consultaResuelta.pedido`; se prefiere que quede visible en las
            notas del pedido y en la ficha del panel, que se leen antes de producir.
          */
          const autorizados = consultaResuelta
            ? new Set(
                itemsQueTocanLaConsulta(consultaResuelta.producto, items, productsById).map((i) =>
                  claveItem(i),
                ),
              )
            : new Set<string>();

          const cambiados = [...previos.entries()].filter(([k, previo]) => {
            const entrante = entrantes.get(k);
            if (!entrante) return false;
            // Solo una BAJA la decide una persona. Una SUBA del precio del catálogo
            // entre dos llamadas no es un cambio que pidió el cliente.
            if (entrante.quantity < previo.quantity) return true;
            if (entrante.unitPrice < previo.unitPrice) return true;
            if (entrante.observation === previo.observation) return false;
            return !(autorizados.has(k) && !previo.observation && Boolean(entrante.observation));
          });

          /*
            Ninguno de los ítems de antes vino en la llamada. Puede ser el agregado
            que llega solo ("dale, sumame el sanguchito") o un reemplazo ("en vez
            del desayuno quiero una torta"), y desde acá los dos se ven igual. Por
            eso el modelo tiene que declararlo: sin la bandera, se trata como un
            reemplazo y lo mira una persona.

            Un ítem a medida nunca entra por esta rama: su clave es la prosa que
            redacta el modelo, así que "torta 2 pisos" y "torta dos pisos" se leen
            como dos productos y el pedido se cobraría dos veces.
          */
          const entranteAMedida = items.some((i) => !i.productId);
          const esAgregadoSuelto =
            input.sumar_al_pedido_existente === true &&
            !entranteAMedida &&
            previos.size > 0 &&
            perdidos.length === previos.size;

          if (!mismaLogistica || (!esAgregadoSuelto && (perdidos.length || cambiados.length))) {
            /*
              Escala la guarda, no el prompt. Pedirle al modelo que llame a
              `escalar_a_humano` no alcanza: el mismo archivo le dice que ante un
              error reintente, y con seis rondas puede terminar sin contestarle
              nada al cliente.
            */
            ctx.effects.escalate = {
              reason: 'cambio_de_pedido',
              summary:
                `Quiere cambiar el pedido #${abierto.number} ` +
                `(${abierto.items.map((i) => `${i.quantity}x ${i.description}`).join(', ')}, ` +
                `$${abierto.total}). Pidió: ` +
                `${items.map((i) => `${i.quantity}x ${i.description}`).join(', ')}. ` +
                'No le confirmé ni le rechacé nada.',
            };
            log('info', `Cambio de pedido derivado a una persona (#${abierto.number})`);
            // ok:true a propósito: con ok:false el modelo reintenta, y acá no hay
            // nada que reintentar.
            return {
              ok: true,
              data: {
                ...orderView(abierto),
                pendiente_de_validacion: true,
                instruccion:
                  'No cargues ni modifiques nada y no vuelvas a llamar esta herramienta. ' +
                  'Decile con naturalidad que lo estás chequeando y que en un rato le ' +
                  'escribe alguien del local. No confirmes ni rechaces el cambio, no le digas ' +
                  'que quedó reservado y no le pidas el pago todavía.',
              },
            };
          }

          /*
            Los datos que las propias reglas dicen que NO son modificaciones
            (dirección, quién recibe, dedicatoria, observaciones, franja) tienen
            que poder actualizarse. El update escribía solo items y total, así que
            un "perdón, la dirección es otra" no se escribía en ninguna parte y el
            cadete salía a la dirección vieja.
          */
          const patch: Partial<Order> = {};
          if (direccionDeclarada && direccionDeclarada !== abierto.address) {
            patch.address = direccionDeclarada;
          }
          if (recibeDeclarado && recibeDeclarado !== abierto.recipientName) {
            patch.recipientName = recibeDeclarado;
          }
          if (
            horaDeclarada &&
            normalizarNombre(horaDeclarada) !== normalizarNombre(abierto.deliveryTime ?? '')
          ) {
            patch.deliveryTime = horaDeclarada;
          }
          const dedicatoria = typeof input.dedicatoria === 'string' ? input.dedicatoria.trim() : '';
          if (dedicatoria && dedicatoria !== abierto.dedication) patch.dedication = dedicatoria;
          const observaciones =
            typeof input.observaciones === 'string' ? input.observaciones.trim() : '';
          if (observaciones && observaciones !== abierto.notes) patch.notes = observaciones;

          const sumados = [...entrantes.entries()].filter(
            ([k, e]) => !previos.has(k) || e.quantity > (previos.get(k)?.quantity ?? 0),
          );

          if (!sumados.length && !Object.keys(patch).length) {
            // Duplicado exacto: el turno anterior ya lo cargó, o murió después de
            // cargarlo y el modelo no tiene rastro de su propia llamada.
            return {
              ok: true,
              data: {
                ...orderView(abierto),
                duplicado: true,
                instruccion:
                  `Este pedido ya estaba cargado como #${abierto.number} con ` +
                  `${abierto.items.map((i) => `${i.quantity}x ${i.description}`).join(', ')}. ` +
                  'Si el cliente pidió OTRA unidad de algo que ya está en el pedido, volvé a ' +
                  'llamarla con la cantidad TOTAL (2, no 1). Si no pidió nada nuevo, seguí la ' +
                  'charla desde donde estaba y no se lo anuncies de nuevo.',
              },
            };
          }

          /*
            El precio que vale es el que se le cotizó al cliente. Si el local subió
            un precio desde el panel entre las dos llamadas, el total no puede
            subir solo: el bot ya le dijo un número.
          */
          const cotizado = new Map(abierto.items.map((i) => [claveItem(i), i.unitPrice]));
          const aPrecioCotizado = (lista: Order['items']) =>
            lista.map((i) => {
              const previo = cotizado.get(claveItem(i));
              return previo !== undefined ? { ...i, unitPrice: previo } : i;
            });

          // Nada perdido y nada bajado: el total solo puede subir.
          const fusionados = esAgregadoSuelto
            ? [...abierto.items, ...items]
            : aPrecioCotizado(items);
          const totalFusionado = fusionados.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);

          const actualizado = await repos.orders.update(abierto.id, {
            ...patch,
            items: fusionados,
            total: totalFusionado,
          });
          if (!actualizado) {
            return {
              ok: false,
              error: `No encontré el pedido #${abierto.number} para actualizarlo.`,
            };
          }
          await cerrarPedido();
          ctx.effects.createdOrder = actualizado;
          bus.emit({ type: 'order', order: actualizado });
          log('info', `Pedido ${actualizado.number} actualizado por el bot`, {
            total: totalFusionado,
            items: fusionados.length,
          });
          return {
            ok: true,
            data: {
              ...orderView(actualizado),
              ampliado: sumados.length > 0,
              instruccion: sumados.length
                ? `Se sumó al pedido #${actualizado.number}, que ahora queda en ` +
                  `$${totalFusionado.toLocaleString('es-AR')}. Confirmale el total nuevo. ` +
                  'Sigue en borrador hasta el comprobante.'
                : `Actualicé los datos del pedido #${actualizado.number}. El total no cambió: ` +
                  `$${totalFusionado.toLocaleString('es-AR')}. No se lo anuncies como un pedido ` +
                  'nuevo, confirmale solo lo que cambió.',
            },
          };
        }

        /*
          No hay borrador para ampliar, pero puede haber uno CERRADO (pagado,
          confirmado o vencido). El contexto del día lo sigue listando, y aplicarle
          "mandá TODOS los ítems" es el pedido duplicado entrando por la otra
          puerta: el desayuno se cobraría y se produciría dos veces. Si la llamada
          reenvía todo lo que ese pedido ya tiene, no es un cliente que vuelve a
          encargar lo mismo: es un agregado sobre algo cerrado, y eso lo ve una
          persona.
        */
        const cerrado = recientes.find((o) => o.createdBy === 'bot' && !fusionable(o));
        if (cerrado) {
          const entrantes = sumarPorClave(items);
          const reenviaTodo = [...sumarPorClave(cerrado.items).keys()].every((k) =>
            entrantes.has(k),
          );
          /*
            Con ventana, y no solo por la firma de los ítems: acá hay clientes que
            le compran a la mamá el mismo desayuno todos los meses. Sin el corte,
            ese pedido repetido se leía como un agregado sobre el de la vez pasada
            y terminaba esperando a una persona en vez de cargarse.
          */
          const reciente = Date.now() - Date.parse(cerrado.createdAt) < 48 * 60 * 60 * 1000;
          if (reenviaTodo && reciente) {
            ctx.effects.escalate = {
              reason: 'agregado_sobre_pedido_cerrado',
              summary:
                `Quiere sumar algo al pedido #${cerrado.number}, que ya está ${cerrado.status}. ` +
                `Pidió: ${items.map((i) => `${i.quantity}x ${i.description}`).join(', ')}. ` +
                'No cargué nada.',
            };
            log('info', `Agregado sobre pedido cerrado derivado (#${cerrado.number})`);
            return {
              ok: true,
              data: {
                ...orderView(cerrado),
                pendiente_de_validacion: true,
                instruccion:
                  `El pedido #${cerrado.number} ya está cerrado y no se amplía. No cargues nada ` +
                  'y no vuelvas a llamar esta herramienta. Decile que lo ve una persona del ' +
                  'local, sin confirmarle el agregado y sin pedirle el pago.',
              },
            };
          }
        }

        const total = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
        const order = await repos.orders.create({
          conversationId: ctx.conversation.id,
          contactId: ctx.contact.id,
          customerName: draft.customerName,
          customerDni: draft.customerDni,
          customerPhone: draft.customerPhone,
          items,
          total,
          paid: 0,
          status: 'borrador',
          deliveryMode: draft.deliveryMode,
          /*
            Sin fecha declarada, es HOY.

            La validación ya dejó pasar el pedido, y solo lo deja pasar sin fecha
            cuando no hay nada que se produzca para un día —una torta o un desayuno
            sin fecha ni llega hasta acá—. Así que llegar sin fecha significa "para
            ahora", que es lo que el local pidió que se asuma.

            Va acá y no al armar el borrador a propósito: puesto antes, la fecha
            existiría para la validación y una torta pasaría sin que nadie pregunte
            para cuándo, que es exactamente lo contrario de lo que hay que hacer.
          */
          deliveryDate: draft.deliveryDate ?? localToday(),
          deliveryTime: draft.deliveryTime,
          address: draft.address,
          recipientName: draft.recipientName,
          dedication: typeof input.dedicatoria === 'string' ? input.dedicatoria : null,
          notes: typeof input.observaciones === 'string' ? input.observaciones : null,
          campaignId: null,
          campaignSkuId: null,
          createdBy: 'bot',
        });

        await cerrarPedido();
        ctx.effects.createdOrder = order;
        bus.emit({ type: 'order', order });
        log('info', `Pedido ${order.number} creado por el bot`, { total, items: items.length });

        if (horaDesayunoAConfirmar && !apuradoParaHoy) {
          /*
            El local: "para confirmar horario de entrega derive un humano.
            Porque a veces piden a las 8 y no llegamos y él confirma".

            Que salga desde las 9 es un dato nuestro y el bot lo dice solo. Que
            se llegue a una hora PUNTUAL depende de cuántos desayunos hay para
            armar esa mañana y de qué cadete está libre: eso lo sabe el local.
          */
          ctx.effects.escalate = {
            reason: 'hora_de_desayuno',
            summary:
              `Pedido ${order.number}: ${items.map((i) => `${i.quantity}x ${i.description}`).join(', ')} ` +
              `para el ${draft.deliveryDate ?? localToday()}` +
              `${draft.deliveryTime ? ` a las ${draft.deliveryTime}` : ''}. ` +
              'Confirmá si llegamos a esa hora. No se la confirmé.',
            soloAvisar: true,
          };
          log('info', `Hora de desayuno a confirmar en el pedido ${order.number}`);
        }

        if (apuradoParaHoy) {
          /*
            Solo avisa: la charla se queda con el bot, que tiene que seguir
            atendiendo mientras el local mira si llega. Y si además es con
            nuestro cadete, la guarda de envío para hoy del pipeline pisa este
            motivo con uno más preciso; por eso no se duplica desde acá.
          */
          ctx.effects.escalate = {
            reason: 'desayuno_para_hoy',
            summary:
              `El bot tomó el pedido ${order.number} con un desayuno para HOY ` +
              `${draft.deliveryTime ? `(${draft.deliveryTime})` : 'lo antes posible'}. ` +
              'Confirmá si llegamos a armarlo y mandarlo. NO se lo confirmé.',
            soloAvisar: true,
          };
          log('info', `Desayuno para hoy en el pedido ${order.number}: lo confirma el local.`);
        }

        /*
          NUESTRO CADETE PARA HOY NO SE COBRA ANTES DE QUE EL LOCAL LO MIRE.

          El 17/12 el bot tomó un Box Requete Feliz para Mendoza → Manantial
          Sur, con nuestro cadete, para dentro de un rato, y la clienta
          transfirió. Recién después el local buscó la dirección, consiguió
          cadete y le dijo "el envío te sale 9000". Ella no sabía que el envío
          se cobraba, se enojó con razón y hubo que devolverle todo. Lo que
          marcó el local: "tomó el encargo prometiendo un envío sin consultar
          disponibilidad y sin cotizarlo".

          El pedido se carga igual (ver "EL PEDIDO SE CARGA IGUAL" arriba) y la
          alerta [envio_hoy] del pipeline ya avisa al local; lo que cambia es
          que no se pide la plata hasta que alguien confirme cadete y costo.
        */
        const envioNuestro = draft.deliveryMode === 'cadete-miska';
        const envioNuestroHoy = envioNuestro && entrega === localToday();
        // Desde el 31/12, para cualquier día: el alias va cuando el local confirmó el envío.
        const envioAConfirmar = envioNuestro && !ctx.envioConfirmado;
        const cobrarDespues = apuradoParaHoy || envioNuestroHoy || envioAConfirmar;

        return {
          ok: true,
          data: {
            ...orderView(order),
            ...(horaDesayunoAConfirmar && !apuradoParaHoy
              ? {
                  hora_pendiente_de_confirmar: true,
                  instruccion_hora:
                    'LA HORA NO SE LA CONFIRMES. Que los desayunos salgan desde las 9 sí lo ' +
                    'podés decir, pero llegar a la hora puntual que te pidió depende de ' +
                    'cuántos hay para armar esa mañana y de qué cadete está libre, y eso lo ' +
                    'sabe el local. El pedido quedó anotado con esa franja; decile que se la ' +
                    'confirman en un rato, algo como "te lo confirmo y te aviso". No le digas ' +
                    'que sí a esa hora ni que no. Ya avisé al local.',
                }
              : {}),
            ...(apuradoParaHoy
              ? {
                  pendiente_de_confirmacion: true,
                  instruccion_desayuno:
                    'ESTE DESAYUNO ES PARA DENTRO DE UN RATO Y NO SE LO CONFIRMES. Que llegue ' +
                    'a tiempo depende de la cocina y del cadete, y eso lo sabe el local, no ' +
                    'vos. Ya le avisé. Decile que lo estás chequeando y que en un ratito le ' +
                    'confirman si llega para esa hora. No le digas que sí, no le des una hora ' +
                    'de entrega y no le pidas la transferencia todavía: si después no llega, ' +
                    'la que queda mal es la clienta que ya pagó.',
                }
              : {}),
            /*
              El texto es largo a propósito y va acá y no solo en el prompt: es
              el momento exacto en el que el modelo se equivoca, y una regla
              pegada a la decisión pesa mucho más que la misma regla a cuatro
              mil tokens de distancia. Ya funcionó así con el alias de cursos.
            */
            ...(envioNuestroHoy && !apuradoParaHoy
              ? {
                  pendiente_de_confirmacion: true,
                  instruccion_envio_hoy:
                    'ES UN ENVÍO CON NUESTRO CADETE PARA HOY Y NO SE LO CONFIRMES. Si hay ' +
                    'cadete y cuánto sale el envío a esa zona lo sabe el local, no vos. Ya le ' +
                    'avisé. Decile que chequeás que haya cadete para hoy y el costo del envío hasta ' +
                    'la dirección de entrega (no la de quien escribe), y que apenas te confirman le ' +
                    'pasás el total con el envío. No le ' +
                    'pidas la transferencia todavía.',
                }
              : {}),
            ...(envioAConfirmar && !envioNuestroHoy
              ? {
                  pendiente_de_confirmacion: true,
                  instruccion_envio:
                    'EL ENVÍO CON NUESTRO CADETE NO SE LO ASEGURES. Si hay cadete ese día y cuánto ' +
                    'sale hasta su dirección lo sabe el local. Ya le avisé. Decile que lo chequeás y ' +
                    'que apenas te confirman le pasás el total con el envío. No le pidas la ' +
                    'transferencia todavía.',
                }
              : {}),
            ...(envioNuestro
              ? {
                  costo_del_envio:
                    'El envío con nuestro cadete SE COBRA APARTE y depende de la zona: el ' +
                    'monto lo pasa el local, vos no lo sabés. Decíselo en este mensaje, antes ' +
                    'de cualquier pago, para que nadie se entere del costo después de ' +
                    'transferir. No digas que es gratis ni inventes un monto.',
                }
              : {}),
            /*
              El texto es largo a propósito y va acá y no solo en el prompt: es
              el momento exacto en el que el modelo se equivoca, y una regla
              pegada a la decisión pesa mucho más que la misma regla a cuatro
              mil tokens de distancia. Ya funcionó así con el alias de cursos.
            */
            recordatorio:
              'ESTE PEDIDO TODAVÍA NO ESTÁ TOMADO. Quedó en borrador y se toma cuando llegue ' +
              'el comprobante, no antes. Así que en tu próximo mensaje NO uses ninguna de ' +
              'estas: "quedó anotado", "te lo anoté", "quedó tomado", "te lo reservo", "te la ' +
              'reservamos", "quedó reservado", "te lo guardo". La persona lee eso, se queda ' +
              'tranquila y no transfiere, y el local prepara algo que nadie viene a buscar.\n' +
              /*
                Antes esto mandaba pasar el alias SIEMPRE, también cuando la
                instrucción de arriba decía "no le pidas la transferencia
                todavía". Dos órdenes contrarias en la misma respuesta, y la de
                abajo es la que el modelo lee último.
              */
              (cobrarDespues
                ? 'Todavía NO le pases el alias ni el total para transferir: primero lo ' +
                  'confirma el local (ver la instrucción de arriba). El alias va recién ' +
                  'cuando te lo confirmen.\n'
                : `El mensaje que va ahora es: el total ($${total.toLocaleString('es-AR')}), y que ` +
                  'para confirmarlo le pasás el alias ' +
                  `${settings.transferAlias} (${settings.transferHolder}), pidiéndole la captura.\n`) +
              'Recién CUANDO LLEGUE EL COMPROBANTE le decís que quedó anotado, con su nombre. ' +
              'Ese es el mensaje que la persona está esperando, y llega en su momento.',
          },
        };
      }

      case 'consultar_pedido': {
        if (typeof input.numero === 'number') {
          const order = await repos.orders.byNumber(input.numero);
          return order
            ? { ok: true, data: orderView(order) }
            : { ok: false, error: `No encontré el pedido ${input.numero}.` };
        }
        const own = await repos.orders.list({ conversationId: ctx.conversation.id, limit: 10 });
        const list = own.length
          ? own
          : await repos.orders.list({ contactId: ctx.contact.id, limit: 10 });
        return { ok: true, data: { pedidos: list.map(orderView) } };
      }

      case 'registrar_nota_cliente': {
        const nota = String(input.nota ?? '').trim();
        if (!nota) return { ok: false, error: 'La nota vino vacía.' };
        await repos.contacts.appendNote(ctx.contact.id, nota);
        const patch: Parameters<Repositories['contacts']['update']>[1] = {};
        // El mismo filtro que en `crear_pedido`: un relleno no pisa la ficha.
        const nombreDeLaNota = nombreUsable(
          typeof input.nombre_completo === 'string' ? input.nombre_completo : null,
        );
        if (nombreDeLaNota) patch.fullName = nombreDeLaNota;
        const telefonoDeLaNota = telefonoUsable(
          typeof input.telefono === 'string' ? input.telefono : null,
        );
        if (telefonoDeLaNota) patch.phone = telefonoDeLaNota;
        if (Object.keys(patch).length) await repos.contacts.update(ctx.contact.id, patch);
        return { ok: true, data: { guardado: true } };
      }

      case 'buscar_cursos': {
        const cursos = await repos.courses.list({ onlyActive: true });
        return {
          ok: true,
          data: {
            cursos: cursos.map(({ course, sessions }) => ({
              id: course.id,
              nombre: course.name,
              descripcion: course.description ?? undefined,
              precio: course.price,
              modalidad: course.modality,
              donde: course.location ?? undefined,
              tiene_foto: Boolean(course.imageUrl),
              turnos: sessions.map((t) => ({
                id: t.id,
                cuando: t.label,
                lugares_libres: Math.max(0, t.capacity - (t.taken ?? 0)),
                cupos: t.capacity,
              })),
            })),
          },
        };
      }

      case 'inscribir_a_curso': {
        const cursoId = String(input.curso_id ?? '').trim();
        const turnoId = String(input.turno_id ?? '').trim();
        const nombre = String(input.nombre_apellido ?? '').trim();

        const curso = cursoId ? await repos.courses.get(cursoId) : null;
        if (!curso || !curso.active) {
          return {
            ok: false,
            error:
              `No hay ningún curso abierto con el id "${cursoId}". Mirá cuáles hay con ` +
              'buscar_cursos y usá el id que devuelve.',
          };
        }
        const turno = turnoId ? await repos.courses.session(turnoId) : null;
        if (!turno || turno.courseId !== curso.id) {
          return {
            ok: false,
            error:
              `Ese turno no es de ${curso.name}. Preguntale a cuál quiere ir y usá el id del ` +
              'turno que devuelve buscar_cursos.',
          };
        }
        /*
          NADIE SE ANOTA ANTES DE PAGAR.

          Era el orden al revés y costaba lugares: el bot pedía el nombre, lo
          anotaba en la planilla, decía "te anoté" y recién ahí pasaba el alias.
          Con eso la persona se iba con la sensación de estar pre-inscripta y
          después no transfería, y el cupo figuraba tomado por alguien que nunca
          pagó. Palabras del local: "no quiero que le tome ningún dato sin el
          comprobante, porque si no la gente falla que ya se pre-inscribió".

          Es una guarda y no una línea del prompt porque la línea ya estaba
          —"no le digas que ya está inscripta"— y el modelo anotaba igual. Lo que
          cuesta un cupo se valida en código.
        */
        const historial = await repos.messages.history(ctx.conversation.id, 60);
        const pago = llegoComprobante(historial, [aliasCursos.alias, settings.transferAlias]);
        if (!pago) {
          return {
            ok: false,
            error:
              'Todavía no llegó el comprobante, así que NO se anota a nadie y NO se le piden ' +
              `datos. El orden es: el flyer, después a qué turno quiere ir, después el alias ` +
              `de cursos (${aliasCursos.alias}, ${aliasCursos.titular}) con el total, y recién ` +
              'cuando mande la captura le pedís nombre y apellido y volvés a llamar esta ' +
              'herramienta. No le digas que la anotaste, no le digas que le guardás el lugar, ' +
              'y no le pidas el nombre todavía.',
          };
        }

        if (nombre.length < 3) {
          return { ok: false, error: 'Falta el nombre y apellido de quien se anota.' };
        }

        /*
          El cupo se verifica al anotar, no solo en el prompt: vender el lugar
          trece de doce es una conversación imposible de arreglar después. Se
          cuenta acá, contra la base, y no contra lo que el modelo leyó hace tres
          mensajes.
        */
        const libres = turno.capacity - (turno.taken ?? 0);
        if (libres <= 0) {
          return {
            ok: false,
            error:
              `El turno "${turno.label}" de ${curso.name} está completo. Ofrecele otro turno si ` +
              'hay, y si no hay, decile que lo anotás para el próximo y escalá para que el ' +
              'local vea si puede abrir un lugar. No lo anotes igual.',
          };
        }

        const inscripto = await repos.courses.createSignup({
          courseId: curso.id,
          sessionId: turno.id,
          contactId: ctx.contact.id,
          conversationId: ctx.conversation.id,
          fullName: nombre,
          contactInfo: origenDeLaInscripcion(ctx.contact),
          total: curso.price,
          paid: 0,
          status: 'pendiente',
          notes: null,
          createdBy: 'bot',
        });

        await repos.contacts.update(ctx.contact.id, { fullName: nombre });
        log('info', `Inscripción a curso creada (${curso.name} — ${turno.label})`, nombre);

        return {
          ok: true,
          data: {
            inscripto: nombre,
            curso: curso.name,
            turno: turno.label,
            precio: curso.price,
            lugares_libres_ahora: libres - 1,
            instruccion:
              'Quedó anotada en la planilla, con el comprobante ya recibido. Para cerrar, ' +
              'mandale el mensaje rápido `curso-inscripcion`, que es el texto del equipo para ' +
              'este momento y trae lo del grupo de WhatsApp. Ese es el cierre: no agregues ' +
              'nada más ni le vuelvas a pedir datos.',
          },
        };
      }

      case 'mandar_foto': {
        const productoId = String(input.producto_id ?? '').trim();
        const cursoId = String(input.curso_id ?? '').trim();

        /*
          La carta entera. Es una imagen sola, cargada desde el panel, y no un
          producto: por eso sale por acá arriba y no pasa por el catálogo.

          Se manda tal cual está. Si los precios de la foto no coinciden con los
          del catálogo, eso no se arregla ni se avisa desde acá — se arregla
          subiendo la carta de nuevo, y el panel se encarga de avisar que quedó
          vieja. Un bot que le pide disculpas a la clienta por su propia carta es
          peor que una carta desactualizada.
        */
        /*
          `carta` fue un booleano mientras hubo una sola. Ahora son dos, y se
          acepta el true viejo como pastelería: si el modelo se guía por un
          ejemplo del historial y manda true, mejor que salga la de pastelería a
          que no salga nada.
        */
        const cualCarta =
          input.carta === true
            ? 'pasteleria'
            : String(input.carta ?? '')
                .trim()
                .toLowerCase();

        if (cualCarta) {
          const esCafeteria = cualCarta.startsWith('cafe');
          const url = esCafeteria ? settings.cartaCafeteriaUrl : settings.cartaUrl;
          const nombre = esCafeteria ? 'la carta de cafetería' : 'la carta de pastelería';

          if (!url || !FOTO_VALIDA.test(url)) {
            return {
              ok: false,
              error:
                `Todavía no hay ${nombre} cargada en el panel. No la inventes ni pegues un ` +
                (esCafeteria
                  ? 'link: contale con palabras qué manejamos, que eso sí lo sabés, y aclarale ' +
                    'que es para tomar en el local.'
                  : 'link: pasale los precios de la categoría que le interese, con buscar_catalogo.'),
            };
          }

          ctx.effects.photos = ctx.effects.photos ?? [];
          ctx.effects.photos.push({
            url,
            caption: typeof input.texto === 'string' ? input.texto.trim() || undefined : undefined,
            // Hay dos cartas y no son la misma. Sin el rótulo, en el historial
            // quedan las dos como "[imagen]" y el turno siguiente no sabe cuál mandó.
            alt: nombre,
          });

          return {
            ok: true,
            data: {
              mandada: nombre,
              instruccion: esCafeteria
                ? 'Ya va la carta de cafetería. Con la foto van dos cosas, y las dos importan: ' +
                  'que la cafetería es SOLO para tomar o retirar en el local —no se envía— y ' +
                  'que los precios se dan ahí, no por acá. Decilo en una línea, sin sonar a ' +
                  'reglamento, y no inventes ningún precio.'
                : 'Ya va la carta. Acompañala con una línea corta y cerrá invitando a encargar. ' +
                  'No repitas los precios en texto: están en la imagen.',
            },
          };
        }

        if (!productoId && !cursoId) {
          return {
            ok: false,
            error:
              'Decime qué foto mandar: producto_id, curso_id, o carta en "pasteleria" o ' +
              '"cafeteria".',
          };
        }

        const item = cursoId
          ? await repos.courses.get(cursoId)
          : await repos.products.get(productoId);
        if (!item) {
          return {
            ok: false,
            error:
              `No existe "${cursoId || productoId}". Buscalo con ` +
              `${cursoId ? 'buscar_cursos' : 'buscar_catalogo'} y usá el id que devuelve.`,
          };
        }
        // Agotado: la foto es un flyer con el precio, y mandarla es ofrecerlo (Agus, 24/12).
        // La foto de un pan dulce es el flyer de todos: esa sí sale.
        if (!cursoId && seAgoto(item as Product) && !esPanDulce(item as Product)) {
          log('warn', `FOTO DE UN BOX AGOTADO, NO SE MANDA (${ctx.conversation.id})`);
          return {
            ok: false,
            error:
              `No se mandó: ${(item as Product).name} SE AGOTÓ y no se toma para ninguna fecha. No lo ` +
              'nombres entre las opciones. Si la clienta lo pidió, decile que se agotó y ofrecele ' +
              `${reemplazosDeAgotado(await repos.products.list()).map((p) => p.name).join(' o ') || 'otra cosa que haya hoy'}, con su foto.`,
          };
        }
        const producto = item as { name: string; id: string; imageUrl: string | null };
        if (!producto.imageUrl) {
          /*
            NO HAY FOTO: LA MANDA UNA PERSONA.

            Antes el bot describía el producto con palabras, y eso no es lo que
            la clienta pidió: pidió verlo. Ahora se prende la alerta en la
            bandeja y alguien del local le saca una foto y se la manda con el
            clip del chat, que para eso está.

            `soloAvisar` a propósito: la charla NO se le saca al bot. Falta una
            foto, no hay un problema que resolver, y el bot puede seguir
            vendiendo mientras tanto — si le sacáramos la conversación, cada
            pedido de foto la dejaría frenada esperando a una persona.

            Y `ok: true` porque no es un error del modelo: hizo lo correcto al
            pedir la foto. Con ok:false reintenta, y acá no hay nada que
            reintentar.
          */
          ctx.effects.escalate = {
            reason: 'falta_foto',
            summary:
              `Pidió ver ${producto.name} y no tenemos foto cargada. Sacale una y mandásela ` +
              'con el clip 📎 del chat. (Si la cargás en Catálogo, la próxima la manda el bot solo.)',
            soloAvisar: true,
          };
          log('info', `Sin foto de ${producto.name}: avisado al local`);
          return {
            ok: true,
            data: {
              mandada: null,
              instruccion:
                `No tenemos foto de ${producto.name} cargada, así que ya le avisé al local ` +
                'para que te la mande una persona. Decíselo simple y sin prometer una hora: ' +
                '"dejame que te la muestro, ahora te la paso 🙌🏼". NO la describas con ' +
                'palabras como si eso reemplazara la foto —te pidió verla—, no inventes un ' +
                'link, y seguí atendiendo normalmente el resto de la charla.',
            },
          };
        }
        if (!FOTO_VALIDA.test(producto.imageUrl)) {
          log('warn', `Foto inválida en ${producto.id}`, producto.imageUrl);
          return {
            ok: false,
            error:
              `La foto de ${producto.name} está mal cargada y no se puede mandar. Seguí sin ` +
              'ella y describí lo que estabas contando con palabras.',
          };
        }

        ctx.effects.photos ??= [];
        if (ctx.effects.photos.length >= MAX_FOTOS_POR_TURNO) {
          return {
            ok: false,
            error:
              'Ya mandaste las fotos de este turno. Seguí con texto, y si hace falta mostrale ' +
              'otra cosa, esperá al próximo mensaje del cliente.',
          };
        }
        const texto = typeof input.texto === 'string' ? input.texto.trim() : '';

        /*
          UNA FOTO PUEDE SER DE VARIOS PRODUCTOS.

          El flyer navideño es la foto de ocho productos: los pan dulces y los
          budines rellenos. El 17/12 alguien preguntó "tienen pan dulce?", el bot
          mandó el flyer pidiéndolo por el Pan dulce Kinder 1/2 kg —que ese día
          estaba apagado— y escribió "acá te muestro todos con sus precios". En el
          panel la foto quedó rotulada "Pan dulce Kinder 1/2 kg", y el local no
          entendía qué había mandado.

          Así que si la foto la comparten varios productos, el rótulo lo dice, y
          al modelo se le avisa cuáles de los que aparecen hoy no hay: en la foto
          figuran igual, con precio, y si no lo dice nadie la clienta pide uno que
          no está.
        */
        const comparten = cursoId
          ? []
          : (await repos.products.list()).filter((p) => p.imageUrl === producto.imageUrl);
        const compartida = comparten.length > 1;
        const apagadosEnLaFoto = comparten.filter((p) => !p.availableToday).map((p) => p.name);

        // El `alt` no lo ve el cliente: es para que en el próximo turno el
        // historial diga cuál foto fue esta y el modelo no tenga que adivinar.
        ctx.effects.photos.push({
          url: producto.imageUrl,
          caption: texto || undefined,
          alt: compartida
            ? // Sin los tamaños repetidos ("Pan dulce Kinder 1/2 kg" y "1/4 kg" son uno):
              // en el panel salían ocho renglones abajo del flyer (19/12).
              `Foto de ${comparten.length} productos: ${[
                ...new Set(comparten.map((p) => p.name.replace(/\s+\d+\/\d+\s*kg\b.*$/i, '').trim())),
              ].join(', ')}`
            : producto.name,
        });

        return {
          ok: true,
          data: {
            enviada: compartida ? comparten.map((p) => p.name) : producto.name,
            ...(apagadosEnLaFoto.length
              ? {
                  aviso:
                    `En esta foto aparecen con precio productos que HOY NO ESTÁN DISPONIBLES: ` +
                    `${apagadosEnLaFoto.join(', ')}. No digas "acá están todos" como si ` +
                    'hubiera de todo: aclaralo en este mensaje, siguiendo la regla de cada ' +
                    'producto para lo que hoy no hay (si se puede encargar para otro día, ' +
                    'decilo así).',
                }
              : {}),
            instruccion:
              'La foto sale sola después de lo que escribas: no le pegues el link ni le digas ' +
              '"mirá la imagen de arriba". Seguí la charla normalmente.',
          },
        };
      }

      case 'consultar_modificacion': {
        const producto = String(input.producto ?? '').trim();
        const modificacion = String(input.modificacion ?? '').trim();
        if (!producto || !modificacion) {
          return {
            ok: false,
            error: 'Necesito qué producto y qué cambio pide, una línea cada uno.',
          };
        }

        /*
          ¿Había una consulta sin contestar ANTES de esta llamada? Si la había, el
          equipo ya está avisado, y si la charla está en 'bot' es porque alguien la
          devolvió a propósito con la alerta prendida. Volver a llevársela era el
          bug: el dueño la devolvía al bot y quedaba en humano igual.

          Se mira la foto del arranque del turno y no `ctx.effects`: dos consultas
          en el MISMO turno son la primera vez que el equipo se entera, y esa sí
          tiene que tomar la charla.
        */
        const yaHabiaConsulta = pendienteDe(ctx.conversation) !== null;

        /*
          Se guarda YA en la base, no como efecto diferido. Si el turno se cae
          después (el modelo se queda sin burbujas, o agota las rondas de
          herramientas), un efecto diferido se pierde justo cuando más importa.
        */
        const review = await repos.conversations.openReview(ctx.conversation.id, {
          producto,
          pedido: modificacion,
          textoCliente:
            typeof input.texto_cliente === 'string' ? input.texto_cliente.trim() || null : null,
        });
        ctx.effects.pendingReview = review;
        ctx.effects.escalate = {
          reason: 'consulta_modificacion',
          summary:
            `${review.pedido} (${producto})` +
            (review.textoCliente ? ` — dijo: "${review.textoCliente}"` : ''),
          /*
            El aviso se refresca igual —el pedido fusionado es mejor información—,
            pero la conversación se queda donde el equipo la dejó. La pausa no
            depende del modo: la guarda de crear_pedido y el prompt siguen frenando
            ese producto con la charla en 'bot'.
          */
          soloAvisar: yaHabiaConsulta,
        };

        /*
          Fecha especial: el dato se le PASA al modelo, no se decide acá. Que en
          estas fechas se produce en serie es verdad y se puede decir, es el motivo
          real. Pero el "no" lo da una persona: el bot ya rechazó por su cuenta el
          cambio de bizcochuelo de una Frutimiska, y eso es lo que hay que arreglar.
        */
        const enCurso = (await repos.campaigns.listActive()).map((c) => c.name);

        /*
          Si el modelo ya cargó un pedido antes en este mismo turno, no se puede
          deshacer: al menos queda avisado en el pedido, que es donde lo va a ver
          el equipo.
        */
        const yaCargado = ctx.effects.createdOrder;
        if (yaCargado) {
          const actualizado = await repos.orders.update(yaCargado.id, {
            notes:
              `${yaCargado.notes ? `${yaCargado.notes}\n` : ''}` +
              `OJO: consulta sin responder — ${modificacion} (${producto})`,
          });
          // Sin este emit el panel muestra el pedido sin el aviso hasta recargar.
          if (actualizado) bus.emit({ type: 'order', order: actualizado });
        }

        log('info', `Consulta de modificación abierta (${ctx.conversation.id})`, review.pedido);

        return {
          ok: true,
          data: {
            resultado: 'en_consulta',
            pedido_ya_cargado: yaCargado?.number,
            instruccion:
              'Quedó la consulta para cocina. Contale con naturalidad que lo estás ' +
              'consultando y que en un rato le confirman. NO confirmes el cambio, NO lo ' +
              'rechaces, NO digas que quedó reservado, NO pidas la transferencia y NO cargues ' +
              'el pedido: eso se retoma cuando una persona conteste. Y no agregues preguntas ' +
              'que no te hicieron.' +
              (enCurso.length
                ? ` Estamos en plena ${enCurso.join(' y ')}: podés aclararle que en estas fechas ` +
                  'se produce todo en serie para que salga a tiempo, así que es muy probable que ' +
                  'no se pueda. Aclararlo sí; cerrarlo vos, no.'
                : ''),
          },
        };
      }

      case 'escalar_a_humano': {
        const motivo = String(input.motivo ?? 'otro');
        ctx.effects.escalate = {
          reason: motivo,
          summary: String(input.resumen ?? '').trim(),
        };
        /*
          CÓMO SE LO CUENTA AL CLIENTE, según de qué se trate.

          "Lo consulto con el equipo" suena a call center, y "no lo puedo autorizar
          yo" suena directamente a máquina: son las dos frases que el local marcó.
          En una pastelería no hay un "equipo" abstracto — hay la cocina y hay la
          encargada, y el cliente entiende perfecto a quién se le está preguntando.

          Y NO SE NOMBRA A NADIE. El local lo corrigió después: "que en ningún
          momento diga dónde deriva, el local, la encargada o lo que sea". Nombrar
          a quién se le pregunta es de las cosas que más lo delatan como bot —
          nadie que atiende dice "lo consulto con la encargada", dice "ahora lo
          chequeo".

          Adentro la división sigue existiendo y este mismo `motivo` es el que
          hace que el aviso llegue a quien corresponde. Lo que cambia es lo único
          que importa acá: qué escucha el cliente.
        */
        const comoLoCuenta: Record<string, string> = {
          excepcion_pago: 'que lo estás chequeando y que en un ratito le confirmás',
          reclamo: 'que ya lo estás viendo y que le contestás en un rato',
          pedido_grande: 'que estás armando el presupuesto y se lo pasás en un rato',
          pidio_humano: 'que en un ratito le contestás',
        };
        return {
          ok: true,
          data: {
            escalado: true,
            instruccion:
              `Listo, el aviso ya salió. Cerrá el turno diciéndole con naturalidad ${
                comoLoCuenta[motivo] ?? 'que en un ratito le contestás'
              }. NO nombres a nadie ni digas adónde lo estás preguntando: ni "el local", ni "la ` +
              `encargada", ni "cocina", ni "el equipo". Tampoco "no lo puedo autorizar yo". Y no ` +
              `prometas un tiempo exacto.`,
          },
        };
      }

      default:
        return { ok: false, error: `Herramienta desconocida: ${name}` };
    }
  } catch (err) {
    log('error', `Error ejecutando la herramienta ${name}`, err);
    return { ok: false, error: `Falló la herramienta: ${(err as Error).message}` };
  }
}
