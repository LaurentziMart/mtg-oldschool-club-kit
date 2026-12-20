// Pruebas del nucleo de la extension con dobles: ni Chrome, ni WhatsApp, ni
// servidor reales. Lo que se prueba es la garantia de "como mucho una vez" y
// las salvaguardas de ritmo.

import test from "node:test";
import assert from "node:assert/strict";

import { ciclo } from "../../extension-whatsapp/nucleo.js";

function montaje({ mensajes = [], waEstado = { pestana: true, grupoAbierto: true }, resultadoEnvio = { resultado: "enviado" }, enChat = false, config = {}, servidor = {}, imagen = { base64: "/9j/AAAA", tipo: "image/jpeg" } } = {}) {
  const almacen = new Map();
  const llamadas = { latidos: [], informes: [], envios: [], busquedas: 0, reclamos: 0, cuerposReclamo: [], descargas: [] };
  let reloj = 1_000_000;
  const cola = mensajes.slice();

  const deps = {
    api: {
      async latido(cuerpo) {
        llamadas.latidos.push(cuerpo);
        // Como el servidor: cuenta los pendientes, incluido el que se va a reclamar.
        return { ok: true, config: { activo: true, pausa_segundos: 20, max_por_hora: 60, ...servidor }, pendientes: cola.length };
      },
      async reclamar(cuerpo) {
        llamadas.reclamos++;
        llamadas.cuerposReclamo.push(cuerpo);
        return { mensaje: cola.shift() || null };
      },
      async imagen(ruta) {
        llamadas.descargas.push({ ruta, antesDeEnviar: llamadas.envios.length === 0 });
        if (imagen instanceof Error) throw imagen;
        return imagen;
      },
      async informar(id, cuerpo) {
        llamadas.informes.push({ id, ...cuerpo });
        return { ok: true };
      },
    },
    almacen: {
      async leer(clave) { return almacen.has(clave) ? structuredClone(almacen.get(clave)) : null; },
      async escribir(clave, valor) { almacen.set(clave, structuredClone(valor)); },
    },
    whatsapp: {
      async estado() { return waEstado; },
      async buscarEnviado() { llamadas.busquedas++; return enChat; },
      async enviar(texto, opciones) {
        llamadas.envios.push({ texto, opciones });
        if (resultadoEnvio instanceof Error) throw resultadoEnvio;
        return resultadoEnvio;
      },
    },
    ahora: () => reloj,
    config: { grupo: "Oraculo del Norte", modo: "automatico", activa: true, pausaLocalSegundos: 0, ...config },
  };

  return {
    deps,
    llamadas,
    almacen,
    cola,
    avanzar(ms) { reloj += ms; },
    encolar(m) { cola.push(m); },
  };
}

const MENSAJE = { id: "m1", clave: "match-result:r1:v1", texto: "Ronda 1 - Mesa 1\nAna 2-0 Bruno", intentos: 1, revisar_chat_antes: false };

test("pausada: solo informa, no reclama nada", async () => {
  const m = montaje({ mensajes: [MENSAJE], config: { activa: false } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "pausada");
  assert.equal(m.llamadas.reclamos, 0);
  assert.equal(m.llamadas.latidos[0].whatsapp, "pausada");
});

test("sin pestana de WhatsApp: no reclama", async () => {
  const m = montaje({ mensajes: [MENSAJE], waEstado: { pestana: false } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "sin_pestana");
  assert.equal(m.llamadas.reclamos, 0);
});

test("con otro chat abierto: no reclama, solo avisa de que abra el grupo", async () => {
  const m = montaje({ mensajes: [MENSAJE], waEstado: { pestana: true, grupoAbierto: false } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "grupo_no_abierto");
  assert.equal(m.llamadas.reclamos, 0);
  assert.match(m.llamadas.latidos[0].detalle, /Abre el grupo/);
});

test("WhatsApp desactivado en el servidor: no reclama", async () => {
  const m = montaje({ mensajes: [MENSAJE], servidor: { activo: false } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "desactivado_en_servidor");
  assert.equal(m.llamadas.reclamos, 0);
});

test("camino normal: reclama, envia una vez e informa", async () => {
  const m = montaje({ mensajes: [MENSAJE] });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "enviado");
  assert.equal(m.llamadas.envios.length, 1);
  assert.equal(m.llamadas.envios[0].texto, MENSAJE.texto);
  assert.deepEqual(m.llamadas.informes, [{ id: "m1", resultado: "enviado" }]);
  assert.equal((await m.deps.almacen.leer("registro_envios"))[MENSAJE.clave].estado, "enviado");
});

test("respeta la pausa entre mensajes", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }] });
  await ciclo(m.deps);
  m.avanzar(5_000);
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "esperando_pausa");
  assert.equal(m.llamadas.reclamos, 1, "no reclama el segundo hasta que pase la pausa");
  m.avanzar(16_000);
  const r2 = await ciclo(m.deps);
  assert.equal(r2.accion, "enviado");
});

