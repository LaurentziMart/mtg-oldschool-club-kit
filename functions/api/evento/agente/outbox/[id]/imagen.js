import { json } from "../../../../../_lib/auth.js";
import { exigirAgente } from "../../../../../_lib/evento/agente.js";
import { imagenDeMensaje } from "../../../../../_lib/evento/outbox-db.js";
import { comoBytes } from "../../../../../_lib/evento/fotos.js";

// GET /api/evento/agente/outbox/:id/imagen -> la imagen de un mensaje reclamado
//
// Para la extension de WhatsApp: solo la del mensaje que tiene entre manos, no
// cualquier imagen del evento.

export async function onRequestGet({ request, params, env }) {
  let evento;
  try {
    evento = await exigirAgente(request, env);
  } catch (resp) {
    return resp;
  }
  const fila = await imagenDeMensaje(env, evento.id, params.id);
  const bytes = fila ? comoBytes(fila.bytes) : null;
  if (!bytes) return json({ error: "La imagen de ese mensaje no está disponible" }, { status: 404 });
  return new Response(bytes, {
    headers: {
      "Content-Type": fila.tipo_contenido || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
