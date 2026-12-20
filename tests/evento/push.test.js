// Pruebas de Web Push: cifrado RFC 8291 contra el vector de su apendice A,
// firma VAPID (RFC 8292) y construccion de la peticion al servicio push.

import test from "node:test";
import assert from "node:assert/strict";

import {
  aB64u,
  deB64u,
  cifrarContenido,
  firmarVapid,
  configVapid,
  construirPeticion,
  contenidoDe,
  normalizarIdioma,
} from "../../functions/_lib/evento/push.js";
import { textoNotificacion, endpointPermitido, validarSuscripcion } from "../../functions/_lib/evento/notificaciones.js";

// RFC 8291, apendice A
const RFC = {
  texto: "When I grow up, I want to be a watermelon",
  asPublica: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivada: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublica: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivada: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  sal: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  mensaje:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const codificador = new TextEncoder();

function jwk(publica, privada) {
  const p = deB64u(publica);
  const salida = { kty: "EC", crv: "P-256", x: aB64u(p.slice(1, 33)), y: aB64u(p.slice(33, 65)) };
  if (privada) salida.d = privada;
  return salida;
}

async function hmac(clave, datos) {
  const k = await crypto.subtle.importKey("raw", clave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, datos));
}
async function hkdf(sal, ikm, info, n) {
  const prk = await hmac(sal, ikm);
  const t = new Uint8Array(info.length + 1);
  t.set(info);
  t[info.length] = 1;
  return (await hmac(prk, t)).slice(0, n);
}

// Descifrado del lado del navegador, escrito aparte, para comprobar la ida y vuelta.
async function descifrar(cuerpo, uaPublicaB64u, uaPrivadaB64u, authB64u) {
  const sal = cuerpo.slice(0, 16);
  const rs = new DataView(cuerpo.buffer, cuerpo.byteOffset).getUint32(16);
  const idlen = cuerpo[20];
  const asPublica = cuerpo.slice(21, 21 + idlen);
  const cifrado = cuerpo.slice(21 + idlen);
  const uaPublica = deB64u(uaPublicaB64u);
  const priv = await crypto.subtle.importKey("jwk", jwk(uaPublicaB64u, uaPrivadaB64u), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const pubAs = await crypto.subtle.importKey("raw", asPublica, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: pubAs }, priv, 256));
  const info = new Uint8Array([...codificador.encode("WebPush: info\0"), ...uaPublica, ...asPublica]);
  const ikm = await hkdf(deB64u(authB64u), ecdh, info, 32);
  const cek = await hkdf(sal, ikm, codificador.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, codificador.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const claro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, k, cifrado));
  let fin = claro.length - 1;
  while (fin >= 0 && claro[fin] === 0) fin--;
  assert.equal(claro[fin], 2, "el ultimo registro acaba en 0x02");
  return { rs, texto: new TextDecoder().decode(claro.slice(0, fin)) };
}

async function nuevasClavesVapid() {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const privada = (await crypto.subtle.exportKey("jwk", par.privateKey)).d;
  return { VAPID_PUBLIC_KEY: aB64u(publica), VAPID_PRIVATE_KEY: privada };
}

test("cifrado aes128gcm: reproduce el vector de la RFC 8291 (apendice A)", async () => {
  const cuerpo = await cifrarContenido(
    RFC.texto,
    { p256dh: RFC.uaPublica, auth: RFC.auth },
    { sal: deB64u(RFC.sal), publica: deB64u(RFC.asPublica), privada: deB64u(RFC.asPrivada) }
  );
  assert.equal(aB64u(cuerpo), RFC.mensaje);
});

test("cifrado: el navegador lo descifra con su clave privada", async () => {
  const { rs, texto } = await descifrar(deB64u(RFC.mensaje), RFC.uaPublica, RFC.uaPrivada, RFC.auth);
  assert.equal(rs, 4096);
  assert.equal(texto, RFC.texto);

  // Con sal y claves aleatorias (uso normal) tambien.
  const cuerpo = await cifrarContenido("Ronda 2: mesa 3 contra Ana", { p256dh: RFC.uaPublica, auth: RFC.auth });
  assert.equal((await descifrar(cuerpo, RFC.uaPublica, RFC.uaPrivada, RFC.auth)).texto, "Ronda 2: mesa 3 contra Ana");
  const otro = await cifrarContenido("Ronda 2: mesa 3 contra Ana", { p256dh: RFC.uaPublica, auth: RFC.auth });
  assert.notEqual(aB64u(cuerpo), aB64u(otro), "cada mensaje lleva sal y claves nuevas");
});

