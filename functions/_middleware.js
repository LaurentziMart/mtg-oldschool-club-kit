// Reescribe las metaetiquetas Open Graph / Twitter cuando se comparte un enlace
// con ?evento= / ?galeria= / ?entrada=, para que WhatsApp, Telegram, etc.
// muestren una vista previa con título e imagen del elemento (o el logo por defecto).
// Los buscadores de esas apps NO ejecutan JavaScript, por eso se hace en el servidor.

import { medicionActiva, envolverD1, cabecerasDeMedicion } from "./_lib/medir-d1.js";

class SetAttr {
  constructor(name, value) { this.name = name; this.value = value; }
  element(el) { if (this.value != null) el.setAttribute(this.name, this.value); }
}
class SetText {
  constructor(value) { this.value = value; }
  element(el) { if (this.value != null) el.setInnerContent(this.value); }
}

function absUrl(origin, path) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return origin + (path.startsWith("/") ? "" : "/") + path;
}

async function ogForEvent(env, id, origin) {
  const e = await env.DB.prepare(
    `SELECT title, description, event_date, place, cover_image, published FROM events WHERE id = ?`
  ).bind(id).first();
  if (!e || !e.published) return null;
  const desc = [e.event_date, e.place].filter(Boolean).join(" · ") || e.description || "";
  return { title: e.title + " · Oráculo del Norte", desc, image: absUrl(origin, e.cover_image) };
}

async function ogForGallery(env, id, origin) {
  const g = await env.DB.prepare(
    `SELECT title, description, published FROM galleries WHERE id = ?`
  ).bind(id).first();
  if (!g || !g.published) return null;
  const ph = await env.DB.prepare(
    `SELECT url FROM photos WHERE gallery_id = ? ORDER BY sort_order ASC, id ASC LIMIT 1`
  ).bind(id).first();
  return {
    title: g.title + " · Oráculo del Norte",
    desc: g.description || "Galería del Oráculo del Norte Clandestina",
    image: ph ? absUrl(origin, ph.url) : null,
  };
}

async function ogForPost(env, id, origin) {
  const p = await env.DB.prepare(
    `SELECT title, excerpt, cover_image, published FROM posts WHERE id = ?`
  ).bind(id).first();
  if (!p || !p.published) return null;
  return {
    title: p.title + " · Oráculo del Norte",
    desc: p.excerpt || "Bitácora del Oráculo del Norte Clandestina",
    image: absUrl(origin, p.cover_image),
  };
}

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);

  // Solo en local: cuanto lee y escribe en D1 cada peticion (ver _lib/medir-d1.js).
  if (medicionActiva(env) && url.pathname.startsWith("/api/")) {
    const cuenta = { consultas: 0, leidas: 0, escritas: 0 };
    context.env.DB = envolverD1(env.DB, cuenta);
    return cabecerasDeMedicion(await next(), cuenta);
  }

  // Solo actuamos sobre la página raíz compartida con un parámetro de elemento.
  if (url.pathname !== "/") return next();
  const evento = url.searchParams.get("evento");
  const galeria = url.searchParams.get("galeria");
  const entrada = url.searchParams.get("entrada");
  if (!evento && !galeria && !entrada) return next();

  const response = await next();
  const ct = response.headers.get("content-type") || "";
  if (!ct.includes("text/html")) return response;

  let og = null;
  try {
    if (evento) og = await ogForEvent(env, evento, url.origin);
    else if (galeria) og = await ogForGallery(env, galeria, url.origin);
    else if (entrada) og = await ogForPost(env, entrada, url.origin);
  } catch (e) {
    og = null;
  }
  if (!og) return response;

  const image = og.image || url.origin + "/assets/img/logo.jpg";

  return new HTMLRewriter()
    .on("title", new SetText(og.title))
    .on('meta[name="description"]', new SetAttr("content", og.desc))
    .on('meta[property="og:title"]', new SetAttr("content", og.title))
    .on('meta[property="og:description"]', new SetAttr("content", og.desc))
    .on('meta[property="og:image"]', new SetAttr("content", image))
    .on('meta[property="og:url"]', new SetAttr("content", url.href))
    .on('meta[name="twitter:title"]', new SetAttr("content", og.title))
    .on('meta[name="twitter:description"]', new SetAttr("content", og.desc))
    .on('meta[name="twitter:image"]', new SetAttr("content", image))
    .transform(response);
}
