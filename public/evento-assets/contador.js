// Contador de vidas en la pantalla del jugador (/evento/).
//
// Pantalla completa para llevar las vidas de la partida: 20 cada jugador. Dos
// paneles de color; el de arriba es el del rival y esta girado, para que lo
// lea desde el otro lado de la mesa. En cada panel, tocar la parte izquierda
// resta una vida y la derecha suma una; manteniendo pulsado cambia mas rapido.
// Cada panel tiene su fondo, que cada jugador elige: regiones de un mundo de
// fantasia, un mapa en pergamino o un color liso. El boton hexagonal del
// centro abre las opciones: lanzar una moneda de plata antigua (cara, un sol
// con rostro; cruz, una serpiente enroscada), las cartas de azar de Old School
// (cartas-azar.js: Mana Clash, Bottle of Suleiman...), los fondos, empezar
// otra partida a 20, el sonido y volver.
//
// Los sonidos se sintetizan aqui con Web Audio. Si en
// /evento-assets/contador/ hay ficheros propios (dano.mp3, cura.mp3,
// derrota.mp3, nueva.mp3, moneda.mp3) se usan en su lugar; el que falte se
// sintetiza. Se pueden silenciar y la eleccion se recuerda.
//
// Las vidas se guardan en localStorage por ronda: si se cierra la pantalla o
// se bloquea el movil, al volver siguen ahi. En una ronda nueva empieza a 20.
// Mientras esta abierta se pide que la pantalla no se apague (Wake Lock).
//
// index.html solo necesita el boton #btn-contador y llamar a
// ContadorVidas.datos({ yo, rival, clave }) cuando sabe la mesa.

