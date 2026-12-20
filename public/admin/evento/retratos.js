// Pestana Retratos de la mesa de control.
//
// Vincula el generador de retratos del portatil (agente-retratos/), dice si
// esta conectado y si ComfyUI tiene los modelos, y ensena el retrato de cada
// jugador con sus acciones: regenerar y enviar al grupo.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var datos = null;
  var sondeo = null;
  // Miniaturas ya descargadas, por id de retrato: no se piden en cada sondeo.
  var miniaturas = {};
  // Envio en bloque por la hoja de compartir del movil (mas abajo). Diez es lo
  // que admite Chrome en Android: con mas, share() falla con "Permission
  // denied" y no se entera nadie de por que.
  var TANDA = 10;
  var lote = null;
  var preparando = false;

  var ESTADOS = {
    pendiente: ["info", "en cola"],
    generando: ["warn", "pintando"],
    lista: ["ok", "listo"],
    fallida: ["err", "falló"]
  };
  var PUBLICACION = {
    pendiente: "en la cola de WhatsApp",
    reclamado: "enviándose a WhatsApp",
    enviado: "publicado en el grupo",
    fallido: "WhatsApp falló (míralo en la pestaña WhatsApp)",
    silenciado: "guardado en modo silencioso",
    cancelado: "publicación cancelada"
  };

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  document.addEventListener("mesa:evento", function () {
    clearInterval(sondeo);
    datos = null;
    Object.keys(miniaturas).forEach(function (k) { URL.revokeObjectURL(miniaturas[k].url); });
    miniaturas = {};
    lote = null;
    preparando = false;
  });

  document.addEventListener("mesa:pestana", function (ev) {
    clearInterval(sondeo);
    if (ev.detail !== "retratos") return;
    cargar();
    sondeo = setInterval(function () { if (!document.hidden && !mirando()) cargar(); }, 30000);
  });

  // Repintar la lista borra y rehace cada ficha, asi que se lleva por delante
  // la galeria que estuviera desplegada y la posicion de la pagina. Mientras
  // el organizador esta mirando un retrato, el sondeo espera.
  function mirando() {
    return preparando ||
      !!document.querySelector(".rt-visor") ||
      !!document.querySelector("#rt-lista .rt-galeria:not(.hidden)");
  }

  function cargar() {
    var id = eventoId();
    if (!id) return;
    M.api("/api/evento/admin/retratos?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudieron cargar los retratos", true); return; }
      datos = r.datos;
      pintar();
    });
  }

  function enviar(cuerpo, textoOk) {
    return M.api("/api/evento/admin/retratos", {
      method: "POST",
      body: JSON.stringify(Object.assign({ evento_id: eventoId() }, cuerpo))
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo hacer", true); cargar(); return r; }
      if (textoOk) M.avisar(typeof textoOk === "function" ? textoOk(r.datos) : textoOk);
      cargar();
      return r;
    });
  }

  // ---------------------------------------------------------------------
  //  Ajustes y vinculacion
  // ---------------------------------------------------------------------
  [
    ["rt-activos", "activos", "Se pintará el retrato de cada jugador al terminar el quiz.", "No se pedirán retratos nuevos."],
    ["rt-whatsapp", "whatsapp", "Los retratos saldrán en el grupo (de quien lo acepte).", "Los retratos no saldrán en el grupo."],
    ["rt-revision", "revision", "Los retratos esperarán a que los envíes tú.", "Los retratos saldrán solos al grupo."]
  ].forEach(function (a) {
    $(a[0]).addEventListener("change", function () {
      var si = $(a[0]).checked;
      var cuerpo = { accion: "ajustes" };
      cuerpo[a[1]] = si;
      enviar(cuerpo, si ? a[2] : a[3]);
    });
  });

  $("rt-pedir").addEventListener("click", function () {
    enviar({ accion: "pedir_pendientes" }, function (d) {
      return d.pedidos ? "Pedidos " + d.pedidos + " retratos." : "No faltaba ninguno: hace falta foto con consentimiento y el quiz terminado.";
    });
  });

  // Pide por adelantado el retrato de cada personaje para quien ya tiene foto.
  // Va por lotes para no cargar al servidor: se repite hasta que no quedan.
  $("rt-pregenerar").addEventListener("click", function () {
    if (!confirm("Se pedirá el retrato de CADA personaje para los jugadores que ya tienen foto, para que al terminar el quiz les salga al momento.\n\nEl generador tarda unos 11 segundos por retrato.\n\n¿Seguir?")) return;
    var boton = $("rt-pregenerar");
    boton.disabled = true;
    var pedidos = 0;
    var siguiente = function () {
      return M.api("/api/evento/admin/retratos", {
        method: "POST",
        body: JSON.stringify({ evento_id: eventoId(), accion: "pregenerar" })
      }).then(function (r) {
        if (!r.ok) throw new Error(r.datos.error || "No se pudo pedir");
        pedidos += r.datos.pedidos || 0;
        boton.textContent = "Pidiendo… (" + pedidos + ")";
        return r.datos.quedan ? siguiente() : pedidos;
      });
    };
    siguiente().then(function (total) {
      boton.disabled = false;
      boton.textContent = "Pintar todos por adelantado";
      M.avisar(total ? "Pedidos " + total + " retratos por adelantado." : "Ya estaban todos pedidos.");
      cargar();
    }, function (e) {
      boton.disabled = false;
      boton.textContent = "Pintar todos por adelantado";
      M.avisar(e.message || "No se pudo pedir", true);
      cargar();
    });
  });

  // Uno solo, para mirar como queda antes de lanzar los cientos que haya.
  $("rt-repintar-uno").addEventListener("click", function () {
    var boton = $("rt-repintar-uno");
    boton.disabled = true;
    boton.textContent = "Pidiendo…";
    M.api("/api/evento/admin/retratos", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId(), accion: "repintar_todo", lote: 1 })
    }).then(function (r) {
      boton.disabled = false;
      boton.textContent = "Repintar uno (prueba)";
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo pedir", true); return; }
      M.avisar(r.datos.pedidos
        ? "Un retrato a repintar. En unos 20 segundos lo tienes: ábrelo con «Ver sus N retratos» del primer jugador de la lista."
        : "No hay ninguno pintado que repintar.");
      cargar();
    }, function () {
      boton.disabled = false;
      boton.textContent = "Repintar uno (prueba)";
      M.avisar("No se pudo pedir", true);
    });
  });

  // Repintar los que ya estan hechos: el 18-12 salian con caras dobles y
  // brazos de mas, y al cambiar el prompt y los pasos hay que rehacerlos.
  $("rt-repintar").addEventListener("click", function () {
    var hechos = (datos && datos.trabajos && datos.trabajos.completado) || 0;
    if (!confirm("Se van a REPINTAR los retratos que ya están hechos" + (hechos ? " (unos " + hechos + ")" : "") +
                 ", con el prompt y los pasos de ahora.\n\n" +
                 "Los de antes se ven hasta que el nuevo esté listo. A unos 20 segundos cada uno, " +
                 (hechos ? "esto son cerca de " + Math.max(1, Math.round(hechos * 20 / 60)) + " minutos de generador." : "puede llevar un buen rato.") +
                 "\n\n¿Seguir?")) return;
    var boton = $("rt-repintar");
    boton.disabled = true;
    var pedidos = 0;
    var siguiente = function () {
      return M.api("/api/evento/admin/retratos", {
        method: "POST",
        body: JSON.stringify({ evento_id: eventoId(), accion: "repintar_todo" })
      }).then(function (r) {
        if (!r.ok) throw new Error(r.datos.error || "No se pudo pedir el repintado");
        pedidos += r.datos.pedidos || 0;
        boton.textContent = "Repintando… (" + pedidos + ")";
        return r.datos.quedan ? siguiente() : pedidos;
      });
    };
    siguiente().then(function (total) {
      boton.disabled = false;
      boton.textContent = "Repintar todos";
      M.avisar(total ? "A repintar " + total + " retratos. El generador los va sacando." : "No hay ninguno pintado que repintar.");
      cargar();
    }, function (e) {
      boton.disabled = false;
      boton.textContent = "Repintar todos";
      M.avisar(e.message || "No se pudo repintar", true);
      cargar();
    });
  });

  $("rt-vincular").addEventListener("click", function () {
    var aviso = datos && datos.generador && datos.generador.vinculado
      ? "Se generará un código nuevo y el generador actual dejará de funcionar (en todos los eventos) hasta que pegues el nuevo.\n\n¿Seguir?"
      : "Se generará el código del generador de retratos. Sirve para todos los eventos: solo hay que vincularlo una vez.\n\n¿Seguir?";
    if (!confirm(aviso)) return;
    M.api("/api/evento/admin/retratos/vincular", { method: "POST", body: JSON.stringify({ evento_id: eventoId() }) }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo vincular", true); return; }
      $("rt-codigo-servidor").value = r.datos.servidor;
      $("rt-codigo-valor").value = r.datos.codigo;
      $("rt-codigo").classList.remove("hidden");
      cargar();
    });
  });

  $("rt-copiar-codigo").addEventListener("click", function () {
    var texto = $("rt-codigo-valor").value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function () { M.avisar("Código copiado."); }, function () { prompt("Copia el código:", texto); });
    } else {
      prompt("Copia el código:", texto);
    }
  });

  $("rt-ocultar-codigo").addEventListener("click", function () {
    $("rt-codigo-valor").value = "";
    $("rt-codigo").classList.add("hidden");
  });

  $("rt-desvincular").addEventListener("click", function () {
    if (!confirm("El generador dejará de poder pintar retratos (en todos los eventos) hasta que lo vuelvas a vincular.\n\n¿Desvincular?")) return;
    M.api("/api/evento/admin/retratos/vincular?evento_id=" + encodeURIComponent(eventoId()), { method: "DELETE" }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo desvincular", true); return; }
      M.avisar("Generador desvinculado.");
      cargar();
    });
  });

  // ---------------------------------------------------------------------
  //  Pintar
  // ---------------------------------------------------------------------
  function pintar() {
    var g = datos.generador || {};
    var caja = $("rt-generador");
    var texto;
    var clase = "aviso err";
    if (!g.vinculado) {
      texto = "Generador sin vincular. Los retratos se quedan en cola hasta que lo vincules y lo arranques.";
    } else if (!g.conectado) {
      texto = g.visto_hace_segundos == null
        ? "Vinculado, pero todavía no se ha conectado. Arráncalo en el portátil."
        : "Sin noticias del generador desde hace " + minutos(g.visto_hace_segundos) + ". Los retratos esperan en cola.";
    } else if (g.comfyui === "listo") {
      clase = "aviso";
      texto = "Generador conectado y ComfyUI listo" + (g.version ? " · versión " + g.version : "") + ".";
    } else if (g.comfyui === "simulado") {
      clase = "aviso";
      texto = "Generador conectado en MODO SIMULADO: hace montajes de prueba, no retratos con IA.";
    } else if (g.comfyui === "sin_modelos") {
      texto = "Generador conectado, pero a ComfyUI le faltan modelos: " + (g.faltan || []).join(", ");
    } else {
      texto = "Generador conectado, pero ComfyUI no responde" + (g.detalle ? ": " + g.detalle : ". Arranca ComfyUI.");
    }
    caja.className = clase;
    caja.textContent = texto;
    $("rt-desvincular").classList.toggle("hidden", !g.vinculado);
    $("rt-vincular").textContent = g.vinculado ? "Generar código nuevo" : "Vincular generador";

    var a = datos.ajustes || {};
    $("rt-activos").checked = a.activos !== false;
    $("rt-whatsapp").checked = a.whatsapp !== false;
    $("rt-revision").checked = a.revision === true;

    var t = datos.trabajos || {};
    var partes = [];
    if (t.encolado) partes.push(t.encolado + " en cola");
    if (t.reclamado || t.ejecutando) partes.push((t.reclamado || 0) + (t.ejecutando || 0) + " pintándose");
    if (t.completado) partes.push(t.completado + " pintados");
    if (t.fallido) partes.push(t.fallido + " fallidos");
    if (a.whatsapp !== false && !a.whatsapp_activo) partes.push("ojo: WhatsApp está desactivado");
    $("rt-cuentas").textContent = partes.join(" · ") || "Sin retratos todavía.";

    pintarLista(datos.jugadores || []);
    pintarCompartir();
  }

  function pintarLista(jugadores) {
    var cont = $("rt-lista");
    var conRetrato = jugadores.filter(function (j) { return j.retrato && j.retrato.estado === "lista"; }).length;
    var conFoto = jugadores.filter(function (j) { return j.foto; }).length;
    $("rt-resumen").textContent = conRetrato + " retratos listos · " + conFoto + " con foto · " + jugadores.length + " jugadores";
    cont.textContent = "";
    if (jugadores.length === 0) {
      cont.appendChild(el("p", "muted", "Todavía no hay jugadores."));
      return;
    }
    // Primero quien tiene retrato o lo esta esperando.
    var peso = function (j) { return j.retrato ? (j.retrato.estado === "lista" ? 0 : 1) : j.foto ? 2 : 3; };
    jugadores.slice().sort(function (x, y) { return peso(x) - peso(y) || x.nombre.localeCompare(y.nombre, "es"); }).forEach(function (j) {
      cont.appendChild(ficha(j));
    });
  }

  function ficha(j) {
    var r = j.retrato;
    var caja = el("div", "rt-ficha");

    if (r && r.estado === "lista") {
      var img = document.createElement("img");
      img.className = "rt-imagen";
      img.alt = "Retrato de " + j.nombre;
      img.title = "Ver, compartir o guardar";
      img.addEventListener("click", function () {
        abrirVisor({ id: r.id, jugador: j.alias || j.nombre, personaje: r.personaje || j.personaje, compartir: j.compartir, publicacion: r.publicacion });
      });
      caja.appendChild(img);
      miniatura(r.id).then(function (url) { if (url) img.src = url; });
    } else {
      var pre = j.pregenerados || { listos: 0, total: 0 };
      var hueco = el("div", "rt-hueco");
      hueco.textContent = !j.foto ? "Sin foto con consentimiento"
        : !j.personaje ? (pre.listos ? "Pintados por adelantado, a la espera del quiz" : pre.total ? "Pedidos por adelantado: aún sin pintar" : "Falta terminar el quiz")
        : !r ? "Sin pedir"
        : r.estado === "fallida" ? "No se pudo pintar"
        : r.estado === "generando" ? "Pintándose…" : "En la cola del generador";
      caja.appendChild(hueco);
    }

    var cab = el("div", "row");
    cab.style.justifyContent = "space-between";
    cab.appendChild(el("strong", null, j.alias ? j.nombre + " (" + j.alias + ")" : j.nombre));
    if (r) {
      var et = ESTADOS[r.estado] || ["", r.estado];
      cab.appendChild(el("span", "pill " + et[0], et[1]));
    }
    caja.appendChild(cab);

    var lineas = [];
    if (r && r.personaje) lineas.push("como " + r.personaje);
    else if (j.personaje) lineas.push("personaje: " + j.personaje);
    var pregenerados = j.pregenerados || { listos: 0, total: 0 };
    if (pregenerados.total) lineas.push("por adelantado: " + pregenerados.listos + " de " + pregenerados.total + " pintados");
    lineas.push(j.compartir ? "acepta publicarlo en el grupo" : "no acepta publicarlo en el grupo");
    if (r && r.publicacion) lineas.push(PUBLICACION[r.publicacion] || r.publicacion);
    if (r && r.generador && r.generador.simulado) lineas.push("montaje de prueba (modo simulado)");
    if (r && r.duracion_ms) lineas.push("pintado en " + Math.round(r.duracion_ms / 100) / 10 + " s");
    caja.appendChild(el("div", "muted", lineas.join(" · ")));
    if (r && r.error && r.estado !== "lista") caja.appendChild(el("div", "muted", r.error));

    // Los retratos pedidos por adelantado: se piden al abrirlos, que son
    // muchos y pesan.
    if (pregenerados.listos > 0) {
      var galeria = el("div", "rt-galeria hidden");
      var verlos = el("button", "mini ghost", "Ver sus " + pregenerados.listos + " retratos");
      verlos.type = "button";
      verlos.addEventListener("click", function () {
        if (!galeria.classList.contains("hidden")) {
          galeria.classList.add("hidden");
          verlos.textContent = "Ver sus " + pregenerados.listos + " retratos";
          return;
        }
        galeria.classList.remove("hidden");
        verlos.textContent = "Ocultar";
        if (galeria.childNodes.length) return;
        galeria.appendChild(el("span", "muted", "Cargando…"));
        M.api("/api/evento/admin/retratos/galeria?evento_id=" + encodeURIComponent(eventoId()) + "&participante_id=" + encodeURIComponent(j.id)).then(function (res) {
          galeria.textContent = "";
          if (!res.ok) { galeria.appendChild(el("span", "muted", res.datos.error || "No se pudieron cargar")); return; }
          var listas = (res.datos.imagenes || []).filter(function (i) { return i.estado === "lista"; });
          listas.forEach(function (i, n) {
            var caso = el("figure", "rt-mini" + (i.suyo ? " suyo" : ""));
            var mini = document.createElement("img");
            mini.alt = i.personaje || "Retrato";
            mini.title = "Ver, compartir o guardar";
            mini.addEventListener("click", function () {
              // Con la lista entera se pueden pasar con las flechas sin volver.
              abrirVisor(listas.map(function (x) {
                return { id: x.id, jugador: j.alias || j.nombre, personaje: x.personaje, compartir: j.compartir, publicacion: x.suyo ? (r && r.publicacion) : null };
              }), n);
            });
            caso.appendChild(mini);
            caso.appendChild(el("figcaption", null, (i.suyo ? "★ " : "") + (i.personaje || "")));
            galeria.appendChild(caso);
            miniatura(i.id).then(function (url) { if (url) mini.src = url; });
          });
          if (listas.length > 1 && hayHojaDeCompartir()) {
            var mandar = el("button", "mini", "Compartir sus " + listas.length);
            mandar.type = "button";
            mandar.title = "Los prepara para mandarlos juntos por WhatsApp desde el móvil.";
            mandar.addEventListener("click", function () {
              empezarLote(listas.map(function (x) {
                return { id: x.id, jugador: j.alias || j.nombre, personaje: x.personaje };
              }));
            });
            galeria.appendChild(mandar);
          }
          if (!galeria.childNodes.length) galeria.appendChild(el("span", "muted", "Todavía no hay ninguno pintado."));
        });
      });
      caja.appendChild(verlos);
      caja.appendChild(galeria);
    }

    var acciones = el("div", "row");
    if (j.foto && j.personaje) {
      boton(acciones, r ? "Regenerar" : "Pintar", "mini ghost", function () {
        if (r && r.estado === "lista" && !confirm("Se pintará un retrato nuevo de " + j.nombre + " y sustituirá al actual en su móvil.\n\n¿Seguir?")) return;
        enviar({ accion: "regenerar", participante_id: j.id }, "Retrato pedido: aparecerá en cuanto el generador lo pinte.");
      });
    }
    if (r && r.estado === "lista" && j.compartir) {
      botonAlGrupo(acciones, r.id, r.publicacion, "Enviar al grupo", "mini");
    }
    if (acciones.childNodes.length) caja.appendChild(acciones);
    return caja;
  }

  function miniatura(id) {
    return imagen(id).then(function (i) { return i && i.url; });
  }

  // La imagen del retrato, con su blob: hace falta para compartirla y para
  // guardarla. Se queda en memoria para no pedirla otra vez.
  function imagen(id) {
    if (miniaturas[id]) return Promise.resolve(miniaturas[id]);
    return fetch("/api/evento/admin/retratos/imagen?evento_id=" + encodeURIComponent(eventoId()) + "&id=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.ok ? r.blob() : null; })
      .then(function (blob) {
        if (!blob) return null;
        miniaturas[id] = { blob: blob, url: URL.createObjectURL(blob) };
        return miniaturas[id];
      }, function () { return null; });
  }

  // ---------------------------------------------------------------------
  //  Visor: ver el retrato grande, compartirlo o guardarlo
  // ---------------------------------------------------------------------
  // Letras que NFD no descompone (Dahlø, Straßburg): sin esto se quedan en
  // guiones. Importa porque, cuando van varios retratos juntos por WhatsApp, el
  // nombre del fichero es lo unico que dice de quien es cada uno.
  var LETRAS_SUELTAS = {
    "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "å": "a", "Å": "A",
    "ß": "ss", "đ": "d", "Đ": "D", "ł": "l", "Ł": "L",
    "þ": "th", "Þ": "TH", "ð": "d", "Ð": "D"
  };

  function nombreDeFichero(jugador, personaje) {
    return ("retrato-" + (jugador || "") + "-" + (personaje || ""))
      .replace(/[\u00c0-\u024f]/g, function (c) { return LETRAS_SUELTAS[c] || c; })
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() + ".jpg";
  }

  // abrirVisor(retrato) o abrirVisor([retratos], indice): con una lista se
  // pueden pasar todos los de un jugador sin cerrar y volver a abrir.
  function abrirVisor(entrada, indice) {
    var lista = Array.isArray(entrada) ? entrada : [entrada];
    var pos = Math.max(0, Math.min(lista.length - 1, Number(indice) || 0));
    var fondo = el("div", "rt-visor");
    var caja = el("div", "rt-visor-caja");
    fondo.appendChild(caja);
    fondo.addEventListener("click", function (ev) { if (ev.target === fondo) cerrar(); });
    document.addEventListener("keydown", conTecla);
    document.body.appendChild(fondo);
    pintarUno();

    // Deslizar con el dedo, que en la mesa de control se usa la tableta.
    var x0 = null;
    caja.addEventListener("touchstart", function (ev) { x0 = ev.touches[0].clientX; }, { passive: true });
    caja.addEventListener("touchend", function (ev) {
      if (x0 == null) return;
      var dx = ev.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) mover(dx < 0 ? 1 : -1);
    }, { passive: true });

    function mover(paso) {
      if (lista.length < 2) return;
      pos = (pos + paso + lista.length) % lista.length;
      pintarUno();
    }

    function cerrar() {
      document.removeEventListener("keydown", conTecla);
      fondo.remove();
      if (!mirando()) cargar();
    }

    function conTecla(ev) {
      if (ev.key === "Escape") { cerrar(); return; }
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown" || ev.key === " ") { ev.preventDefault(); mover(1); }
      if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") { ev.preventDefault(); mover(-1); }
    }

    function pintarUno() {
      caja.textContent = "";
      cuerpoDelVisor(caja, lista[pos], lista.length, pos, mover, cerrar);
    }
  }

  function cuerpoDelVisor(caja, d, total, pos, mover, cerrar) {
    var img = document.createElement("img");
    img.alt = "Retrato de " + d.jugador;
    caja.appendChild(img);
    caja.appendChild(el("div", "rt-visor-pie",
      d.jugador + (d.personaje ? " · " + d.personaje : "") + (total > 1 ? "  (" + (pos + 1) + " de " + total + ")" : "")));

    // Pasar de uno a otro: flechas del teclado, estos botones o el dedo.
    if (total > 1) {
      var paso = el("div", "row");
      paso.style.justifyContent = "space-between";
      boton(paso, "‹ Anterior", "mini ghost", function () { mover(-1); });
      boton(paso, "Siguiente ›", "mini ghost", function () { mover(1); });
      caja.appendChild(paso);
      caja.appendChild(el("div", "muted", "Con las flechas del teclado o deslizando también se pasan."));
    }

    var acciones = el("div", "row");
    acciones.style.justifyContent = "center";
    var fichero = null;

    imagen(d.id).then(function (i) {
      if (!i) { caja.appendChild(el("p", "muted", "No se pudo cargar el retrato.")); return; }
      img.src = i.url;
      fichero = new File([i.blob], nombreDeFichero(d.jugador, d.personaje), { type: i.blob.type || "image/jpeg" });
      // Compartir con la hoja del sistema: ahi se elige WhatsApp y el chat o
      // grupo que se quiera. En los navegadores que no la tienen, se guarda.
      if (navigator.canShare && navigator.canShare({ files: [fichero] })) {
        boton(acciones, "Compartir…", "mini primary", function () {
          navigator.share({ files: [fichero], text: d.jugador + " como " + d.personaje }).catch(function () {});
        });
      }
      boton(acciones, "Guardar la imagen", "mini", function () {
        var a = document.createElement("a");
        a.href = i.url;
        a.download = fichero.name;
        a.click();
      });
    });

    if (d.compartir) {
      botonAlGrupo(acciones, d.id, d.publicacion, "Enviar al grupo del evento", "mini ghost");
    }
    boton(acciones, "Cerrar", "mini ghost", cerrar);
    caja.appendChild(acciones);
    if (!d.compartir) caja.appendChild(el("div", "muted", "Este jugador no ha aceptado que su retrato salga en el grupo: con «Compartir…» lo mandas tú a quien decidas."));

  }

  // ---------------------------------------------------------------------
  //  Mandarlos en bloque desde el movil
  // ---------------------------------------------------------------------
  // La hoja de compartir del telefono (navigator.share) deja mandar varias
  // imagenes de una vez a WhatsApp. Tres limites marcan el diseno:
  //  - Chrome en Android no pasa de DIEZ ficheros por envio. Pasarse no da un
  //    error claro: share() revienta con "Permission denied". De ahi TANDA, y
  //    de ahi que, si aun asi lo rechaza, se baje el tope y se reintente con
  //    menos en vez de dejar al organizador tirado.
  //  - share() exige el gesto del usuario, y descargar diez retratos tarda mas
  //    de lo que dura ese permiso. Por eso un toque PREPARA la tanda y el
  //    siguiente la MANDA: de un tiron fallaba en iOS.
  //  - Con varias imagenes no se manda texto: hay apps que entonces se quedan
  //    solo con el texto y tiran las fotos. El pie va en el nombre del fichero.
  //
  // La cola solo se consume cuando la tanda SALE: si el telefono la rechaza, no
  // se pierde ningun retrato.

  function hayHojaDeCompartir() {
    if (!navigator.share || !navigator.canShare || typeof File !== "function") return false;
    try {
      return navigator.canShare({ files: [new File([new Uint8Array(1)], "p.jpg", { type: "image/jpeg" })] });
    } catch (e) {
      return false;
    }
  }

  // Los que se pueden mandar al grupo: el retrato de la criatura de cada
  // jugador, pintado y con su permiso para compartirlo.
  function retratosParaCompartir() {
    return (datos && datos.jugadores ? datos.jugadores : [])
      .filter(function (j) { return j.retrato && j.retrato.estado === "lista" && j.compartir; })
      .map(function (j) {
        return { id: j.retrato.id, jugador: j.alias || j.nombre, personaje: j.retrato.personaje || j.personaje };
      });
  }

  function sinPermiso() {
    return (datos && datos.jugadores ? datos.jugadores : [])
      .filter(function (j) { return j.retrato && j.retrato.estado === "lista" && !j.compartir; }).length;
  }

  function empezarLote(lista) {
    if (!lista || !lista.length) return;
    lote = { cola: lista.slice(), trozo: null, ficheros: null, intentados: 0, hechos: 0, total: lista.length, tope: TANDA };
    prepararTanda();
    var boton = $("rt-compartir");
    if (boton && boton.scrollIntoView) boton.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // Descarga la siguiente tanda. Los que no se puedan bajar no cortan el envio:
  // salen igual de la cola para no quedarse dando vueltas sobre el mismo roto.
  function prepararTanda() {
    var boton = $("rt-compartir");
    var trozo = lote.cola.slice(0, lote.tope);
    var pares = [];
    preparando = true;
    boton.disabled = true;
    var siguiente = function (i) {
      if (i >= trozo.length) {
        preparando = false;
        boton.disabled = false;
        if (!pares.length) {
          lote = null;
          M.avisar("No se pudo descargar ningún retrato de esta tanda.", true);
        } else {
          lote.intentados = trozo.length;
          lote.trozo = pares.map(function (p) { return p.retrato; });
          lote.ficheros = pares.map(function (p) { return p.fichero; });
        }
        pintarCompartir();
        return;
      }
      boton.textContent = "Preparando " + (i + 1) + " de " + trozo.length + "…";
      imagen(trozo[i].id).then(function (im) {
        if (im) {
          pares.push({
            retrato: trozo[i],
            fichero: new File([im.blob], nombreDeFichero(trozo[i].jugador, trozo[i].personaje), { type: im.blob.type || "image/jpeg" })
          });
        }
        siguiente(i + 1);
      });
    };
    siguiente(0);
  }

  function mandarTanda() {
    var ficheros = lote.ficheros;
    var peticion = { files: ficheros };
    if (ficheros.length === 1) peticion.text = lote.trozo[0].jugador + " como " + lote.trozo[0].personaje;
    // Preguntar antes con los ficheros DE VERDAD: hay topes de numero y de
    // tamano que no se publican en ningun sitio.
    if (ficheros.length > 1 && navigator.canShare && !navigator.canShare({ files: ficheros })) {
      reducir();
      return;
    }
    navigator.share(peticion).then(avanzar, function (e) {
      // Cerrar la hoja del sistema no es un fallo: no hay nada que decir.
      if (e && e.name === "AbortError") return;
      // "Permission denied" es lo que suelta Chrome cuando no traga con la
      // tanda entera. Con mas de uno vale la pena probar con menos.
      if (ficheros.length > 1) { reducir(); return; }
      M.avisar("El teléfono no pudo compartir este retrato" + (e && e.message ? ": " + e.message : "."), true);
    });
  }

  // El telefono no acepta tantas de una vez: se baja el tope a la mitad y se
  // deja preparada una tanda mas corta. La cola no se ha tocado, asi que no se
  // pierde ninguno.
  function reducir() {
    lote.tope = Math.max(1, Math.floor(lote.ficheros.length / 2));
    lote.trozo = null;
    lote.ficheros = null;
    lote.intentados = 0;
    M.avisar("Tu WhatsApp no acepta tantas de una vez: voy con " + lote.tope + ". Toca otra vez.", true);
    prepararTanda();
  }

  function avanzar() {
    lote.hechos += lote.intentados;
    lote.cola = lote.cola.slice(lote.intentados);
    lote.trozo = null;
    lote.ficheros = null;
    lote.intentados = 0;
    if (!lote.cola.length) {
      var hechos = lote.hechos;
      lote = null;
      M.avisar("Compartidos " + hechos + " retratos.");
    }
    pintarCompartir();
  }

  function pintarCompartir() {
    var boton = $("rt-compartir");
    var aviso = $("rt-compartir-aviso");
    if (!boton || !aviso || preparando) return;
    if (!hayHojaDeCompartir()) {
      boton.textContent = "Compartir por WhatsApp";
      boton.className = "mini";
      boton.disabled = true;
      aviso.textContent = "Este navegador no sabe mandar imágenes. Ábrelo en el móvil (Chrome o Safari) y el botón se enciende.";
      return;
    }
    boton.disabled = false;
    if (lote && lote.ficheros) {
      boton.textContent = "Mandar " + lote.ficheros.length + " a WhatsApp";
      boton.className = "mini primary";
      aviso.textContent = "Elige WhatsApp y el grupo o el chat. Van " + lote.hechos + " de " + lote.total + ".";
      return;
    }
    if (lote) {
      boton.textContent = "Preparar las " + Math.min(lote.tope, lote.cola.length) + " siguientes";
      boton.className = "mini primary";
      aviso.textContent = "Van " + lote.hechos + " de " + lote.total + ". Quedan " + lote.cola.length + ".";
      return;
    }
    var lista = retratosParaCompartir();
    var fuera = sinPermiso();
    boton.textContent = "Compartir " + lista.length + " por WhatsApp";
    boton.className = "mini primary";
    boton.disabled = lista.length === 0;
    aviso.textContent = lista.length === 0
      ? "Todavía no hay retratos pintados de quien haya aceptado compartirlos."
      : (lista.length > TANDA ? "Van en tandas de " + TANDA + ", que es lo que admite el teléfono de una vez. " : "") +
        (fuera ? fuera + (fuera === 1 ? " se queda fuera: no ha aceptado" : " se quedan fuera: no han aceptado") + " compartir su retrato." : "");
  }

  if ($("rt-compartir")) $("rt-compartir").addEventListener("click", function () {
    if (lote && lote.ficheros) { mandarTanda(); return; }
    if (lote) { prepararTanda(); return; }
    var lista = retratosParaCompartir();
    if (!lista.length) { M.avisar("No hay ningún retrato pintado de quien haya aceptado compartirlo.", true); return; }
    empezarLote(lista);
  });

  // Encolar en WhatsApp con la cola apagada daba error solo DESPUES de pulsar.
  // Ahora el boton se queda apagado y el title explica que hacer.
  function botonAlGrupo(acciones, imagenId, publicacion, texto, clase) {
    var b = el("button", clase, publicacion === "enviado" ? "Re" + texto.charAt(0).toLowerCase() + texto.slice(1) : texto);
    b.type = "button";
    if (!(datos && datos.ajustes && datos.ajustes.whatsapp_activo)) {
      b.disabled = true;
      b.title = "La cola de WhatsApp está apagada: enciéndela en la pestaña WhatsApp, o manda los retratos desde el móvil con «Compartir por WhatsApp».";
    } else {
      b.addEventListener("click", function () {
        if (publicacion === "enviado" && !confirm("Este retrato ya salió en el grupo. ¿Enviarlo otra vez?")) return;
        enviar({ accion: "publicar", imagen_id: imagenId }, function (r) {
          return r.silenciado ? "Guardado en la cola (modo silencioso)." : "Retrato en la cola de WhatsApp del evento.";
        });
      });
    }
    acciones.appendChild(b);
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

  function minutos(segundos) {
    return segundos < 90 ? segundos + " s" : Math.round(segundos / 60) + " min";
  }
})();
