// Modulo de inscripcion de la mesa de control.
//
// Flujo en la mesa de inscripcion, con el movil del organizador:
//   1. Nombre (y alias y telefono opcionales).
//   2. Si la persona acepta, foto opcional para el photocall.
//   3. "Inscribir": se crea el jugador y aparece su QR personal en grande.
//   4. El jugador lo escanea con su movil y ya tiene su pantalla. Si ha dado
//      telefono, se le puede mandar ademas el enlace por WhatsApp (se abre el
//      chat con el mensaje escrito y el organizador lo envia).
//   5. "Siguiente jugador".
//
// Depende de window.MesaControl (definido en index.html) y de la libreria
// QRCode empaquetada en /evento-assets/.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var fotoPreparada = null; // Blob JPEG ya reescalado y sin metadatos
  var ultimoEnlace = null;
  var ultimoNombre = null;
  var ultimoId = null;
  var ultimoTelefono = null; // el guardado en su ficha

  // ---------------------------------------------------------------------
  //  Pestanas
  // ---------------------------------------------------------------------
  // Generico: cada boton data-tab="x" muestra el contenedor #tab-x. Avisa con
  // "mesa:pestana" para que otros modulos (WhatsApp) carguen al abrirse.
  function aplicarPestana(nombre) {
    M.estado.pestana = nombre;
    Array.prototype.forEach.call($("pestanas").querySelectorAll("button"), function (b) {
      var tab = b.getAttribute("data-tab");
      b.classList.toggle("active", tab === nombre);
      var contenedor = $("tab-" + tab);
      if (contenedor) contenedor.classList.toggle("hidden", tab !== nombre);
    });
    document.dispatchEvent(new CustomEvent("mesa:pestana", { detail: nombre }));
  }

  Array.prototype.forEach.call($("pestanas").querySelectorAll("button"), function (b) {
    b.addEventListener("click", function () {
      var nombre = b.getAttribute("data-tab");
      aplicarPestana(nombre);
      if (nombre === "inscripcion") cargarJugadores();
    });
  });

  var primeraCarga = true;

  // Al cambiar de evento (o volver a la lista) no puede quedar a la vista nada
  // del anterior: ni su QR, ni el formulario a medias, ni su lista de inscritos.
  document.addEventListener("mesa:evento", function () {
    primeraCarga = true;
    ultimoEnlace = null;
    ultimoNombre = null;
    ultimoId = null;
    apuntados = [];
    $("web-lista").textContent = "";
    $("web-cuenta").textContent = "";
    $("web-sin-enlace").classList.add("hidden");
    $("web-con-enlace").classList.add("hidden");
    $("card-qr").classList.add("hidden");
    $("card-alta").classList.remove("hidden");
    $("form-alta").reset();
    $("bloque-foto").classList.add("hidden");
    quitarFoto();
    $("lista-jugadores").innerHTML = '<p class="muted">Cargando…</p>';
    $("jugadores-cuenta").textContent = "";
  });

  document.addEventListener("mesa:cargada", function (ev) {
    var d = ev.detail;
    if (!d || !d.evento || d.evento.estado === "archivado") return;
    // Al entrar: si aun no hay rondas, lo natural es estar inscribiendo.
    if (!M.estado.pestana) M.estado.pestana = d.rondas && d.rondas.length ? "torneo" : "inscripcion";
    aplicarPestana(M.estado.pestana);
    pintarAcciones(d.evento, d.rondas || []);
    // La lista solo se pide al entrar o tras un cambio, no en cada sondeo.
    if (primeraCarga && M.estado.pestana === "inscripcion") cargarJugadores();
    primeraCarga = false;
  });

  // ---------------------------------------------------------------------
  //  Crear evento y cambiar su estado
  // ---------------------------------------------------------------------
  $("form-evento").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var boton = ev.submitter || $("form-evento").querySelector("button[type=submit]");
    boton.disabled = true;
    M.api("/api/evento/admin/eventos", {
      method: "POST",
      body: JSON.stringify({
        nombre: $("ev-f-nombre").value.trim(),
        fecha: $("ev-f-fecha").value || null,
        direccion: $("ev-f-direccion").value.trim() || null,
        rondas_suizas: Number($("ev-f-rondas").value),
        minutos_ronda: Number($("ev-f-minutos").value),
        plazas_corte: Number($("ev-f-corte").value),
        max_jugadores: Number($("ev-f-max").value),
        evento_web_id: $("ev-f-web").value ? Number($("ev-f-web").value) : null
      })
    }).then(function (r) {
      boton.disabled = false;
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo crear el evento", true); return; }
      M.avisar("Evento creado. Ya puedes inscribir jugadores.");
      $("form-evento").reset();
      M.gestionarEvento(r.datos.id);
    });
  });

  function pintarAcciones(evento, rondas) {
    var c = $("ev-acciones");
    c.textContent = "";

    var principal = null;
    if (evento.estado === "preparacion") {
      principal = ["Iniciar evento", "inscripcion", "El evento queda abierto: podrás seguir inscribiendo jugadores y generar la ronda 1 en la pestaña Torneo."];
    } else if (evento.estado === "en_curso" || evento.estado === "top_cut") {
      principal = ["Finalizar evento", "finalizado", "Se cierra el torneo tal como está: las rondas abiertas se cierran y se publica la clasificación final en el grupo. (Si juegas la final, no hace falta: el torneo se cierra solo al confirmarse.)"];
    }

    if (principal) {
      var b = document.createElement("button");
      b.className = "primary mini";
      b.textContent = principal[0];
      b.addEventListener("click", function () {
        if (!confirm(principal[2] + "\n\n¿Continuar?")) return;
        cambiarEstado(evento.id, principal[1]);
      });
      c.appendChild(b);
    }

    if (evento.estado === "inscripcion" && rondas.length === 0) {
      var pista = document.createElement("span");
      pista.className = "muted";
      pista.textContent = "Evento abierto. Cuando estén todos, genera la ronda 1 en la pestaña Torneo.";
      c.appendChild(pista);
    }

    var archivar = document.createElement("button");
    archivar.className = "ghost mini";
    archivar.textContent = evento.estado === "finalizado" ? "Archivar y crear otro" : "Archivar";
    archivar.addEventListener("click", function () {
      var aviso = evento.estado === "finalizado"
        ? "El evento se guarda con todo su historial y podrás crear uno nuevo."
        : "ATENCIÓN: el evento no ha terminado. Se guardará tal cual y dejará de estar activo.";
      if (!confirm(aviso + "\n\n¿Archivar \"" + evento.nombre + "\"?")) return;
      cambiarEstado(evento.id, "archivado");
    });
    c.appendChild(archivar);
  }

  function cambiarEstado(eventoId, destino) {
    M.api("/api/evento/admin/eventos/" + eventoId, {
      method: "PATCH",
      body: JSON.stringify({ estado: destino })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cambiar el estado", true); return; }
      if (destino === "archivado") {
        M.avisar("Evento archivado.");
        M.irAEventos();
        return;
      }
      M.avisar(destino === "inscripcion" ? "Evento iniciado."
        : destino === "finalizado" ? "Evento finalizado." + (r.datos.clasificacion_publicada ? " La clasificación final va de camino al grupo." : "")
        : "Evento en estado: " + destino);
      primeraCarga = true;
      M.cargar();
    });
  }

  // ---------------------------------------------------------------------
  //  Foto opcional
  // ---------------------------------------------------------------------
  $("alta-consiente").addEventListener("change", function () {
    var si = $("alta-consiente").checked;
    $("bloque-foto").classList.toggle("hidden", !si);
    if (!si) { quitarFoto(); $("alta-compartir").checked = false; }
  });

  // "capture" abre directamente la camara del movil; sin el, el movil deja
  // elegir una foto de la galeria o un archivo.
  function abrirSelectorDeFoto(input, conCamara) {
    if (conCamara) input.setAttribute("capture", "environment");
    else input.removeAttribute("capture");
    input.value = "";
    input.click();
  }

  $("alta-hacer-foto").addEventListener("click", function () { abrirSelectorDeFoto($("alta-foto"), true); });
  $("alta-subir-foto").addEventListener("click", function () { abrirSelectorDeFoto($("alta-foto"), false); });

  $("alta-foto").addEventListener("change", function () {
    var fichero = $("alta-foto").files && $("alta-foto").files[0];
    if (!fichero) return;
    prepararFoto(fichero).then(function (blob) {
      fotoPreparada = blob;
      var vista = $("alta-preview");
      if (vista.src) URL.revokeObjectURL(vista.src);
      vista.src = URL.createObjectURL(blob);
      vista.classList.remove("hidden");
      $("alta-quitar-foto").classList.remove("hidden");
      $("alta-hacer-foto").textContent = "Repetir foto";
      $("alta-subir-foto").textContent = "Elegir otra";
    }, function (e) {
      M.avisar(e.message || "No se pudo procesar la foto", true);
    });
  });

  $("alta-quitar-foto").addEventListener("click", quitarFoto);

  function quitarFoto() {
    fotoPreparada = null;
    $("alta-foto").value = "";
    var vista = $("alta-preview");
    if (vista.src) URL.revokeObjectURL(vista.src);
    vista.removeAttribute("src");
    vista.classList.add("hidden");
    $("alta-quitar-foto").classList.add("hidden");
    $("alta-hacer-foto").textContent = "Hacer foto";
    $("alta-subir-foto").textContent = "Subir desde archivo";
  }

  // Reescala a 1280 px como maximo y la reexporta como JPEG a traves de un
  // canvas. Eso aplica la orientacion de la camara y ELIMINA los metadatos
  // EXIF (ubicacion, modelo del movil...) antes de que la foto salga del movil.
  function prepararFoto(fichero) {
    return new Promise(function (ok, ko) {
      if (!/^image\//.test(fichero.type || "image/")) { ko(new Error("Eso no es una imagen")); return; }
      var url = URL.createObjectURL(fichero);
      var img = new Image();
      img.onload = function () {
        var maximo = 1280;
        var escala = Math.min(1, maximo / Math.max(img.naturalWidth, img.naturalHeight));
        var ancho = Math.round(img.naturalWidth * escala);
        var alto = Math.round(img.naturalHeight * escala);
        URL.revokeObjectURL(url);
        if (ancho < 240 || alto < 240) { ko(new Error("La foto es demasiado pequeña")); return; }
        var lienzo = document.createElement("canvas");
        lienzo.width = ancho;
        lienzo.height = alto;
        lienzo.getContext("2d").drawImage(img, 0, 0, ancho, alto);
        lienzo.toBlob(function (blob) {
          if (!blob) { ko(new Error("No se pudo procesar la foto")); return; }
          ok(blob);
        }, "image/jpeg", 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ko(new Error("No se pudo leer la foto")); };
      img.src = url;
    });
  }

  // ---------------------------------------------------------------------
  //  Alta del jugador
  // ---------------------------------------------------------------------
  $("form-alta").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var d = M.estado.datos;
    if (!d || !d.evento) return;

    var nombre = $("alta-nombre").value.trim();
    if (!nombre) { M.avisar("El nombre es obligatorio", true); return; }
    var telefono = $("alta-telefono").value.trim();
    if (telefono && !numeroParaWhatsApp(telefono)) { M.avisar("Ese teléfono no parece válido. Corrígelo o déjalo vacío.", true); return; }
    var consiente = $("alta-consiente").checked;
    var boton = $("btn-alta");
    boton.disabled = true;
    boton.textContent = "Inscribiendo…";

    M.api("/api/evento/admin/participantes", {
      method: "POST",
      body: JSON.stringify({
        evento_id: d.evento.id,
        nombre: nombre,
        alias: $("alta-alias").value.trim() || null,
        consiente_foto: consiente,
        // Publicar su retrato en el grupo es otro consentimiento, aparte de la foto.
        consiente_whatsapp: consiente && $("alta-compartir").checked,
        telefono: telefono || null,
        email: $("alta-email").value.trim() || null
      })
    }).then(function (r) {
      if (!r.ok) {
        boton.disabled = false;
        boton.textContent = "Inscribir y mostrar su QR";
        M.avisar(r.datos.error || "No se pudo inscribir", true);
        return;
      }

      var alta = r.datos;
      // La foto va aparte: si falla, la inscripcion ya esta hecha y el QR se
      // muestra igualmente. Se puede repetir mas tarde.
      var subida = consiente && fotoPreparada
        ? subirFoto(alta.id, fotoPreparada)
        : Promise.resolve(consiente ? "Sin foto: se puede hacer más tarde." : "");

      subida.then(function (textoFoto) {
        boton.disabled = false;
        boton.textContent = "Inscribir y mostrar su QR";
        $("form-alta").reset();
        $("bloque-foto").classList.add("hidden");
        quitarFoto();
        mostrarQr(alta, textoFoto);
        cargarJugadores();
        M.cargar();
      });
    });
  });

  function subirFoto(participanteId, blob) {
    return fetch("/api/evento/admin/participantes/" + participanteId + "/foto", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "image/jpeg" },
      body: blob
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (datos) {
        if (!r.ok) return "La foto NO se guardó: " + (datos.error || "error desconocido") + ". Puedes repetirla más tarde.";
        return "Foto guardada. Se validará cuando el agente del photocall esté encendido.";
      });
    }, function () {
      return "La foto NO se guardó por un problema de conexión. Puedes repetirla más tarde.";
    });
  }

  // ---------------------------------------------------------------------
  //  QR personal
  // ---------------------------------------------------------------------
  // jugador: { id, nombre, alias, telefono, enlace } tal como lo devuelve el servidor.
  function mostrarQr(jugador, textoFoto) {
    var enlace = jugador.enlace;
    ultimoEnlace = enlace;
    ultimoNombre = jugador.nombre;
    ultimoId = jugador.id;
    ultimoTelefono = jugador.telefono || null;
    $("qr-nombre").textContent = jugador.alias ? jugador.nombre + " (" + jugador.alias + ")" : jugador.nombre;
    $("qr-foto-estado").textContent = textoFoto || "";
    $("qr-telefono").value = jugador.telefono ? "+" + jugador.telefono : "";
    $("card-alta").classList.add("hidden");
    $("card-qr").classList.remove("hidden");

    // Correccion de errores M: aguanta algo de brillo o reflejo en la pantalla
    // sin hacer el codigo demasiado denso para leerlo desde otro movil.
    QRCode.toCanvas($("qr-canvas"), enlace, { width: 320, margin: 2, errorCorrectionLevel: "M" }, function (error) {
      if (error) M.avisar("No se pudo dibujar el QR: " + error.message, true);
    });
    $("card-qr").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Numero en formato internacional sin "+" ni "00", como lo pide wa.me. Sin
  // prefijo de pais se entiende uno espanol (9 cifras).
  function numeroParaWhatsApp(texto) {
    var limpio = String(texto || "").replace(/[\s().-]/g, "");
    if (/^\+/.test(limpio)) limpio = limpio.slice(1);
    else if (/^00/.test(limpio)) limpio = limpio.slice(2);
    else if (/^\d{9}$/.test(limpio)) limpio = "34" + limpio;
    return /^\d{8,15}$/.test(limpio) ? limpio : null;
  }

  // Abre WhatsApp (web o aplicacion) con el chat de ese numero y el mensaje ya
  // escrito. No se envia nada solo: lo manda el organizador. El enlace lleva el
  // token en el fragmento (#t=...), que la vista previa de WhatsApp no envia a
  // ningun servidor.
  $("qr-whatsapp").addEventListener("click", function () {
    if (!ultimoEnlace) return;
    var numero = numeroParaWhatsApp($("qr-telefono").value);
    if (!numero) { M.avisar("Escribe un teléfono válido (con prefijo si no es español).", true); $("qr-telefono").focus(); return; }
    var d = M.estado.datos;
    var evento = d && d.evento ? d.evento.nombre : "el evento";
    var texto = "Hola, " + ultimoNombre + ". Este es tu acceso personal a " + evento + ":\n" + ultimoEnlace +
      "\n\nÁbrelo en tu móvil: ahí verás tus emparejamientos, podrás apuntar tus resultados y subir tu foto. Es solo para ti, no lo compartas.";
    window.open("https://wa.me/" + numero + "?text=" + encodeURIComponent(texto), "_blank", "noopener");
    // Si es un telefono nuevo, se guarda en su ficha para la proxima vez.
    if (ultimoId && numero !== ultimoTelefono) {
      ultimoTelefono = numero;
      M.api("/api/evento/admin/participantes/" + encodeURIComponent(ultimoId), {
        method: "PATCH",
        body: JSON.stringify({ telefono: numero })
      }).then(function (r) {
        if (!r.ok) M.avisar("El teléfono no se guardó en su ficha: " + (r.datos.error || "error"), true);
        else cargarJugadores();
      });
    }
  });

  $("qr-siguiente").addEventListener("click", function () {
    ultimoEnlace = null;
    ultimoNombre = null;
    ultimoId = null;
    ultimoTelefono = null;
    $("qr-telefono").value = "";
    $("card-qr").classList.add("hidden");
    $("card-alta").classList.remove("hidden");
    $("alta-nombre").focus();
  });

  $("qr-copiar").addEventListener("click", function () {
    if (!ultimoEnlace) return;
    var hecho = function () { M.avisar("Enlace copiado. Quien lo tenga entra como este jugador: compártelo solo con él."); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ultimoEnlace).then(hecho, function () { prompt("Copia el enlace:", ultimoEnlace); });
    } else {
      prompt("Copia el enlace:", ultimoEnlace);
    }
  });

  // ---------------------------------------------------------------------
  //  Apuntados en la web
  // ---------------------------------------------------------------------
  // La web del club recoge solicitudes de inscripcion (nombre y email). Si el
  // evento del torneo esta enlazado con el de la web, su lista sale aqui y se
  // puede traer a Inscritos (de uno en uno o todos los confirmados), sin darles
  // acceso todavia. Despues se completa su ficha: telefono, foto y su enlace.
  var apuntados = [];
  var enlazadoWeb = null;

  function cargarEventosWeb(select, textoPrimera) {
    return M.api("/api/events?all=1").then(function (r) {
      var eventos = r.ok ? r.datos.events || [] : [];
      select.textContent = "";
      var primera = document.createElement("option");
      primera.value = "";
      primera.textContent = textoPrimera;
      select.appendChild(primera);
      eventos.forEach(function (e) {
        var o = document.createElement("option");
        o.value = e.id;
        o.textContent = e.title + (e.event_date ? " · " + e.event_date : "") + " (" + (e.signup_count || 0) + " solicitudes)";
        select.appendChild(o);
      });
      return eventos;
    });
  }

  function cargarApuntados() {
    var d = M.estado.datos;
    if (!d || !d.evento) return;
    var eventoId = d.evento.id;
    M.api("/api/evento/admin/inscritos-web?evento_id=" + encodeURIComponent(eventoId)).then(function (r) {
      if (!M.estado.datos || !M.estado.datos.evento || M.estado.datos.evento.id !== eventoId) return;
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cargar la lista de la web", true); return; }
      pintarApuntados(r.datos);
    });
  }

  function pintarApuntados(datos) {
    var w = datos.evento_web;
    enlazadoWeb = w ? w.id : null;
    apuntados = datos.inscritos || [];
    $("web-sin-enlace").classList.toggle("hidden", Boolean(w));
    $("web-con-enlace").classList.toggle("hidden", !w);
    if (!w) {
      $("web-cuenta").textContent = "";
      cargarEventosWeb($("web-evento"), "Elige el evento de la web…");
      return;
    }
    $("web-titulo").textContent = "Evento de la web: " + w.titulo + (w.fecha ? " · " + w.fecha : "");
    var faltan = apuntados.filter(function (s) { return !s.participante_id; }).length;
    $("web-cuenta").textContent = apuntados.length ? faltan + " por inscribir de " + apuntados.length : "";
    filtrarApuntados();
  }

  function normalizarBusqueda(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  }

  function filtrarApuntados() {
    var lista = $("web-lista");
    lista.textContent = "";
    if (apuntados.length === 0) {
      lista.innerHTML = '<p class="muted">Nadie se ha apuntado todavía a ese evento en la web.</p>';
      return;
    }
    var q = normalizarBusqueda($("web-buscar").value);
    var visibles = apuntados.filter(function (s) {
      return !q || normalizarBusqueda(s.nombre + " " + s.email).indexOf(q) >= 0;
    });
    if (visibles.length === 0) {
      lista.innerHTML = '<p class="muted">Nadie coincide con la búsqueda.</p>';
      return;
    }
    visibles.forEach(function (s) {
      var fila = document.createElement("div");
      fila.className = "jugador";
      var datos = document.createElement("div");
      datos.className = "datos";
      var nombre = document.createElement("strong");
      nombre.textContent = s.nombre;
      datos.appendChild(nombre);
      var detalle = document.createElement("span");
      detalle.className = "muted";
      detalle.textContent = s.email + (s.telefono ? " · +" + s.telefono : "") + (s.estado === "pendiente" ? " · solicitud sin confirmar" : "");
      datos.appendChild(detalle);
      fila.appendChild(datos);
      if (s.participante_id) {
        var hecho = document.createElement("span");
        hecho.className = "pill ok";
        hecho.textContent = s.enlazado ? "Inscrito" : "Inscrito (mismo nombre)";
        fila.appendChild(hecho);
      } else {
        var boton = document.createElement("button");
        boton.type = "button";
        boton.className = "mini primary";
        boton.textContent = "Añadir";
        boton.addEventListener("click", function () {
          boton.disabled = true;
          anadirDesdeWeb(s).then(function (error) {
            if (error) { boton.disabled = false; M.avisar(error, true); return; }
            M.avisar(s.nombre + " añadido a Inscritos.");
            cargarJugadores();
            M.cargar();
          });
        });
        fila.appendChild(boton);
      }
      lista.appendChild(fila);
    });
  }

  $("web-buscar").addEventListener("input", filtrarApuntados);

  // Trae a una persona de la web a Inscritos. Devuelve null o el error.
  function anadirDesdeWeb(s) {
    var d = M.estado.datos;
    if (!d || !d.evento) return Promise.resolve("No hay evento");
    return M.api("/api/evento/admin/participantes", {
      method: "POST",
      body: JSON.stringify({ evento_id: d.evento.id, nombre: s.nombre, signup_id: s.signup_id, sin_acceso: true })
    }).then(function (r) {
      return r.ok ? null : (r.datos.error || "No se pudo añadir a " + s.nombre);
    });
  }

  // De uno en uno: cada alta calcula su PIN de respaldo, y en el plan gratuito
  // de Cloudflare cada peticion tiene muy poco tiempo de CPU.
  $("web-anadir-todos").addEventListener("click", function () {
    var boton = $("web-anadir-todos");
    var pendientes = apuntados.filter(function (s) { return !s.participante_id && s.estado === "confirmada"; });
    if (pendientes.length === 0) { M.avisar("No queda nadie confirmado por añadir."); return; }
    if (!confirm("Se añadirán a Inscritos " + pendientes.length + " personas confirmadas en la web.\n\nQuien no venga el día del evento, retíralo antes de generar la ronda 1.\n\n¿Seguir?")) return;
    boton.disabled = true;
    var errores = [];
    (function siguiente(i) {
      if (i >= pendientes.length) {
        boton.disabled = false;
        boton.textContent = "Añadir a todos los confirmados";
        var hechos = pendientes.length - errores.length;
        M.avisar(hechos + " añadidos." + (errores.length ? " No se pudo con " + errores.length + ": " + errores.join(" · ") : ""), errores.length > 0);
        cargarJugadores();
        M.cargar();
        return;
      }
      boton.textContent = "Añadiendo " + (i + 1) + " de " + pendientes.length + "…";
      anadirDesdeWeb(pendientes[i]).then(function (error) {
        if (error) errores.push(pendientes[i].nombre + " (" + error + ")");
        // Sin plazas no tiene sentido seguir intentandolo con los demas.
        if (error && /maximo/i.test(error)) { errores.push("se ha llegado al máximo de jugadores"); siguiente(pendientes.length); return; }
        siguiente(i + 1);
      });
    })(0);
  });

  $("web-enlazar").addEventListener("click", function () {
    var valor = $("web-evento").value;
    if (!valor && !enlazadoWeb) { M.avisar("Elige el evento de la web", true); return; }
    var d = M.estado.datos;
    if (!d || !d.evento) return;
    var webId = valor ? Number(valor) : null;
    M.api("/api/evento/admin/eventos/" + encodeURIComponent(d.evento.id), {
      method: "PATCH",
      body: JSON.stringify({ evento_web_id: webId })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo enlazar", true); return; }
      M.avisar(webId ? "Evento de la web enlazado." : "Enlace con la web quitado.");
      cargarApuntados();
    });
  });

  $("web-cambiar").addEventListener("click", function () {
    $("web-con-enlace").classList.add("hidden");
    $("web-sin-enlace").classList.remove("hidden");
    cargarEventosWeb($("web-evento"), "Ninguno (quitar el enlace)").then(function () {
      if (enlazadoWeb) $("web-evento").value = String(enlazadoWeb);
    });
  });

  function cargarJugadores() {
    cargarApuntados();
    var d = M.estado.datos;
    if (!d || !d.evento) return;
    M.api("/api/evento/admin/participantes?evento_id=" + encodeURIComponent(d.evento.id)).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cargar la lista", true); return; }
      pintarJugadores(r.datos.participantes || []);
    });
  }

  // ---------------------------------------------------------------------
  //  Tope de jugadores (ajuste max_jugadores)
  // ---------------------------------------------------------------------
  // Se fija al crear el evento, pero cabe cambiarlo despues: si se apunta mas
  // gente de la prevista, la inscripcion se bloquea con "al maximo de N" y
  // antes no habia forma de subirlo desde aqui.
  var TOPE_POR_DEFECTO = 30;

  function topeActual() {
    var d = M.estado.datos;
    var a = d && d.evento ? d.evento.ajustes : null;
    var n = a ? Number(a.max_jugadores) : NaN;
    return isFinite(n) && n > 0 ? Math.round(n) : TOPE_POR_DEFECTO;
  }

  function pintarTope(ocupadas) {
    var b = $("btn-aforo");
    if (!b) return;
    var d = M.estado.datos;
    if (!d || !d.evento) { b.classList.add("hidden"); return; }
    var tope = topeActual();
    b.classList.remove("hidden");
    b.textContent = "Tope: " + ocupadas + "/" + tope;
    // Lleno: se ve a la primera por que no deja inscribir a nadie mas.
    b.style.color = ocupadas >= tope ? "#e0b84a" : "";
    b.title = ocupadas >= tope
      ? "El evento esta al completo (" + tope + "). Pulsa para subir el tope."
      : "Caben " + (tope - ocupadas) + " mas. Pulsa para cambiar el tope.";
  }

  function cambiarTope() {
    var d = M.estado.datos;
    if (!d || !d.evento) { M.avisar("Primero elige un evento", true); return; }
    var tope = topeActual();
    var respuesta = prompt(
      "¿Cuántos jugadores caben como máximo en \"" + d.evento.nombre + "\"?\n\n" +
      "Ahora el tope es " + tope + ". Puedes poner entre 2 y 512.",
      String(tope)
    );
    if (respuesta === null) return;
    var nuevo = Number(String(respuesta).replace(",", ".").trim());
    if (!isFinite(nuevo) || nuevo < 2 || nuevo > 512) {
      M.avisar("El tope tiene que ser un número entre 2 y 512", true);
      return;
    }
    nuevo = Math.round(nuevo);
    if (nuevo === tope) return;
    $("btn-aforo").disabled = true;
    M.api("/api/evento/admin/eventos/" + encodeURIComponent(d.evento.id), {
      method: "PATCH",
      body: JSON.stringify({ ajustes: { max_jugadores: nuevo } })
    }).then(function (r) {
      $("btn-aforo").disabled = false;
      if (!r.ok) { M.avisar((r.datos && r.datos.error) || "No se pudo cambiar el tope", true); return; }
      M.avisar("Ya caben " + nuevo + " jugadores.");
      // Recarga el panel: el ajuste nuevo llega en evento.ajustes.
      M.cargar();
      cargarJugadores();
    });
  }

  // ---------------------------------------------------------------------
  //  Bye para el que llega tarde
  // ---------------------------------------------------------------------
  // Solo en el suizo y mientras la ronda siga viva: con la ronda cerrada ya no
  // tiene sentido, y en el corte juegan los del cuadro.
  var ESTADOS_BYE = ["propuesta", "publicada", "en_curso", "pausada", "esperando_resultados"];

  function rondaParaBye() {
    var d = M.estado.datos;
    var r = d ? d.ronda : null;
    if (!r || r.fase !== "suizo") return null;
    return ESTADOS_BYE.indexOf(r.estado) >= 0 ? r : null;
  }

  function tieneMesa(ronda, participanteId) {
    return (ronda.mesas || []).some(function (m) {
      return (m.jugador_a && m.jugador_a.id === participanteId) || (m.jugador_b && m.jugador_b.id === participanteId);
    });
  }

  function pintarJugadores(lista) {
    var c = $("lista-jugadores");
    c.textContent = "";
    var activos = lista.filter(function (p) { return p.estado === "activo"; }).length;
    $("jugadores-cuenta").textContent = lista.length ? activos + " activos de " + lista.length : "";
    // El tope cuenta a todo el que no este excluido, igual que el servidor.
    // Las mismas plazas que cuenta el servidor: el retirado libera la suya.
    pintarTope(lista.filter(function (p) { return p.estado !== "excluido" && p.estado !== "retirado"; }).length);

    if (lista.length === 0) {
      var vacio = document.createElement("p");
      vacio.className = "muted";
      vacio.textContent = "Todavía no hay nadie inscrito.";
      c.appendChild(vacio);
      return;
    }

    lista.forEach(function (p) {
      var fila = document.createElement("div");
      fila.className = "jugador";

      if (p.foto_id) {
        var img = document.createElement("img");
        img.loading = "lazy";
        img.alt = "";
        img.src = "/api/evento/admin/participantes/" + encodeURIComponent(p.id) + "/foto";
        fila.appendChild(img);
      } else {
        var sin = document.createElement("span");
        sin.className = "sin-foto";
        sin.textContent = "sin foto";
        fila.appendChild(sin);
      }

      var datos = document.createElement("div");
      datos.className = "datos";
      var nombre = document.createElement("strong");
      nombre.textContent = p.alias ? p.nombre + " (" + p.alias + ")" : p.nombre;
      datos.appendChild(nombre);
      var detalle = document.createElement("span");
      detalle.className = "muted";
      var partes = [];
      if (p.estado !== "activo") partes.push(p.estado);
      if (p.mesa_fija) partes.push("mesa fija " + p.mesa_fija);
      if (p.telefono) partes.push("+" + p.telefono + (Number(p.telefono_del_jugador) ? " (lo puso el jugador)" : ""));
      if (p.email) partes.push(p.email);
      partes.push(Number(p.tiene_acceso) ? (p.ultimo_acceso_en ? "ha entrado" : "con enlace, sin entrar aún") : "sin acceso todavía");
      if (p.foto_estado === "pendiente_validacion") partes.push("foto sin validar");
      if (p.foto_estado === "rechazada") partes.push("foto rechazada");
      if (p.personaje) partes.push(p.personaje);
      if (p.bloqueado_hasta) partes.push("bloqueado");
      detalle.textContent = partes.join(" · ");
      datos.appendChild(detalle);
      fila.appendChild(datos);

      var acciones = document.createElement("div");
      acciones.className = "acciones";
      fila.appendChild(acciones);

      // Abrir el QR ya no corta el enlace que el jugador tenga: se puede mirar
      // y volver a mandar las veces que haga falta. Para cortar de verdad esta
      // "Cortar accesos", abajo.
      var conAcceso = Number(p.tiene_acceso) === 1;
      var qr = document.createElement("button");
      qr.className = "mini " + (conAcceso ? "ghost" : "primary");
      qr.textContent = conAcceso ? "Ver QR" : "QR y enlace";
      qr.title = conAcceso
        ? "Abre un QR para enseñárselo o volver a mandárselo. El que ya tenga sigue valiendo."
        : "Genera su QR y su enlace para mandárselo.";
      qr.addEventListener("click", function () {
        M.api("/api/evento/admin/participantes/" + encodeURIComponent(p.id) + "/token", { method: "POST", body: "{}" }).then(function (r) {
          if (!r.ok) { M.avisar(r.datos.error || "No se pudo generar el QR", true); return; }
          aplicarPestana("inscripcion");
          mostrarQr(r.datos, conAcceso ? "El enlace que ya tuviera sigue funcionando." : "");
          cargarJugadores();
        });
      });
      acciones.appendChild(qr);

      // Movil perdido o enlace que ha ido a parar a quien no debia.
      if (conAcceso) {
        var cortar = document.createElement("button");
        cortar.className = "mini ghost";
        cortar.textContent = "Cortar accesos";
        cortar.title = "Deja sin efecto TODOS los enlaces de " + p.nombre + " y le da uno nuevo.";
        cortar.addEventListener("click", function () {
          if (!confirm("Se cortarán todos los enlaces de " + p.nombre + ": los que tenga en su móvil dejarán de funcionar y se le dará uno nuevo.\n\n¿Seguir?")) return;
          M.api("/api/evento/admin/participantes/" + encodeURIComponent(p.id) + "/token", {
            method: "POST",
            body: JSON.stringify({ cortar_anteriores: true })
          }).then(function (r) {
            if (!r.ok) { M.avisar(r.datos.error || "No se pudo cortar el acceso", true); return; }
            aplicarPestana("inscripcion");
            mostrarQr(r.datos, r.datos.aviso || "");
            cargarJugadores();
          });
        });
        acciones.appendChild(cortar);
      }

      var editar = document.createElement("button");
      editar.className = "mini ghost";
      editar.textContent = "Editar";
      editar.addEventListener("click", function () { abrirEditor(fila, p); });
      acciones.appendChild(editar);

      // El que llega tarde, con la ronda ya emparejada: bye en vez de volver a
      // emparejar, que romperia las mesas que ya estan jugando.
      var rondaViva = rondaParaBye();
      if (rondaViva && p.estado === "activo" && !tieneMesa(rondaViva, p.id)) {
        var bye = document.createElement("button");
        bye.className = "mini";
        bye.textContent = "Bye ronda " + rondaViva.numero;
        bye.title = "Le da el bye de la ronda " + rondaViva.numero + " (2-0, 3 puntos) sin tocar las mesas ya emparejadas.";
        bye.addEventListener("click", function () {
          if (!confirm(p.nombre + " no tiene mesa en la ronda " + rondaViva.numero + ".\n\n" +
            "Se le da el bye: cuenta como victoria 2-0 y suma 3 puntos, y entra en el emparejamiento de la ronda siguiente.\n\n¿Seguir?")) return;
          bye.disabled = true;
          M.api("/api/evento/admin/rondas/" + encodeURIComponent(rondaViva.id) + "/bye", {
            method: "POST",
            body: JSON.stringify({ participante_id: p.id })
          }).then(function (r) {
            bye.disabled = false;
            if (!r.ok) { M.avisar((r.datos && r.datos.error) || "No se pudo dar el bye", true); return; }
            M.avisar(r.datos.puntuado
              ? p.nombre + ": bye en la ronda " + rondaViva.numero + ", ya con sus 3 puntos."
              : p.nombre + ": bye en la ronda " + rondaViva.numero + ". Sumará los 3 puntos al publicarla.");
            M.cargar();
            cargarJugadores();
          });
        });
        acciones.appendChild(bye);
      }

      var foto = document.createElement("button");
      foto.className = "mini ghost";
      foto.textContent = p.foto_id ? "Cambiar foto" : "Foto";
      foto.addEventListener("click", function () {
        if (p.consiente_foto !== 1 && !confirm("¿" + p.nombre + " acepta que se le haga una foto para el photocall y para su retrato de Shandalar con IA?\n\nTambién puede subirla desde su enlace. Publicar el retrato en el grupo lo decide en su móvil.")) return;
        fotoPara = p;
        // Sin "capture": el movil ofrece hacer la foto o elegirla de la galeria.
        abrirSelectorDeFoto($("lista-foto"), false);
      });
      acciones.appendChild(foto);

      if (p.estado !== "excluido") {
        var retirar = document.createElement("button");
        retirar.className = "mini ghost";
        retirar.textContent = p.estado === "retirado" ? "Reactivar" : "Retirar";
        retirar.addEventListener("click", function () {
          var destino = p.estado === "retirado" ? "activo" : "retirado";
          var motivo = destino === "retirado"
            ? prompt("¿Por qué se retira " + p.nombre + "? Sus partidas jugadas se conservan.", "")
            : "Reincorporado desde la mesa de control";
          if (destino === "retirado" && motivo === null) return;
          M.api("/api/evento/admin/participantes/" + encodeURIComponent(p.id), {
            method: "PATCH",
            body: JSON.stringify({ estado: destino, motivo: motivo || null })
          }).then(function (r) {
            if (!r.ok) { M.avisar(r.datos.error || "No se pudo cambiar", true); return; }
            M.avisar(p.nombre + (destino === "retirado" ? " retirado" : " reactivado"));
            cargarJugadores();
            M.cargar();
          });
        });
        acciones.appendChild(retirar);
      }

      c.appendChild(fila);
    });
  }

  // Editor en la propia fila: nombre, alias y telefono.
  function abrirEditor(fila, p) {
    var abierto = fila.querySelector(".editor-jugador");
    if (abierto) { abierto.remove(); return; }
    var caja = document.createElement("form");
    caja.className = "editor-jugador";
    caja.innerHTML =
      '<div class="rejilla-form">' +
        '<div><label>Nombre</label><input name="nombre" maxlength="120" required></div>' +
        '<div><label>Alias</label><input name="alias" maxlength="80"></div>' +
        '<div><label>Teléfono</label><input name="telefono" type="tel" inputmode="tel" maxlength="20" placeholder="600 123 456"></div>' +
        '<div><label>Email</label><input name="email" type="email" inputmode="email" maxlength="200"></div>' +
      "</div>" +
      '<div style="margin-top:0.4rem"><label>Mesa fija (opcional)</label><input name="mesa_fija" type="number" min="1" max="200" inputmode="numeric" placeholder="Vacío: mesa por sorteo" style="max-width:12rem">' +
      '<div class="muted">Juega siempre en esa mesa y su rival de cada ronda va con él. Para quien no se mueve en todo el torneo (organización, movilidad reducida…).</div></div>' +
      '<div class="row" style="margin-top:0.5rem"><button type="submit" class="mini primary">Guardar</button><button type="button" class="mini ghost" data-cancelar>Cancelar</button></div>';
    caja.nombre.value = p.nombre;
    caja.alias.value = p.alias || "";
    caja.telefono.value = p.telefono ? "+" + p.telefono : "";
    caja.email.value = p.email || "";
    caja.mesa_fija.value = p.mesa_fija || "";
    caja.querySelector("[data-cancelar]").addEventListener("click", function () { caja.remove(); });
    caja.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var telefono = caja.telefono.value.trim();
      if (telefono && !numeroParaWhatsApp(telefono)) { M.avisar("Ese teléfono no parece válido.", true); return; }
      M.api("/api/evento/admin/participantes/" + encodeURIComponent(p.id), {
        method: "PATCH",
        body: JSON.stringify({ nombre: caja.nombre.value.trim(), alias: caja.alias.value.trim() || null, telefono: telefono || null, email: caja.email.value.trim() || null, mesa_fija: caja.mesa_fija.value ? Number(caja.mesa_fija.value) : null })
      }).then(function (r) {
        if (!r.ok) { M.avisar(r.datos.error || "No se pudo guardar", true); return; }
        M.avisar("Datos guardados.");
        cargarJugadores();
        M.cargar();
      });
    });
    fila.appendChild(caja);
    caja.nombre.focus();
  }

  // Foto hecha por el organizador desde la lista (el jugador tambien puede
  // subirla desde su pantalla). Si aun no constaba su consentimiento, se anota
  // antes de subirla: se ha confirmado al pulsar el boton.
  var fotoPara = null;
  $("lista-foto").addEventListener("change", function () {
    var fichero = $("lista-foto").files && $("lista-foto").files[0];
    var p = fotoPara;
    if (!fichero || !p) return;
    prepararFoto(fichero).then(function (blob) {
      var consentimiento = p.consiente_foto === 1
        ? Promise.resolve({ ok: true })
        : M.api("/api/evento/admin/participantes/" + encodeURIComponent(p.id), { method: "PATCH", body: JSON.stringify({ consiente_foto: true }) });
      return consentimiento.then(function (r) {
        if (!r.ok) throw new Error((r.datos && r.datos.error) || "No se pudo anotar el consentimiento");
        return subirFoto(p.id, blob);
      });
    }).then(function (texto) {
      M.avisar(p.nombre + ": " + texto, /NO se guard/.test(texto));
      cargarJugadores();
    }, function (e) {
      M.avisar(e.message || "No se pudo procesar la foto", true);
    });
  });

  $("btn-aforo").addEventListener("click", cambiarTope);
})();
