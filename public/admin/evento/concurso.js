// Pestana Concurso de la mesa de control.
//
// Activa el concurso de mazo original y fija su fecha limite, ensena a la
// organizacion los mazos presentados con sus fotos (privadas: no salen de
// aqui) y recoge el voto de cada organizador. El voto va con su nombre, que se
// recuerda en este navegador.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var datos = null;
  var sondeo = null;
  var miniaturas = {}; // por id de foto: no se piden en cada sondeo
  var CLAVE_VOTANTE = "oraculo.concurso.votante";

  try { $("cz-votante").value = localStorage.getItem(CLAVE_VOTANTE) || ""; } catch (e) {}
  $("cz-votante").addEventListener("change", function () {
    try { localStorage.setItem(CLAVE_VOTANTE, votante()); } catch (e) {}
    pintar();
  });

  function votante() { return $("cz-votante").value.trim(); }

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
    if (ev.detail !== "concurso") return;
    cargar(true);
    sondeo = setInterval(function () { if (!document.hidden) cargar(false); }, 30000);
  });

  function cargar(conConfig) {
    var id = eventoId();
    if (!id) return Promise.resolve();
    return M.api("/api/evento/admin/concurso?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cargar el concurso", true); return; }
      datos = r.datos;
      if (conConfig) pintarConfig();
      pintar();
    });
  }

  function enviar(cuerpo) {
    return M.api("/api/evento/admin/concurso", {
      method: "POST",
      body: JSON.stringify(Object.assign({ evento_id: eventoId() }, cuerpo))
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo guardar", true); return r; }
      datos = r.datos;
      pintar();
      return r;
    });
  }

  // ---------- Configuracion ----------
  // El campo datetime-local va en hora de Madrid; al servidor se manda en UTC.
  function pintarConfig() {
    var c = datos && datos.config;
    $("cz-activo").checked = Boolean(c && c.activo);
    $("cz-limite").value = c && c.limite ? aLocalMadrid(c.limite) : "";
  }

  $("cz-guardar").addEventListener("click", function () {
    var local = $("cz-limite").value;
    var activo = $("cz-activo").checked;
    if (activo && !local) { M.avisar("Pon una fecha límite.", true); return; }
    enviar({ accion: "configurar", activo: activo, limite: local ? deLocalMadrid(local) : null }).then(function (r) {
      if (r.ok) { M.avisar(activo ? "Concurso activo: ya sale en la pantalla de cada jugador." : "Concurso desactivado: los jugadores ya no lo ven."); pintarConfig(); }
    });
  });

  // Desfase de Madrid respecto a UTC en ese instante (cambia con el horario de verano).
  function desfaseMadrid(fecha) {
    var partes = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(fecha);
    var v = {};
    partes.forEach(function (p) { v[p.type] = p.value; });
    return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute, +v.second) - fecha.getTime();
  }

  function aLocalMadrid(iso) {
    var d = new Date(iso);
    return new Date(d.getTime() + desfaseMadrid(d)).toISOString().slice(0, 16);
  }

  function deLocalMadrid(local) {
    var comoUtc = new Date(local + ":00Z");
    return new Date(comoUtc.getTime() - desfaseMadrid(comoUtc)).toISOString();
  }

  function fechaBonita(iso) {
    return new Date(iso).toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
  }

  // ---------- Galeria y votos ----------
  function pintar() {
    if (!datos || !datos.evento) return;
    var c = datos.config;
    var aviso = $("cz-estado");
    if (!c || !c.activo) aviso.textContent = "El concurso no está activo: los jugadores no lo ven.";
    else if (datos.abierto) aviso.textContent = "Abierto hasta el " + (c.limite ? fechaBonita(c.limite) : "(sin fecha límite)") + ". Los jugadores pueden apuntarse y subir fotos.";
    else aviso.textContent = "Plazo terminado el " + fechaBonita(c.limite) + ". Ya no se admiten cambios: es el momento de votar.";

    var mazos = (datos.mazos || []).slice().sort(function (a, b) { return b.votos.length - a.votos.length; });
    var conFotos = mazos.filter(function (m) { return m.fotos.length; }).length;
    var yo = votante();
    var miVoto = (datos.votos || []).filter(function (v) { return v.votante === yo; })[0];
    $("cz-recuento").textContent = mazos.length + " mazos (" + conFotos + " con fotos) · " + (datos.votos || []).length + " votos" + (miVoto ? " · ya has votado" : "");

    var cont = $("cz-lista");
    cont.textContent = "";
    if (!mazos.length) { cont.appendChild(el("p", "muted", "Todavía no se ha apuntado nadie.")); return; }
    mazos.forEach(function (m) { cont.appendChild(ficha(m, miVoto)); });
  }

  function ficha(m, miVoto) {
    var mio = miVoto && miVoto.participante_id === m.participante_id;
    var caja = el("div", "rt-ficha cz-ficha" + (mio ? " votado" : ""));
    var cab = el("div", "row");
    cab.style.justifyContent = "space-between";
    cab.appendChild(el("strong", null, m.nombre_mazo || "(sin nombre)"));
    cab.appendChild(el("span", "pill " + (m.votos.length ? "ok" : "info"), m.votos.length + (m.votos.length === 1 ? " voto" : " votos")));
    caja.appendChild(cab);
    caja.appendChild(el("div", "muted", m.alias ? m.nombre + " (" + m.alias + ")" : m.nombre));

    if (m.fotos.length) {
      var rejilla = el("div", "cz-fotos");
      m.fotos.forEach(function (f) {
        var img = document.createElement("img");
        img.alt = "Mazo de " + m.nombre;
        img.addEventListener("click", function () { if (img.src) ampliar(img.src); });
        rejilla.appendChild(img);
        miniatura(f.id).then(function (url) { if (url) img.src = url; });
      });
      caja.appendChild(rejilla);
    } else {
      caja.appendChild(el("div", "muted", "Sin fotos todavía."));
    }
    if (m.votos.length) caja.appendChild(el("div", "muted", "Votos: " + m.votos.join(", ")));

    var acciones = el("div", "row");
    var b = el("button", "mini" + (mio ? " ghost" : ""), mio ? "Quitar mi voto" : "Votar este mazo");
    b.type = "button";
    b.addEventListener("click", function () {
      var quien = votante();
      if (!quien) { M.avisar("Escribe primero tu nombre para votar.", true); $("cz-votante").focus(); return; }
      try { localStorage.setItem(CLAVE_VOTANTE, quien); } catch (e) {}
      enviar(mio ? { accion: "quitar_voto", votante: quien } : { accion: "votar", votante: quien, participante_id: m.participante_id });
    });
    acciones.appendChild(b);
    caja.appendChild(acciones);
    return caja;
  }

  function ampliar(src) {
    var visor = el("div", "cz-visor");
    var img = document.createElement("img");
    img.src = src;
    visor.appendChild(img);
    visor.addEventListener("click", function () { visor.remove(); });
    document.body.appendChild(visor);
  }

  function miniatura(id) {
    if (miniaturas[id]) return Promise.resolve(miniaturas[id]);
    return fetch("/api/evento/admin/concurso/imagen?evento_id=" + encodeURIComponent(eventoId()) + "&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" })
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
})();
