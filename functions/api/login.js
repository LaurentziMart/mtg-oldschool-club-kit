import { checkCredentials, createSessionCookie, json } from "../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Petición inválida" }, { status: 400 });
  }

  const { user, password } = body || {};
  if (!checkCredentials(user, password, env)) {
    return json({ error: "Usuario o contraseña incorrectos" }, { status: 401 });
  }

  const cookie = await createSessionCookie(env.ADMIN_USER || "admin", env);
  return json({ ok: true, user: env.ADMIN_USER || "admin" }, {
    headers: { "Set-Cookie": cookie },
  });
}
