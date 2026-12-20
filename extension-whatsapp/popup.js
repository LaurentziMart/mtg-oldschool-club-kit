// Configuracion de la extension. Todo se guarda en chrome.storage.local, que
// no se sincroniza con otros dispositivos: el codigo de vinculacion se queda en
// este Chrome.

(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var TEXTOS = {
    sin_vincular: ["mal", "Falta vincular: pega la web del club y el código de la mesa de control."],
    sin_permiso_servidor: ["mal", "Falta dar permiso para conectar con la web del club. Pulsa Guardar."],
    pausada: ["aviso", "En pausa. No publicará nada hasta que actives el interruptor."],
    sin_grupo: ["mal", "Falta el nombre del grupo."],
    sin_pestana: ["aviso", "Abre WhatsApp Web en una pestaña (si ya lo estaba, recárgala)."],
    grupo_no_abierto: ["aviso", "Abre el grupo en WhatsApp Web para que pueda publicar."],
    desactivado_en_servidor: ["aviso", "Conectada, pero WhatsApp está desactivado en la mesa de control."],
    sin_mensajes: ["ok", "Todo al día: no hay mensajes pendientes."],
    esperando_pausa: ["ok", "Esperando la pausa entre mensajes."],
    tope_por_hora: ["aviso", "Alcanzado el tope de mensajes por hora. Seguirá luego."],
    enviado: ["ok", "Mensaje publicado en el grupo."],
    recuperado: ["ok", "Un mensaje que ya había salido se ha marcado como enviado."],
    ya_enviado: ["ok", "Un mensaje que ya había salido se ha marcado como enviado."],
    no_enviado: ["aviso", "No se publicó (se reintentará)"],
    error: ["mal", "Error"],
    sin_confirmar: ["mal", "Un mensaje quedó sin confirmar. Míralo en el grupo antes de reenviarlo desde la mesa de control."],
    incierto: ["mal", "Un envío se interrumpió. Míralo en el grupo antes de reenviarlo desde la mesa de control."],
  };

  function pintarEstado(registro, activa) {
    var caja = $("estado");
    if (!registro) {
      caja.className = "estado";
      caja.textContent = activa ? "Aún no ha revisado la cola." : "En pausa.";
      return;
    }
    var t = TEXTOS[registro.accion] || ["aviso", registro.accion];
    var hace = Math.round((Date.now() - registro.en) / 1000);
    caja.className = "estado " + t[0];
    caja.textContent = t[1] + (registro.detalle && typeof registro.detalle === "string" ? " · " + registro.detalle : "") + "  (hace " + (hace < 60 ? hace + " s" : Math.round(hace / 60) + " min") + ")";
  }

  function cargar() {
    chrome.storage.local.get(["servidor", "codigo", "grupo", "modo", "activa", "pausaLocalSegundos", "ultimo_ciclo"], function (c) {
      $("servidor").value = c.servidor || "";
      $("codigo").value = c.codigo || "";
      $("grupo").value = c.grupo || "";
      $("modo").value = c.modo === "manual" ? "manual" : "automatico";
      $("pausa").value = c.pausaLocalSegundos || 20;
      $("activa").checked = c.activa === true;
      pintarEstado(c.ultimo_ciclo, c.activa === true);
      if (!c.servidor && !c.codigo) rellenarConfiguracionPreparada();
    });
  }

  // Si en la carpeta de la extension hay un config.local.json (lo prepara la
  // mesa de control o el organizador, y git lo ignora), se usa para rellenar
  // los campos. No se guarda nada hasta pulsar Guardar, que es cuando Chrome
  // pide el permiso para conectar con la web del club.
  function rellenarConfiguracionPreparada() {
    fetch(chrome.runtime.getURL("config.local.json"))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg) return;
        if (cfg.servidor) $("servidor").value = cfg.servidor;
        if (cfg.codigo) $("codigo").value = cfg.codigo;
        if (cfg.grupo) $("grupo").value = cfg.grupo;
        if (cfg.modo === "manual" || cfg.modo === "automatico") $("modo").value = cfg.modo;
        informar("Configuración preparada cargada. Revísala y pulsa Guardar (Chrome te pedirá permiso para conectar con la web del club).");
      })
      .catch(function () { /* sin fichero preparado: se rellena a mano */ });
  }

  function informar(objeto) {
    var pre = $("informe");
    pre.textContent = typeof objeto === "string" ? objeto : JSON.stringify(objeto, null, 2);
    pre.classList.remove("oculto");
  }

  $("guardar").addEventListener("click", function () {
    var servidor = $("servidor").value.trim().replace(/\/+$/, "");
    var codigo = $("codigo").value.trim();
    var grupo = $("grupo").value.trim();
    var pausa = Math.min(600, Math.max(8, Number($("pausa").value) || 20));

    var origen;
    try {
      origen = new URL(servidor).origin;
    } catch (e) {
      informar("La dirección de la web del club no es válida.");
      return;
    }
    if (!/^https:\/\//.test(servidor) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origen)) {
      informar("La web del club debe usar https (salvo en pruebas locales).");
      return;
    }
    if (codigo && !/^[A-Za-z0-9_-]{43}$/.test(codigo)) {
      informar("El código de vinculación no tiene el formato esperado. Cópialo de nuevo desde la mesa de control.");
      return;
    }

    // 1. Se guarda PRIMERO. Al pedir el permiso, Chrome muestra un dialogo y
    //    esta ventanita se cierra: si el guardado fuera en el callback del
    //    permiso, nunca llegaria a ejecutarse (paso de verdad: el permiso quedaba
    //    concedido y la configuracion sin guardar). La llamada sale hacia Chrome
    //    en este mismo instante, aunque la ventanita se cierre despues.
    chrome.storage.local.set({
      servidor: servidor,
      codigo: codigo,
      grupo: grupo,
      modo: $("modo").value === "manual" ? "manual" : "automatico",
      pausaLocalSegundos: pausa,
    });

    // 2. Permiso SOLO para la web del club, en el mismo clic (Chrome exige que
    //    se pida durante un gesto del usuario).
    chrome.permissions.request({ origins: [origen + "/*"] }, function (concedido) {
      informar(concedido
        ? "Guardado y con permiso para conectar con la web del club."
        : "Guardado, pero SIN permiso para conectar con la web del club: no podrá publicar hasta concederlo (vuelve a pulsar Guardar).");
      cargar();
    });
  });

  $("activa").addEventListener("change", function () {
    chrome.storage.local.set({ activa: $("activa").checked }, cargar);
  });

  $("probar").addEventListener("click", function () {
    informar("Comprobando (no se envía nada)…");
    chrome.runtime.sendMessage({ tipo: "diagnostico" }, function (r) {
      informar(r || "Sin respuesta de la extensión.");
    });
  });

  $("ahora").addEventListener("click", function () {
    informar("Revisando la cola…");
    chrome.runtime.sendMessage({ tipo: "ejecutar" }, function (r) {
      informar(r || "Sin respuesta de la extensión.");
      cargar();
    });
  });

  cargar();
})();
