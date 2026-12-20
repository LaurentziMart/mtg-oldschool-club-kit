// Compartir en WhatsApp desde el movil, sin portatil y sin la extension.
//
// En el evento la mesa de control se lleva muchas veces desde el telefono. La
// extension de Chrome solo publica desde WhatsApp Web en un portatil: si no
// esta, no sale nada al grupo. Lo que hace este modulo es preparar el mensaje
// (el texto de siempre y una imagen con los emparejamientos, los resultados o
// la clasificacion) y abrir la hoja de compartir del sistema, donde se elige
// WhatsApp y el grupo que se quiera.
//
// Es aditivo: no toca la cola de la extension, ni los envios del servidor, ni
// el resto del panel. Se cuelga de "mesa:cargada" y pone sus botones.
(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };

  // Mismas etiquetas que usa el servidor en functions/_lib/evento/outbox.js,
  // para que lo que se manda desde el movil se lea igual que lo que manda la
  // extension desde el portatil.
  var FASES = {
    cuartos: { titulo: "Cuartos de final", puesto: "cuartofinalista" },
    semifinales: { titulo: "Semifinales", puesto: "semifinalista" },
    final: { titulo: "Final", puesto: "finalista" }
  };

  function esCorte(fase) { return Object.prototype.hasOwnProperty.call(FASES, fase); }
  function etiquetaRonda(numero, fase) { return esCorte(fase) ? FASES[fase].titulo : "Ronda " + numero; }
  function nombreDe(j) { return j ? (j.alias || j.nombre || "") : ""; }
  function conSemilla(nombre, semilla) { return semilla ? nombre + " (" + semilla + ".º)" : nombre; }
  function puntos(n) { return Number(n) === 1 ? "1 pt" : (Number(n) || 0) + " pts"; }

  function datos() { return M.estado && M.estado.datos ? M.estado.datos : null; }

  function fechaLarga(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    if (p.length !== 3) return "";
    var f = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    try {
      return f.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    } catch (e) {
      return p[2] + "/" + p[1] + "/" + p[0];
    }
  }

  // ---------------------------------------------------------------------
  //  Que se puede compartir de cada pantalla: texto y filas para la imagen
  // ---------------------------------------------------------------------

  function mesasDe(ronda) {
    return (ronda.mesas || []).filter(function (m) { return m.situacion !== "anulada"; });
  }

  function emparejamientos(ronda) {
    var mesas = mesasDe(ronda);
    var corte = esCorte(ronda.fase);
    var filas = mesas.map(function (m) {
      if (m.es_bye) return { marca: "Bye", texto: nombreDe(m.jugador_a) + " descansa", derecha: "2-0" };
      var a = corte ? conSemilla(nombreDe(m.jugador_a), m.semilla_a) : nombreDe(m.jugador_a);
      var b = corte ? conSemilla(nombreDe(m.jugador_b), m.semilla_b) : nombreDe(m.jugador_b);
      return { marca: "Mesa " + m.mesa, texto: a + "  —  " + b, derecha: "" };
    });
    var lineas = mesas.map(function (m) {
      if (m.es_bye) return "Bye: " + nombreDe(m.jugador_a);
      var a = corte ? conSemilla(nombreDe(m.jugador_a), m.semilla_a) : nombreDe(m.jugador_a);
      var b = corte ? conSemilla(nombreDe(m.jugador_b), m.semilla_b) : nombreDe(m.jugador_b);
      return "Mesa " + m.mesa + ": " + a + " - " + b;
    });
    var cabecera = corte
      ? FASES[ronda.fase].titulo + (ronda.plazas ? " del Top " + ronda.plazas : "")
      : "Emparejamientos de la ronda " + ronda.numero;
    return {
      nombre: "emparejamientos",
      aviso: ronda.estado === "propuesta"
        ? "Ojo: esta ronda todavía no está publicada. Puedes mandarla al grupo, pero los jugadores no la verán en su móvil ni podrán apuntar resultados hasta que pulses «Publicar ronda»."
        : null,
      titulo: corte ? FASES[ronda.fase].titulo : "Ronda " + ronda.numero,
      subtitulo: corte && ronda.plazas ? "Top " + ronda.plazas : "Emparejamientos",
      filas: filas,
      texto: cabecera + "\n" + lineas.join("\n")
    };
  }

  function resultados(ronda) {
    var mesas = mesasDe(ronda).filter(function (m) { return !m.es_bye; });
    var pendientes = 0;
    function marcador(m) {
      if (m.resultado && m.resultado.estado === "confirmado") return m.resultado.juegos_a + "-" + m.resultado.juegos_b;
      pendientes++;
      return m.resultado && m.resultado.estado === "en_disputa" ? "en disputa" : "pendiente";
    }
    var filas = mesas.map(function (m) {
      return {
        marca: "Mesa " + m.mesa,
        texto: nombreDe(m.jugador_a) + "  \u2014  " + nombreDe(m.jugador_b),
        derecha: marcador(m)
      };
    });
    // marcador() ya ha contado las pendientes al pintar las filas.
    var lineas = mesas.map(function (m) {
      var hecho = m.resultado && m.resultado.estado === "confirmado";
      var cola = hecho ? "" : (m.resultado && m.resultado.estado === "en_disputa" ? " (en disputa)" : " (pendiente)");
      return "Mesa " + m.mesa + ": " + nombreDe(m.jugador_a) +
        (hecho ? " " + m.resultado.juegos_a + "-" + m.resultado.juegos_b + " " : " - ") +
        nombreDe(m.jugador_b) + cola;
    });
    var cola = pendientes === 0 ? "" :
      (pendientes === 1 ? "\nFalta el resultado de 1 mesa." : "\nFaltan resultados de " + pendientes + " mesas.");
    return {
      nombre: "resultados",
      titulo: etiquetaRonda(ronda.numero, ronda.fase),
      subtitulo: "Resultados",
      filas: filas,
      texto: "Resultados de " + etiquetaRonda(ronda.numero, ronda.fase).toLowerCase() + "\n" + lineas.join("\n") + cola
    };
  }

  function clasificacion(d) {
    var filas = (d.clasificacion || []).map(function (f) {
      return {
        marca: f.posicion + ".",
        texto: (f.alias || f.nombre) + (f.retirado ? "  · baja" : ""),
        derecha: puntos(f.puntos) + "  ·  " + f.victorias + "-" + f.empates + "-" + f.derrotas
      };
    });
    var lineas = (d.clasificacion || []).map(function (f) {
      return f.posicion + ". " + (f.alias || f.nombre) + " · " + puntos(f.puntos) +
        " (" + f.victorias + "-" + f.empates + "-" + f.derrotas + ")" + (f.retirado ? " · baja" : "");
    });
    var tras = d.ronda ? " tras " + etiquetaRonda(d.ronda.numero, d.ronda.fase).toLowerCase() : "";
    return {
      nombre: "clasificacion",
      titulo: "Clasificación",
      subtitulo: d.ronda ? etiquetaRonda(d.ronda.numero, d.ronda.fase) : "",
      filas: filas,
      texto: "Clasificación" + tras + "\n" + lineas.join("\n")
    };
  }

  function clasificacionFinal(d) {
    var crudas = d.clasificacion_final || [];
    function detalle(f) {
      if (f.fase === "campeon") return "gana el torneo";
      if (esCorte(f.fase)) return FASES[f.fase].puesto;
      return puntos(f.puntos);
    }
    var filas = crudas.map(function (f) {
      return {
        marca: f.posicion + ".",
        texto: (f.alias || f.nombre) + (f.retirado ? "  · baja" : ""),
        derecha: detalle(f)
      };
    });
    var lineas = crudas.map(function (f) {
      return f.posicion + ". " + (f.alias || f.nombre) + " · " + detalle(f) + (f.retirado ? " · baja" : "");
    });
    return {
      nombre: "clasificacion-final",
      titulo: "Clasificación final",
      subtitulo: d.evento ? d.evento.nombre : "",
      filas: filas,
      texto: "Clasificación final de " + (d.evento ? d.evento.nombre : "") + "\n" + lineas.join("\n")
    };
  }

  // ---------------------------------------------------------------------
  //  La imagen
  // ---------------------------------------------------------------------
  var ANCHO = 1080;
  var MARGEN = 60;
  var ALTO_FILA = 68;
  var MAX_FILAS = 26;   // mas no se lee bien en el movil
  var TIPO = "Georgia, 'Times New Roman', serif";

  function recortar(ctx, texto, ancho) {
    if (ctx.measureText(texto).width <= ancho) return texto;
    var t = texto;
    while (t.length > 1 && ctx.measureText(t + "…").width > ancho) t = t.slice(0, -1);
    return t + "…";
  }

  // Antes de cortar un nombre, se prueba con letra mas pequena: en una mesa
  // con dos nombres largos cabe todo bajando un par de puntos.
  function encajar(ctx, texto, ancho, tamanos) {
    for (var i = 0; i < tamanos.length; i++) {
      ctx.font = tamanos[i] + "px " + TIPO;
      if (ctx.measureText(texto).width <= ancho) return texto;
    }
    return recortar(ctx, texto, ancho);
  }

  function dibujar(o) {
    var filas = (o.filas || []).slice(0, MAX_FILAS);
    var sobran = (o.filas || []).length - filas.length;
    var cabecera = 228;
    var pie = 96;
    var alto = cabecera + filas.length * ALTO_FILA + (sobran > 0 ? 56 : 0) + pie;

    var c = document.createElement("canvas");
    c.width = ANCHO;
    c.height = Math.max(alto, 420);
    var ctx = c.getContext("2d");

    // Fondo de cuero oscuro con un halo calido arriba.
    var fondo = ctx.createLinearGradient(0, 0, 0, c.height);
    fondo.addColorStop(0, "#241508");
    fondo.addColorStop(0.35, "#1b100d");
    fondo.addColorStop(1, "#120b07");
    ctx.fillStyle = fondo;
    ctx.fillRect(0, 0, c.width, c.height);

    // Marco dorado.
    ctx.strokeStyle = "rgba(217, 182, 111, 0.55)";
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

    // Cabecera.
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#c8952f";
    ctx.font = "500 30px " + TIPO;
    ctx.fillText(recortar(ctx, o.club || "Oráculo del Norte Clandestina", ANCHO - MARGEN * 2), MARGEN, 86);

    ctx.fillStyle = "#f0d38c";
    ctx.font = "bold 62px " + TIPO;
    ctx.fillText(recortar(ctx, o.titulo || "", ANCHO - MARGEN * 2), MARGEN, 156);

    if (o.subtitulo) {
      ctx.fillStyle = "#e8dcc4";
      ctx.font = "italic 34px " + TIPO;
      ctx.fillText(recortar(ctx, o.subtitulo, ANCHO - MARGEN * 2), MARGEN, 200);
    }

    ctx.strokeStyle = "rgba(217, 182, 111, 0.42)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(MARGEN, cabecera - 26);
    ctx.lineTo(ANCHO - MARGEN, cabecera - 26);
    ctx.stroke();

    // Filas.
    var anchoMarca = 152;
    var y = cabecera;
    filas.forEach(function (f, i) {
      if (i % 2 === 0) {
        ctx.fillStyle = "rgba(232, 220, 196, 0.06)";
        ctx.fillRect(MARGEN - 16, y - 2, ANCHO - (MARGEN - 16) * 2, ALTO_FILA - 8);
      }
      var base = y + ALTO_FILA / 2 + 4;

      ctx.fillStyle = "#c8952f";
      ctx.font = "500 30px " + TIPO;
      ctx.textAlign = "left";
      ctx.fillText(recortar(ctx, f.marca || "", anchoMarca - 14), MARGEN, base);

      var anchoDerecha = 0;
      if (f.derecha) {
        ctx.font = "bold 34px " + TIPO;
        anchoDerecha = ctx.measureText(f.derecha).width + 28;
      }

      ctx.fillStyle = "#f3ead6";
      var libre = ANCHO - MARGEN * 2 - anchoMarca - anchoDerecha;
      // encajar() deja puesta la fuente con la que cabe el texto.
      ctx.fillText(encajar(ctx, f.texto || "", libre, [34, 31, 28, 26]), MARGEN + anchoMarca, base);

      if (f.derecha) {
        ctx.textAlign = "right";
        var flojo = f.derecha === "pendiente" || f.derecha === "en disputa";
        ctx.fillStyle = flojo ? "#b9a888" : "#f0d38c";
        ctx.font = (flojo ? "italic 28px " : "bold 34px ") + TIPO;
        ctx.fillText(f.derecha, ANCHO - MARGEN, base);
        ctx.textAlign = "left";
      }
      y += ALTO_FILA;
    });

    if (sobran > 0) {
      ctx.fillStyle = "#b9a888";
      ctx.font = "italic 30px " + TIPO;
      ctx.fillText("Y " + sobran + " más en vuestra página del torneo.", MARGEN, y + 36);
      y += 56;
    }

    // Pie.
    ctx.fillStyle = "rgba(217, 182, 111, 0.75)";
    ctx.font = "26px " + TIPO;
    ctx.fillText(recortar(ctx, o.pie || "", ANCHO - MARGEN * 2), MARGEN, c.height - 46);

    return c;
  }

  function aFichero(canvas, nombre, listo) {
    if (!canvas.toBlob) { listo(null); return; }
    canvas.toBlob(function (blob) {
      if (!blob) { listo(null); return; }
      var f = null;
      try {
        f = new File([blob], nombre + ".png", { type: "image/png" });
      } catch (e) {
        f = null;   // navegadores sin constructor de File: solo texto
      }
      listo({ blob: blob, fichero: f, url: URL.createObjectURL(blob) });
    }, "image/png");
  }

  function nombreFichero(d, base) {
    var evento = d && d.evento ? d.evento.nombre : "evento";
    var crudo = base + "-" + evento;
    if (crudo.normalize) crudo = crudo.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return crudo.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || base;
  }

  // ---------------------------------------------------------------------
  //  La hoja de compartir
  // ---------------------------------------------------------------------
  var ESTILO_PUESTO = false;

  function ponerEstilo() {
    if (ESTILO_PUESTO) return;
    ESTILO_PUESTO = true;
    var s = document.createElement("style");
    s.textContent = [
      ".cp-fondo{position:fixed;inset:0;background:rgba(8,5,3,0.86);display:flex;align-items:center;",
      "justify-content:center;padding:1rem;z-index:60;overflow:auto}",
      ".cp-caja{background:#1b100d;border:1px solid rgba(217,182,111,0.42);border-radius:12px;",
      "max-width:460px;width:100%;padding:1rem;max-height:96vh;overflow:auto}",
      ".cp-caja h3{margin:0 0 0.6rem;color:#f0d38c;font-size:1.15rem}",
      ".cp-alerta{margin:0 0 0.7rem;padding:0.6rem 0.7rem;border:1px solid rgba(224,184,74,0.55);",
      "border-radius:6px;background:rgba(224,184,74,0.12);color:#e8d6a8;font-size:0.92rem;line-height:1.35}",
      ".cp-vista{display:block;width:100%;border:1px solid rgba(217,182,111,0.3);border-radius:8px;",
      "background:#120b07;margin-bottom:0.7rem}",
      ".cp-caja textarea{width:100%;min-height:7rem;margin:0.2rem 0 0.7rem}",
      ".cp-caja .row{gap:0.4rem;flex-wrap:wrap}",
      ".cp-caja button{min-height:2.6rem}",
      ".cp-nota{color:#b9a888;font-size:0.85rem;margin:0.5rem 0 0}"
    ].join("");
    document.head.appendChild(s);
  }

  function el(etiqueta, clase, texto) {
    var n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }

  function boton(cont, texto, clase, fn) {
    var b = el("button", clase, texto);
    b.type = "button";
    b.addEventListener("click", fn);
    cont.appendChild(b);
    return b;
  }

  // o = { nombre, titulo, subtitulo, filas, texto, sinImagen }
  function abrirHoja(o) {
    ponerEstilo();
    var d = datos();
    var fondo = el("div", "cp-fondo");
    var caja = el("div", "cp-caja");
    caja.appendChild(el("h3", null, "Compartir en WhatsApp"));

    // Mandar las mesas al grupo no las hace oficiales: si la ronda sigue sin
    // publicar, los jugadores no la ven en su movil ni pueden apuntar nada.
    if (o.aviso) {
      var alerta = el("p", "cp-alerta", o.aviso);
      caja.appendChild(alerta);
    }

    var imagen = null;
    var img = null;
    if (!o.sinImagen) {
      img = document.createElement("img");
      img.className = "cp-vista";
      img.alt = "Vista previa de la imagen";
      caja.appendChild(img);
    }

    var area = document.createElement("textarea");
    area.value = o.texto || "";
    area.setAttribute("aria-label", "Texto del mensaje");
    caja.appendChild(area);

    var acciones = el("div", "row");
    caja.appendChild(acciones);
    var nota = el("p", "cp-nota", "");
    caja.appendChild(nota);

    var cerrarFila = el("div", "row");
    cerrarFila.style.marginTop = "0.6rem";
    boton(cerrarFila, "Cerrar", "mini ghost", cerrar);
    caja.appendChild(cerrarFila);

    fondo.appendChild(caja);
    fondo.addEventListener("click", function (ev) { if (ev.target === fondo) cerrar(); });
    document.addEventListener("keydown", conEscape);
    document.body.appendChild(fondo);

    // La imagen se prepara ANTES de que se pulse nada: al compartir hace falta
    // que la llamada salga del propio toque, sin esperas por medio.
    if (!o.sinImagen) {
      var canvas = dibujar({
        titulo: o.titulo,
        subtitulo: o.subtitulo,
        filas: o.filas,
        club: d && d.evento ? d.evento.nombre : null,
        pie: "Oráculo del Norte Clandestina" + (d && d.evento && d.evento.fecha ? "  ·  " + fechaLarga(d.evento.fecha) : "")
      });
      aFichero(canvas, nombreFichero(d, o.nombre), function (r) {
        imagen = r;
        if (r) img.src = r.url; else if (img) img.remove();
        pintarAcciones();
      });
    } else {
      pintarAcciones();
    }

    function pintarAcciones() {
      acciones.innerHTML = "";
      var hayHoja = !!navigator.share;
      var conFichero = !!(imagen && imagen.fichero && navigator.canShare &&
        navigator.canShare({ files: [imagen.fichero] }));

      if (conFichero) {
        boton(acciones, "Compartir imagen y texto", "primary mini", function () {
          navigator.share({ files: [imagen.fichero], text: area.value }).then(cerrar, function () {});
        });
      }
      if (hayHoja) {
        boton(acciones, conFichero ? "Solo el texto" : "Compartir el texto", "mini", function () {
          navigator.share({ text: area.value }).then(cerrar, function () {});
        });
      }
      if (!hayHoja) {
        boton(acciones, "Abrir WhatsApp con el texto", "primary mini", function () {
          window.open("https://wa.me/?text=" + encodeURIComponent(area.value), "_blank", "noopener");
        });
      }
      boton(acciones, "Copiar texto", "mini ghost", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(area.value).then(function () { M.avisar("Texto copiado."); }, function () { area.select(); });
        } else {
          area.select();
        }
      });
      if (imagen) {
        boton(acciones, "Guardar la imagen", "mini ghost", function () {
          var a = document.createElement("a");
          a.href = imagen.url;
          a.download = (imagen.fichero && imagen.fichero.name) || "tabla.png";
          a.click();
        });
      }
      // Sin imagen (el aviso suelto) no hay nada que guardar: la nota de
      // "este navegador no comparte imagenes" alli sobraria.
      if (!hayHoja) {
        nota.textContent = "Sin hoja de compartir: se abre WhatsApp Web con el texto ya escrito.";
      } else if (conFichero || o.sinImagen) {
        nota.textContent = "Se abre la hoja del sistema: elige WhatsApp y el grupo.";
      } else {
        nota.textContent = "Este navegador comparte texto, pero no imágenes: guárdala y adjúntala a mano.";
      }
    }

    function cerrar() {
      document.removeEventListener("keydown", conEscape);
      if (imagen && imagen.url) URL.revokeObjectURL(imagen.url);
      fondo.remove();
    }
    function conEscape(ev) { if (ev.key === "Escape") cerrar(); }
  }

  // ---------------------------------------------------------------------
  //  Los botones del panel
  // ---------------------------------------------------------------------
  function ponerBoton(cont, id, texto, clase, fn) {
    if (!cont || $(id)) return;
    var b = el("button", clase, texto);
    b.type = "button";
    b.id = id;
    b.addEventListener("click", fn);
    cont.appendChild(b);
  }

  function colocar() {
    var d = datos();
    if (!d || !d.evento) return;

    // Ronda: emparejamientos y resultados. El contenedor se repinta en cada
    // carga, asi que el boton se vuelve a poner aqui cada vez.
    if (d.ronda && (d.ronda.mesas || []).length > 0) {
      var controles = $("controles-ronda");
      ponerBoton(controles, "cp-emparejamientos", "Compartir emparejamientos", "mini", function () {
        abrirHoja(emparejamientos(datos().ronda));
      });
      var hayAlguno = mesasDe(d.ronda).some(function (m) {
        return !m.es_bye && m.resultado && m.resultado.estado === "confirmado";
      });
      if (hayAlguno) {
        ponerBoton(controles, "cp-resultados", "Compartir resultados", "mini", function () {
          abrirHoja(resultados(datos().ronda));
        });
      }
    }

    // Clasificacion del suizo.
    if ((d.clasificacion || []).length > 0) {
      var cab = $("clasif-titulo") ? $("clasif-titulo").parentNode : null;
      ponerBoton(cab, "cp-clasificacion", "Compartir", "mini", function () {
        abrirHoja(clasificacion(datos()));
      });
    }

    // Clasificacion final.
    if ((d.clasificacion_final || []).length > 0) {
      var botonFinal = $("btn-publicar-final");
      ponerBoton(botonFinal ? botonFinal.parentNode : null, "cp-final", "Compartir", "mini", function () {
        abrirHoja(clasificacionFinal(datos()));
      });
    }
  }

  document.addEventListener("mesa:cargada", colocar);

  // Aviso suelto al grupo: el mismo texto que escribe la organizacion, pero
  // por la hoja de compartir en vez de por la cola de la extension.
  var filaAviso = $("wa-aviso") ? $("wa-aviso").parentNode : null;
  ponerBoton(filaAviso, "cp-aviso", "Compartir por WhatsApp", "mini", function () {
    var texto = $("wa-aviso-texto").value.trim();
    if (!texto) { M.avisar("Escribe el aviso", true); return; }
    abrirHoja({ nombre: "aviso", texto: texto, sinImagen: true });
  });

  window.CompartirWA = {
    abrir: abrirHoja,
    emparejamientos: emparejamientos,
    resultados: resultados,
    clasificacion: clasificacion,
    clasificacionFinal: clasificacionFinal,
    dibujar: dibujar
  };
})();
