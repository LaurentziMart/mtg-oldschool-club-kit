// Nucleo de la extension: un ciclo de publicacion.
//
// Modulo puro: no usa la API de Chrome. Recibe todo lo que necesita (servidor,
// almacenamiento, WhatsApp, reloj) para poder probarlo en Node con dobles.
//
// Garantia principal: COMO MUCHO UNA VEZ. Antes de tocar WhatsApp se apunta en
// un registro local que el mensaje "se esta enviando". Si Chrome reinicia la
// extension a mitad, al volver se busca el mensaje en el chat; si no aparece,
// se informa como incierto en vez de reenviarlo a ciegas.

export const VERSION = "0.2.0";

// Lo que esta version sabe hacer ademas de texto. El servidor solo entrega
// mensajes con imagen a quien lo declara.
export const CAPACIDADES = ["imagen"];

const CLAVE_REGISTRO = "registro_envios";
const CLAVE_ULTIMO_ENVIO = "ultimo_envio_en";
const CLAVE_ENVIOS_HORA = "envios_ultima_hora";
const MAX_ENTRADAS_REGISTRO = 500;
// Pausa minima entre mensajes seguidos, en segundos. En un grupo del club y con
// pocos mensajes, unos segundos bastan; esperar mas atascaba la cola.
const PAUSA_MINIMA_S = 3;

/**
 * Ejecuta un ciclo completo.
 *
 * @param {Object} deps
 *   api       { latido(cuerpo), reclamar(cuerpo), informar(id, cuerpo), imagen(ruta) }
 *             imagen(ruta) -> { base64, tipo } (solo para mensajes con imagen)
 *   almacen   { leer(clave), escribir(clave, valor) }   (asincronos)
 *   whatsapp  { estado(), buscarEnviado(texto), enviar(texto, opciones) }
 *             opciones.imagen = { base64, tipo, nombre } si el mensaje la lleva
 *   ahora     () => milisegundos
 *   config    { grupo, modo: "automatico"|"manual", activa, pausaLocalSegundos }
 * @returns {Promise<{accion, detalle?}>}
 */
