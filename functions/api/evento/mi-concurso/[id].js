import { json } from "../../../_lib/auth.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../../_lib/evento/sesion.js";
import { bytesFotoConcurso, borrarFotoConcurso } from "../../../_lib/evento/concurso.js";

// GET    /api/evento/mi-concurso/:id -> la imagen (solo una foto propia)
// DELETE /api/evento/mi-concurso/:id -> borrarla (mientras el plazo siga abierto)

export async function onRequestGet({ request, params, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const r = await bytesFotoConcurso(env, String(params.id).slice(0, 64), { participanteId: participante.id });
  if (!r || !r.bytes) return json({ error: "Foto no encontrada" }, { status: 404 });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.tipo || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function onRequestDelete({ request, params, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const r = await borrarFotoConcurso(env, participante, String(params.id).slice(0, 64));
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ok: true });
}
