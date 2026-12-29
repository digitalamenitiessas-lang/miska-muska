import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type CajonDeRespuestas,
  type Conversation,
  type ConversationDetail,
  type LiveEvent,
  type Contact,
  type Message,
  type Order,
  type Product,
  ultimaActividad,
} from '../api';
import { verArchivo } from '../base';
import { CHANNEL_LABEL, Empty, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, Pill, clock, money, timeAgo } from '../ui';
import { prepararFoto } from '../imagen';
import { ComandaPedido } from './Comanda';

/**
 * En un teléfono, Enter NO manda: hace un salto de línea, y se manda con el botón.
 *
 * Es lo que hace WhatsApp en el celular, y es lo que la cabeza de quien escribe
 * da por hecho. Mandar con Enter es una convención de teclado físico; en una
 * pantalla táctil la tecla de retorno es "seguir escribiendo abajo", así que
 * "Enter manda" se siente exactamente como lo describió el local: el mensaje se
 * va solo mientras la persona todavía está escribiendo.
 *
 * `pointer: coarse` mira el puntero PRINCIPAL, así que una notebook con pantalla
 * táctil sigue mandando con Enter, que es lo que corresponde ahí.
 */
const ENTER_NO_ENVIA =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

type Filter =
  | 'todas'
  | 'sin-leer'
  | 'consultas'
  | 'atencion'
  | 'anotar'
  | 'guardadas'
  | 'bot'
  | 'humano';

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'todas', label: 'Todas' },
  { id: 'sin-leer', label: 'Sin leer' },
  { id: 'consultas', label: 'Consultas' },
  { id: 'atencion', label: 'Atención' },
  /*
    "Para anotar": se pasó el alias en la charla y no hay ningún pedido cargado.
    O sea, alguien cerró una venta a mano y no quedó registrada.

    El local: "los chicos se olvidan de anotar cuando ellos intervienen y el bot
    no toma el pedido". La diferencia con la alerta del comprobante es que esa
    salta una vez y esta NO SE VA hasta que carguen el pedido.
  */
  { id: 'anotar', label: '📝 Para anotar' },
  { id: 'guardadas', label: '📌 Guardadas' },
  { id: 'bot', label: 'Bot' },
  { id: 'humano', label: 'Humano' },
];

