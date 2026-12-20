// Proceso de fondo de la extension (service worker de Manifest V3).
//
// Cada 30 segundos (y cada pocos segundos mientras hay trabajo, ver rafaga())
// ejecuta un ciclo del nucleo: informa al servidor, y si el grupo esta abierto
// en WhatsApp Web y toca por ritmo, publica UN mensaje.
// Toda la logica de decision esta en nucleo.js; aqui solo se conecta con
// Chrome, con el servidor y con la pestana de WhatsApp Web.

import { ciclo, VERSION } from "./nucleo.js";

const ALARMA = "oraculo-publicar";
// Chrome corta un service worker que tarde mas de 5 minutos en un evento: el
// modo "yo pulso Enviar" espera como mucho 4.
const LIMITE_MANUAL_MS = 4 * 60 * 1000;

async function asegurarAlarma() {
  const existente = await chrome.alarms.get(ALARMA);
  if (!existente) await chrome.alarms.create(ALARMA, { periodInMinutes: 0.5 });
}

chrome.runtime.onInstalled.addListener(asegurarAlarma);
chrome.runtime.onStartup.addListener(asegurarAlarma);
chrome.alarms.onAlarm.addListener((alarma) => {
  if (alarma.name === ALARMA) rafaga();
});

chrome.runtime.onMessage.addListener((mensaje, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id) return;
  if (mensaje && mensaje.tipo === "ejecutar") {
    ejecutar("manual").then(responder);
    return true;
  }
  if (mensaje && mensaje.tipo === "diagnostico") {
    diagnosticar().then(responder);
    return true;
  }
});

// ---------------------------------------------------------------------
//  Configuracion y almacenamiento local
// ---------------------------------------------------------------------
async function leerConfig() {
  const c = await chrome.storage.local.get(["servidor", "codigo", "grupo", "modo", "activa", "pausaLocalSegundos"]);
  // Lo guardado en la ventanita manda. Lo que falte se toma de la configuracion
  // preparada (config.local.json), para no depender de que se llegue a pulsar
  // Guardar. El interruptor y el permiso de Chrome siguen siendo imprescindibles:
  // sin ellos no se publica nada.
  const preparada = !c.servidor || !c.codigo || !c.grupo ? await leerConfigPreparada() : {};
  const modo = c.modo || preparada.modo;
  return {
    servidor: c.servidor || preparada.servidor || "",
    codigo: c.codigo || preparada.codigo || "",
    grupo: c.grupo || preparada.grupo || "",
    modo: modo === "manual" ? "manual" : "automatico",
    activa: c.activa === true,
    pausaLocalSegundos: Number(c.pausaLocalSegundos) || 0,
  };
}

async function leerConfigPreparada() {
  try {
    const r = await fetch(chrome.runtime.getURL("config.local.json"), { cache: "no-store" });
    return r.ok ? await r.json() : {};
  } catch {
    return {};
  }
}

const almacen = {
  async leer(clave) {
    const r = await chrome.storage.local.get(clave);
    return r[clave] === undefined ? null : r[clave];
  },
  async escribir(clave, valor) {
    await chrome.storage.local.set({ [clave]: valor });
  },
};

