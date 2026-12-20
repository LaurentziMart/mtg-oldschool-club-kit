// Pestana Notificaciones de la mesa de control.
//
// Cuantos jugadores tienen activadas las notificaciones push (y quienes), el
// interruptor de los avisos automaticos del torneo y un formulario para mandar
// un aviso libre a todos. Los avisos automaticos salen solos desde el servidor
// (functions/_lib/evento/notificaciones.js).

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var datos = null;
  var sondeo = null;
  var IDIOMAS = { es: "español", en: "inglés", da: "danés" };

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  document.addEventListener("mesa:evento", function () {
    clearInterval(sondeo);
    datos = null;
  });

  document.addEventListener("mesa:pestana", function (ev) {
    clearInterval(sondeo);
    if (ev.detail !== "notificaciones") return;
    cargar();
    sondeo = setInterval(function () { if (!document.hidden) cargar(); }, 30000);
  });

  function cargar() {
    var id = eventoId();
    if (!id) return Promise.resolve();
    return M.api("/api/evento/admin/notificaciones?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudieron cargar las notificaciones", true); return; }
      datos = r.datos;
      pintar();
    });
  }

  function enviar(cuerpo) {
    return M.api("/api/evento/admin/notificaciones", {
      method: "POST",
      body: JSON.stringify(Object.assign({ evento_id: eventoId() }, cuerpo))
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo enviar", true); return r; }
      datos = r.datos;
      pintar();
      return r;
    });
  }

  function celda(fila, texto, clase) {
    var td = document.createElement("td");
    td.textContent = texto;
    if (clase) td.className = clase;
    fila.appendChild(td);
  }

  function pintar() {
    if (!datos || !datos.evento) return;
    var estado = $("nt-estado");
    if (!datos.configurado) {
      estado.className = "aviso err";
      estado.textContent = "El servidor no tiene las claves VAPID: las notificaciones están apagadas. Mira docs/EVENTO_SHANDALAR.md (sección Notificaciones) para configurarlas.";
    } else {
      estado.className = "aviso";
      estado.textContent = datos.suscritos + " de " + datos.total_jugadores + " jugadores tienen las notificaciones activadas" +
        (datos.dispositivos > datos.suscritos ? " (" + datos.dispositivos + " dispositivos)." : ".");
    }
    $("nt-automaticas").checked = datos.automaticas !== false;
    $("nt-automaticas").disabled = !datos.configurado;
    $("nt-enviar").disabled = !datos.configurado || datos.suscritos === 0;

    var cuerpo = $("nt-tabla").querySelector("tbody");
    cuerpo.innerHTML = "";
    if (!datos.jugadores.length) {
      var vacia = document.createElement("tr");
      celda(vacia, "Nadie las ha activado todavía.", "muted");
      cuerpo.appendChild(vacia);
      return;
    }
    datos.jugadores.forEach(function (j) {
      var fila = document.createElement("tr");
      celda(fila, j.alias ? j.nombre + " (" + j.alias + ")" : j.nombre);
      celda(fila, j.idiomas.map(function (i) { return IDIOMAS[i] || i; }).join(", "), "muted");
      celda(fila, j.dispositivos > 1 ? j.dispositivos + " dispositivos" : "1 dispositivo", "muted");
      celda(fila, j.con_fallos ? "falla la entrega" : (j.ultimo_envio ? "último aviso " + j.ultimo_envio.slice(11, 16) + " UTC" : ""), "muted");
      cuerpo.appendChild(fila);
    });
  }

  $("nt-automaticas").addEventListener("change", function () {
    var activas = $("nt-automaticas").checked;
    enviar({ accion: "automaticas", activas: activas }).then(function (r) {
      if (r.ok) M.avisar(activas ? "Avisos automáticos activados." : "Avisos automáticos desactivados: solo saldrán los que mandes desde aquí.");
    });
  });

  $("nt-enviar").addEventListener("click", function () {
    var texto = $("nt-texto").value.trim();
    if (!texto) { M.avisar("Escribe el texto del aviso.", true); return; }
    var boton = $("nt-enviar");
    boton.disabled = true;
    enviar({ accion: "enviar", titulo: $("nt-titulo").value.trim(), texto: texto }).then(function (r) {
      boton.disabled = false;
      if (!r.ok) return;
      var res = r.datos.resultado || {};
      $("nt-texto").value = "";
      M.avisar("Enviada a " + (res.enviados || 0) + " dispositivo(s)" + (res.fallidos ? ", " + res.fallidos + " con fallo" : "") + (res.borrados ? ", " + res.borrados + " ya no existían" : "") + ".", Boolean(res.fallidos));
    });
  });
})();
