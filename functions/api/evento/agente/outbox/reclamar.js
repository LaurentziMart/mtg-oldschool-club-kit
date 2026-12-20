import { json } from "../../../../_lib/auth.js";
import { ajustes, registrar, leerJson } from "../../../../_lib/evento/db.js";
import { exigirAgente } from "../../../../_lib/evento/agente.js";
import { reclamarSiguiente } from "../../../../_lib/evento/outbox-db.js";
import { caducarAvisosDeTiempo } from "../../../../_lib/evento/avisos-tiempo-db.js";
import { opcionesDeAvisos } from "../../../../_lib/evento/avisos-tiempo.js";

// POST /api/evento/agente/outbox/reclamar -> el siguiente mensaje a enviar
//
// Uno solo cada vez: la extension los envia en orden y con pausa entre ellos.
// Si WhatsApp esta desactivado o en modo silencioso, no entrega nada.

export async function onRequestPost({ request, env }) {
  let evento;
  try {
    evento = await exigirAgente(request, env);
  } catch (resp) {
    return resp;
  }

  const config = await ajustes(env, evento.id);
  if (config.whatsapp_activo !== true) {
    return json({ mensaje: null, motivo: "WhatsApp esta desactivado en la mesa de control" });
  }

  // Un aviso de tiempo que se ha quedado viejo se descarta justo antes de
  // repartir: nunca debe salir diciendo un tiempo que ya no es verdad.
  try {
    await caducarAvisosDeTiempo(env, evento, opcionesDeAvisos(config));
  } catch (e) {
    registrar("error", "avisos_tiempo_caducar_fallido", { evento: evento.id, error: String(e && e.message) });
  }

  // Desde la 0.2.0 la extension declara que sabe enviar imagenes.
  const cuerpo = (await leerJson(request)) || {};
  const conImagenes = Array.isArray(cuerpo.capacidades) && cuerpo.capacidades.includes("imagen");

  const mensaje = await reclamarSiguiente(env, evento.id, { conImagenes });
  if (!mensaje) return json({ mensaje: null });

  registrar("info", "whatsapp_mensaje_reclamado", { evento: evento.id, mensaje: mensaje.id, intento: mensaje.intentos, imagen: Boolean(mensaje.medio_id) });

  return json({
    mensaje: {
      id: mensaje.id,
      clave: mensaje.clave_idempotencia,
      texto: mensaje.texto,
      intentos: mensaje.intentos,
      // Si ya se intento antes, la extension debe comprobar en el chat que no
      // se llego a enviar, para no duplicarlo.
      revisar_chat_antes: mensaje.intentos > 1,
      // Mensaje con imagen: el texto es el pie de foto y la imagen se descarga
      // aparte con el mismo codigo, solo mientras el mensaje este reclamado.
      imagen: mensaje.medio_id ? { url: `/api/evento/agente/outbox/${encodeURIComponent(mensaje.id)}/imagen` } : null,
    },
  });
}
