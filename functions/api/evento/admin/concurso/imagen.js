import { requireAuth, json } from "../../../../_lib/auth.js";
import { eventoDeTrabajo, idDePeticion } from "../../../../_lib/evento/db.js";
import { bytesFotoConcurso } from "../../../../_lib/evento/concurso.js";

// GET /api/evento/admin/concurso/imagen?id=<foto>&evento_id=... -> foto del concurso (solo admin)

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const id = new URL(request.url).searchParams.get("id") || "";
  const r = await bytesFotoConcurso(env, id.slice(0, 64), { eventoId: evento.id });
  if (!r || !r.bytes) return json({ error: "Foto no encontrada" }, { status: 404 });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.tipo || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
