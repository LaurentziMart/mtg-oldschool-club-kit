import { json } from "../../../../_lib/auth.js";
import { leerJson, texto, registrar } from "../../../../_lib/evento/db.js";
import { exigirAgente } from "../../../../_lib/evento/agente.js";
import { registrarResultado } from "../../../../_lib/evento/outbox-db.js";

// POST /api/evento/agente/outbox/:id
//   { resultado: "enviado" | "no_enviado" | "error" | "sin_confirmar", error? }

const RESULTADOS = ["enviado", "no_enviado", "error", "sin_confirmar"];

export async function onRequestPost({ request, params, env }) {
  let evento;
  try {
    evento = await exigirAgente(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const resultado = texto(cuerpo.resultado, 20);
  if (!RESULTADOS.includes(resultado)) {
    return json({ error: `Resultado no valido. Usa uno de: ${RESULTADOS.join(", ")}` }, { status: 400 });
  }

  const r = await registrarResultado(env, evento.id, params.id, {
    resultado,
    error: texto(cuerpo.error, 500) || null,
  });

  if (!r.ok) return json({ error: r.error }, { status: r.status || 400 });

  registrar(resultado === "enviado" ? "info" : "warn", "whatsapp_resultado", {
    evento: evento.id,
    mensaje: params.id,
    resultado,
    estado: r.estado,
  });

  return json(r);
}