test("cifrado: rechaza claves de suscripcion invalidas", async () => {
  await assert.rejects(cifrarContenido("x", { p256dh: aB64u(new Uint8Array(10)), auth: RFC.auth }));
  await assert.rejects(cifrarContenido("x", { p256dh: RFC.uaPublica, auth: aB64u(new Uint8Array(4)) }));
});

test("VAPID: el JWT ES256 se verifica con la clave publica", async () => {
  const env = await nuevasClavesVapid();
  const config = configVapid(env);
  assert.ok(config);
  assert.equal(config.sujeto, "https://oraculo-del-norte.pages.dev");
  const ahora = 1_800_000_000;
  const jwt = await firmarVapid(config, "https://fcm.googleapis.com", ahora);
  const [cab, cuerpo, firma] = jwt.split(".");
  assert.deepEqual(JSON.parse(new TextDecoder().decode(deB64u(cab))), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(new TextDecoder().decode(deB64u(cuerpo)));
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "https://oraculo-del-norte.pages.dev");
  assert.ok(claims.exp > ahora && claims.exp <= ahora + 24 * 3600, "caduca en menos de 24 h");

  const verificadora = await crypto.subtle.importKey("raw", deB64u(env.VAPID_PUBLIC_KEY), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const firmaBytes = deB64u(firma);
  assert.equal(firmaBytes.length, 64, "firma JWS r||s");
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verificadora, firmaBytes, codificador.encode(`${cab}.${cuerpo}`)));
  // Otra clave no la verifica.
  const otra = configVapid(await nuevasClavesVapid());
  const ajena = await crypto.subtle.importKey("raw", otra.publica, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.equal(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, ajena, firmaBytes, codificador.encode(`${cab}.${cuerpo}`)), false);
});

test("VAPID: sin claves (o con claves rotas) no hay configuracion", () => {
  assert.equal(configVapid({}), null);
  assert.equal(configVapid({ VAPID_PUBLIC_KEY: "abc", VAPID_PRIVATE_KEY: "def" }), null);
  assert.equal(configVapid(null), null);
});

test("VAPID: respeta VAPID_SUBJECT", async () => {
  const env = { ...(await nuevasClavesVapid()), VAPID_SUBJECT: "mailto:organizacion@example.org" };
  assert.equal(configVapid(env).sujeto, "mailto:organizacion@example.org");
});

test("peticion: cabeceras VAPID, cifrado y TTL", async () => {
  const env = await nuevasClavesVapid();
  const config = configVapid(env);
  const sus = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: RFC.uaPublica, auth: RFC.auth };
  const firmas = new Map();
  const { url, init } = await construirPeticion(sus, { titulo: "Ronda 1", texto: "Mesa 4 contra Bea" }, config, { firmas, tema: "tiempo-ronda-1" });
  assert.equal(url, sus.endpoint);
  assert.equal(init.method, "POST");
  assert.match(init.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.ok(init.headers.Authorization.endsWith(`k=${env.VAPID_PUBLIC_KEY}`));
  assert.equal(init.headers["Content-Encoding"], "aes128gcm");
  assert.equal(init.headers.TTL, "3600");
  assert.equal(init.headers.Urgency, "high");
  assert.equal(init.headers.Topic, "tiempo-ronda-1");
  assert.ok(firmas.has("https://fcm.googleapis.com"), "el JWT se reutiliza por servicio push");
  const { texto } = await descifrar(init.body, RFC.uaPublica, RFC.uaPrivada, RFC.auth);
  assert.deepEqual(JSON.parse(texto), { titulo: "Ronda 1", texto: "Mesa 4 contra Bea", url: "/evento/" });
});

test("contenido: nunca pasa del tamano admitido", () => {
  const bytes = contenidoDe({ titulo: "x".repeat(500), texto: "ñ".repeat(5000) });
  assert.ok(bytes.length < 3000);
});

