import { getSession, json } from "../_lib/auth.js";

// Devuelve si hay sesión activa. Lo usa el panel admin para saber si mostrar login.
export async function onRequestGet({ request, env }) {
  const session = await getSession(request, env);
  return json({
    authenticated: !!session,
    user: session ? session.user : null,
    r2: !!env.MEDIA, // indica al panel si puede ofrecer subida de archivos
  });
}
