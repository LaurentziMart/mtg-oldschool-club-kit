import { json } from "../../../_lib/auth.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../../_lib/evento/sesion.js";
import { bytesFotoMazo, borrarFotoMazo } from "../../../_lib/evento/mazos.js";

// GET    /api/evento/mis-mazos/:id -> la imagen (solo una foto propia)
// DELETE /api/evento/mis-mazos/:id -> borrarla (si aun no esta en la galeria de la web)

export async function onRequestGet({ request, params, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const r = await bytesFotoMazo(env, String(params.id).slice(0, 64), { participanteId: participante.id });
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

  const r = await borrarFotoMazo(env, participante, String(params.id).slice(0, 64));
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ok: true });
}
