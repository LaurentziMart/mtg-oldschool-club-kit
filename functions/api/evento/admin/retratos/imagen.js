import { requireAuth, json } from "../../../../_lib/auth.js";
import { eventoDeTrabajo, idDePeticion } from "../../../../_lib/evento/db.js";
import { bytesDeImagen } from "../../../../_lib/retratos/retratos-db.js";

// GET /api/evento/admin/retratos/imagen?id=<imagen>&evento_id=... -> el retrato (solo admin)

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const id = new URL(request.url).searchParams.get("id") || "";
  const r = await bytesDeImagen(env, evento.id, id.slice(0, 200));
  if (!r || !r.bytes) return json({ error: "Retrato no encontrado" }, { status: 404 });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.tipo || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