async function tienePermiso(servidor) {
  try {
    return await chrome.permissions.contains({ origins: [new URL(servidor).origin + "/*"] });
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
//  Servidor del club
// ---------------------------------------------------------------------
function crearApi(config) {
  const base = config.servidor.replace(/\/+$/, "");

  async function pedir(ruta, cuerpo) {
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 15000);
    try {
      const r = await fetch(base + ruta, {
        method: "POST",
        headers: { Authorization: "Bearer " + config.codigo, "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo || {}),
        signal: control.signal,
      });
      const datos = await r.json().catch(() => ({}));
      if (r.status === 401) throw new Error(datos.error || "Codigo de vinculacion no valido");
      if (!r.ok) throw new Error(datos.error || "El servidor respondio " + r.status);
      return datos;
    } finally {
      clearTimeout(limite);
    }
  }

  // Imagen de un mensaje reclamado, en base64 para pasarla a la pestana de
  // WhatsApp Web (los mensajes entre partes de la extension solo llevan JSON).
  async function imagen(ruta) {
    if (!/^\/api\/evento\/agente\/outbox\/[^/]+\/imagen$/.test(ruta)) throw new Error("Ruta de imagen no valida");
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 30000);
    try {
      const r = await fetch(base + ruta, { headers: { Authorization: "Bearer " + config.codigo }, signal: control.signal });
      if (!r.ok) {
        const datos = await r.json().catch(() => ({}));
        throw new Error(datos.error || "El servidor respondio " + r.status);
      }
      const tipo = (r.headers.get("Content-Type") || "image/jpeg").split(";")[0].trim();
      if (!/^image\/(jpeg|png|webp)$/.test(tipo)) throw new Error("La descarga no es una imagen");
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) throw new Error("Imagen vacia o demasiado grande");
      let binario = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return { base64: btoa(binario), tipo };
    } finally {
      clearTimeout(limite);
    }
  }

  return {
    latido: (cuerpo) => pedir("/api/evento/agente/latido", cuerpo),
    reclamar: (cuerpo) => pedir("/api/evento/agente/outbox/reclamar", cuerpo || {}),
    informar: (id, cuerpo) => pedir("/api/evento/agente/outbox/" + encodeURIComponent(id), cuerpo),
    imagen,
  };
}

// ---------------------------------------------------------------------
//  Pestana de WhatsApp Web
// ---------------------------------------------------------------------
function crearPuente(config) {
  let pestanaElegida = null;

  async function hablar(pestanaId, mensaje) {
    return chrome.tabs.sendMessage(pestanaId, mensaje);
  }

  return {
    async estado() {
      const pestanas = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
      if (pestanas.length === 0) return { pestana: false };
      let alguna = false;
      for (const p of pestanas) {
        try {
          const r = await hablar(p.id, { tipo: "estado", grupo: config.grupo });
          alguna = true;
          if (r && r.grupoAbierto) {
            pestanaElegida = p.id;
            return { pestana: true, grupoAbierto: true };
          }
        } catch {
          // Pestana abierta antes de instalar la extension: no tiene el script.
        }
      }
      if (!alguna) return { pestana: false, detalle: "Recarga la pestana de WhatsApp Web para activar la extension" };
      return { pestana: true, grupoAbierto: false };
    },
    async buscarEnviado(texto) {
      if (pestanaElegida === null) return false;
      const r = await hablar(pestanaElegida, { tipo: "buscar", texto });
      return Boolean(r && r.encontrado);
    },
    async enviar(texto, opciones) {
      if (pestanaElegida === null) return { resultado: "no_enviado", motivo: "sin_pestana" };
      return hablar(pestanaElegida, {
        tipo: "enviar",
        texto,
        grupo: config.grupo,
        opciones: { ...opciones, limiteManualMs: LIMITE_MANUAL_MS },
      });
    },
  };
}

// ---------------------------------------------------------------------
//  Ciclo
// ---------------------------------------------------------------------
let enCurso = null;

function ejecutar(origen) {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const config = await leerConfig();
    let resultado;
    if (!config.servidor || !config.codigo) {
      resultado = { accion: "sin_vincular" };
    } else if (!(await tienePermiso(config.servidor))) {
      resultado = { accion: "sin_permiso_servidor" };
    } else {
      try {
        resultado = await ciclo({
          api: crearApi(config),
          almacen,
          whatsapp: crearPuente(config),
          ahora: () => Date.now(),
          config,
        });
      } catch (e) {
        resultado = { accion: "error", detalle: String((e && e.message) || e) };
      }
    }
    const registro = { ...resultado, origen, en: Date.now(), version: VERSION };
    await chrome.storage.local.set({ ultimo_ciclo: registro });
    await actualizarInsignia(registro, config);
    return registro;
  })().finally(() => {
    enCurso = null;
  });
  return enCurso;
}

// Cadencia. Chrome no deja alarmas de menos de 30 segundos y duerme el proceso
// de fondo cuando no hace nada, asi que un mensaje nuevo podia esperar medio
// minuto a que alguien lo mirara, y un aviso de tiempo llegar tarde. Cada alarma
// abre una rafaga de ciclos cada pocos segundos mientras hay trabajo: mensajes
// en cola o una ronda con el reloj en marcha (sus avisos tienen que salir en su
// minuto). Sin trabajo, un ciclo por alarma y nada mas. Mientras la rafaga hace
// peticiones, Chrome mantiene vivo el proceso de fondo.
const PASO_RAFAGA_MS = 4000;
const DURACION_RAFAGA_MS = 27000;
let enRafaga = false;