export async function ciclo(deps) {
  const { api, almacen, whatsapp, ahora, config } = deps;
  const base = { grupo: config.grupo || null, modo: config.modo || "automatico", version: VERSION };

  if (!config.activa) {
    await latidoSeguro(api, { ...base, whatsapp: "pausada" });
    return { accion: "pausada" };
  }
  if (!config.grupo) {
    await latidoSeguro(api, { ...base, whatsapp: "sin_grupo", detalle: "Falta el nombre del grupo en la extension" });
    return { accion: "sin_grupo" };
  }

  const wa = await whatsapp.estado();
  if (!wa.pestana) {
    await latidoSeguro(api, { ...base, whatsapp: "sin_pestana", detalle: wa.detalle || "No hay ninguna pestana de WhatsApp Web abierta" });
    return { accion: "sin_pestana" };
  }
  if (!wa.grupoAbierto) {
    // No se reclama nada: solo se envia con el grupo abierto en pantalla.
    await latidoSeguro(api, { ...base, whatsapp: "sin_grupo", detalle: "Abre el grupo en WhatsApp Web para publicar" });
    return { accion: "grupo_no_abierto" };
  }

  const latido = await api.latido({ ...base, whatsapp: "listo" });
  const servidor = (latido && latido.config) || {};
  if (!servidor.activo) return { accion: "desactivado_en_servidor" };

  // Lo que mira el proceso de fondo para seguir en rafaga (ciclos cada pocos
  // segundos): mensajes en cola o una ronda con el reloj en marcha.
  const carga = { pendientes: Number(latido && latido.pendientes) || 0, ronda_en_marcha: servidor.ronda_en_marcha === true };

  // Ritmo: nunca mas rapido de lo que diga el servidor ni de lo configurado.
  // Con un aviso de tiempo esperando, el servidor marca urgencia: se usa la
  // pausa minima, porque tarde anunciaria un tiempo que ya no es verdad. La
  // pausa local del organizador sigue mandando si es mayor.
  const instante = ahora();
  const pausaServidor = servidor.urgente ? PAUSA_MINIMA_S : Number(servidor.pausa_segundos) || 5;
  const pausaMs = Math.max(PAUSA_MINIMA_S, pausaServidor, Number(config.pausaLocalSegundos) || 0) * 1000;
  const ultimoEnvio = Number(await almacen.leer(CLAVE_ULTIMO_ENVIO)) || 0;
  if (instante - ultimoEnvio < pausaMs) {
    return { ...carga, accion: "esperando_pausa", detalle: Math.ceil((pausaMs - (instante - ultimoEnvio)) / 1000) };
  }

  const recientes = ((await almacen.leer(CLAVE_ENVIOS_HORA)) || []).filter((t) => instante - t < 3600000);
  const maximo = Math.max(1, Number(servidor.max_por_hora) || 60);
  if (recientes.length >= maximo) {
    return { accion: "tope_por_hora", detalle: maximo };
  }

  const respuesta = await api.reclamar({ capacidades: CAPACIDADES, version: VERSION });
  const mensaje = respuesta && respuesta.mensaje;
  // Nada que reclamar ahora (lo pendiente espera su reintento): sin rafaga por
  // la cola, aunque si por la ronda.
  if (!mensaje) return { accion: "sin_mensajes", pendientes: 0, ronda_en_marcha: carga.ronda_en_marcha };

  const registro = (await almacen.leer(CLAVE_REGISTRO)) || {};
  const previo = registro[mensaje.clave];

  // Ya se envio en un ciclo anterior pero no llego a informarse al servidor.
  if (previo && previo.estado === "enviado") {
    await api.informar(mensaje.id, { resultado: "enviado" });
    return { ...carga, accion: "ya_enviado" };
  }

  // Un intento anterior quedo a medias, o fue incierto y el organizador lo ha
  // vuelto a poner en cola: mirar el chat antes de hacer nada, por si aquel
  // intento si llego.
  const dudoso = previo && (previo.estado === "enviando" || previo.estado === "incierto");
  if (dudoso || mensaje.revisar_chat_antes) {
    const yaEsta = await whatsapp.buscarEnviado(mensaje.texto);
    if (yaEsta) {
      await anotar(almacen, registro, mensaje.clave, "enviado", instante);
      await api.informar(mensaje.id, { resultado: "enviado" });
      return { ...carga, accion: "recuperado" };
    }
    if (previo && previo.estado === "enviando") {
      await anotar(almacen, registro, mensaje.clave, "incierto", instante);
      await api.informar(mensaje.id, {
        resultado: "sin_confirmar",
        error: "La extension se interrumpio mientras enviaba y el mensaje no aparece en el chat. Revisa el grupo antes de reenviarlo.",
      });
      return { ...carga, accion: "incierto" };
    }
  }

  // Mensaje con imagen: se descarga ANTES de tocar WhatsApp. Si no llega, no se
  // envia el pie de foto solo; vuelve a la cola con su espera.
  let imagen = null;
  if (mensaje.imagen && mensaje.imagen.url) {
    try {
      const descargada = await api.imagen(mensaje.imagen.url);
      if (!descargada || !descargada.base64) throw new Error("respuesta vacia");
      imagen = { base64: descargada.base64, tipo: descargada.tipo || "image/jpeg", nombre: nombreDeImagen(mensaje, descargada.tipo) };
    } catch (e) {
      await api.informar(mensaje.id, {
        resultado: "error",
        error: "No se pudo descargar la imagen del mensaje (" + String((e && e.message) || e) + "); no se ha enviado nada",
      });
      return { ...carga, accion: "error", detalle: "sin_imagen" };
    }
  }

  // Se apunta ANTES de tocar WhatsApp.
  await anotar(almacen, registro, mensaje.clave, "enviando", instante);

  const opcionesEnvio = { confirmarManual: config.modo === "manual" };
  if (imagen) opcionesEnvio.imagen = imagen;
  let r;
  try {
    r = await whatsapp.enviar(mensaje.texto, opcionesEnvio);
  } catch (e) {
    // La pestana se cerro o se recargo durante el envio: no se sabe si se pulso.
    r = { resultado: "sin_confirmar", motivo: "interrumpido", detalle: String((e && e.message) || e) };
  }

  if (r.resultado === "enviado") {
    await anotar(almacen, registro, mensaje.clave, "enviado", ahora());
    await almacen.escribir(CLAVE_ULTIMO_ENVIO, ahora());
    await almacen.escribir(CLAVE_ENVIOS_HORA, [...recientes, ahora()]);
    await api.informar(mensaje.id, { resultado: "enviado" });
    // Cuantos quedan en cola tras este.
    return { ...carga, accion: "enviado", detalle: mensaje.id, quedan: Math.max(0, carga.pendientes - 1) };
  }

  if (r.resultado === "no_enviado" || r.resultado === "error") {
    // Estos caminos nunca llegan a pulsar Enviar: no hay nada en el chat.
    delete registro[mensaje.clave];
    await almacen.escribir(CLAVE_REGISTRO, registro);
    await api.informar(mensaje.id, { resultado: r.resultado, error: r.detalle || r.motivo || null });
    return { ...carga, accion: r.resultado, detalle: r.motivo };
  }

  // sin_confirmar: se pulso Enviar pero no hay certeza. No se reintenta solo.
  await anotar(almacen, registro, mensaje.clave, "incierto", ahora());
  await almacen.escribir(CLAVE_ULTIMO_ENVIO, ahora());
  await api.informar(mensaje.id, { resultado: "sin_confirmar", error: r.detalle || r.motivo || null });
  return { ...carga, accion: "sin_confirmar", detalle: r.motivo };
}

// Nombre con el que WhatsApp recibe el fichero: sin datos del jugador.
function nombreDeImagen(mensaje, tipo) {
  const extension = tipo === "image/png" ? "png" : "jpg";
  return "retrato-" + String(mensaje.id).replace(/[^A-Za-z0-9-]/g, "").slice(0, 12) + "." + extension;
}

async function anotar(almacen, registro, clave, estado, instante) {
  registro[clave] = { estado, t: instante };
  const claves = Object.keys(registro);
  if (claves.length > MAX_ENTRADAS_REGISTRO) {
    claves
      .sort((a, b) => registro[a].t - registro[b].t)
      .slice(0, claves.length - MAX_ENTRADAS_REGISTRO)
      .forEach((k) => delete registro[k]);
  }
  await almacen.escribir(CLAVE_REGISTRO, registro);
}

async function latidoSeguro(api, cuerpo) {
  try {
    return await api.latido(cuerpo);
  } catch {
    return null;
  }
}
