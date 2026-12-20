// Pestana Quiz de la mesa de control.
//
// Abre o cierra el quiz, ensena quien lo ha hecho (aciertos, tiempo, nivel y
// personaje), permite reabrir un intento y genera enigmas de ejemplo con su
// solucion para ver que tipo de preguntas salen.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { var d = document.createElement("div"); d.textContent = s == null ? "" : s; return d.innerHTML; };
  var datos = null;
  var sondeo = null;

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  document.addEventListener("mesa:evento", function () {
    clearInterval(sondeo);
    datos = null;
    $("qz-ejemplo").classList.add("hidden");
  });

  // Solo se consulta con la pestana abierta.
  document.addEventListener("mesa:pestana", function (ev) {
    clearInterval(sondeo);
    if (ev.detail !== "quiz") return;
    cargar(false);
    sondeo = setInterval(function () { if (!document.hidden) cargar(false); }, 30000);
  });

  function cargar(conMuestra) {
    var id = eventoId();
    if (!id) return;
    M.api("/api/evento/admin/quiz?evento_id=" + encodeURIComponent(id) + (conMuestra ? "&muestra=1" : "")).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cargar el quiz", true); return; }
      datos = r.datos;
      pintar();
      if (conMuestra) pintarMuestra(r.datos.muestra || []);
    });
  }

  $("qz-abierto").addEventListener("change", function () {
    var abierto = $("qz-abierto").checked;
    M.api("/api/evento/admin/quiz", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId(), accion: "ajustes", abierto: abierto })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo guardar", true); cargar(false); return; }
      M.avisar(abierto ? "Quiz abierto: los jugadores ya pueden hacerlo." : "Quiz cerrado: nadie puede empezarlo.");
      cargar(false);
    });
  });

  $("qz-muestra").addEventListener("click", function () { cargar(true); });

  function formatoTiempo(ms) {
    if (ms == null || isNaN(ms)) return "-";
    var total = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0") + "," + Math.floor((ms % 1000) / 100);
  }

  function pintar() {
    $("qz-abierto").checked = datos.abierto;
    $("qz-espera").classList.toggle("hidden", !(datos.abierto && datos.espera_inicio));
    var jugadores = datos.jugadores || [];
    var terminados = jugadores.filter(function (j) { return j.estado === "terminado"; }).length;
    var aMedias = jugadores.filter(function (j) { return j.estado === "en_curso"; }).length;
    $("qz-cuenta").textContent = terminados + " de " + jugadores.length + " terminados" + (aMedias ? " · " + aMedias + " a medias" : "");
    pintarTabla(jugadores);
    pintarNiveles(datos.niveles || []);
  }

  // Mas aciertos primero y, a igualdad, menos tiempo.
  function ordenar(jugadores) {
    var peso = { terminado: 2, en_curso: 1, sin_empezar: 0 };
    return jugadores.slice().sort(function (a, b) {
      if (peso[a.estado] !== peso[b.estado]) return peso[b.estado] - peso[a.estado];
      if (a.estado === "terminado") {
        if (a.aciertos !== b.aciertos) return b.aciertos - a.aciertos;
        return a.duracion_ms - b.duracion_ms;
      }
      return (a.alias || a.nombre).localeCompare(b.alias || b.nombre, "es");
    });
  }

  function pintarTabla(jugadores) {
    var t = $("qz-tabla");
    if (jugadores.length === 0) {
      t.innerHTML = '<tbody><tr><td class="muted">Todavía no hay nadie inscrito.</td></tr></tbody>';
      return;
    }
    var puesto = 0;
    t.innerHTML =
      "<thead><tr><th class='num'>#</th><th>Jugador</th><th class='num'>Aciertos</th><th class='num'>Tiempo</th><th>Personaje</th><th></th></tr></thead><tbody>" +
      ordenar(jugadores).map(function (j) {
        var terminado = j.estado === "terminado";
        if (terminado) puesto++;
        var aciertos = terminado ? j.aciertos + "/" + j.total
          : j.estado === "en_curso" ? '<span class="pill warn">a medias ' + j.respondidas + "/" + j.total + "</span>"
          : '<span class="muted">sin empezar</span>';
        var personaje = j.personaje
          ? (j.personaje_arte ? '<img class="qz-arte" src="' + esc(j.personaje_arte) + '" alt="" referrerpolicy="no-referrer">' : "") +
            esc(j.personaje) + (j.nivel ? ' <span class="muted">· ' + esc(j.nivel) + "</span>" : "")
          : (j.nivel ? esc(j.nivel) : "");
        var accion = j.estado === "sin_empezar" ? ""
          : '<button type="button" class="mini ghost" data-reabrir="' + esc(j.id) + '">Reabrir</button>';
        return "<tr>" +
          "<td class='num'>" + (terminado ? puesto : "") + "</td>" +
          "<td>" + esc(j.alias || j.nombre) + "</td>" +
          "<td class='num'>" + aciertos + "</td>" +
          "<td class='num'>" + (terminado ? formatoTiempo(j.duracion_ms) : "") + "</td>" +
          "<td>" + personaje + "</td>" +
          "<td>" + accion + "</td>" +
        "</tr>";
      }).join("") + "</tbody>";

    Array.prototype.forEach.call(t.querySelectorAll("[data-reabrir]"), function (b) {
      b.addEventListener("click", function () {
        var j = jugadores.filter(function (x) { return x.id === b.getAttribute("data-reabrir"); })[0];
        if (!j) return;
        var detalle = j.estado === "terminado"
          ? " (" + j.aciertos + "/" + j.total + (j.personaje ? ", " + j.personaje : "") + ")"
          : " (a medias)";
        if (!confirm("Se anulará el quiz de " + (j.alias || j.nombre) + detalle + " y podrá repetirlo con enigmas nuevos. Quedará anotado en la auditoría.\n\n¿Seguir?")) return;
        M.api("/api/evento/admin/quiz", {
          method: "POST",
          body: JSON.stringify({ evento_id: eventoId(), accion: "reabrir", participante_id: j.id })
        }).then(function (r) {
          if (!r.ok) { M.avisar(r.datos.error || "No se pudo reabrir", true); return; }
          M.avisar("Quiz reabierto: " + (j.alias || j.nombre) + " puede volver a hacerlo.");
          cargar(false);
        });
      });
    });
  }

  function pintarNiveles(niveles) {
    $("qz-niveles").innerHTML = niveles.map(function (n) {
      var rango = n.aciertos_min === n.aciertos_max ? n.aciertos_min : n.aciertos_min + "–" + n.aciertos_max;
      return '<div class="qz-nivel"><strong>' + esc(n.nombre) + '</strong> <span class="muted">· ' + rango + " aciertos</span>" +
        '<div class="qz-personajes">' + (n.personajes || []).map(function (p) {
          return "<span>" + (p.arte ? '<img class="qz-arte" src="' + esc(p.arte) + '" alt="" referrerpolicy="no-referrer">' : "") +
            esc(p.nombre) + (p.habilitado ? "" : ' <span class="pill">desactivado</span>') + "</span>";
        }).join("") + "</div></div>";
    }).join("");
  }

  function pintarMuestra(enigmas) {
    var caja = $("qz-ejemplo");
    caja.classList.remove("hidden");
    caja.innerHTML =
      '<p class="muted" style="margin:0 0 0.5rem">Ejemplo generado ahora mismo (no se guarda). En verde, la correcta. Cada jugador recibe otros diez al azar con la misma escala: uno sencillo, cuatro normales y cinco en escalada hasta dos «Legendario», de cartas que casi nadie juega hoy.</p>' +
      '<ol class="qz-muestra">' + enigmas.map(function (e) {
        var clase = e.nivel >= 5 ? "err" : e.nivel >= 4 ? "warn" : e.nivel >= 3 ? "info" : "";
        // La ilustracion y la cita, como las ve el jugador en el movil.
        var arte = e.carta && e.carta.arte
          ? '<img class="qz-muestra-arte" src="' + esc(e.carta.arte) + '" alt="" referrerpolicy="no-referrer" loading="lazy">' : "";
        var cita = e.cita ? '<blockquote class="qz-muestra-cita">' + esc(e.cita) + "</blockquote>" : "";
        return "<li>" + arte + "<div><span class='pill " + clase + "'>" + esc(e.nivel_nombre || "") + "</span> " + esc(e.enunciado) + "</div>" + cita + "<div class='ops'>" + e.opciones.map(function (o) {
          return '<span class="' + (o.correcta ? "ok" : "") + '">' + (o.correcta ? "✓ " : "") + esc(o.texto) + "</span>";
        }).join("") + "</div></li>";
      }).join("") + "</ol>";
  }
})();