test("la pausa local mayor manda sobre la del servidor", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }], config: { pausaLocalSegundos: 60 } });
  await ciclo(m.deps);
  m.avanzar(30_000);
  assert.equal((await ciclo(m.deps)).accion, "esperando_pausa");
});

test("con un aviso de tiempo esperando (urgente), usa la pausa minima", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "time:r1:e0:m5" }], servidor: { urgente: true } });
  await ciclo(m.deps);
  m.avanzar(9_000);
  assert.equal((await ciclo(m.deps)).accion, "enviado", "no espera los 20 s de la pausa normal");
});

test("la urgencia no se salta la pausa local del organizador", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }], servidor: { urgente: true }, config: { pausaLocalSegundos: 30 } });
  await ciclo(m.deps);
  m.avanzar(9_000);
  assert.equal((await ciclo(m.deps)).accion, "esperando_pausa");
});

test("tras enviar, dice cuantos mensajes quedan para adelantar el siguiente ciclo", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }] });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "enviado");
  assert.equal(r.quedan, 1);
});

test("informa al proceso de fondo si hay trabajo: mensajes en cola o ronda en marcha", async () => {
  const conCola = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }] });
  const r1 = await ciclo(conCola.deps);
  assert.equal(r1.pendientes, 2);
  assert.equal(r1.ronda_en_marcha, false);

  const conRonda = montaje({ mensajes: [], servidor: { ronda_en_marcha: true } });
  const r2 = await ciclo(conRonda.deps);
  assert.equal(r2.accion, "sin_mensajes");
  assert.equal(r2.pendientes, 0, "sin nada que reclamar no hay rafaga por la cola");
  assert.equal(r2.ronda_en_marcha, true, "pero si por la ronda");
});

test("la pausa entre mensajes seguidos es de unos segundos, no de 20", async () => {
  const m = montaje({ mensajes: [MENSAJE, { ...MENSAJE, id: "m2", clave: "k2" }], servidor: { pausa_segundos: 5 } });
  await ciclo(m.deps);
  m.avanzar(5_500);
  assert.equal((await ciclo(m.deps)).accion, "enviado");
});

test("tope de mensajes por hora", async () => {
  const mensajes = [1, 2, 3].map((i) => ({ ...MENSAJE, id: `m${i}`, clave: `k${i}` }));
  const m = montaje({ mensajes, servidor: { max_por_hora: 2, pausa_segundos: 8 } });
  await ciclo(m.deps);
  m.avanzar(10_000);
  await ciclo(m.deps);
  m.avanzar(10_000);
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "tope_por_hora");
  assert.equal(m.llamadas.envios.length, 2);
});