async function rafaga() {
  if (enRafaga) return;
  enRafaga = true;
  const fin = Date.now() + DURACION_RAFAGA_MS;
  try {
    for (;;) {
      const r = await ejecutar("automatico");
      const hayTrabajo = r && (r.pendientes > 0 || r.ronda_en_marcha === true);
      if (!hayTrabajo || Date.now() + PASO_RAFAGA_MS >= fin) break;
      await new Promise((ok) => setTimeout(ok, PASO_RAFAGA_MS));
    }
  } finally {
    enRafaga = false;
  }
}

const PROBLEMAS = new Set(["sin_vincular", "sin_permiso_servidor", "sin_pestana", "grupo_no_abierto", "sin_grupo", "error", "sin_confirmar"]);

async function actualizarInsignia(registro, config) {
  let texto = "";
  let color = "#2f6b3f";
  if (!config.activa) {
    texto = "II";
    color = "#8a6a1f";
  } else if (PROBLEMAS.has(registro.accion)) {
    texto = "!";
    color = "#9b3532";
  }
  await chrome.action.setBadgeText({ text: texto });
  await chrome.action.setBadgeBackgroundColor({ color });
}

// Comprobacion sin enviar nada: vinculacion, servidor y lo que ve en WhatsApp.
async function diagnosticar() {
  const config = await leerConfig();
  const informe = {
    version: VERSION,
    vinculada: Boolean(config.servidor && config.codigo),
    permiso_servidor: config.servidor ? await tienePermiso(config.servidor) : false,
    grupo_configurado: Boolean(config.grupo),
    modo: config.modo,
    activa: config.activa,
    servidor: null,
    whatsapp: null,
  };

  const pestanas = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (pestanas.length === 0) {
    informe.whatsapp = { pestana: false };
  } else {
    try {
      informe.whatsapp = { pestana: true, ...(await chrome.tabs.sendMessage(pestanas[0].id, { tipo: "diagnostico", grupo: config.grupo })) };
    } catch {
      informe.whatsapp = { pestana: true, script: false, aviso: "Recarga la pestana de WhatsApp Web" };
    }
  }

  if (informe.vinculada && informe.permiso_servidor) {
    try {
      const latido = await crearApi(config).latido({
        whatsapp: "pausada",
        grupo: config.grupo,
        modo: config.modo,
        version: VERSION,
        detalle: resumenDiagnostico(informe.whatsapp),
      });
      informe.servidor = { ok: true, evento: latido.evento && latido.evento.nombre, whatsapp_activo: latido.config.activo, pendientes: latido.pendientes };
    } catch (e) {
      informe.servidor = { ok: false, error: String(e.message || e) };
    }
  }
  return informe;
}

// Resumen de una linea para la mesa de control: que piezas de WhatsApp Web
// encuentra la extension. Solo si/no y cuentas, nunca textos ni nombres.
function resumenDiagnostico(wa) {
  if (!wa || !wa.pestana) return "diagnostico: sin pestana de WhatsApp Web";
  if (wa.script === false) return "diagnostico: la pestana de WhatsApp Web no tiene la extension (recargarla)";
  const sn = (v) => (v ? "si" : "no");
  return [
    "diagnostico:",
    "chat=" + sn(wa.panel_chat),
    "cabecera=" + sn(wa.cabecera_encontrada),
    "textos=" + (wa.textos_en_cabecera || 0),
    "es_el_grupo=" + sn(wa.chat_abierto_es_el_grupo),
    "caja=" + sn(wa.caja_encontrada),
    "boton=" + sn(wa.boton_enviar_visible),
    "salientes=" + (wa.salientes_por_selector || []).join("/"),
    "bloques=" + (wa.bloques_de_mensaje || 0),
    "ids=" + (wa.ids_de_mensaje || "?"),
    "ultimo_sel=" + wa.ultimo_texto_selector,
    "largos=" + (wa.ultimo_largos_texto || []).join("/"),
    "iconos=" + (wa.ultimo_iconos || "-").replace(/\s+/g, ","),
  ].join(" ");
}
