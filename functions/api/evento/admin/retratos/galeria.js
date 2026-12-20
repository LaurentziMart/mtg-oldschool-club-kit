import { requireAuth, json } from "../../../../_lib/auth.js";
import { texto, eventoDeTrabajo, idDePeticion } from "../../../../_lib/evento/db.js";
import { retratosDelJugador } from "../../../../_lib/retratos/retratos-db.js";

// GET /api/evento/admin/retratos/galeria?evento_id=...&participante_id=...
//   -> { imagenes: [{ id, personaje, estado, creada_en }] }
//
// Los retratos de un jugador, incluidos los pedidos por adelantado para
// personajes que todavia no le han tocado. Las imagenes se piden una a una
// (retratos/imagen), solo cuando el organizador abre su ficha: cada retrato
// pesa un par de cientos de kilobytes y son muchos.

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const participanteId = texto(new URL(request.url).searchParams.get("participante_id"), 60);
  if (!participanteId) return json({ error: "Falta el jugador" }, { status: 400 });

  return json({ imagenes: await retratosDelJugador(env, evento, participanteId) }, { headers: { "Cache-Control": "no-store" } });
}
