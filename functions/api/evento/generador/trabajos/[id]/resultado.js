import { json } from "../../../../../_lib/auth.js";
import { registrar } from "../../../../../_lib/evento/db.js";
import { exigirGenerador } from "../../../../../_lib/retratos/generador.js";
import { completarRetrato, MAX_BYTES } from "../../../../../_lib/retratos/retratos-db.js";

// POST /api/evento/generador/trabajos/:id/resultado   (cuerpo: image/jpeg)
//   Cabecera opcional X-Informe: JSON en base64url con { workflow, modelos,
//   pasos, duracion_ms, version, simulado }.
//
// Guarda el retrato y, si el jugador acepto compartirlo, lo encola en WhatsApp.

export async function onRequestPost({ request, params, env }) {
  let evento;
  try {
    evento = await exigirGenerador(request, env, params.id);
  } catch (resp) {
    return resp;
  }
  const tipo = (request.headers.get("Content-Type") || "").split(";")[0].trim();
  if (tipo !== "image/jpeg") return json({ error: "Envía el retrato como image/jpeg" }, { status: 415 });
  const largo = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(largo) && largo > MAX_BYTES) return json({ error: "El retrato pesa demasiado (máximo 1,5 MB)" }, { status: 413 });

  const bytes = new Uint8Array(await request.arrayBuffer());
  const r = await completarRetrato(env, evento, params.id, bytes, leerInforme(request.headers.get("X-Informe")));
  if (!r.ok) {
    registrar("warn", "retrato_rechazado", { evento: evento.id, trabajo: params.id, error: r.error });
    return json({ error: r.error }, { status: r.status || 400 });
  }
  return json(r, { status: 201 });
}

function leerInforme(cabecera) {
  if (!cabecera || cabecera.length > 4000) return {};
  try {
    const base64 = cabecera.replace(/-/g, "+").replace(/_/g, "/");
    const datos = JSON.parse(atob(base64 + "===".slice((base64.length + 3) % 4)));
    return datos && typeof datos === "object" ? datos : {};
  } catch {
    return {};
  }
}