(function () {
  "use strict";

  var VIDAS = 20;
  var CLAVE = "oraculo_contador";
  var CLAVE_SONIDO = "oraculo_contador_sonido";
  var ESPERA_REPETIR = 450;
  var CADA_REPETIR = 150;
  var CARPETA = "/evento-assets/contador/";

  var datos = { yo: null, rival: null, clave: "libre" };
  var estado = null; // { clave, vidas: [yo, rival] }
  var caja = null;
  var bloqueo = null;

  function t(texto) { return window.Idioma ? window.Idioma.traducir(texto) : texto; }
  function leer(clave) { try { return localStorage.getItem(clave); } catch (e) { return null; } }
  function guardar(clave, valor) { try { localStorage.setItem(clave, valor); } catch (e) {} }

  function cargarEstado() {
    var v = null;
    try { v = JSON.parse(leer(CLAVE) || "null"); } catch (e) {}
    estado = v && v.clave === datos.clave && Array.isArray(v.vidas) && v.vidas.length === 2 ? v : { clave: datos.clave, vidas: [VIDAS, VIDAS] };
  }
  function guardarEstado() { guardar(CLAVE, JSON.stringify(estado)); }

  // ---------------------------------------------------------------------
  //  Sonidos
  // ---------------------------------------------------------------------
  var audio = null;
  var conSonido = leer(CLAVE_SONIDO) !== "0";
  var ultimoSonido = 0;
  // Ficheros propios: { nombre: <audio> } solo los que han cargado bien.
  var ficheros = {};
  var ficherosPedidos = false;

  function pedirFicheros() {
    if (ficherosPedidos) return;
    ficherosPedidos = true;
    ["dano", "cura", "derrota", "nueva", "moneda"].forEach(function (n) {
      try {
        var a = new Audio();
        a.preload = "auto";
        a.addEventListener("canplaythrough", function () { ficheros[n] = a; }, { once: true });
        a.src = CARPETA + n + ".mp3";
      } catch (e) {}
    });
  }

  function contexto() {
    if (!audio) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audio = new Ctx();
    }
    if (audio.state === "suspended") audio.resume();
    return audio;
  }

  function tono(ctx, tipo, frecuencia, inicio, duracion, volumen, hasta) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(frecuencia, inicio);
    if (hasta) o.frequency.exponentialRampToValueAtTime(hasta, inicio + duracion);
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.exponentialRampToValueAtTime(volumen, inicio + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + duracion);
    o.connect(g).connect(ctx.destination);
    o.start(inicio);
    o.stop(inicio + duracion + 0.05);
  }

  function ruido(ctx, inicio, duracion, volumen, corte) {
    var muestras = Math.floor(ctx.sampleRate * duracion);
    var buffer = ctx.createBuffer(1, muestras, ctx.sampleRate);
    var canal = buffer.getChannelData(0);
    for (var i = 0; i < muestras; i++) canal[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / muestras, 3);
    var fuente = ctx.createBufferSource();
    fuente.buffer = buffer;
    var filtro = ctx.createBiquadFilter();
    filtro.type = "lowpass";
    filtro.frequency.value = corte;
    var g = ctx.createGain();
    g.gain.value = volumen;
    fuente.connect(filtro).connect(g).connect(ctx.destination);
    fuente.start(inicio);
  }

  var SONIDOS = {
    // Golpe sordo de espada contra escudo.
    dano: function (ctx, a) {
      ruido(ctx, a, 0.16, 0.55, 900);
      tono(ctx, "sine", 150, a, 0.2, 0.5, 55);
      tono(ctx, "square", 420, a, 0.05, 0.05, 300);
    },
    // Campanilla de curacion: dos notas que suben.
    cura: function (ctx, a) {
      tono(ctx, "triangle", 784, a, 0.35, 0.22);
      tono(ctx, "triangle", 1175, a + 0.07, 0.45, 0.18);
      tono(ctx, "sine", 2350, a + 0.07, 0.25, 0.04);
    },
    // Gong grave al caer a 0.
    derrota: function (ctx, a) {
      [[98, 0.35], [147, 0.2], [233, 0.12], [311, 0.07]].forEach(function (p) { tono(ctx, "sine", p[0], a, 2.6, p[1], p[0] * 0.97); });
      ruido(ctx, a, 0.4, 0.3, 400);
    },
    // Arpegio al empezar una partida.
    nueva: function (ctx, a) {
      [392, 494, 587, 784].forEach(function (f, i) { tono(ctx, "triangle", f, a + i * 0.09, 0.5, 0.16); });
    },
    // Moneda: tintineo al lanzarla y botes al caer.
    moneda: function (ctx, a) {
      tono(ctx, "sine", 2637, a, 0.25, 0.12);
      tono(ctx, "sine", 3951, a, 0.18, 0.06);
      [1.45, 1.62, 1.72].forEach(function (d, i) {
        tono(ctx, "sine", 2349, a + d, 0.18 - i * 0.04, 0.1 - i * 0.025);
        tono(ctx, "sine", 3520, a + d, 0.12, 0.04);
      });
    },
  };

  function sonar(nombre, forzar) {
    if (!conSonido) return;
    var ahora = Date.now();
    // Al mantener pulsado, no mas de un sonido cada 90 ms.
    if (!forzar && ahora - ultimoSonido < 90) return;
    ultimoSonido = ahora;
    try {
      if (ficheros[nombre]) {
        ficheros[nombre].cloneNode().play().catch(function () {});
        return;
      }
      var ctx = contexto();
      if (ctx) SONIDOS[nombre](ctx, ctx.currentTime + 0.01);
    } catch (e) {}
  }

  function vibrar(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  // ---------------------------------------------------------------------
  //  Moneda de plata antigua: cara (un sol con rostro) y cruz (una serpiente
  //  enroscada). Las imagenes estan pintadas con el modelo de los retratos
  //  (FLUX.2 klein) y recortadas en circulo con fondo transparente.
  // ---------------------------------------------------------------------
  var IMAGEN_CARA = CARPETA + "moneda-cara.webp";
  var IMAGEN_CRUZ = CARPETA + "moneda-cruz.webp";

  function precargarMoneda() {
    [IMAGEN_CARA, IMAGEN_CRUZ].forEach(function (src) { var i = new Image(); i.src = src; });
  }

  var giro = 0; // grados acumulados: 0 = cara arriba
  var lanzando = false;

  function aleatorio() {
    try {
      var b = new Uint8Array(1);
      crypto.getRandomValues(b);
      return b[0] & 1;
    } catch (e) {
      return Math.random() < 0.5 ? 1 : 0;
    }
  }

  function lanzarMoneda() {
    if (lanzando) return;
    var moneda = caja.querySelector(".ct-moneda");
    if (!moneda) return;
    lanzando = true;
    var cruz = aleatorio() === 1;
    var vuelo = caja.querySelector(".ct-vuelo");
    var texto = caja.querySelector(".ct-moneda-resultado");
    texto.textContent = "";
    texto.classList.remove("ver");
    var actualCruz = ((giro % 360) + 360) % 360 === 180;
    giro += 360 * 6 + (cruz !== actualCruz ? 180 : 0);
    moneda.style.transform = "rotateY(" + giro + "deg)";
    vuelo.classList.remove("tirada");
    void vuelo.offsetWidth;
    vuelo.classList.add("tirada");
    sonar("moneda", true);
    vibrar(15);
    setTimeout(function () {
      texto.textContent = t(cruz ? "¡Cruz!" : "¡Cara!");
      texto.classList.add("ver");
      vibrar([30, 40, 30]);
      lanzando = false;
    }, 1750);
  }

  // ---------------------------------------------------------------------
  //  Pantalla
  // ---------------------------------------------------------------------
  // Fondo de cada panel, a elegir por cada jugador. Los de imagen son regiones
  // de un mundo de fantasia (una por color de mana) y un mapa en pergamino,
  // pintados con FLUX.2 klein a partir de descripciones propias; los de color
  // son paneles lisos. "claro": el texto va oscuro.
  var FONDOS = [
    { id: "mapa", nombre: "Mapa", claro: true },
    { id: "llanuras", nombre: "Llanuras" },
    { id: "islas", nombre: "Islas" },
    { id: "pantano", nombre: "Pantano" },
    { id: "montanas", nombre: "Montañas" },
    { id: "bosque", nombre: "Bosque" },
    { id: "azul", nombre: "Azul", color: "#4350ff", claro: true },
    { id: "rosa", nombre: "Rosa", color: "#f796fb", claro: true },
  ];
  var FONDOS_POR_DEFECTO = ["mapa", "montanas"]; // yo (abajo), rival (arriba)
  var CLAVE_FONDOS = "oraculo_contador_fondos";
  var fondos = leerFondos();

  function fondoPorId(id) {
    for (var k = 0; k < FONDOS.length; k++) if (FONDOS[k].id === id) return FONDOS[k];
    return null;
  }
  function leerFondos() {
    var v = null;
    try { v = JSON.parse(leer(CLAVE_FONDOS) || "null"); } catch (e) {}
    return [0, 1].map(function (i) { return v && fondoPorId(v[i]) ? v[i] : FONDOS_POR_DEFECTO[i]; });
  }
  function fondoImagen(f, mini) { return CARPETA + "fondos/" + f.id + (mini ? "-mini" : "") + ".webp"; }

  function aplicarFondo(i) {
    var m = caja.querySelector('[data-jugador="' + i + '"]');
    var f = fondoPorId(fondos[i]);
    m.style.background = f.color ? f.color : "url('" + fondoImagen(f) + "') center / cover, #2a1d14";
    m.classList.toggle("claro", Boolean(f.claro));
    m.classList.toggle("imagen", !f.color);
  }

  var ESTILO =
    ".contador{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;gap:22px;background:#0d0806;padding:calc(6px + env(safe-area-inset-top)) 0 calc(6px + env(safe-area-inset-bottom));" +
    "user-select:none;-webkit-user-select:none;touch-action:manipulation;font-family:'Arial Rounded MT Bold','Nunito','Varela Round',system-ui,sans-serif}" +
    ".ct-panel{position:relative;flex:1;display:flex;border-radius:28px;overflow:hidden;color:#f6ebcf;text-shadow:0 2px 3px #000,0 0 18px rgba(0,0,0,.8);transition:filter .3s;box-shadow:inset 0 0 0 2px rgba(217,182,111,.55),inset 0 0 40px rgba(0,0,0,.55)}" +
    ".ct-panel.claro{color:#22140a;text-shadow:0 0 14px rgba(255,244,220,.9)}" +
    ".ct-panel:not(.imagen){box-shadow:none;text-shadow:none;color:#000}" +
    // Velo para que los numeros se lean sobre la imagen.
    ".ct-panel.imagen::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse 55% 45% at 50% 50%,rgba(0,0,0,.45),rgba(0,0,0,.12) 75%)}" +
    ".ct-panel.imagen.claro::before{background:radial-gradient(ellipse 55% 45% at 50% 50%,rgba(255,246,226,.55),rgba(255,246,226,0) 75%)}" +
    ".ct-panel.rival{transform:rotate(180deg)}" +
    ".ct-panel.derrotado{filter:saturate(.25) brightness(.55)}" +
    ".ct-zona{position:relative;z-index:1;flex:1;display:flex;align-items:center;padding:0 12%;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".ct-zona.mas{justify-content:flex-end}.ct-zona:active{background:rgba(255,255,255,.12)}" +
    ".ct-signo{font-family:Georgia,serif;font-size:3.2rem;font-weight:700;line-height:1;opacity:.55}" +
    ".ct-centro{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}" +
    ".ct-nombre{font-family:'Planewalker',Georgia,serif;font-size:1.2rem;opacity:.9;max-width:60%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:.2rem}" +
    ".ct-vidas{font-family:'Planewalker',Georgia,serif;font-size:min(36vw,25vh);line-height:.95;font-variant-numeric:tabular-nums}" +
    ".ct-estado{min-height:1.5rem;font-family:'Planewalker',Georgia,serif;font-size:1.2rem}" +
    ".ct-cambio{position:absolute;z-index:1;top:12%;left:50%;transform:translateX(-50%);font-family:'Planewalker',Georgia,serif;font-size:2rem;opacity:0;transition:opacity .25s}" +
    ".ct-cambio.ver{opacity:.9}" +
    ".ct-golpe{animation:ctgolpe .18s}@keyframes ctgolpe{0%,100%{transform:translateX(0)}30%{transform:translateX(-7px)}60%{transform:translateX(6px)}}" +
    // Boton hexagonal del centro.
    ".ct-menu{position:absolute;left:50%;top:50%;width:86px;height:96px;margin:-48px 0 0 -43px;z-index:2;border:none;padding:0;min-height:0;background:none;cursor:pointer;filter:drop-shadow(0 0 8px rgba(240,200,110,.55))}" +
    ".ct-menu svg{width:100%;height:100%;display:block}" +
    // Opciones.
    ".ct-capa{position:absolute;inset:0;z-index:3;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.8);padding:1.2rem}" +
    ".ct-opciones{width:100%;max-width:20rem;display:grid;gap:.7rem}" +
    ".ct-opciones button,.ct-mesa-moneda button{min-height:3.4rem;border-radius:18px;border:none;background:#1d1d22;color:#fff;font:inherit;font-size:1.1rem;font-weight:700;box-shadow:inset 0 0 0 2px rgba(255,255,255,.08)}" +
    ".ct-opciones button.moneda-btn{background:linear-gradient(#e4e8ee,#9aa3ad);color:#1b1f24}" +
    ".ct-opciones button.cartas-btn{background:linear-gradient(#f6e3ad,#c8952f);color:#2a1d0a}" +
    // Elegir fondo.
    ".ct-fondos{width:100%;max-width:22rem;display:grid;gap:.8rem}" +
    ".ct-fondos h3{margin:0;text-align:center;color:#f0d38c;font-family:'Planewalker',Georgia,serif;font-weight:normal;font-size:1.5rem}" +
    ".ct-rejilla{display:grid;grid-template-columns:repeat(4,1fr);gap:.55rem}" +
    ".ct-rejilla button{min-height:0;padding:0;border-radius:14px;border:2px solid transparent;background:#1d1d22;color:#fff;font:inherit;font-size:.78rem;overflow:hidden;display:flex;flex-direction:column}" +
    ".ct-rejilla button.elegido{border-color:#f0d38c;box-shadow:0 0 12px rgba(240,211,140,.6)}" +
    ".ct-rejilla .muestra{display:block;width:100%;aspect-ratio:1}" +
    ".ct-rejilla .nombre-fondo{display:block;padding:.25rem 0}" +
    ".ct-fondos > button{min-height:3.2rem;border-radius:18px;border:none;background:#1d1d22;color:#fff;font:inherit;font-weight:700}" +
    // Moneda.
    ".ct-mesa-moneda{display:flex;flex-direction:column;align-items:center;gap:1.1rem;width:100%;max-width:20rem}" +
    ".ct-escena{width:min(62vw,40vh);height:min(62vw,40vh);perspective:900px;cursor:pointer}" +
    ".ct-vuelo{width:100%;height:100%}" +
    ".ct-vuelo.tirada{animation:cttirar 1.7s cubic-bezier(.3,.7,.4,1)}" +
    "@keyframes cttirar{0%{transform:translateY(0) scale(1)}40%{transform:translateY(-30vh) scale(1.15)}80%{transform:translateY(0) scale(1)}88%{transform:translateY(-3vh)}100%{transform:translateY(0)}}" +
    ".ct-moneda{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform 1.6s cubic-bezier(.15,.6,.25,1)}" +
    ".ct-cara,.ct-cruz{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:50%;box-shadow:0 12px 34px rgba(0,0,0,.75),0 0 22px rgba(220,228,240,.12)}" +
    ".ct-cruz{transform:rotateY(180deg)}" +
    ".ct-cara img,.ct-cruz img{width:100%;height:100%;display:block;-webkit-user-drag:none;pointer-events:none}" +
    ".ct-moneda-resultado{min-height:2.6rem;font-size:2.2rem;font-weight:700;color:#e3e8ee;opacity:0;transform:scale(.8);transition:opacity .2s,transform .2s}" +
    ".ct-moneda-resultado.ver{opacity:1;transform:scale(1)}" +
    ".ct-moneda-ayuda{color:rgba(255,255,255,.55);font-size:.95rem;text-align:center}" +
    ".ct-mesa-moneda button{width:100%}" +
    "@media (prefers-reduced-motion:reduce){.ct-golpe,.ct-vuelo.tirada{animation:none}.ct-moneda{transition-duration:.3s}}";

  var HEXAGONO =
    '<svg viewBox="0 0 86 96" aria-hidden="true"><defs><linearGradient id="ct-hex" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#fbe7a8"/><stop offset=".5" stop-color="#c8952f"/><stop offset="1" stop-color="#6e4a0c"/></linearGradient></defs>' +
    '<path d="M43 3 L81 25 L81 71 L43 93 L5 71 L5 25 Z" fill="#1a110b" stroke="url(#ct-hex)" stroke-width="6" stroke-linejoin="round"/>' +
    '<g stroke="#f0d38c" stroke-width="5.5" stroke-linecap="round"><path d="M28 37 H58"/><path d="M28 48 H58"/><path d="M28 59 H58"/></g></svg>';

  function crear() {
    var estilo = document.createElement("style");
    estilo.textContent = ESTILO;
    document.head.appendChild(estilo);

    caja = document.createElement("section");
    caja.className = "contador hidden";
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-label", "Contador de vidas");
    caja.appendChild(panel(1, "rival"));
    caja.appendChild(panel(0, "yo"));
    aplicarFondo(0);
    aplicarFondo(1);

    var menu = document.createElement("button");
    menu.type = "button";
    menu.className = "ct-menu";
    menu.setAttribute("aria-label", "Opciones");
    menu.innerHTML = HEXAGONO;
    menu.addEventListener("click", abrirOpciones);
    caja.appendChild(menu);

    document.body.appendChild(caja);
  }

  function panel(i, clase) {
    var m = document.createElement("div");
    m.className = "ct-panel " + clase;
    m.setAttribute("data-jugador", String(i));
    var centro = document.createElement("div");
    centro.className = "ct-centro";
    centro.innerHTML = '<div class="ct-nombre" data-sin-traducir></div><div class="ct-vidas" data-sin-traducir></div><div class="ct-estado"></div>';
    var cambio = document.createElement("div");
    cambio.className = "ct-cambio";
    cambio.setAttribute("data-sin-traducir", "");
    m.appendChild(zona("menos", "−", "Restar una vida", function () { cambiar(i, -1); }));
    m.appendChild(zona("mas", "+", "Sumar una vida", function () { cambiar(i, 1); }));
    m.appendChild(centro);
    m.appendChild(cambio);
    return m;
  }

  function zona(clase, signo, etiqueta, accion) {
    var z = document.createElement("div");
    z.className = "ct-zona " + clase;
    z.setAttribute("role", "button");
    z.setAttribute("aria-label", etiqueta);
    z.innerHTML = '<span class="ct-signo" data-sin-traducir>' + signo + "</span>";
    pulsable(z, accion);
    return z;
  }

  // Toque: un cambio. Mantener pulsado: se repite cada poco.
  function pulsable(el, accion) {
    var espera = null;
    var repetir = null;
    function parar() { clearTimeout(espera); clearInterval(repetir); espera = repetir = null; }
    el.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      parar();
      accion();
      espera = setTimeout(function () { repetir = setInterval(accion, CADA_REPETIR); }, ESPERA_REPETIR);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { el.addEventListener(n, parar); });
    el.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  }

  // Capa sobre el contador (opciones o moneda). Tocar fuera la cierra.
  function capa(contenido) {
    cerrarCapa();
    var c = document.createElement("div");
    c.className = "ct-capa";
    c.appendChild(contenido);
    c.addEventListener("click", function (ev) { if (ev.target === c) cerrarCapa(); });
    caja.appendChild(c);
    return c;
  }
  function cerrarCapa() {
    var c = caja && caja.querySelector(".ct-capa");
    if (c) c.remove();
    lanzando = false;
  }

  function opcion(texto, alPulsar, clase) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = texto;
    if (clase) b.className = clase;
    b.addEventListener("click", alPulsar);
    return b;
  }

  function abrirOpciones() {
    var o = document.createElement("div");
    o.className = "ct-opciones";
    o.appendChild(opcion("Lanzar moneda", abrirMoneda, "moneda-btn"));
    // Las cartas que piden tirada (cartas-azar.js). Si no esta el fichero, el
    // contador sigue funcionando igual: solo falta el boton.
    if (window.CartasAzar) o.appendChild(opcion("Cartas de azar", function () { window.CartasAzar.abrir(API); }, "cartas-btn"));
    o.appendChild(opcion("Tu fondo", function () { abrirFondos(0); }));
    o.appendChild(opcion("Fondo del rival", function () { abrirFondos(1); }));
    o.appendChild(opcion("Reiniciar a 20 vidas", function () {
      if (!confirm("¿Empezar otra partida a 20 vidas?")) return;
      estado.vidas = [VIDAS, VIDAS];
      guardarEstado();
      pintar();
      sonar("nueva", true);
      cerrarCapa();
    }));
    var bSonido = opcion(conSonido ? "Sonido: sí" : "Sonido: no", function () {
      conSonido = !conSonido;
      guardar(CLAVE_SONIDO, conSonido ? "1" : "0");
      bSonido.textContent = conSonido ? "Sonido: sí" : "Sonido: no";
      if (conSonido) sonar("cura", true);
    });
    o.appendChild(bSonido);
    o.appendChild(opcion("Volver a mi mesa", cerrar));
    o.appendChild(opcion("Seguir jugando", cerrarCapa));
    capa(o);
  }

  // Fondo de un panel: rejilla con las miniaturas. Se recuerda en este movil.
  function abrirFondos(i) {
    var f = document.createElement("div");
    f.className = "ct-fondos";
    var h = document.createElement("h3");
    h.textContent = i === 0 ? "Tu fondo" : "Fondo del rival";
    f.appendChild(h);
    var rejilla = document.createElement("div");
    rejilla.className = "ct-rejilla";
    FONDOS.forEach(function (fondo) {
      var b = document.createElement("button");
      b.type = "button";
      if (fondo.id === fondos[i]) b.className = "elegido";
      var muestra = document.createElement("span");
      muestra.className = "muestra";
      muestra.style.background = fondo.color || "url('" + fondoImagen(fondo, true) + "') center / cover";
      var nombre = document.createElement("span");
      nombre.className = "nombre-fondo";
      nombre.textContent = fondo.nombre;
      b.appendChild(muestra);
      b.appendChild(nombre);
      b.addEventListener("click", function () {
        fondos[i] = fondo.id;
        guardar(CLAVE_FONDOS, JSON.stringify(fondos));
        aplicarFondo(i);
        cerrarCapa();
      });
      rejilla.appendChild(b);
    });
    f.appendChild(rejilla);
    f.appendChild(opcion("Seguir jugando", cerrarCapa));
    capa(f);
  }

  function abrirMoneda() {
    var m = document.createElement("div");
    m.className = "ct-mesa-moneda";
    m.innerHTML =
      '<div class="ct-escena" role="button" aria-label="Lanzar moneda"><div class="ct-vuelo"><div class="ct-moneda" style="transform:rotateY(' + giro + 'deg)">' +
      '<div class="ct-cara"><img src="' + IMAGEN_CARA + '" alt=""></div><div class="ct-cruz"><img src="' + IMAGEN_CRUZ + '" alt=""></div></div></div></div>' +
      '<div class="ct-moneda-resultado" data-sin-traducir></div>' +
      '<div class="ct-moneda-ayuda">Toca la moneda para lanzarla otra vez</div>';
    m.querySelector(".ct-escena").addEventListener("click", lanzarMoneda);
    m.appendChild(opcion("Seguir jugando", cerrarCapa));
    capa(m);
    lanzarMoneda();
  }

  // Cambio acumulado que se ve unos segundos ("-3", "+2").
  var acumulado = [0, 0];
  var borrarAcumulado = [null, null];

  function cambiar(i, delta) {
    var antes = estado.vidas[i];
    estado.vidas[i] = Math.max(-99, Math.min(999, antes + delta));
    guardarEstado();
    acumulado[i] += delta;
    clearTimeout(borrarAcumulado[i]);
    borrarAcumulado[i] = setTimeout(function () { acumulado[i] = 0; pintar(); }, 1800);
    if (antes > 0 && estado.vidas[i] <= 0) {
      sonar("derrota", true);
      vibrar([60, 80, 200]);
    } else {
      sonar(delta < 0 ? "dano" : "cura");
      vibrar(delta < 0 ? 25 : 12);
    }
    if (delta < 0) {
      var v = caja.querySelector('[data-jugador="' + i + '"] .ct-vidas');
      v.classList.remove("ct-golpe");
      void v.offsetWidth;
      v.classList.add("ct-golpe");
    }
    pintar();
  }

  function pintar() {
    if (!caja) return;
    [0, 1].forEach(function (i) {
      var m = caja.querySelector('[data-jugador="' + i + '"]');
      var vidas = estado.vidas[i];
      m.querySelector(".ct-nombre").textContent = i === 0 ? datos.yo || t("Tú") : datos.rival || t("Rival");
      m.querySelector(".ct-vidas").textContent = String(vidas);
      m.querySelector(".ct-estado").textContent = vidas <= 0 ? t("Derrotado") : "";
      m.classList.toggle("derrotado", vidas <= 0);
      var c = m.querySelector(".ct-cambio");
      var a = acumulado[i];
      c.textContent = a > 0 ? "+" + a : a < 0 ? "−" + -a : "";
      c.className = "ct-cambio" + (a ? " ver" : "");
    });
  }

  // ---------------------------------------------------------------------
  //  Abrir y cerrar
  // ---------------------------------------------------------------------
  function pedirPantallaEncendida() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request("screen").then(function (b) { bloqueo = b; }, function () {});
      }
    } catch (e) {}
  }

  // index.html pregunta mucho menos mientras el contador esta abierto (en plena
  // partida no hay nada nuevo que ver) y actualiza al cerrarlo.
  function avisar(nombre) {
    try { document.dispatchEvent(new CustomEvent(nombre)); } catch (e) {}
  }

  function abrir() {
    if (!caja) crear();
    cargarEstado();
    acumulado = [0, 0];
    cerrarCapa();
    pintar();
    caja.classList.remove("hidden");
    document.body.classList.add("sin-scroll");
    avisar("contador:abierto");
    contexto(); // el audio solo se puede activar desde un toque
    pedirFicheros();
    precargarMoneda();
    pedirPantallaEncendida();
  }

  function cerrar() {
    if (!caja) return;
    cerrarCapa();
    caja.classList.add("hidden");
    document.body.classList.remove("sin-scroll");
    try { if (bloqueo) bloqueo.release(); } catch (e) {}
    bloqueo = null;
    avisar("contador:cerrado");
  }

  // Al volver a la pestana, el bloqueo de pantalla se ha soltado: se pide otro.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && caja && !caja.classList.contains("hidden")) pedirPantallaEncendida();
  });

  // Lo que el contador presta a las cartas de azar (cartas-azar.js): la capa,
  // los sonidos, la moneda, los nombres de la mesa y las vidas. Asi las cartas
  // no duplican nada ni tocan el contador.
  var API = {
    t: t,
    capa: capa,
    cerrarCapa: cerrarCapa,
    opciones: abrirOpciones,
    sonar: sonar,
    vibrar: vibrar,
    bit: aleatorio,
    moneda: { cara: IMAGEN_CARA, cruz: IMAGEN_CRUZ },
    vidas: function () { return estado ? estado.vidas.slice() : [VIDAS, VIDAS]; },
    nombres: function () { return [datos.yo || t("Tú"), datos.rival || t("Rival")]; },
    // Quita vidas como si se hubiera tocado el panel: suena, vibra y se apunta.
    danar: function (i, cuantas) { cambiar(i, -Math.abs(cuantas || 0)); },
  };

  window.ContadorVidas = {
    abrir: abrir,
    cerrar: cerrar,
    api: API,
    get abierto() { return Boolean(caja && !caja.classList.contains("hidden")); },
    // Para probar la moneda y los fondos sin tocar el boton de opciones.
    moneda: function () { if (caja) abrirMoneda(); },
    fondos: function (i) { if (caja) abrirFondos(i || 0); },
    // Nombres y ronda actual. Una ronda nueva empieza a 20 vidas.
    datos: function (d) {
      datos = { yo: d.yo || null, rival: d.rival || null, clave: d.clave || "libre" };
      if (caja && !caja.classList.contains("hidden")) {
        if (!estado || estado.clave !== datos.clave) cargarEstado();
        pintar();
      }
    },
  };

  function enlazar() {
    var b = document.getElementById("btn-contador");
    if (b) b.addEventListener("click", abrir);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enlazar);
  else enlazar();
})();
