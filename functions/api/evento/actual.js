import { json } from "../../_lib/auth.js";
import { eventoActivo, ajustes } from "../../_lib/evento/db.js";
import { participanteDeSesion } from "../../_lib/evento/sesion.js";

// GET /api/evento/actual
//
// Lo que necesita la pantalla de acceso a la que apunta el QR comun: nombre
// del evento y lista de nombres para elegir identidad.
//
// La lista solo se sirve cuando el evento admite acceso, y solo expone id,
// nombre y alias. Ningun dato personal mas, ninguna pista sobre el PIN y
// ningun estado que no necesite la pantalla de entrada.

const ESTADOS_CON_ACCESO = ["inscripcion", "en_curso", "top_cut"];

export async function onRequestGet({ request, env }) {
  const evento = await eventoActivo(env);

  if (!evento) {
    return json({
      evento: null,
      acceso: false,
      mensaje: "Ahora mismo no hay ningun evento abierto.",
    });
  }

  const acceso = ESTADOS_CON_ACCESO.includes(evento.estado);
  const config = await ajustes(env, evento.id);
  const sesion = await participanteDeSesion(request, env);

  const salida = {
    evento: {
      id: evento.id,
      nombre: evento.nombre,
      fecha: evento.fecha,
      direccion: evento.direccion,
      formato: evento.formato,
      zona_horaria: evento.zona_horaria,
      estado: evento.estado,
    },
    acceso,
    // Permite al cliente saber si ya tiene sesion sin pedir credenciales.
    sesion_iniciada: Boolean(sesion),
    participante: sesion ? { id: sesion.id, nombre: sesion.nombre, alias: sesion.alias } : null,
    ajustes: {
      photocall_activo: config.photocall_activo === true,
    },
  };

  if (!acceso) {
    salida.mensaje = "El evento todavia no admite acceso de jugadores.";
    return json(salida);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, nombre, alias FROM evt_participantes
      WHERE evento_id = ? AND estado != 'excluido'
      ORDER BY nombre COLLATE NOCASE ASC`
  )
    .bind(evento.id)
    .all();

  salida.participantes = results || [];
  return json(salida);
}