export function Inbox({
  resumen,
  conversations,
  lastEvent,
  tick,
  onConversationsChanged,
  salto,
  filtroPedido,
  toast,
}: {
  /*
    Los números de los chips salen de acá y no de `conversations`, y la razón
    es la misma por la que existe el resumen: el panel tiene cargada una
    página de charlas, así que contar sobre esa lista da un número que se
    queda corto justo el día que hay mucho. Si el resumen no llegó, el chip
    va sin número — mejor ninguno que uno mentiroso.
  */
  resumen: { atencion: number; sinLeer: number; consultas: number; humano: number } | null;
  conversations: Conversation[];
  lastEvent: LiveEvent | null;
  tick: number;
  onConversationsChanged: () => void;
  /** Charla que hay que abrir porque la pidieron desde Pedidos o Cursos. */
  salto: { id: string; n: number } | null;
  /**
   * Un filtro pedido desde afuera, del cartel de "necesitan atención".
   *
   * Lleva un contador por lo mismo que `salto`: si ya estás en ese filtro y
   * volvés a tocar el cartel, el pedido tiene que valer igual —querés que te
   * lleve arriba de todo— y sin el contador React no ve ningún cambio.
   */
  filtroPedido: { filtro: string; n: number } | null;
  toast: (text: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('todas');
  const [selected, setSelected] = useState<string | null>(null);
  /*
    El buscador. Lo que se tipea y lo que contestó el servidor, por separado:
    mientras se escribe siguen viéndose los resultados anteriores, que es lo que
    hace que no parpadee la lista en cada tecla.

    La búsqueda va al servidor y no se filtra acá con lo que ya está cargado,
    porque la bandeja trae las últimas cien charlas y la que buscás es
    justamente la que no está a la vista. Y busca también adentro de los
    mensajes: el equipo se acuerda de "la que pidió la Kinder", no del apellido.
  */
  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<Conversation[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  /*
    Qué panel se ve cuando la pantalla da para uno solo (≤860 px). En escritorio
    los tres conviven y el CSS ignora este valor.

    Arranca en 'lista' a propósito: más abajo hay un efecto que preselecciona una
    conversación para que el escritorio no abra en blanco, y sin este estado el
    celular saltaría directo a un chat que nadie eligió.
  */
  const [panelMovil, setPanelMovil] = useState<'lista' | 'chat'>('lista');
  /** La ficha del cliente, que de 1180 px para abajo es un panel deslizante. */
  const [fichaAbierta, setFichaAbierta] = useState(false);
  const [detalleCargado, setDetail] = useState<ConversationDetail | null>(null);
  const [draft, setDraft] = useState('');
  /** Lo que el equipo le contesta al bot sobre una modificación pedida. */
  const [respuesta, setRespuesta] = useState('');
  /** Bandera propia, para no deshabilitar también el botón de enviar mensaje. */
  const [enviandoConsulta, setEnviandoConsulta] = useState(false);
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const composeRef = useRef<HTMLTextAreaElement | null>(null);
  /** Si quien mira está siguiendo el final de la charla o se fue a leer más arriba. */
  const pegadoAlFinal = useRef(true);
  /*
    El cajón de respuestas. Se pide una sola vez y recién cuando alguien lo
    abre: son los textos del equipo y todas las fotos que hay cargadas, y no
    tiene sentido traerlo en cada chat que se mira sin usarlo.
  */
  const [cajonAbierto, setCajonAbierto] = useState(false);
  const [cajon, setCajon] = useState<CajonDeRespuestas | null>(null);

  /*
    300 ms de espera antes de preguntar. Sin eso, "guadalupe" son nueve
    búsquedas y cada una es un scan de la tabla de mensajes contra un pool de
    cinco conexiones. El `cancelado` es para que una respuesta lenta de hace dos
    teclas no pise a la que corresponde a lo que hay escrito ahora.
  */
  /*
    Un pulso lento derivado de `tick`.

    El filtro tiene que reconsultar cuando pasa algo —si no, una charla que deja
    de necesitar atención se queda en la lista—, pero un turno del bot emite
    media docena de eventos y reconsultar en cada uno es exactamente la tormenta
    que ya hubo con Métricas. Esto lo acota a una consulta cada tres segundos
    como mucho.

    No es un debounce: si los eventos siguen llegando sin parar, un debounce no
    dispararía nunca. Se programa una sola vez y no se reprograma hasta que
    corre.
  */
  const [pulso, setPulso] = useState(0);
  const ultimoPulso = useRef(0);
  const pulsoPendiente = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (pulsoPendiente.current) return;
    const esperar = Math.max(0, 3000 - (Date.now() - ultimoPulso.current));
    pulsoPendiente.current = window.setTimeout(() => {
      pulsoPendiente.current = undefined;
      ultimoPulso.current = Date.now();
      setPulso((p) => p + 1);
    }, esperar);
  }, [tick]);
  useEffect(
    () => () => {
      if (pulsoPendiente.current) window.clearTimeout(pulsoPendiente.current);
    },
    [],
  );

  /*
    Buscar y filtrar preguntan al servidor. Los dos, y por el mismo motivo.

    La bandeja trae las últimas cien charlas, y filtrar sobre esas cien es
    filtrar sobre una ventana: de la ciento uno en adelante, una clienta marcada
    para atención no aparecía en el filtro "Atención". No se veía lenta, se veía
    como si no existiera. En un día tranquilo eso no pasa nunca; el segundo día
    del Día de la Madre pasa seguro.

    "Todas" sigue usando la lista que ya está en memoria: es la vista por
    defecto y no hace falta pedirla de nuevo.
  */
  useEffect(() => {
    const texto = busqueda.trim();
    const filtrando = filter !== 'todas';
    if (texto.length < 2 && !filtrando) {
      setResultados(null);
      setBuscando(false);
      return;
    }

    const params: Record<string, string> = { limit: '300' };
    if (texto.length >= 2) params.q = texto;
    if (filter === 'atencion') params.needsAttention = '1';
    if (filter === 'anotar') params.sinAnotar = '1';
    if (filter === 'guardadas') params.fijadas = '1';
    if (filter === 'sin-leer') params.sinLeer = '1';
    if (filter === 'consultas') params.consulta = '1';
    if (filter === 'bot') params.mode = 'bot';
    if (filter === 'humano') params.mode = 'human';

    let cancelado = false;
    setBuscando(true);
    // Sin espera cuando es solo un filtro: no hay nadie tecleando.
    const timer = window.setTimeout(
      () => {
        api
          .conversations(params)
          .then((lista) => {
            if (!cancelado) setResultados(lista);
          })
          .catch(() => {
            if (!cancelado) setResultados([]);
          })
          .finally(() => {
            if (!cancelado) setBuscando(false);
          });
      },
      texto.length >= 2 ? 300 : 0,
    );
    return () => {
      cancelado = true;
      window.clearTimeout(timer);
    };
    // `pulso` reconsulta cuando pasa algo: sin eso, una charla que deja de
    // necesitar atención se queda en la lista del filtro hasta cambiar de vista.
  }, [busqueda, filter, pulso]);

  const visible = useMemo(() => {
    const list = (resultados ?? conversations).filter((c) => {
      switch (filter) {
        case 'sin-leer':
          return c.unreadCount > 0;
        case 'consultas':
          return Boolean(c.pendingReview && !c.pendingReview.resueltoEn);
        case 'atencion':
          return c.needsAttention;
        case 'guardadas':
          return c.pinned;
        /*
          "Para anotar" lo resuelve el servidor, que es el único que sabe si hay
          un pedido cargado. Acá no se puede recalcular, así que se deja pasar
          lo que vino: filtrarlo de nuevo con datos que el panel no tiene lo
          vaciaría.
        */
        case 'anotar':
          return true;
        case 'bot':
          return c.mode === 'bot';
        case 'humano':
          return c.mode === 'human';
        default:
          return true;
      }
    });
    return list;
  }, [conversations, resultados, filter]);

  // Selección inicial: la primera que necesite atención, o la más reciente.
  useEffect(() => {
    if (selected || !visible.length) return;
    setSelected(visible.find((c) => c.needsAttention)?.id ?? visible[0].id);
  }, [visible, selected]);

  /*
    Vinieron de Pedidos o de Cursos tocando un nombre: se abre esa charla.

    No hace falta que esté en la lista cargada. La bandeja trae las últimas cien
    y el pedido puede ser de una conversación más vieja; `loadDetail` la pide
    por id, así que el chat abre igual aunque la fila no esté a la izquierda.

    Depende del contador y no solo del id, para que tocar dos veces el mismo
    nombre funcione las dos veces.
  */
  useEffect(() => {
    if (!salto) return;
    setSelected(salto.id);
    setPanelMovil('chat');
    setBusqueda('');
  }, [salto?.n, salto?.id]);

  /*
    El cartel de arriba pidió ver las que necesitan atención.

    Se limpia la búsqueda además de poner el filtro: si había algo tipeado, el
    filtro solo no alcanzaría y el cartel parecería no hacer nada. Y en pantalla
    angosta se vuelve a la lista, porque si estabas leyendo un chat el filtro se
    aplicaría atrás y no lo verías.
  */
  /* El recordatorio de la lista de "para anotar", que es una tarea y no un estado. */
  const avisoDeAnotar =
    filter === 'anotar'
      ? 'Acá está lo que se cobró y NO quedó anotado: se pasó el alias y no hay ningún ' +
        'pedido cargado en la charla. Cargalo con el botón de la ficha y la charla se va sola de esta lista.'
      : null;

  useEffect(() => {
    if (!filtroPedido) return;
    setFilter(filtroPedido.filtro as Filter);
    setBusqueda('');
    setPanelMovil('lista');
  }, [filtroPedido?.n, filtroPedido?.filtro]);

  /*
    Lo que se muestra es el detalle SI Y SOLO SI es el de la charla elegida.

    La guarda de `loadDetail` evita que una respuesta atrasada pise a la buena,
    pero queda el hueco más común, que no es una carrera: los 400-600 ms entre
    el clic y la respuesta, en los que `detalleCargado` todavía es el de la
    charla anterior. En ese rato la pantalla mostraba la conversación de otra
    persona debajo de la cabecera nueva. Pasa en TODA apertura, no solo cuando
    algo sale mal.

    Derivado y no un estado más: un `setDetail(null)` al cambiar tendría el
    mismo efecto pero se puede olvidar en el próximo camino que cambie la
    selección. Esto no se puede desincronizar.
  */
  const detail = detalleCargado?.conversation.id === selected ? detalleCargado : null;

  /*
    Cuál es la charla elegida AHORA, para la respuesta que está por llegar.

    `loadDetail` no puede leer `selected` del closure —se recrearía en cada
    cambio y volvería a disparar todos los efectos que dependen de ella—, así
    que la respuesta se compara contra este ref.
  */
  const seleccionadaRef = useRef<string | null>(null);
  seleccionadaRef.current = selected;

  const loadDetail = useCallback(
    async (id: string, markRead = false) => {
      try {
        const data = await api.conversation(id);
        /*
          La guarda que evita escribirle a la persona equivocada.

          Entre el clic y la respuesta hay medio segundo de red. Si en ese rato
          se cambió de charla —a mano, o porque llegó un mensaje de otra— la
          respuesta vieja pisaba el detalle y quedaba en pantalla el CUERPO de
          una conversación con la cabecera y el botón de enviar de otra: el
          envío se calcula sobre `selected`, no sobre lo que se está leyendo.

          Es el único problema de esta lista que no se arregla apretando F5,
          porque para cuando te das cuenta el mensaje ya salió.
        */
        if (seleccionadaRef.current !== id) return;
        setDetail(data);
        if (markRead && data.conversation.unreadCount > 0) {
          await api.markRead(id);
        }
      } catch (err) {
        toast(`No pude abrir la conversación: ${String(err)}`);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (selected) void loadDetail(selected, true);
  }, [selected, loadDetail]);

  /** Abrir una conversación: en pantalla angosta además cambia de panel. */
  const abrir = (id: string) => {
    setSelected(id);
    setPanelMovil('chat');
  };

  // La ficha se cierra al cambiar de conversación: si no, queda abierta
  // mostrando todavía los datos del cliente anterior mientras carga el nuevo.
  useEffect(() => {
    setFichaAbierta(false);
    // Si no, la respuesta escrita para una consulta aparece cargada en la siguiente.
    setRespuesta('');
    /*
      El borrador tampoco viaja de una charla a otra. Es la misma familia de
      error que la guarda de arriba: media frase escrita para una clienta,
      cargada y lista para enviar en la conversación de otra.
    */
    setDraft('');
    // El cartel de "el bot está escribiendo" es de la charla que dejamos: sin
    // esto quedaba pegado abajo de una conversación donde no pasaba nada.
    setTyping(false);
    // Y volvemos a seguir el final: la charla nueva se abre abajo de todo.
    pegadoAlFinal.current = true;
  }, [selected]);

  useEffect(() => {
    if (!fichaAbierta) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFichaAbierta(false);
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [fichaAbierta]);

  // Refresco puntual: solo si el evento es de la conversación abierta.
  useEffect(() => {
    if (!selected || !lastEvent) return;
    if (lastEvent.type === 'message' && lastEvent.conversationId === selected) {
      void loadDetail(selected, true);
    }
    if (lastEvent.type === 'typing' && lastEvent.conversationId === selected) {
      setTyping(lastEvent.on);
    }
    if (lastEvent.type === 'order' && lastEvent.order.conversationId === selected) {
      void loadDetail(selected);
    }
    // La consulta de modificación se abre y se cierra por este evento: sin esto la
    // franja quedaba en pantalla después de contestarla, hasta cambiar de chat.
    if (lastEvent.type === 'conversation' && lastEvent.conversation.id === selected) {
      void loadDetail(selected);
    }
    // Se perdieron eventos (ver el plan B en api.ts): la charla abierta también se pide de nuevo.
    if (lastEvent.type === 'hello' && lastEvent.recargar) void loadDetail(selected, true);
    // `tick` fuerza la reevaluación aunque el objeto del evento sea idéntico.
  }, [tick, lastEvent, selected, loadDetail]);

  /*
    Autoscroll al final cuando llegan mensajes, PERO solo si ya estabas abajo.

    Antes bajaba siempre, y además se disparaba con `typing`: cada vez que el
    bot empezaba o dejaba de escribir, a quien estaba leyendo más arriba —
    buscando qué le habían pedido, o releyendo un comprobante— la pantalla se
    le iba al fondo. En una charla tranquila molesta; en una ráfaga es
    imposible leer nada.
  */
  /*
    Se dispara con el ID del último mensaje, NO con cuántos hay.

    El servidor devuelve como mucho 200 (`history(id, 200)`), así que en una
    charla de una clienta de años la cuenta se clava en 200 para siempre: entra
    uno nuevo, sale el más viejo, y `length` no cambia. Con la longitud como
    disparador, el efecto dejaba de correr justo en las conversaciones más
    largas, y el hueco al fondo iba creciendo una burbuja por mensaje sin
    corregirse nunca. El id del último cambia siempre.
  */
  const ultimoMensaje = detail?.messages.at(-1)?.id;
  useEffect(() => {
    const el = bodyRef.current;
    if (el && pegadoAlFinal.current) el.scrollTop = el.scrollHeight;
  }, [ultimoMensaje, selected]);

  /** Se recalcula al scrollear: 120 px de tolerancia para no exigir el fondo exacto. */
  const alScrollear = () => {
    const el = bodyRef.current;
    if (el) pegadoAlFinal.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  /*
    Lo que sale de ESTE panel siempre se muestra.

    "Seguir el final solo si ya estabas abajo" vale para lo que llega de
    afuera. Para lo que manda uno mismo es al revés: el cuadro de escribir está
    siempre a la vista aunque la charla esté scrolleada arriba, así que se
    puede releer un comprobante, bajar el cursor al textarea y mandar sin
    volver a scrollear. Si ahí no bajamos, el borrador se vacía y no aparece
    ninguna burbuja: se lee como que el envío falló, y se manda de nuevo.
  */
  const seguirElFinal = () => {
    pegadoAlFinal.current = true;
  };

  /**
   * Enviar: las fotos que estén en espera, o el texto si no hay ninguna.
   *
   * Es una sola puerta a propósito. Con dos —una para el texto y otra para las
   * fotos— el borrador quedaba en manos de las dos y terminaba saliendo dos
   * veces: como epígrafe de la foto y como mensaje suelto.
   *
   * Todo lo que se consume se captura ANTES del primer await: la charla, el
   * texto y las fotos. Sin eso, una subida lenta terminaba limpiando el
   * borrador de la conversación que estuviera abierta al terminar, que puede
   * ser otra.
   */
  const send = async () => {
    if (!selected || sending || subiendoFoto || preparando) return;
    const charla = selected;
    const textoCrudo = draft;
    const text = textoCrudo.trim();
    const fotos = fotosEnEspera;
    if (!text && !fotos.length) return;

    /*
      Del borrador se saca EXACTAMENTE lo que salió, y lo que se haya escrito
      después se queda.

      Entre el envío y la respuesta hay segundos, y en ese rato la operadora
      suele escribir el mensaje siguiente: limpiar a ciegas se lo borraba, y si
      cambió de charla lo borraba en la charla nueva. Pero la versión anterior
      exigía que el texto no hubiera cambiado NADA, y si había cambiado no
      limpiaba nada: quedaba en pantalla lo que ya se había mandado, listo para
      salir dos veces. Eso es la mitad del bug que reportó el local.

      Sacar el prefijo cubre los dos casos: si no escribió nada más, queda
      vacío; si escribió, queda solo lo nuevo. Y si el texto ya no empieza con
      lo que se mandó —cambió de charla, o escribió delante del cursor— no se
      toca, que es la protección que había que conservar.
    */
    const limpiarBorrador = () =>
      setDraft((actual) => (actual.startsWith(textoCrudo) ? actual.slice(textoCrudo.length) : actual));

    /*
      Y si el envío falla, el texto vuelve. Solo en SU charla: si mientras tanto
      abrió otra, reponerlo ahí le metería en la conversación de una clienta el
      mensaje que era para otra.
    */
    const reponerBorrador = () => {
      if (seleccionadaRef.current !== charla) return;
      setDraft((actual) => (actual.startsWith(textoCrudo) ? actual : textoCrudo + actual));
    };

    if (!fotos.length) {
      setSending(true);
      /*
        EL BORRADOR SE LIMPIA ANTES DE MANDAR, NO DESPUÉS.

        Limpiarlo después parece lo prudente y se siente al revés. El local lo
        describió así: "yo escribo, envío, y me sigue apareciendo como que sigo
        escribiendo y no se me borra el mensaje, hay como un delay ahí". No era
        una impresión: el texto se quedaba en el cuadro TODO el viaje de ida y
        vuelta —Tucumán, el servidor, Meta, y de nuevo Tucumán—, que con una red
        de celular es un segundo largo. Un segundo mirando el mensaje intacto
        alcanza para pensar que no salió y apretar de nuevo.

        Es lo que hace WhatsApp: el cuadro se vacía apenas apretás. Y si algo
        falla, el texto vuelve y el aviso lo explica; perder un segundo de
        certeza en el caso raro es mejor que perderlo en todos los envíos.
      */
      limpiarBorrador();
      try {
        await api.sendMessage(charla, text);
        seguirElFinal();
        await loadDetail(charla);
      } catch (err) {
        reponerBorrador();
        toast(`No se pudo enviar: ${String(err)}`);
      } finally {
        setSending(false);
      }
      return;
    }

    /*
      Las fotos NO se sacan de la lista antes de mandarlas.

      La primera versión las vaciaba de entrada para evitar un doble envío, pero
      eso ya lo impiden el `return` de arriba y el botón deshabilitado. Lo único
      que conseguía era que un corte de red se llevara puesto todo: el texto
      escrito y las tres fotos que alguien acababa de buscar en el disco.

      Ahora se sacan de a una, a medida que salen de verdad. Si falla la
      segunda, la primera desaparece de la tira y las que faltan siguen ahí para
      reintentar sin volver a buscarlas.
    */
    setSubiendoFoto(true);
    const salieron: FotoEnEspera[] = [];
    let epigrafeSinUsar = true;
    try {
      // El texto acompaña a la PRIMERA foto, como epígrafe. Las demás van solas.
      for (const foto of fotos) {
        const { url, advertencia } = await api.uploadMedia(foto.file);
        if (advertencia) toast(advertencia);
        await api.sendPhoto(charla, url, epigrafeSinUsar ? text || undefined : undefined);
        epigrafeSinUsar = false;
        salieron.push(foto);
      }
      if (text) limpiarBorrador();
    } catch (err) {
      const detalle = String(err);
      const parcial = salieron.length ? ` Salieron ${salieron.length} de ${fotos.length}.` : '';
      toast(
        (detalle.includes('415')
          ? 'Ese archivo no es una foto que podamos mandar. Probá con una jpg o png.'
          : detalle.includes('413') || detalle.includes('too large')
            ? 'La foto pesa demasiado incluso achicada. Probá con otra.'
            : `No pude mandar la foto: ${detalle}`) +
          parcial +
          (salieron.length < fotos.length ? ' Las que faltan quedaron listas para reintentar.' : ''),
      );
      // El epígrafe viajó con la primera: si esa salió, el texto ya no se repite.
      if (!epigrafeSinUsar && text) limpiarBorrador();
    } finally {
      /*
        Se saca de la tira exactamente lo que salió, y nada más: si alguien pegó
        otra foto mientras estas subían, esa se queda.
      */
      for (const f of salieron) URL.revokeObjectURL(f.vista);
      setFotosEnEspera((actual) => actual.filter((f) => !salieron.includes(f)));
      setSubiendoFoto(false);
      seguirElFinal();
      await loadDetail(charla);
    }
  };

  const responderConsulta = async () => {
    if (!selected || !respuesta.trim() || enviandoConsulta) return;
    setEnviandoConsulta(true);
    try {
      // `request` lanza con cualquier respuesta que no sea 2xx, incluido el 409 de
      // "otro la contestó primero": sin este catch el panel muestra un error crudo.
      await api.answerReview(selected, respuesta.trim());
      setRespuesta('');
      seguirElFinal();
      await loadDetail(selected);
      onConversationsChanged();
      toast('El bot ya puede seguir con el pedido');
    } catch (err) {
      toast(`No pude guardar la respuesta: ${String(err)}`);
    } finally {
      setEnviandoConsulta(false);
    }
  };

  const descartarConsulta = async () => {
    if (!selected) return;
    try {
      await api.clearReview(selected);
      await loadDetail(selected);
      onConversationsChanged();
      toast('Consulta descartada');
    } catch (err) {
      toast(`No pude descartarla: ${String(err)}`);
    }
  };

  /*
    APAGAR LA ALERTA, SIN TENER QUE TOCAR EL MODO.

    Hasta acá la única forma de bajar el "necesita atención" era devolver la
    charla al bot, y eso solo aparece si la charla está en modo humano. Las
    alertas que el bot prende sin llevarse la charla —el comprobante, el envío
    de hoy, la llegada del cadete— quedaban en pantalla sin ningún botón que las
    apagara. El local lo dijo así: "como que no se destraba".

    Es un clic y no toca nada más: la charla sigue donde está y con quien esté.
  */
  const apagarAlerta = async () => {
    if (!selected) return;
    try {
      await api.setAttention(selected, false);
      await loadDetail(selected);
      onConversationsChanged();
    } catch (err) {
      toast(`No pude apagar el aviso: ${String(err)}`);
    }
  };

  /*
    Fijar la charla arriba de la bandeja.

    Va al servidor y no al navegador: la bandeja la miran desde el mostrador y
    desde el celular, y una charla guardada tiene que estar guardada para todos.
  */
  const fijar = async () => {
    if (!selected || !detail) return;
    try {
      await api.setPinned(selected, !detail.conversation.pinned);
      await loadDetail(selected);
      onConversationsChanged();
      toast(detail.conversation.pinned ? 'La solté' : 'Guardada arriba de todo');
    } catch (err) {
      toast(`No pude guardarla: ${String(err)}`);
    }
  };

  const setMode = async (mode: 'bot' | 'human' | 'muted') => {
    if (!selected) return;
    try {
      await api.setMode(selected, mode);
      await loadDetail(selected);
      onConversationsChanged();
      toast(
        mode === 'human'
          ? 'Tomaste la conversación: el bot no responde acá'
          : mode === 'bot'
            ? 'Devuelta al bot'
            : 'Conversación silenciada',
      );
    } catch (err) {
      toast(`No pude cambiar el modo: ${String(err)}`);
    }
  };

  useEffect(() => {
    if (!cajonAbierto || cajon) return;
    api
      .cajonDeRespuestas()
      .then(setCajon)
      .catch(() => toast('No pude traer las respuestas rápidas'));
  }, [cajonAbierto, cajon, toast]);

  // Se cierra al cambiar de chat: dejarlo abierto tapa el principio de la charla
  // que se acaba de abrir.
  useEffect(() => setCajonAbierto(false), [selected]);

  /**
   * Un texto del equipo va al cuadro de escribir, NO al cliente.
   *
   * Es la diferencia con los sugeridos de arriba, que envían de una. El local
   * pidió poder editar antes de mandar, y tiene razón: el mismo texto sirve
   * para diez charlas justamente porque cada una le saca o le agrega un
   * renglón.
   */
  const ponerTexto = (texto: string) => {
    setDraft((actual) => (actual.trim() ? `${actual.trimEnd()}\n${texto}` : texto));
    setCajonAbierto(false);
    // En el siguiente frame: el textarea todavía no se re-renderizó con el texto.
    window.setTimeout(() => composeRef.current?.focus(), 0);
  };

  /*
    Mandar una foto del momento, como en WhatsApp.

    El cajón ⚡ manda fotos que ya están cargadas en el catálogo, y eso cubre la
    carta y los flyers. Pero lo que más piden las clientas es ver una torta
    puntual, y esa foto la saca alguien en el local con el teléfono: no está
    cargada en ningún lado ni tiene por qué estarlo.

    Antes de subir pasa por `prepararFoto`, que la achica. Sin eso, la foto de
    un celular pesa más que el tope del servidor y lo único que ve el operador
    es que falla.

    Se mandan de a una y en orden: si alguien elige tres fotos de tortas, tienen
    que llegar en el orden en que las eligió.
  */
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const archivoRef = useRef<HTMLInputElement | null>(null);
  /*
    Las fotos QUEDAN EN ESPERA, no salen al elegirlas.

    La primera versión las mandaba en el acto y estaba mal por dos motivos, y el
    segundo es grave. Uno: no se puede ver qué se va a mandar, y un mensaje que
    salió no vuelve. Dos: pegar con Ctrl+V texto copiado de Excel, Word o
    Outlook trae, además del texto, un mapa de bits en el portapapeles —así
    funciona "pegado especial como imagen" en Windows—, así que pegar la lista
    de precios interna en el chat le mandaba a la clienta una captura de la
    planilla. Con los costos adentro.

    Ahora se acumulan acá, se ven en miniatura, y salen cuando alguien aprieta
    Enviar. Ese momento es también el que consume el texto como epígrafe, así
    que ya no hay una ventana en la que el borrador se limpie solo.
  */
  type FotoEnEspera = { file: File; vista: string };
  const [fotosEnEspera, setFotosEnEspera] = useState<FotoEnEspera[]>([]);
  /** Achicar una foto de celular tarda: mientras tanto no se puede enviar. */
  const [preparando, setPreparando] = useState(false);

  /*
    Espejo de la lista, para poder liberar las direcciones temporales cuando el
    componente se desmonta. El efecto de limpieza no puede leer el estado —vería
    el de cuando se montó—, y sin esto salir de la Bandeja con tres fotos
    elegidas las deja retenidas en memoria hasta recargar la página.
  */
  const fotosRef = useRef<FotoEnEspera[]>([]);
  fotosRef.current = fotosEnEspera;
  useEffect(
    () => () => {
      for (const f of fotosRef.current) URL.revokeObjectURL(f.vista);
    },
    [],
  );

  const agregarFotos = async (files: File[]) => {
    const imagenes = files.filter((f) => f.type.startsWith('image/'));
    if (!imagenes.length) return;
    /*
      La charla se captura ANTES de achicar, y se comprueba después.

      Achicar una foto de celular son cientos de milisegundos y la pantalla
      queda usable mientras tanto, así que da tiempo de sobra a cambiar de
      conversación. Sin esto, la foto elegida para una clienta aparecía en
      espera en el chat de otra y salía por WhatsApp a la persona equivocada.

      Es la misma guarda que ya tenía `loadDetail` unas líneas más arriba; acá
      faltaba.
    */
    const charla = selected;
    setPreparando(true);
    try {
      const listas = await Promise.all(
        imagenes.map(async (f) => {
          const file = await prepararFoto(f);
          return { file, vista: URL.createObjectURL(file) };
        }),
      );
      if (seleccionadaRef.current !== charla) {
        for (const l of listas) URL.revokeObjectURL(l.vista);
        return;
      }
      setFotosEnEspera((previas) => [...previas, ...listas]);
      composeRef.current?.focus();
    } finally {
      setPreparando(false);
    }
  };

  const sacarFoto = (i: number) =>
    setFotosEnEspera((previas) => {
      URL.revokeObjectURL(previas[i]?.vista ?? '');
      return previas.filter((_, n) => n !== i);
    });

  // Cambiar de charla descarta lo que estaba en espera: una foto elegida para
  // una clienta no puede quedar cargada apuntando a otra.
  useEffect(() => {
    setFotosEnEspera((previas) => {
      for (const f of previas) URL.revokeObjectURL(f.vista);
      return [];
    });
  }, [selected]);

  /**
   * Una foto del catálogo sale derecho: no hay nada que editarle.
   *
   * Comparte los mismos cuidados que el envío normal, porque comparte el
   * borrador: se captura la charla antes del await, y el texto se limpia solo
   * si sigue siendo el que se mandó.
   */
  const mandarFoto = async (url: string, label: string) => {
    if (!selected || sending || subiendoFoto || preparando) return;
    const charla = selected;
    const textoCrudo = draft;
    setCajonAbierto(false);
    try {
      await api.sendPhoto(charla, url, textoCrudo.trim() || undefined);
      setDraft((actual) => (actual === textoCrudo ? '' : actual));
      seguirElFinal();
      await loadDetail(charla);
    } catch (err) {
      toast(`No se pudo mandar ${label}: ${String(err)}`);
    }
  };

  const useSuggestion = async (key: string) => {
    if (!selected) return;
    try {
      await api.sendQuickReply(selected, key);
      seguirElFinal();
      await loadDetail(selected);
      toast('Mensaje rápido enviado');
    } catch (err) {
      toast(`No se pudo enviar: ${String(err)}`);
    }
  };

  return (
    <div className="inbox" data-panel={panelMovil}>
      <div className="inbox-list">
        {/* Buscador y filtros van juntos en una cabecera pegada arriba: si el
            buscador se fuera scrolleando, buscar entre cien charlas obligaría a
            volver al principio de la lista para escribir. */}
        <div className="inbox-cabecera">
        <div className="inbox-buscador">
          <input
            className="grow"
            type="search"
            value={busqueda}
            placeholder="Buscar por nombre, teléfono o algo que se dijo…"
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setBusqueda('');
            }}
          />
          {busqueda ? (
            <button
              className="btn btn-sm btn-ghost"
              aria-label="Limpiar la búsqueda"
              onClick={() => setBusqueda('')}
            >
              ✕
            </button>
          ) : null}
        </div>

        <div className="inbox-filters">
          {FILTERS.map((f) => {
            /*
              Solo los filtros que tienen una cuenta de verdad contra la base.
              "Para anotar" y "Guardadas" no están acá porque se calculan con
              una consulta aparte, y un número que a veces aparece y a veces no
              confunde más de lo que ayuda.
            */
            const cuenta =
              f.id === 'sin-leer' ? resumen?.sinLeer
              : f.id === 'atencion' ? resumen?.atencion
              : f.id === 'consultas' ? resumen?.consultas
              : f.id === 'humano' ? resumen?.humano
              : undefined;
            return (
              <button
                key={f.id}
                className="chip"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                {cuenta ? <span className="chip-cuenta">{cuenta}</span> : null}
              </button>
            );
          })}
        </div>
        </div>

        {resultados ? (
          <div className="small muted" style={{ padding: '8px 12px 2px' }}>
            {buscando
              ? 'Buscando…'
              : `${visible.length} ${visible.length === 1 ? 'charla' : 'charlas'} con "${busqueda.trim()}"`}
          </div>
        ) : null}

        {avisoDeAnotar ? <div className="aviso-anotar">{avisoDeAnotar}</div> : null}

        {visible.length === 0 ? (
          <Empty glyph={resultados ? '🔍' : '💬'}>
            {resultados
              ? buscando
                ? 'Buscando…'
                : 'Ninguna charla con eso. Probá con el nombre, el número o una palabra que se haya dicho adentro.'
              : conversations.length === 0
                ? 'Todavía no llegó ningún mensaje. Escribile al bot desde Telegram para probar.'
                : 'No hay conversaciones con este filtro.'}
          </Empty>
        ) : (
          visible.map((c) => (
            <button
              key={c.id}
              className="conv"
              aria-selected={selected === c.id}
              onClick={() => abrir(c.id)}
            >
              <div className="conv-top">
                <span className="conv-name">
                  {c.contact?.fullName || c.contact?.displayName || c.externalId}
                </span>
                {/* La hora de la ÚLTIMA ACTIVIDAD, no la de la última vez que se
                    tocó la fila: `updatedAt` lo bumpean marcar como leída, tomar
                    la charla y cerrar una consulta, así que decía "hace 1 min"
                    de una charla donde nadie había escrito nada. */}
                <span className="conv-time">{timeAgo(new Date(ultimaActividad(c)).toISOString())}</span>
              </div>
              <div className="conv-preview">{c.lastMessagePreview ?? '—'}</div>
              <div className="conv-meta">
                <Pill tone={c.channel === 'whatsapp' ? 'ok' : 'lav'}>
                  {CHANNEL_LABEL[c.channel] ?? c.channel}
                </Pill>
                {c.mode === 'human' ? <Pill tone="rose">humano</Pill> : null}
                {c.mode === 'muted' ? <Pill tone="grey">silenciada</Pill> : null}
                {c.needsAttention ? <Pill tone="danger">atención</Pill> : null}
                {c.pinned ? <span title="Guardada">📌</span> : null}
                {c.pendingReview && !c.pendingReview.resueltoEn ? (
                  <Pill tone="warn">consulta</Pill>
                ) : null}
                {c.unreadCount > 0 ? <Pill tone="warn">{c.unreadCount}</Pill> : null}
              </div>
            </button>
          ))
        )}
      </div>

      <div className="chat">
        {!detail ? (
          <>
            {/* Sin esta cabecera, entrar al chat antes de que cargue el detalle
                dejaba el celular sin ninguna forma de volver a la lista. */}
            <div className="chat-head chat-head-vacia">
              <button className="btn btn-sm btn-volver" onClick={() => setPanelMovil('lista')}>
                ← Volver
              </button>
            </div>
            <Empty glyph={selected ? '⏳' : '🍰'}>
              {selected ? 'Abriendo la charla…' : 'Elegí una conversación de la lista.'}
            </Empty>
          </>
        ) : (
          <>
            <div className="chat-head">
              <button
                className="btn btn-sm btn-volver"
                onClick={() => setPanelMovil('lista')}
                aria-label="Volver a la lista de conversaciones"
              >
                ←
              </button>

              {/* Sin `style` en línea: la clase `.grow` ya trae min-width 0, y
                  un estilo en línea le gana a la hoja, así que impedía que la
                  media query le pusiera un mínimo en pantalla angosta. */}
              <div className="grow">
                <div className="row" style={{ gap: 7 }}>
                  <strong className="truncate">
                    {detail.contact?.fullName || detail.contact?.displayName || detail.conversation.externalId}
                  </strong>
                  <Pill tone={detail.conversation.channel === 'whatsapp' ? 'ok' : 'lav'}>
                    {CHANNEL_LABEL[detail.conversation.channel]}
                  </Pill>
                  {detail.contact?.isReturning ? <Pill tone="mint">cliente de años</Pill> : null}
                </div>
                {/* Se muestra por needsAttention y no por el motivo: una alerta sin
                    texto igual tiene que poder apagarse, que era justamente el caso
                    sin salida. */}
                {detail.conversation.needsAttention ? (
                  <div className="row aviso-atencion">
                    <span className="small grow">
                      ⚠ {detail.conversation.attentionReason ?? 'Esta charla necesita una mano'}
                    </span>
                    <button
                      className="btn btn-sm btn-ghost"
                      title="Bajar el aviso: ya lo atendiste"
                      onClick={() => void apagarAlerta()}
                    >
                      Listo
                    </button>
                  </div>
                ) : null}
              </div>

              {detail.conversation.mode === 'human' ? (
                <button className="btn btn-sm btn-primary" onClick={() => void setMode('bot')}>
                  Devolver al bot
                </button>
              ) : (
                <button className="btn btn-sm btn-rose" onClick={() => void setMode('human')}>
                  Tomar yo
                </button>
              )}
              <button
                className="btn btn-sm btn-ghost"
                title="El bot deja de responder y no se avisa"
                onClick={() => void setMode(detail.conversation.mode === 'muted' ? 'bot' : 'muted')}
              >
                {detail.conversation.mode === 'muted' ? '🔔' : '🔕'}
              </button>
              <button
                className="btn btn-sm btn-ghost"
                title={detail.conversation.pinned ? 'Soltarla' : 'Guardarla arriba de la bandeja'}
                aria-pressed={detail.conversation.pinned}
                onClick={() => void fijar()}
              >
                {detail.conversation.pinned ? '📌' : '📍'}
              </button>
              <button
                className="btn btn-sm btn-ficha"
                onClick={() => setFichaAbierta(true)}
                aria-expanded={fichaAbierta}
              >
                Ficha
              </button>
            </div>

            {/* Consulta de modificación sin contestar: lo único que el equipo
                tiene que decidir para que el bot pueda seguir. Va como franja
                propia y no dentro de .chat-head, que es un flex row y se rompe
                en pantalla angosta. */}
            {detail.conversation.pendingReview && !detail.conversation.pendingReview.resueltoEn ? (
              <div className="review-box">
                <div className="small">
                  <strong>
                    Consulta sin responder ({timeAgo(detail.conversation.pendingReview.abiertoEn)}):
                  </strong>{' '}
                  {detail.conversation.pendingReview.pedido} (
                  {detail.conversation.pendingReview.producto})
                  {detail.conversation.pendingReview.textoCliente
                    ? ` — "${detail.conversation.pendingReview.textoCliente}"`
                    : null}
                </div>
                <div className="review-acciones">
                  <button className="chip" onClick={() => setRespuesta('Sí, se puede.')}>
                    Se puede
                  </button>
                  <button
                    className="chip"
                    onClick={() =>
                      setRespuesta('No se puede, en estas fechas se produce todo en serie.')
                    }
                  >
                    No se puede
                  </button>
                  <input
                    className="grow"
                    value={respuesta}
                    onChange={(e) => setRespuesta(e.target.value)}
                    placeholder="Qué le contesta el bot, con tus palabras"
                  />
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={enviandoConsulta || !respuesta.trim()}
                    onClick={() => void responderConsulta()}
                  >
                    Enviar al bot
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    title="La consulta ya no aplica y la charla queda en tus manos"
                    onClick={() => void descartarConsulta()}
                  >
                    Descartar y sigo yo
                  </button>
                </div>
              </div>
            ) : null}

            <div className="chat-body" ref={bodyRef} onScroll={alScrollear}>
              {detail.messages.map((m, i) => {
                // Un separador cada vez que cambia el día, y también antes del
                // primero: así el arranque de la charla también queda fechado.
                const dia = diaDe(m.createdAt);
                const previo = i > 0 ? diaDe(detail.messages[i - 1].createdAt) : null;
                return (
                  <Fragment key={m.id}>
                    {dia !== previo ? <SeparadorDeDia dia={dia} /> : null}
                    <Bubble message={m} />
                  </Fragment>
                );
              })}
              {typing ? <div className="typing">el bot está escribiendo…</div> : null}
            </div>

            <div className="chat-compose">
              {detail.suggestions.length ? (
                <div className="suggestions">
                  <span className="small muted" style={{ alignSelf: 'center' }}>
                    Sugeridos:
                  </span>
                  {detail.suggestions.map((s) => (
                    <button
                      key={s.key}
                      className="chip"
                      title={s.preview ?? s.body}
                      onClick={() => void useSuggestion(s.key)}
                    >
                      ⚡ {s.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {cajonAbierto ? (
                <Cajon
                  cajon={cajon}
                  onTexto={ponerTexto}
                  onFoto={(url, label) => void mandarFoto(url, label)}
                  onCerrar={() => setCajonAbierto(false)}
                />
              ) : null}

              {/* Lo que está por salir, a la vista. Un mensaje que salió no
                  vuelve, así que se mira antes de mandarlo. */}
              {fotosEnEspera.length ? (
                <div className="fotos-en-espera">
                  {fotosEnEspera.map((f, i) => (
                    <div key={f.vista} className="foto-en-espera">
                      <img src={f.vista} alt={f.file.name} />
                      <button
                        className="foto-sacar"
                        aria-label={`Sacar ${f.file.name}`}
                        title="Sacar esta foto"
                        onClick={() => sacarFoto(i)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <span className="small muted" style={{ alignSelf: 'center' }}>
                    {fotosEnEspera.length === 1 ? 'Va esta foto' : `Van ${fotosEnEspera.length} fotos`}
                    . Si escribís algo, va con la primera.
                  </span>
                </div>
              ) : null}

              <div className="compose-row">
                <button
                  className="btn btn-ghost btn-cajon"
                  aria-pressed={cajonAbierto}
                  title="Textos y fotos guardadas"
                  onClick={() => setCajonAbierto((v) => !v)}
                >
                  ⚡
                </button>
                <input
                  ref={archivoRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    if (files.length) void agregarFotos(files);
                    // Se limpia para poder volver a elegir el mismo archivo.
                    e.target.value = '';
                  }}
                />
                <button
                  className="btn btn-ghost btn-cajon"
                  disabled={subiendoFoto || preparando}
                  title="Mandar una foto de esta computadora o del teléfono"
                  onClick={() => archivoRef.current?.click()}
                >
                  {subiendoFoto || preparando ? '…' : '📎'}
                </button>
                <textarea
                  ref={composeRef}
                  className="grow"
                  placeholder={
                    detail.conversation.mode === 'human'
                      ? 'Escribí como Miska Muska…'
                      : 'Escribí — el bot sigue respondiendo; si querés seguir vos, tomá la conversación'
                  }
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  /*
                    NO MANDAR MIENTRAS EL TECLADO ESTÁ COMPONIENDO.

                    Este era el bug que el local reportó como "está escribiendo y
                    se envía solo, y encima no se le limpia el mensaje". Es uno
                    solo y produce las dos cosas.

                    Cuando el teclado está armando una palabra —corrección
                    automática del celular, texto predictivo, teclas muertas para
                    los acentos— el navegador dispara un `keydown` de Enter para
                    CONFIRMAR esa palabra, no para enviar. Sin este chequeo,
                    `send()` salía ahí: capturaba el borrador SIN la palabra que
                    todavía se estaba componiendo y mandaba el mensaje cortado.

                    Y encima el borrador quedaba lleno. `limpiarBorrador` solo
                    limpia si el texto sigue siendo el que se mandó, y un
                    instante después la palabra se confirmaba y lo cambiaba: ya
                    no coincidía, así que no limpiaba nada y quedaba en pantalla
                    lo que ya había salido, listo para mandarse de nuevo.

                    `keyCode === 229` es el mismo caso en Android, donde varios
                    teclados no ponen `isComposing`.
                  */
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.shiftKey) return;
                    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                    if (ENTER_NO_ENVIA) return;
                    e.preventDefault();
                    void send();
                  }}
                  /*
                    Pegar una foto con Ctrl+V, como en WhatsApp Web.

                    SI HAY TEXTO EN EL PORTAPAPELES, GANA EL TEXTO. Copiar de
                    Excel, Word u Outlook deja el texto Y un mapa de bits —así
                    funciona el "pegar como imagen" de Windows—, así que mirar
                    solo los archivos convertía pegar la lista de precios en
                    mandarle a la clienta una captura de la planilla. Copiar una
                    imagen de verdad no deja texto plano, así que el corte es
                    limpio.

                    Y no manda nada: la deja en espera. Lo que sale por WhatsApp
                    no vuelve, así que se mira antes.
                  */
                  onPaste={(e) => {
                    if (e.clipboardData.getData('text/plain').trim()) return;
                    const fotos = [...e.clipboardData.files].filter((f) =>
                      f.type.startsWith('image/'),
                    );
                    if (!fotos.length) return;
                    e.preventDefault();
                    void agregarFotos(fotos);
                  }}
                />
                <button
                  className="btn btn-primary"
                  disabled={
                    sending || subiendoFoto || preparando || (!draft.trim() && !fotosEnEspera.length)
                  }
                  onClick={() => void send()}
                >
                  {sending || subiendoFoto || preparando
                    ? '…'
                    : fotosEnEspera.length
                      ? 'Enviar foto'
                      : 'Enviar'}
                </button>
              </div>
              <div className="small muted" style={{ marginTop: 5 }}>
                {ENTER_NO_ENVIA
                  ? 'Se manda con el botón · Enter salta de línea'
                  : 'Enter envía · Shift+Enter salta de línea'}
              </div>
            </div>
          </>
        )}
      </div>

      {fichaAbierta ? (
        <button
          className="rail-fondo"
          aria-label="Cerrar la ficha del cliente"
          onClick={() => setFichaAbierta(false)}
        />
      ) : null}

      <aside className="rail" data-abierta={fichaAbierta}>
        <button className="btn btn-sm rail-cierre" onClick={() => setFichaAbierta(false)}>
          Cerrar ✕
        </button>
        {detail ? <Rail detail={detail} onSaved={() => void loadDetail(detail.conversation.id)} toast={toast} /> : null}
      </aside>
    </div>
  );
}

/**
 * El cajón de respuestas: lo que una persona puede mandar con un clic cuando
 * toma la charla.
 *
 * Dos cosas y no una, porque el equipo contesta con las dos: textos pulidos por
 * años de atención, y fotos. El texto va al cuadro de escribir para poder
 * editarlo; la foto sale derecho, que no hay nada que editarle.
 *
 * El buscador mira también adentro del texto y no solo el título: nadie se
 * acuerda de que el mensaje se llama "uber", se acuerda de que en algún lado
 * dice "ponele PIN al viaje".
 */
function Cajon({
  cajon,
  onTexto,
  onFoto,
  onCerrar,
}: {
  cajon: CajonDeRespuestas | null;
  onTexto: (texto: string) => void;
  onFoto: (url: string, label: string) => void;
  onCerrar: () => void;
}) {
  const [solapa, setSolapa] = useState<'textos' | 'fotos'>('textos');
  const [filtro, setFiltro] = useState('');
  const buscar = filtro.trim().toLowerCase();

  const textos = (cajon?.textos ?? []).filter(
    (t) =>
      !buscar ||
      t.label.toLowerCase().includes(buscar) ||
      t.key.toLowerCase().includes(buscar) ||
      t.preview.toLowerCase().includes(buscar),
  );
  const fotos = (cajon?.fotos ?? []).filter(
    (f) =>
      !buscar || f.label.toLowerCase().includes(buscar) || f.grupo.toLowerCase().includes(buscar),
  );

  return (
    <div className="cajon">
      <div className="cajon-barra">
        <button
          className="chip"
          aria-pressed={solapa === 'textos'}
          onClick={() => setSolapa('textos')}
        >
          Textos
        </button>
        <button
          className="chip"
          aria-pressed={solapa === 'fotos'}
          onClick={() => setSolapa('fotos')}
        >
          Fotos
        </button>
        <input
          className="grow"
          autoFocus
          value={filtro}
          placeholder="Buscar…"
          onChange={(e) => setFiltro(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCerrar();
          }}
        />
        <button className="btn btn-sm btn-ghost" onClick={onCerrar} aria-label="Cerrar">
          ✕
        </button>
      </div>

      {!cajon ? (
        <div className="small muted cajon-vacio">Trayendo las respuestas…</div>
      ) : solapa === 'textos' ? (
        textos.length ? (
          <div className="cajon-lista">
            {textos.map((t) => (
              <button key={t.key} className="cajon-texto" onClick={() => onTexto(t.preview)}>
                <strong>{t.label}</strong>
                <span className="small muted">{t.preview}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="small muted cajon-vacio">
            Ningún texto con eso. Los mensajes se cargan y se editan en Rápidos.
          </div>
        )
      ) : fotos.length ? (
        <div className="cajon-fotos">
          {fotos.map((f) => (
            <button
              key={f.id}
              className="cajon-foto"
              title={`${f.label} — se manda al toque`}
              onClick={() => onFoto(f.url, f.label)}
            >
              <img src={verArchivo(f.url)} alt={f.label} loading="lazy" decoding="async" />
              <span className="small">{f.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="small muted cajon-vacio">
          Ninguna foto con eso. Las fotos salen del Catálogo, de los Cursos y de la carta.
        </div>
      )}
    </div>
  );
}

/** Los tipos de mensaje que traen un archivo colgado. */
const TRAE_ARCHIVO = ['image', 'document', 'audio'];

/**
 * Lo que el mensaje trae colgado, si es que trae algo.
 *
 * Son TRES estados y no dos, que es la diferencia entre servir y estorbar:
 *
 *  - con `url`, el archivo, que es lo normal;
 *  - con `mediaError`, el aviso de que no se pudo bajar. El servidor lo escribe
 *    siempre que la descarga se cae, así que este cartel aparece solo cuando de
 *    verdad no va a llegar nada;
 *  - sin ninguna de las dos y recién llegado, "bajando". Se limita al primer
 *    minuto: pasado eso, un mensaje sin archivo y sin motivo es uno viejo, de
 *    antes de que esto existiera, y decirle "bajando" sería mentira.
 */
function Adjunto({ message }: { message: Message }) {
  const kind = message.contentKind;

  /*
    Una ubicación compartida. No es un archivo: WhatsApp manda coordenadas, y
    hasta acá el panel las mostraba como "[ubicación -26.83,-65.20]", que para
    quien tiene que llevar un pedido no dice absolutamente nada.

    El link no se abre solo ni se pide ningún mapa desde el panel: es un enlace
    que el operador aprieta si lo necesita. La dirección de una clienta no sale
    de acá hasta que alguien decide abrirla.
  */
  if (kind === 'location') {
    const p = message.payload as
      | { latitude?: number; longitude?: number; name?: string; address?: string }
      | null;
    if (typeof p?.latitude !== 'number' || typeof p?.longitude !== 'number') return null;
    const coords = `${p.latitude},${p.longitude}`;
    return (
      <a
        className="bubble-archivo"
        href={`https://www.google.com/maps?q=${coords}`}
        target="_blank"
        rel="noreferrer"
        title="Abrir la ubicación en el mapa"
      >
        📍 {p.name || p.address || 'Ubicación compartida'}
        <span className="small muted"> · {coords}</span>
      </a>
    );
  }

  if (!TRAE_ARCHIVO.includes(kind)) return null;

  const payload = message.payload as
    | { url?: string; filename?: string; voice?: boolean; mediaError?: string }
    | null;
  const url = verArchivo(payload?.url);
  const glifo = kind === 'image' ? '📷' : kind === 'audio' ? '🎤' : '📎';

  if (!url) {
    const reciente = Date.now() - new Date(message.createdAt).getTime() < 60_000;
    if (payload?.mediaError || !reciente) {
      return (
        <div className="bubble-sin-archivo" title={payload?.mediaError}>
          ⚠ {glifo} no pudimos guardar el archivo — miralo en el celular
        </div>
      );
    }
    return (
      <div className="small muted" style={{ marginBottom: 4 }}>
        {glifo} bajando el archivo…
      </div>
    );
  }

  if (kind === 'image') {
    // El link abre la foto entera: un CBU no se lee en una miniatura de 260 px.
    return (
      <a href={url} target="_blank" rel="noreferrer" title="Abrir la foto en grande">
        {/*
          `lazy`: cada foto sale de la base por una de las cinco conexiones que
          comparte con el bot. Sin esto, abrir una charla con seis comprobantes
          disparaba las seis descargas de golpe, en paralelo con las consultas
          del propio detalle, y se trababa todo —la bandeja y el bot que estaba
          contestándole a otra persona— hasta que terminaban de bajar.
        */}
        <img
          className={`bubble-foto${message.direction === 'in' ? ' bubble-foto-entera' : ''}`}
          src={url}
          alt={message.text}
          loading="lazy"
          decoding="async"
        />
      </a>
    );
  }

  if (kind === 'audio') {
    // Controles nativos: el operador necesita escucharlo, no una forma de onda.
    return <audio className="bubble-audio" src={url} controls preload="none" />;
  }

  return (
    <a className="bubble-archivo" href={url} target="_blank" rel="noreferrer">
      📎 {payload?.filename ?? 'abrir el archivo'}
    </a>
  );
}

/**
 * Quita el "[imagen]" / "[archivo]" del texto, que es una etiqueta que puso el
 * servidor y no algo que haya escrito el cliente.
 *
 * Solo se aplica cuando el archivo se ve. Si no se pudo bajar, el texto queda
 * entero: el nombre del PDF puede ser lo único que le quede al operador.
 */
export const sinEtiquetaDeAdjunto = (text: string) =>
  text.replace(/^\[(imagen|archivo[^\]]*|audio|mensaje de voz|ubicación[^\]]*)\]\s*/i, '');

/**
   El día al que pertenece un mensaje, en Tucumán.

   Se compara por el string 'AAAA-MM-DD' y no por objetos Date: comparar fechas
   con getDate() falla cruzando el mes, y el bot atiende hasta las 21:30 con el
   servidor en UTC, donde a esa hora ya es el día siguiente.
*/
function diaDe(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Tucuman' });
}

/**
 * Cómo se lee ese día: "Hoy", "Ayer", o la fecha.
 *
 * El local: "estoy viendo un chat y no puedo ver de cuándo son. ¿Viste que en
 * WhatsApp te dice hoy, hace 3 días, te dice la fecha?". Sin esto, una charla
 * de la semana pasada y una de esta mañana se leen igual, y alguien contesta
 * "ahí te lo mando" a un pedido de hace cuatro días.
 */
function rotuloDeDia(dia: string): string {
  const hoy = diaDe(new Date().toISOString());
  if (dia === hoy) return 'Hoy';
  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);
  if (dia === diaDe(ayer.toISOString())) return 'Ayer';

  const [a, m, d] = dia.split('-').map(Number);
  const fecha = new Date(a, m - 1, d);
  const dias = Math.round((Date.now() - fecha.getTime()) / 86_400_000);
  const escrita = fecha.toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  // Dentro de la semana se agrega "hace N días", que es lo que de verdad se
  // quiere saber; más viejo que eso, la fecha sola alcanza.
  return dias <= 7 ? `${escrita} · hace ${dias} días` : escrita;
}

function SeparadorDeDia({ dia }: { dia: string }) {
  return (
    <div className="dia-separador">
      <span>{rotuloDeDia(dia)}</span>
    </div>
  );
}

function Bubble({ message }: { message: Message }) {
  const out = message.direction === 'out';
  const authorClass = out ? ` by-${message.author}` : '';
  /*
    Se calcula acá y no se deduce del componente: `<Adjunto/>` es un elemento
    JSX y siempre es truthy, aunque el componente devuelva null. Con esa forma,
    el ternario del texto tomaba SIEMPRE la primera rama y le recortaba la
    etiqueta a todos los mensajes.
  */
  const payload = message.payload as { url?: string; latitude?: number } | null;
  const archivoALaVista =
    (TRAE_ARCHIVO.includes(message.contentKind) && Boolean(payload?.url)) ||
    (message.contentKind === 'location' && typeof payload?.latitude === 'number');

  return (
    <div className={`bubble ${out ? 'bubble-out' : 'bubble-in'}${authorClass}`}>
      <Adjunto message={message} />
      {archivoALaVista ? sinEtiquetaDeAdjunto(message.text) : message.text}
      <div className="bubble-foot">
        <span>{clock(message.createdAt)}</span>
        {out ? (
          <span>
            {message.author === 'bot' ? '🤖 bot' : message.author === 'human' ? '👤 local' : '⚙️ sistema'}
          </span>
        ) : null}
        {message.intent && message.intent !== 'chat' ? <span>· {message.intent}</span> : null}
        {message.latencyMs ? <span>· {(message.latencyMs / 1000).toFixed(1)}s</span> : null}
        {message.inputTokens ? (
          <span
            title={
              `entrada ${message.inputTokens} · caché ${message.cacheReadTokens ?? 0} · ` +
              `salida ${message.outputTokens ?? 0}` +
              (message.model ? `\nmodelo: ${message.model}` : '')
            }
          >
            · {message.inputTokens + (message.outputTokens ?? 0)} tk
          </span>
        ) : null}
        {message.costUsd ? (
          <span title={message.model ?? undefined}>
            · ${message.costUsd < 0.01 ? message.costUsd.toFixed(4) : message.costUsd.toFixed(2)}
          </span>
        ) : null}
        {message.error ? <span className="bubble-error">· ⚠ {message.error}</span> : null}
      </div>
    </div>
  );
}

function Rail({
  detail,
  onSaved,
  toast,
}: {
  detail: ConversationDetail;
  onSaved: () => void;
  toast: (text: string) => void;
}) {
  const { contact, orders, conversation } = detail;
  /* La comanda del pedido que se está mirando, abierta desde la ficha. */
  const [comanda, setComanda] = useState<string | null>(null);
  /* El formulario de cargar un pedido a mano, cuando la venta la cerro una persona. */
  const [cargando, setCargando] = useState(false);
  const [notes, setNotes] = useState(contact?.notes ?? '');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setNotes(contact?.notes ?? '');
    setDirty(false);
  }, [contact?.id, contact?.notes]);

  const abierto = orders.find((o) => o.id === comanda) ?? null;

  const save = async () => {
    if (!contact) return;
    try {
      await api.updateContact(contact.id, { notes });
      setDirty(false);
      onSaved();
      toast('Notas guardadas');
    } catch (err) {
      toast(`No pude guardar: ${String(err)}`);
    }
  };

  return (
    <>
      <div className="rail-block">
        <h4>Ficha del cliente</h4>
        <div className="kv"><span>Nombre</span><span>{contact?.fullName || contact?.displayName || '—'}</span></div>
        <div className="kv"><span>Teléfono</span><span>{contact?.phone ?? '—'}</span></div>
        <div className="kv"><span>DNI</span><span>{contact?.dni ?? '—'}</span></div>
        <div className="kv"><span>Canal</span><span>{CHANNEL_LABEL[conversation.channel]}</span></div>
        <div className="kv"><span>Primer contacto</span><span>{contact ? new Date(contact.firstSeenAt).toLocaleDateString('es-AR') : '—'}</span></div>
        {contact ? (
          <label className="switch" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={contact.isReturning}
              onChange={async (e) => {
                await api.updateContact(contact.id, { isReturning: e.target.checked });
                onSaved();
              }}
            />
            <span className="small">Cliente histórico (habilita excepciones)</span>
          </label>
        ) : null}
      </div>

      <div className="rail-block">
        <h4>Notas del CRM</h4>
        <textarea
          rows={5}
          value={notes}
          placeholder="Para quién es, la ocasión, preferencias…"
          onChange={(e) => {
            setNotes(e.target.value);
            setDirty(true);
          }}
        />
        {dirty ? (
          <button className="btn btn-sm btn-primary" style={{ marginTop: 6 }} onClick={() => void save()}>
            Guardar
          </button>
        ) : null}
      </div>

      <div className="rail-block">
        <h4>Pedidos de esta charla</h4>
        {orders.length === 0 ? (
          <p className="small muted">Todavía ninguno.</p>
        ) : (
          orders.map((o) => (
            <div key={o.id} className="card card-pad" style={{ marginBottom: 8, padding: '10px 12px' }}>
              <div className="row" style={{ gap: 6 }}>
                <strong className="small">#{o.number}</strong>
                <Pill tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Pill>
                <span className="grow" />
                <span className="small mono">{money(o.total)}</span>
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {o.items.map((i) => `${i.quantity}× ${i.description}`).join(', ')}
              </div>
              {o.deliveryDate ? (
                <div className="small muted">
                  {o.deliveryDate} {o.deliveryTime ?? ''}
                </div>
              ) : null}
              <button
                className="btn btn-sm btn-ghost"
                style={{ marginTop: 6 }}
                title="Ver la comanda: todo lo que sabemos de este pedido"
                onClick={() => setComanda(o.id)}
              >
                Comanda
              </button>
            </div>
          ))
        )}

        {/*
          La salida para las ventas que cierra una persona. La mitad de los
          pedidos que se perdían son estos: el bot escala o el equipo escribe en
          el chat, y desde ahí el bot ya no puede cargar nada — pero el panel
          tampoco podía, así que la venta no tenía forma de entrar.
        */}
        <button
          className="btn btn-sm btn-primary"
          style={{ marginTop: 4 }}
          onClick={() => setCargando(true)}
        >
          + Cargar pedido a mano
        </button>
      </div>

      {cargando ? (
        <CargarPedido
          conversation={conversation}
          contact={contact}
          yaHay={orders}
          onCerrar={() => setCargando(false)}
          onCargado={() => {
            setCargando(false);
            onSaved();
            toast('Pedido cargado');
          }}
          toast={toast}
        />
      ) : null}

      {abierto ? (
        <ComandaPedido pedido={abierto} onCerrar={() => setComanda(null)} toast={toast} />
      ) : null}
    </>
  );
}

/** Una línea del pedido que se está cargando a mano. */
interface LineaNueva {
  productId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  /**
   * Lo que hay tipeado en el buscador mientras todavía no coincide con ningún
   * producto. Sin esto el campo se vacía en cada tecla: es controlado, y hasta
   * que no hay coincidencia no hay nada que mostrar.
   */
  busqueda?: string;
}

/**
 * Cargar un pedido a mano desde la charla.
 *
 * Deliberadamente NO valida como `crear_pedido`. Esa validación es todo-o-nada
 * y está pensada para frenar al bot, que puede inventar; acá del otro lado hay
 * una persona que tiene la conversación a la vista y sabe lo que vendió. Si le
 * pidiéramos la hora de retiro para algo que se entregó hace diez minutos, no
 * lo cargaría nadie y volveríamos al problema.
 *
 * Lo único que se exige es un nombre y una línea con precio: sin eso no es un
 * pedido, es una nota.
 */
function CargarPedido({
  conversation,
  contact,
  yaHay,
  onCerrar,
  onCargado,
  toast,
}: {
  conversation: Conversation;
  contact: Contact | null;
  yaHay: Order[];
  onCerrar: () => void;
  onCargado: () => void;
  toast: (text: string) => void;
}) {
  const [nombre, setNombre] = useState(contact?.fullName || contact?.displayName || '');
  const [telefono, setTelefono] = useState(contact?.phone ?? '');
  const [lineas, setLineas] = useState<LineaNueva[]>([
    { productId: null, description: '', quantity: 1, unitPrice: 0 },
  ]);
  const [modo, setModo] = useState<Order['deliveryMode']>('retira-local');
  const [dia, setDia] = useState(new Date().toISOString().slice(0, 10));
  const [hora, setHora] = useState('');
  const [direccion, setDireccion] = useState('');
  const [notas, setNotas] = useState('');
  const [cobrado, setCobrado] = useState(true);
  const [productos, setProductos] = useState<Product[]>([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    api
      .products()
      .then(setProductos)
      .catch(() => undefined);
  }, []);

  /*
    EL CATÁLOGO, ALFABÉTICO.

    El local: "si cuando cargan el producto a mano pueden estar ordenados
    alfabéticamente y si pueden tener un buscador, porque se demoraban". Venía en
    el orden del catálogo —por categoría y por el orden que le da el panel—, que
    sirve para administrarlo y no para encontrar una cookie entre noventa
    productos con alguien esperando del otro lado del mostrador.

    `localeCompare` con 'es' y no un < a secas: sin eso la eñe y las tildes caen
    al final del abecedario.
  */
  const catalogo = useMemo(
    () => [...productos].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [productos],
  );

  /*
    Lo que se ve y se tipea es una sola cadena, y es también la que identifica al
    producto cuando lo eligen. Con el precio adentro, dos productos de nombre
    parecido se distinguen sin abrir nada.
  */
  const comoSeVe = (p: Product) => `${p.name} — $${p.price.toLocaleString('es-AR')}`;

  const total = lineas.reduce((suma, l) => suma + l.quantity * l.unitPrice, 0);
  /*
    QUÉ HACE FALTA PARA PODER CARGAR: un nombre y un total. Nada más.

    Antes se pedían TRES letras de nombre, y eso dejó una venta sin registrar.
    El nombre viene puesto con el de WhatsApp, y el de esta clienta era "Lu":
    dos letras. El botón quedaba apagado sin decir por qué, y del local nos
    escribieron "no me deja cargar este pedido a mano". No es un caso raro —hay
    143 contactos de 1808 con nombre de una o dos letras, uno de cada doce.

    Un nombre corto no es un nombre inválido. Y el daño está todo de un lado:
    un pedido que dice "Lu" se entiende igual, uno que no se puede cargar se
    pierde, que es justo el agujero que veníamos tapando.
  */
  const falta = !nombre.trim() ? 'el nombre' : total <= 0 ? 'el precio de algún producto' : null;
  const listo = !falta;

  const cambiar = (i: number, patch: Partial<LineaNueva>) =>
    setLineas((prev) => prev.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  /**
   * Elegir del catálogo llena descripción y precio; después se pueden editar.
   *
   * Entra el TEXTO del campo, no un id: el buscador es un input con datalist, así
   * que puede venir un producto elegido de la lista o algo tipeado a mano. Si no
   * coincide con nada, es "otro" y se respeta tal cual — que es el mismo camino
   * que antes tenía la opción "otro…" del desplegable.
   */
  const elegirProducto = (i: number, texto: string) => {
    const p = catalogo.find((x) => comoSeVe(x) === texto);
    if (!p) {
      /*
        Todavía no coincide con nada: puede estar a mitad de tipear, o puede ser
        un producto que no está en el catálogo. Se guarda lo tipeado y se deja la
        línea sin producto — el precio y la descripción se cargan a mano abajo,
        que es lo que antes hacía la opción "otro…".
      */
      cambiar(i, { productId: null, busqueda: texto });
      return;
    }
    cambiar(i, { productId: p.id, description: p.name, unitPrice: p.price, busqueda: undefined });
  };

  const guardar = async () => {
    if (!listo || guardando) return;
    setGuardando(true);
    try {
      /*
        SE RELEE JUSTO ANTES DE GUARDAR.

        El aviso de arriba mira los pedidos que había cuando se abrió el cuadro, y
        entre que alguien lo abre y aprieta guardar pasan minutos. Desde que el
        bot carga el pedido solo al ver el comprobante, esa ventana alcanza para
        que aparezca uno.

        Pasó: el bot cargó el #3564 a las 17:33:49 y la misma venta se guardó a
        mano como #3565 a las 17:33:57. Ocho segundos. Lo vieron y cancelaron el
        duplicado, pero cancelarlo es trabajo que no tendrían que hacer.

        No bloquea: avisa y deja decidir. Puede haber una segunda venta legítima
        en la misma charla, y quien está del otro lado del mostrador sabe cuál de
        las dos cosas es.
      */
      const ahora = await api
        .orders({ conversationId: conversation.id, vigentes: '1' })
        .catch(() => null);
      const aparecio = ahora?.filter((o) => !yaHay.some((v) => v.id === o.id)) ?? [];
      if (aparecio.length) {
        const cuales = aparecio.map((o) => `#${o.number} (${money(o.total)})`).join(', ');
        const seguir = window.confirm(
          `Mientras cargabas esto apareció ${cuales} en esta charla — puede que el bot ya lo ` +
            `haya cargado al ver el comprobante.\n\n¿Lo cargo igual?`,
        );
        if (!seguir) {
          setGuardando(false);
          onCargado();
          return;
        }
      }
      await api.crearPedido({
        conversationId: conversation.id,
        contactId: conversation.contactId,
        customerName: nombre.trim(),
        customerPhone: telefono.trim() || null,
        items: lineas
          .filter((l) => l.description.trim() && l.unitPrice > 0)
          .map((l) => ({ ...l, description: l.description.trim() })),
        total,
        paid: cobrado ? total : 0,
        // Cobrado = confirmado. Es lo que significa en el mostrador: la plata
        // está y el pedido va a producción.
        status: cobrado ? 'confirmado' : 'borrador',
        deliveryMode: modo,
        deliveryDate: dia || null,
        deliveryTime: hora.trim() || null,
        address: modo === 'cadete-miska' ? direccion.trim() || null : null,
        notes: notas.trim() || null,
      });
      onCargado();
    } catch (err) {
      toast(`No pude cargar el pedido: ${String(err)}`);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="foto-fondo" onClick={onCerrar}>
      <div className="pedido-dialogo card card-pad" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h3 className="grow" style={{ margin: 0 }}>
            Cargar pedido a mano
          </h3>
          <button className="btn btn-sm btn-ghost" onClick={onCerrar}>
            ✕
          </button>
        </div>

        {/* El aviso que evita el duplicado: la venta puede haberla cargado el
            bot y estar acá arriba sin que nadie la haya mirado. */}
        {yaHay.length ? (
          <div className="aviso-duplicado small">
            ⚠ Esta charla ya tiene {yaHay.length === 1 ? 'un pedido' : `${yaHay.length} pedidos`}:{' '}
            {yaHay.map((o) => `#${o.number} (${money(o.total)})`).join(', ')}. Fijate que no sea
            el mismo antes de cargar otro.
          </div>
        ) : null}

        <div className="grid-2" style={{ gap: 10, marginTop: 10 }}>
          <label className="label">
            Nombre y apellido
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </label>
          <label className="label">
            Teléfono
            <input value={telefono} onChange={(e) => setTelefono(e.target.value)} />
          </label>
        </div>

        <h4 style={{ margin: '14px 0 6px' }}>Qué lleva</h4>
        {/* Uno solo para todas las líneas: el navegador lo comparte por el id. */}
        <datalist id="catalogo-pedido">
          {catalogo.map((p) => (
            <option key={p.id} value={comoSeVe(p)} />
          ))}
        </datalist>
        {lineas.map((l, i) => (
          <div key={i} className="linea-pedido">
            {/*
              Un input con datalist y no un desplegable: escribís "dubai" y
              aparece la cookie, sin recorrer noventa productos. La búsqueda la
              hace el navegador, así que no hay nada nuestro que se pueda romper
              y funciona igual en la compu del mostrador y en el celular.
            */}
            <input
              list="catalogo-pedido"
              value={
                l.productId
                  ? (catalogo.find((p) => p.id === l.productId)?.name ?? l.description)
                  : (l.busqueda ?? '')
              }
              placeholder="Buscá un producto…"
              title="Escribí para buscar, o dejalo en blanco y cargalo a mano abajo"
              onChange={(e) => elegirProducto(i, e.target.value)}
            />
            <input
              className="grow"
              placeholder="Qué es"
              value={l.description}
              onChange={(e) => cambiar(i, { description: e.target.value, productId: null })}
            />
            <input
              type="number"
              min={1}
              title="Cantidad"
              value={l.quantity}
              onChange={(e) => cambiar(i, { quantity: Math.max(1, Number(e.target.value)) })}
              style={{ width: 62 }}
            />
            <input
              type="number"
              min={0}
              title="Precio por unidad"
              value={l.unitPrice || ''}
              placeholder="$"
              onChange={(e) => cambiar(i, { unitPrice: Math.max(0, Number(e.target.value)) })}
              style={{ width: 96 }}
            />
            {lineas.length > 1 ? (
              <button
                className="btn btn-sm btn-ghost"
                aria-label="Sacar esta línea"
                onClick={() => setLineas((prev) => prev.filter((_, n) => n !== i))}
              >
                ✕
              </button>
            ) : null}
          </div>
        ))}
        <button
          className="btn btn-sm btn-ghost"
          onClick={() =>
            setLineas((prev) => [
              ...prev,
              { productId: null, description: '', quantity: 1, unitPrice: 0 },
            ])
          }
        >
          + otra cosa
        </button>

        <div className="row" style={{ marginTop: 12, gap: 10 }}>
          <strong className="grow">Total: {money(total)}</strong>
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={cobrado}
              onChange={(e) => setCobrado(e.target.checked)}
            />
            ya está pago
          </label>
        </div>

        <div className="grid-2" style={{ gap: 10, marginTop: 12 }}>
          <label className="label">
            Cómo lo recibe
            <select value={modo} onChange={(e) => setModo(e.target.value as Order['deliveryMode'])}>
              <option value="retira-local">Retira en el local</option>
              <option value="uber-cliente">Lo retira un Uber o cadete suyo</option>
              <option value="cadete-miska">Se lo llevamos nosotros</option>
            </select>
          </label>
          <div className="row" style={{ gap: 8 }}>
            <label className="label grow">
              Día
              <input type="date" value={dia} onChange={(e) => setDia(e.target.value)} />
            </label>
            <label className="label" style={{ width: 96 }}>
              Hora
              <input
                placeholder="19:30"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
              />
            </label>
          </div>
        </div>

        {modo === 'cadete-miska' ? (
          <label className="label" style={{ marginTop: 10 }}>
            Dirección con alguna referencia
            <input value={direccion} onChange={(e) => setDireccion(e.target.value)} />
          </label>
        ) : null}

        <label className="label" style={{ marginTop: 10 }}>
          Notas para cocina
          <textarea rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </label>

        <div className="row" style={{ marginTop: 14 }}>
          {/*
            Si el botón está apagado, tiene que decir por qué. Un botón muerto y
            mudo hace que se abandone la carga, y la venta queda sin registrar.
          */}
          <span className="small muted grow">
            {falta
              ? `Falta ${falta} para poder cargarlo.`
              : 'Queda cargado como hecho por una persona, así que el bot no lo toca.'}
          </span>
          <button className="btn btn-ghost" onClick={onCerrar}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={!listo || guardando} onClick={() => void guardar()}>
            {guardando ? 'Cargando…' : 'Cargar pedido'}
          </button>
        </div>
      </div>
    </div>
  );
}
