import { json } from "../../_lib/auth.js";
import { eventoPorId, leerJson, auditar } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import {
  bytesDelRetrato,
  vistaRetratoDelJugador,
  publicarPendientesDe,
  cancelarPublicacionesDe,
} from "../../_lib/retratos/retratos-db.js";

// GET  /api/evento/mi-retrato                 -> mi retrato (image/jpeg)
// POST /api/evento/mi-retrato { compartir }   -> acepto (o no) que salga en el grupo
//
// Solo el suyo: el participante sale de su token. Compartir en el grupo de
// WhatsApp es un consentimiento aparte del de la foto y se puede retirar: lo que
// aun no haya salido se cancela (lo ya enviado no se puede borrar del grupo).

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const r = await bytesDelRetrato(env, participante.id);
  if (!r || !r.bytes) return json({ error: "Tu retrato aún no está listo" }, { status: 404 });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.tipo || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const cuerpo = await leerJson(request);
  if (!cuerpo || typeof cuerpo.compartir !== "boolean") return json({ error: "Indica si quieres compartir tu retrato" }, { status: 400 });

  const evento = await eventoPorId(env, participante.eventoId);
  await env.DB.prepare(`UPDATE evt_participantes SET consiente_whatsapp = ?, actualizado_en = datetime('now') WHERE id = ?`)
    .bind(cuerpo.compartir ? 1 : 0, participante.id)
    .run();
  await auditar(env, {
    eventoId: participante.eventoId,
    actor: `participante:${participante.id}`,
    accion: cuerpo.compartir ? "retrato_compartir_aceptado" : "retrato_compartir_retirado",
    entidad: "participante",
    entidadId: participante.id,
  });

  let publicacion = null;
  if (cuerpo.compartir) publicacion = await publicarPendientesDe(env, evento, participante.id);
  else publicacion = { canceladas: await cancelarPublicacionesDe(env, participante.id) };

  return json({ ok: true, publicacion, retrato: await vistaRetratoDelJugador(env, evento, participante) });
}