test("idiomas y textos de cada aviso", () => {
  assert.equal(normalizarIdioma("da-DK"), "da");
  assert.equal(normalizarIdioma("de-DE"), "de");
  assert.equal(normalizarIdioma("fr"), "es");
  assert.equal(normalizarIdioma(null), "es");
  const es = textoNotificacion("emparejamiento", "es", { ronda: 2, fase: "suizo", mesa: 5, rival: "Bea" });
  assert.equal(es.titulo, "Ronda 2");
  assert.equal(es.texto, "Mesa 5 contra Bea");
  assert.equal(textoNotificacion("emparejamiento", "en", { ronda: 2, fase: "suizo", mesa: 5, rival: "Bea" }).texto, "Table 5 against Bea");
  assert.equal(textoNotificacion("emparejamiento", "da", { ronda: 2, fase: "suizo", mesa: 5, rival: "Bea" }).titulo, "Runde 2");
  assert.equal(textoNotificacion("emparejamiento", "es", { ronda: 4, fase: "final", mesa: 1, rival: "Ana" }).titulo, "Final");
  const de = textoNotificacion("emparejamiento", "de", { ronda: 2, fase: "suizo", mesa: 5, rival: "Bea" });
  assert.equal(de.titulo, "Runde 2");
  assert.equal(de.texto, "Tisch 5 gegen Bea");
  assert.equal(textoNotificacion("emparejamiento", "de", { ronda: 5, fase: "semifinales", mesa: 1, rival: "Ana" }).titulo, "Halbfinale");
  assert.match(textoNotificacion("aviso_tiempo", "de", { ronda: 1, fase: "suizo", minutos: 10 }).texto, /Noch 10 Minuten/);
  // El rival ha enviado el resultado: los juegos de quien lo recibe, primero.
  const pendiente = { ronda: 3, fase: "suizo", rival: "Bea", mios: 1, suyos: 2, empatados: 0 };
  assert.deepEqual(textoNotificacion("resultado_pendiente", "es", pendiente), {
    titulo: "Ronda 3: confirma el resultado",
    texto: "Bea ha enviado el resultado: tú 1 - 2 Bea. Entra para confirmarlo o rechazarlo.",
  });
  assert.match(textoNotificacion("resultado_pendiente", "en", pendiente).texto, /^Bea has sent the result: you 1 - 2 Bea\./);
  assert.match(textoNotificacion("resultado_pendiente", "da", pendiente).titulo, /^Runde 3: bekræft resultatet$/);
  assert.match(textoNotificacion("resultado_pendiente", "de", { ...pendiente, mios: 1, suyos: 1, empatados: 1 }).texto, /du 1 - 1 Bea \(1 Spiel unentschieden\)/);
  assert.equal(textoNotificacion("resultado_pendiente", "de", { ...pendiente, fase: "final" }).titulo, "Finale: Ergebnis bestätigen");
  assert.match(textoNotificacion("bye", "es", { ronda: 3, fase: "suizo" }).texto, /bye/);
  assert.match(textoNotificacion("aviso_tiempo", "es", { ronda: 1, fase: "suizo", minutos: 1 }).texto, /Queda 1 minuto/);
  assert.match(textoNotificacion("aviso_tiempo", "en", { ronda: 1, fase: "suizo", minutos: 10 }).texto, /10 minutes left/);
  for (const tipo of ["emparejamiento", "bye", "inicio_ronda", "aviso_tiempo", "fin_tiempo", "clasificacion", "campeon", "resultado_pendiente"]) {
    for (const idioma of ["es", "en", "da", "de"]) {
      const t = textoNotificacion(tipo, idioma, { ronda: 1, fase: "suizo", mesa: 2, rival: "X", minutos: 5, puesto: 3, evento: "Shandalar" });
      assert.ok(t.titulo && t.texto && !/\{\w+\}/.test(t.titulo + t.texto), `${tipo}/${idioma} sin huecos`);
    }
  }
});

test("suscripciones: solo servicios push conocidos (o local en desarrollo)", () => {
  assert.ok(endpointPermitido("https://fcm.googleapis.com/fcm/send/x", "https://oraculo-del-norte.pages.dev/api"));
  assert.ok(endpointPermitido("https://updates.push.services.mozilla.com/wpush/v2/x", "https://oraculo-del-norte.pages.dev/api"));
  assert.ok(endpointPermitido("https://web.push.apple.com/QK", "https://oraculo-del-norte.pages.dev/api"));
  assert.ok(endpointPermitido("https://wns2-db5p.notify.windows.com/w/?token=x", "https://oraculo-del-norte.pages.dev/api"));
  assert.equal(endpointPermitido("https://evil.example.com/x", "https://oraculo-del-norte.pages.dev/api"), false);
  assert.equal(endpointPermitido("http://fcm.googleapis.com/x", "https://oraculo-del-norte.pages.dev/api"), false);
  assert.equal(endpointPermitido("http://127.0.0.1:9999/x", "https://oraculo-del-norte.pages.dev/api"), false);
  assert.ok(endpointPermitido("http://127.0.0.1:9999/x", "http://127.0.0.1:8799/api"));
  const ok = validarSuscripcion({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: RFC.uaPublica, auth: RFC.auth } }, "https://a.b/");
  assert.equal(ok.ok, true);
  assert.equal(validarSuscripcion({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "abc", auth: RFC.auth } }, "https://a.b/").ok, false);
  assert.equal(validarSuscripcion(null, "https://a.b/").ok, false);
});
