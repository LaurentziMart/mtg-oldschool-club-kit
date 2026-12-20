// Pestana WhatsApp de la mesa de control.
//
// Vincula la extension de Chrome, activa o silencia la publicacion, lanza avisos
// y muestra la cola con salidas manuales (Copiar, Compartir) para cuando se
// prefiera no depender de la extension.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var datos = null;
  var sondeo = null;

  var ETIQUETAS = {
    pendiente: ["info", "en cola"],
    reclamado: ["warn", "enviando"],
    enviado: ["ok", "enviado"],
    fallido: ["err", "fallido"],
    silenciado: ["", "silenciado"],
    cancelado: ["", "cancelado"]
  };

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  // Al cambiar de evento se deja de consultar el anterior.
  document.addEventListener("mesa:evento", function () {
    clearInterval(sondeo);
    datos = null;
  });

  // Solo se consulta con la pestana abierta: no gasta peticiones si no se mira.
  document.addEventListener("mesa:pestana", function (ev) {
    clearInterval(sondeo);
    if (ev.detail !== "whatsapp") return;
    cargar();
    sondeo = setInterval(function () { if (!document.hidden) cargar(); }, 30000);
  });

  function cargar() {
    var id = eventoId();
    if (!id) return;
    M.api("/api/evento/admin/whatsapp?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cargar WhatsApp", true); return; }
      datos = r.datos;
      pintar();
    });
  }

  function guardar(cambios, texto) {
    M.api("/api/evento/admin/whatsapp", {
      method: "POST",
      body: JSON.stringify(Object.assign({ evento_id: eventoId(), accion: "ajustes" }, cambios))
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo guardar", true); cargar(); return; }
      if (texto) M.avisar(texto);
      cargar();
    });
  }

  $("wa-activo").addEventListener("change", function () {
    var si = $("wa-activo").checked;
    guardar({ activo: si }, si ? "WhatsApp activado: los nuevos mensajes irán a la cola." : "WhatsApp desactivado: no se encolará nada.");
  });

  $("wa-silencioso").addEventListener("change", function () {
    var si = $("wa-silencioso").checked;
    guardar({ silencioso: si }, si ? "Modo silencioso: se guardan sin enviarse." : "Modo silencioso desactivado.");
  });

  $("wa-quiz").addEventListener("change", function () {
    var si = $("wa-quiz").checked;
    guardar({ quiz: si }, si ? "La crónica de cada quiz saldrá en el grupo." : "Las crónicas del quiz no saldrán en el grupo.");
  });

  $("wa-tiempo").addEventListener("change", function () {
    var si = $("wa-tiempo").checked;
    guardar({ tiempo: si }, si ? "Avisos de tiempo activados." : "Avisos de tiempo desactivados.");
  });

  ["wa-tiempo-cada", "wa-tiempo-ultimos"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      guardar({
        tiempo_cada_minutos: Number($("wa-tiempo-cada").value),
        tiempo_ultimos_minutos: Number($("wa-tiempo-ultimos").value)
      }, "Avisos de tiempo guardados.");
    });
  });

  // ---------------------------------------------------------------------
  //  Vincular la extension
  // ---------------------------------------------------------------------
  $("wa-vincular").addEventListener("click", function () {
    var aviso = datos && datos.extension && datos.extension.vinculada
      ? "Se generará un código nuevo y la extensión actual dejará de funcionar hasta que pegues el nuevo.\n\n¿Seguir?"
      : "Se generará el código para pegar en la extensión.\n\n¿Seguir?";
    if (!confirm(aviso)) return;
    M.api("/api/evento/admin/whatsapp/vincular", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId() })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo vincular", true); return; }
      $("wa-codigo-servidor").value = r.datos.servidor;
      $("wa-codigo-valor").value = r.datos.codigo;
      $("wa-codigo").classList.remove("hidden");
      cargar();
    });
  });

  $("wa-copiar-codigo").addEventListener("click", function () {
    copiar($("wa-codigo-valor").value, "Código copiado. Pégalo en la extensión.");
  });

  $("wa-ocultar-codigo").addEventListener("click", function () {
    $("wa-codigo-valor").value = "";
    $("wa-codigo").classList.add("hidden");
  });

  $("wa-desvincular").addEventListener("click", function () {
    if (!confirm("La extensión dejará de poder publicar hasta que la vuelvas a vincular.\n\n¿Desvincular?")) return;
    M.api("/api/evento/admin/whatsapp/vincular?evento_id=" + encodeURIComponent(eventoId()), { method: "DELETE" }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo desvincular", true); return; }
      M.avisar("Extensión desvinculada.");
      cargar();
    });
  });

  // ---------------------------------------------------------------------
  //  Avisos
  // ---------------------------------------------------------------------
  $("wa-aviso").addEventListener("click", function () {
    var texto = $("wa-aviso-texto").value.trim();
    if (!texto) { M.avisar("Escribe el aviso", true); return; }
    M.api("/api/evento/admin/whatsapp", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId(), accion: "aviso", texto: texto })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo encolar", true); return; }
      $("wa-aviso-texto").value = "";
      M.avisar(r.datos.silenciado ? "Aviso guardado (modo silencioso)." : "Aviso en cola.");
      cargar();
    });
  });

  $("wa-aviso-tiempo").addEventListener("click", function () {
    M.api("/api/evento/admin/whatsapp", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId(), accion: "aviso_tiempo" })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo encolar", true); return; }
      M.avisar("En cola: " + r.datos.texto);
      cargar();
    });
  });

  // ---------------------------------------------------------------------
  //  Pintado
  // ---------------------------------------------------------------------
  function pintar() {
    if (!datos) return;
    var a = datos.ajustes;
    $("wa-activo").checked = a.activo;
    $("wa-silencioso").checked = a.silencioso;
    $("wa-quiz").checked = a.avisar_quiz !== false;
    var t = a.avisos_tiempo || { activo: true, cada: 10, ultimos: 5 };
    $("wa-tiempo").checked = t.activo;
    $("wa-tiempo-opciones").classList.toggle("hidden", !t.activo);
    // El sondeo repinta cada 20 s: no pisar lo que se esta escribiendo.
    if (document.activeElement !== $("wa-tiempo-cada")) $("wa-tiempo-cada").value = t.cada;
    if (document.activeElement !== $("wa-tiempo-ultimos")) $("wa-tiempo-ultimos").value = t.ultimos;

    var e = datos.extension;
    var caja = $("wa-extension");
    var clase = "aviso";
    var texto;
    if (!e.vinculada) {
      texto = "La extensión no está vinculada. Pulsa «Vincular extensión» y pega el código en ella.";
    } else if (!e.conectada) {
      clase = "aviso err";
      texto = "Vinculada, pero no da señales" + (e.visto_hace_segundos != null ? " desde hace " + minutos(e.visto_hace_segundos) : "") + ". ¿Está Chrome abierto con la extensión?";
    } else if (e.whatsapp === "listo") {
      clase = "aviso";
      texto = "Conectada y lista · grupo «" + (e.grupo || "?") + "» · modo " + (e.modo === "manual" ? "yo pulso Enviar" : "automático");
    } else {
      clase = "aviso err";
      texto = "Conectada, pero no puede publicar: " + (e.detalle || e.whatsapp || "estado desconocido");
    }
    caja.className = clase;
    caja.textContent = texto;
    $("wa-desvincular").classList.toggle("hidden", !e.vinculada);
    $("wa-vincular").textContent = e.vinculada ? "Generar código nuevo" : "Vincular extensión";
    pintarDescarga(datos.descarga, e);

    var c = datos.cuentas || {};
    var partes = [];
    if (c.pendiente) partes.push(c.pendiente + " en cola");
    if (c.fallido) partes.push(c.fallido + " fallidos");
    if (c.silenciado) partes.push(c.silenciado + " silenciados");
    if (c.enviado) partes.push(c.enviado + " enviados");
    $("wa-cuentas").textContent = partes.join(" · ");

    pintarCola(datos.mensajes || []);
  }

  function minutos(segundos) {
    return segundos < 90 ? segundos + " s" : Math.round(segundos / 60) + " min";
  }

  // Descarga para otro portatil, y aviso si la extension conectada es mas
  // antigua que la que ofrece la web.
  function pintarDescarga(d, e) {
    var aviso = $("wa-version");
    if (!d) { aviso.classList.add("hidden"); return; }
    $("wa-descargar").setAttribute("href", d.url);
    $("wa-descargar").setAttribute("download", d.nombre);
    $("wa-descarga-info").textContent = "versión " + d.version + " · " + Math.max(1, Math.round(d.bytes / 1024)) + " KB";
    var vieja = Boolean(e && e.vinculada && e.conectada && /^\d+(\.\d+)*$/.test(e.version || "") &&
      compararVersiones(e.version, d.version) < 0);
    aviso.textContent = vieja
      ? "La extensión conectada es la " + e.version + " y ya hay una más nueva (" + d.version + "). Descárgala abajo, copia sus ficheros dentro de la carpeta de la extensión, pulsa recargar en chrome://extensions y recarga WhatsApp Web."
      : "";
    aviso.classList.toggle("hidden", !vieja);
  }

  function compararVersiones(a, b) {
    var pa = String(a).split(".").map(Number);
    var pb = String(b).split(".").map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || 0;
      var y = pb[i] || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }

  function pintarCola(mensajes) {
    var cont = $("wa-cola");
    cont.textContent = "";
    if (mensajes.length === 0) {
      var vacio = document.createElement("p");
      vacio.className = "muted";
      vacio.textContent = "Sin mensajes todavía.";
      cont.appendChild(vacio);
      return;
    }

    mensajes.forEach(function (m) {
      var et = ETIQUETAS[m.estado] || ["", m.estado];
      var fila = document.createElement("div");
      fila.className = "mesa " + (m.estado === "enviado" ? "confirmada" : m.estado === "fallido" ? "disputa" : m.estado === "pendiente" || m.estado === "reclamado" ? "esperando_confirmacion" : "bye");

      var cab = document.createElement("div");
      cab.className = "mesa__cab";
      var hora = document.createElement("span");
      hora.className = "muted";
      hora.textContent = horaLocal(m.enviado_en || m.creado_en);
      var pill = document.createElement("span");
      pill.className = "pill " + et[0];
      pill.textContent = et[1];
      cab.appendChild(hora);
      if (m.con_imagen) {
        // Un retrato: el texto es su pie de foto. "Copiar" no lleva la imagen.
        var conImagen = document.createElement("span");
        conImagen.className = "pill";
        conImagen.textContent = "con imagen";
        cab.appendChild(conImagen);
      }
      cab.appendChild(pill);
      fila.appendChild(cab);

      var cuerpo = document.createElement("div");
      cuerpo.style.whiteSpace = "pre-wrap";
      cuerpo.style.margin = "0.35rem 0";
      cuerpo.textContent = m.texto;
      fila.appendChild(cuerpo);

      if (m.error) {
        var err = document.createElement("div");
        err.className = "muted";
        err.textContent = m.error;
        fila.appendChild(err);
      }

      var acciones = document.createElement("div");
      acciones.className = "row";
      boton(acciones, "Copiar", "ghost", function () { copiar(m.texto, "Mensaje copiado."); });
      if (navigator.share && m.estado !== "enviado") {
        boton(acciones, "Compartir", "ghost", function () {
          navigator.share({ text: m.texto }).catch(function () {});
        });
      }
      if (m.estado === "fallido") {
        boton(acciones, "Reenviar", "", function () {
          if (!confirm("Antes de reenviarlo, mira en el grupo si ya salió: podría duplicarse.\n\n¿Reenviar?")) return;
          accion(m.id, "reenviar", "Vuelve a la cola.");
        });
      }
      if (m.estado === "silenciado" || m.estado === "cancelado") {
        boton(acciones, "Enviar", "", function () { accion(m.id, "reenviar", "En cola."); });
      }
      if (m.estado === "pendiente" || m.estado === "silenciado" || m.estado === "fallido") {
        boton(acciones, "Cancelar", "ghost", function () { accion(m.id, "cancelar", "Cancelado."); });
      }
      if (m.estado !== "enviado" && m.estado !== "reclamado") {
        boton(acciones, "Ya lo envié a mano", "ghost", function () { accion(m.id, "marcar_enviado", "Marcado como enviado."); });
      }
      fila.appendChild(acciones);
      cont.appendChild(fila);
    });
  }

  function boton(contenedor, texto, clase, alPulsar) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "mini " + clase;
    b.textContent = texto;
    b.addEventListener("click", alPulsar);
    contenedor.appendChild(b);
  }

  function accion(id, nombre, textoOk) {
    M.api("/api/evento/admin/whatsapp/" + encodeURIComponent(id), {
      method: "POST",
      body: JSON.stringify({ accion: nombre })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo completar", true); return; }
      M.avisar(textoOk);
      cargar();
    });
  }

  function copiar(texto, textoOk) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function () { M.avisar(textoOk); }, function () { prompt("Copia el texto:", texto); });
    } else {
      prompt("Copia el texto:", texto);
    }
  }

  function horaLocal(fechaUtc) {
    if (!fechaUtc) return "";
    var d = new Date(String(fechaUtc).replace(" ", "T") + "Z");
    return isNaN(d) ? "" : d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  }
})();
