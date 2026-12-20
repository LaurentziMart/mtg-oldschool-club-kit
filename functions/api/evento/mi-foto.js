import { json } from "../../_lib/auth.js";
import { registrar } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import { guardarFoto, fotoPrincipal, borrarFotos } from "../../_lib/evento/fotos.js";

// POST   /api/evento/mi-foto?consiento=1   (cuerpo: image/jpeg) -> subir mi foto
// GET    /api/evento/mi-foto                                    -> ver mi foto
// DELETE /api/evento/mi-foto                                    -> borrar mi foto
//
// El jugador sube desde su pantalla su propia foto para el photocall, en vez de
// hacersela el organizador en la inscripcion. Solo la suya: el participante sale
// de su token. Subirla exige marcar el consentimiento en ese momento, y borrarla
// elimina la imagen y retira el consentimiento.
//
// Limite: unas pocas subidas por hora, para que un movil con un fallo no llene
// la base de fotos.

const MAX_SUBIDAS_POR_HORA = 6;

async function participanteConEvento(request, env) {
  const participante = await exigirParticipante(request, env);
  return { ...participante, evento_id: participante.eventoId };
}

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await participanteConEvento(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  if (new URL(request.url).searchParams.get("consiento") !== "1") {
    return json({ error: "Para subir tu foto tienes que aceptar que se use en el photocall" }, { status: 400 });
  }
  const tipoDeclarado = (request.headers.get("Content-Type") || "").split(";")[0].trim();
  if (tipoDeclarado !== "image/jpeg") return json({ error: "Envia la foto como image/jpeg" }, { status: 415 });

  const recientes = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_fotos WHERE participante_id = ? AND creada_en > datetime('now', '-1 hour')`
  )
    .bind(participante.id)
    .first();
  if ((recientes?.n || 0) >= MAX_SUBIDAS_POR_HORA) {
    return json({ error: "Has subido muchas fotos seguidas. Espera un rato antes de probar otra." }, { status: 429 });
  }

  const bytes = new Uint8Array(await request.arrayBuffer());

  // El consentimiento se registra solo si la foto es valida, en la misma
  // operacion. ?compartir=1|0 (aceptar que su retrato salga en el grupo) solo
  // cambia si viene: al cambiar de foto no se pregunta otra vez.
  const compartir = new URL(request.url).searchParams.get("compartir");
  const guardada = await guardarFoto(env, participante, bytes, `participante:${participante.id}`, {
    consentimiento: true,
    compartir: compartir === null ? undefined : compartir === "1",
  });
  if (!guardada.ok) return json({ error: guardada.error }, { status: guardada.status });

  registrar("info", "foto_subida_por_jugador", { participante: participante.id });
  return json({ ok: true, estado: "pendiente_validacion", retrato_pedido: guardada.retrato_pedido }, { status: 201 });
}

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await participanteConEvento(request, env);
  } catch (resp) {
    return resp;
  }
  const fila = await fotoPrincipal(env, participante.id);
  if (!fila || !fila.bytes) return json({ error: "Sin foto" }, { status: 404 });
  return new Response(fila.bytes, {
    headers: {
      "Content-Type": fila.tipo_contenido,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function onRequestDelete({ request, env }) {
  let participante;
  try {
    participante = await participanteConEvento(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const borradas = await borrarFotos(env, participante, `participante:${participante.id}`);
  return json({ ok: true, borradas });
}
