// Pestana Mazos de la mesa de control.
//
// Ensena las fotos de los mazos que han subido los jugadores, deja ocultar las
// que no deban publicarse y, con el evento terminado, las pasa a la galeria de
// la web del club (por lotes, repitiendo hasta que no queda ninguna).

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var datos = null;
  var sondeo = null;
  var publicando = false;
  // Miniaturas ya descargadas, por id de foto: no se piden en cada sondeo.
  var miniaturas = {};

  var ESTADOS = {
    pendiente: ["info", "pendiente"],
    oculta: ["warn", "oculta"],
    publicada: ["ok", "en la galería"]
  };

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  document.addEventListener("mesa:evento", function () {
    clearInterval(sondeo);
    datos = null;
    Object.keys(miniaturas).forEach(function (k) { URL.revokeObjectURL(miniaturas[k]); });
    miniaturas = {};
  });

  document.addEventListener("mesa:pestana", function (ev) {
    clearInterval(sondeo);
    if (ev.detail !== "mazos") return;
    cargar();
    sondeo = setInterval(function () { if (!document.hidden && !publicando) cargar(); }, 30000);
  });

  function cargar() {
    var id = eventoId();
    if (!id) return Promise.resolve();
    return M.api("/api/evento/admin/mazos?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudieron cargar las fotos", true); return; }
      datos = r.datos;
      pintar();
    });
  }

  function enviar(cuerpo) {
    return M.api("/api/evento/admin/mazos", {
      method: "POST",
      body: JSON.stringify(Object.assign({ evento_id: eventoId() }, cuerpo))
    });
  }

  function pintar() {
    if (!datos || !datos.evento) return;
    var c = datos.cuentas || {};
    $("mz-cuentas").textContent = (c.pendiente || 0) + " pendientes · " + (c.oculta || 0) + " ocultas · " + (c.publicada || 0) + " en la galería";

    var aviso = $("mz-estado");
    if (!datos.terminado) {
      aviso.textContent = "El evento sigue en marcha. Cuando termine podrás pasar las fotos a la galería de la web.";
    } else if (c.pendiente) {
      aviso.textContent = "Evento terminado: revisa las fotos y pulsa «Pasar a la galería de la web».";
    } else if (datos.galeria) {
      aviso.textContent = "Todas las fotos publicadas están en la galería «" + datos.galeria.title + "»" + (datos.galeria.published ? "." : " (oculta en la web: publícala desde el panel de la web).");
    } else {
      aviso.textContent = "No hay fotos pendientes de publicar.";
    }
    $("mz-publicar").disabled = publicando || !datos.terminado || !c.pendiente;

    var cont = $("mz-lista");
    cont.textContent = "";
    var fotos = datos.fotos || [];
    if (fotos.length === 0) {
      cont.appendChild(el("p", "muted", "Todavía nadie ha subido fotos de su mazo."));
      return;
    }
    fotos.forEach(function (f) { cont.appendChild(ficha(f)); });
  }

  function ficha(f) {
    var caja = el("div", "rt-ficha");
    var img = document.createElement("img");
    img.className = "rt-imagen";
    img.alt = "Mazo de " + f.nombre;
    caja.appendChild(img);
    miniatura(f.id).then(function (url) { if (url) img.src = url; });

    var cab = el("div", "row");
    cab.style.justifyContent = "space-between";
    cab.appendChild(el("strong", null, f.alias ? f.nombre + " (" + f.alias + ")" : f.nombre));
    var et = ESTADOS[f.estado] || ["", f.estado];
    cab.appendChild(el("span", "pill " + et[0], et[1]));
    caja.appendChild(cab);
    if (f.pie) caja.appendChild(el("div", "muted", f.pie));

    if (f.estado !== "publicada") {
      var acciones = el("div", "row");
      var ocultar = f.estado === "pendiente";
      boton(acciones, ocultar ? "Ocultar" : "Volver a mostrar", "mini ghost", function () {
        enviar({ accion: ocultar ? "ocultar" : "mostrar", id: f.id }).then(function (r) {
          if (!r.ok) M.avisar(r.datos.error || "No se pudo cambiar", true);
          cargar();
        });
      });
      caja.appendChild(acciones);
    }
    return caja;
  }

  // Publica por lotes hasta que no quede ninguna (o un lote no avance).
  $("mz-publicar").addEventListener("click", function () {
    var n = datos && datos.cuentas ? datos.cuentas.pendiente || 0 : 0;
    if (!confirm("Se publicarán " + n + " fotos en la galería de la web del club, con el nombre de cada jugador.\n\n¿Seguir?")) return;
    publicando = true;
    $("mz-publicar").disabled = true;
    var total = 0;
    (function lote() {
      enviar({ accion: "publicar" }).then(function (r) {
        if (!r.ok) { terminar(r.datos.error || "No se pudieron publicar", true); return; }
        total += r.datos.publicadas || 0;
        if (r.datos.restantes > 0 && r.datos.publicadas > 0) {
          $("mz-estado").textContent = "Publicando… " + total + " de " + n;
          lote();
          return;
        }
        terminar(r.datos.restantes > 0
          ? total + " fotos publicadas; " + r.datos.restantes + " no se pudieron pasar. Vuelve a intentarlo."
          : total + " fotos publicadas en la galería de la web.", r.datos.restantes > 0);
      });
    })();
    function terminar(texto, esError) {
      publicando = false;
      M.avisar(texto, esError);
      cargar();
    }
  });

  function miniatura(id) {
    if (miniaturas[id]) return Promise.resolve(miniaturas[id]);
    return fetch("/api/evento/admin/mazos/imagen?evento_id=" + encodeURIComponent(eventoId()) + "&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.blob() : null; })
      .then(function (blob) {
        if (!blob) return null;
        miniaturas[id] = URL.createObjectURL(blob);
        return miniaturas[id];
      }, function () { return null; });
  }

  function el(etiqueta, clase, texto) {
    var nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto != null) nodo.textContent = texto;
    return nodo;
  }

  function boton(cont, texto, clase, fn) {
    var b = el("button", clase, texto);
    b.type = "button";
    b.addEventListener("click", fn);
    cont.appendChild(b);
  }
})();
