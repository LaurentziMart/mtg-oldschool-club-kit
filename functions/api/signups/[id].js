import { requireAuth, json } from "../../_lib/auth.js";

// PUT    /api/signups/:id   { status: "confirmed" | "rejected" | "pending" }  -> actualiza estado
// DELETE /api/signups/:id   -> borrar solicitud
// Requieren sesión. El aviso al solicitante se hace por mailto desde el panel.

export async function onRequestPut({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, { status: 400 });
  }

  const status = body.status;
  if (status !== "confirmed" && status !== "rejected" && status !== "pending") {
    return json({ error: "status debe ser confirmed, rejected o pending" }, { status: 400 });
  }

  const existing = await env.DB.prepare(`SELECT id FROM signups WHERE id = ?`).bind(params.id).first();
  if (!existing) return json({ error: "Solicitud no encontrada" }, { status: 404 });

  await env.DB.prepare(
    `UPDATE signups SET status = ?, decided_at = datetime('now') WHERE id = ?`
  )
    .bind(status, params.id)
    .run();

  return json({ ok: true });
}

export async function onRequestDelete({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  await env.DB.prepare(`DELETE FROM signups WHERE id = ?`).bind(params.id).run();
  return json({ ok: true });
}