test("si no llega a enviarse (chat cambiado), libera el mensaje sin marcarlo", async () => {
  const m = montaje({ mensajes: [MENSAJE], resultadoEnvio: { resultado: "no_enviado", motivo: "chat_incorrecto" } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "no_enviado");
  assert.equal(m.llamadas.informes[0].resultado, "no_enviado");
  const registro = (await m.deps.almacen.leer("registro_envios")) || {};
  assert.equal(registro[MENSAJE.clave], undefined, "no deja rastro: no se toco el chat");
});

test("envio incierto: se informa como sin_confirmar", async () => {
  const m = montaje({ mensajes: [MENSAJE], resultadoEnvio: { resultado: "sin_confirmar", motivo: "sin_ack" } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "sin_confirmar");
  assert.equal(m.llamadas.informes[0].resultado, "sin_confirmar");
});

test("si la pestana se cierra durante el envio, queda incierto", async () => {
  const m = montaje({ mensajes: [MENSAJE], resultadoEnvio: new Error("Receiving end does not exist") });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "sin_confirmar");
});

test("reinicio a mitad de envio sin rastro en el chat: NO reenvia, informa incierto", async () => {
  const m = montaje({ mensajes: [{ ...MENSAJE, intentos: 2, revisar_chat_antes: true }], enChat: false });
  await m.deps.almacen.escribir("registro_envios", { [MENSAJE.clave]: { estado: "enviando", t: 1 } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "incierto");
  assert.equal(m.llamadas.envios.length, 0, "no se vuelve a enviar a ciegas");
  assert.equal(m.llamadas.informes[0].resultado, "sin_confirmar");
});

test("reinicio a mitad de envio pero el mensaje SI salio: se recupera sin reenviar", async () => {
  const m = montaje({ mensajes: [{ ...MENSAJE, intentos: 2, revisar_chat_antes: true }], enChat: true });
  await m.deps.almacen.escribir("registro_envios", { [MENSAJE.clave]: { estado: "enviando", t: 1 } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "recuperado");
  assert.equal(m.llamadas.envios.length, 0);
  assert.equal(m.llamadas.informes[0].resultado, "enviado");
});

test("enviado pero sin llegar a informar: al volver solo informa, no reenvia", async () => {
  const m = montaje({ mensajes: [{ ...MENSAJE, intentos: 2, revisar_chat_antes: true }] });
  await m.deps.almacen.escribir("registro_envios", { [MENSAJE.clave]: { estado: "enviado", t: 1 } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "ya_enviado");
  assert.equal(m.llamadas.envios.length, 0);
  assert.equal(m.llamadas.informes[0].resultado, "enviado");
});

test("reenviado por el organizador tras un incierto: mira el chat y, si no esta, envia una vez", async () => {
  const m = montaje({ mensajes: [MENSAJE], enChat: false });
  await m.deps.almacen.escribir("registro_envios", { [MENSAJE.clave]: { estado: "incierto", t: 1 } });
  const r = await ciclo(m.deps);
  assert.equal(m.llamadas.busquedas, 1, "revisa el chat antes");
  assert.equal(r.accion, "enviado");
  assert.equal(m.llamadas.envios.length, 1);
});

test("reenviado tras un incierto que en realidad si llego: no lo duplica", async () => {
  const m = montaje({ mensajes: [MENSAJE], enChat: true });
  await m.deps.almacen.escribir("registro_envios", { [MENSAJE.clave]: { estado: "incierto", t: 1 } });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "recuperado");
  assert.equal(m.llamadas.envios.length, 0);
});

test("modo manual: pide confirmacion al enviar", async () => {
  const m = montaje({ mensajes: [MENSAJE], config: { modo: "manual" } });
  await ciclo(m.deps);
  assert.equal(m.llamadas.envios[0].opciones.confirmarManual, true);
});

const CON_IMAGEN = {
  id: "m9",
  clave: "portrait:img1",
  texto: "Retrato de Shandalar: Ana como Serra Angel",
  intentos: 1,
  revisar_chat_antes: false,
  imagen: { url: "/api/evento/agente/outbox/m9/imagen" },
};

test("declara al servidor que sabe enviar imagenes", async () => {
  const m = montaje({ mensajes: [MENSAJE] });
  await ciclo(m.deps);
  assert.deepEqual(m.llamadas.cuerposReclamo[0].capacidades, ["imagen"]);
});

test("mensaje con imagen: la descarga antes de tocar WhatsApp y la envia con su pie", async () => {
  const m = montaje({ mensajes: [CON_IMAGEN] });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "enviado");
  assert.deepEqual(m.llamadas.descargas, [{ ruta: CON_IMAGEN.imagen.url, antesDeEnviar: true }]);
  const envio = m.llamadas.envios[0];
  assert.equal(envio.texto, CON_IMAGEN.texto);
  assert.equal(envio.opciones.imagen.base64, "/9j/AAAA");
  assert.equal(envio.opciones.imagen.tipo, "image/jpeg");
  assert.match(envio.opciones.imagen.nombre, /^retrato-[A-Za-z0-9-]+\.jpg$/);
  assert.doesNotMatch(envio.opciones.imagen.nombre, /Ana/, "el nombre del fichero no lleva datos del jugador");
});

test("si la imagen no se puede descargar, no envia el pie solo: error reintentable y sin rastro", async () => {
  const m = montaje({ mensajes: [CON_IMAGEN], imagen: new Error("El servidor respondio 404") });
  const r = await ciclo(m.deps);
  assert.equal(r.accion, "error");
  assert.equal(m.llamadas.envios.length, 0);
  assert.equal(m.llamadas.informes[0].resultado, "error");
  assert.match(m.llamadas.informes[0].error, /no se ha enviado nada/);
  const registro = (await m.deps.almacen.leer("registro_envios")) || {};
  assert.equal(registro[CON_IMAGEN.clave], undefined);
});

test("un mensaje de texto no descarga nada ni pasa imagen", async () => {
  const m = montaje({ mensajes: [MENSAJE] });
  await ciclo(m.deps);
  assert.equal(m.llamadas.descargas.length, 0);
  assert.equal(m.llamadas.envios[0].opciones.imagen, undefined);
});

test("el registro local no crece sin limite", async () => {
  const m = montaje();
  const grande = {};
  for (let i = 0; i < 600; i++) grande[`k${i}`] = { estado: "enviado", t: i };
  await m.deps.almacen.escribir("registro_envios", grande);
  m.encolar({ ...MENSAJE, clave: "nuevo" });
  await ciclo(m.deps);
  const registro = await m.deps.almacen.leer("registro_envios");
  assert.ok(Object.keys(registro).length <= 500, `tiene ${Object.keys(registro).length} entradas`);
  assert.ok(registro.nuevo, "conserva la mas reciente");
});
