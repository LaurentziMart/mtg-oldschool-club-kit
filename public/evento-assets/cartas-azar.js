// Cartas de azar del contador de vidas (/evento/): las cartas de Old School
// 93/94 que piden tirar una moneda, cada una con su pantalla.
//
// Se abre desde el boton hexagonal del contador: «Cartas de azar». contador.js
// le pasa su API (ContadorVidas.api) y aqui se reutiliza todo lo suyo: la capa
// sobre el contador, los sonidos, las imagenes de la moneda, los nombres de la
// mesa y las vidas, para no duplicar nada ni tocar lo que ya funciona.
//
// Las monedas usan las clases de contador.js (.ct-escena, .ct-vuelo,
// .ct-moneda, .ct-cara, .ct-cruz): si cambian alli, cambian aqui.
//
// Las ilustraciones se enlazan desde Scryfall (scryfall.com) y se muestran con
// su artista, igual que en el quiz. Magic: The Gathering y sus cartas son de
// Wizards of the Coast.
//
// Lo que se puede probar sin navegador esta en CartasAzar.logica
// (tests/evento/cartas-azar.test.js).

(function () {
  "use strict";

  // Scryfall sirve la misma imagen en varios tamanos con la misma ruta.
  var CARTA = "https://cards.scryfall.io/normal/front/";
  var ARTE = "https://cards.scryfall.io/art_crop/front/";

  // Duracion de la tirada: la normal es la del contador; la corta, para las dos
  // monedas de Mana Clash, que se lanzan muchas veces seguidas.
  var TIRADA = 1750;
  var TIRADA_CORTA = 1150;

  // ---------------------------------------------------------------------
  //  Las cartas. "gana" es lo que pasa con cara y "pierde" lo que pasa con
  //  cruz (en Magic, quien lanza canta cara o cruz antes; en la mesa se juega
  //  siempre a que cara gana la tirada).
  // ---------------------------------------------------------------------
  var CARTAS = [
    {
      id: "mana-clash",
      nombre: "Mana Clash",
      coleccion: "The Dark",
      artista: "Mark Tedin",
      arte: "7/2/72955141-d990-459f-adbe-7d3d0f5f6c95.jpg?1783947933",
      resumen: "Los dos a la vez, tirada tras tirada, hasta que salgan dos caras",
      texto: "You and target opponent each flip a coin. Mana Clash deals 1 damage to each player whose coin comes up tails. Repeat this process until both players' coins come up heads on the same flip.",
      modo: "mana-clash",
    },
    {
      id: "bottle-of-suleiman",
      nombre: "Bottle of Suleiman",
      coleccion: "Arabian Nights",
      artista: "Jesper Myrfors",
      arte: "c/4/c474cd6b-5610-49eb-ac98-918d900efe8b.jpg?1783948379",
      resumen: "Cara, sale el Djinn 5/5 con vuelo; cruz, te hace 5 daños",
      texto: "{1}, Sacrifice this artifact: Flip a coin. If you win the flip, create a 5/5 colorless Djinn artifact creature token with flying. If you lose the flip, this artifact deals 5 damage to you.",
      modo: "botella",
      gana: "Sale el Djinn de la botella.",
      pierde: "La botella te hace 5 daños.",
    },
    {
      id: "mijae-djinn",
      nombre: "Mijae Djinn",
      coleccion: "Arabian Nights",
      artista: "Susan Van Camp",
      arte: "d/3/d3ddbe51-cd1a-4b2c-849a-7c82d622122a.jpg?1783948384",
      resumen: "Al atacar: si pierdes la tirada, sale del combate y se gira",
      texto: "Whenever this creature attacks, flip a coin. If you lose the flip, remove this creature from combat and tap it.",
      modo: "simple",
      gana: "Ataca tan tranquilo: 6/3 a la cara.",
      pierde: "Sale del combate y se gira.",
    },
    {
      id: "ydwen-efreet",
      nombre: "Ydwen Efreet",
      coleccion: "Arabian Nights",
      artista: "Drew Tucker",
      arte: "e/f/efdba2a9-d171-45ed-8dd4-9d0046128f68.jpg?1783948382",
      resumen: "Al bloquear: si pierdes la tirada, no llega a bloquear",
      texto: "Whenever this creature blocks, flip a coin. If you lose the flip, remove this creature from combat and it can't block this turn. Creatures it was blocking that had become blocked by only this creature this combat become unblocked.",
      modo: "simple",
      gana: "Bloquea sin problema: 3/6 aguantando.",
      pierde: "Sale del combate y no puede bloquear este turno. Lo que solo bloqueaba él se queda sin bloquear.",
    },
    {
      id: "goblin-artisans",
      nombre: "Goblin Artisans",
      coleccion: "Antiquities",
      artista: "Julie Baroh",
      arte: "6/6/6669d96e-9a7b-4427-a477-f4e76831f593.jpg?1783948368",
      resumen: "Girándolo: cara robas una carta, cruz contrarrestas un artefacto tuyo",
      texto: "{T}: Flip a coin. If you win the flip, draw a card. If you lose the flip, counter target artifact spell you control that isn't the target of an ability from another creature named Goblin Artisans.",
      modo: "simple",
      gana: "Robas una carta.",
      pierde: "Contrarrestas un hechizo de artefacto tuyo.",
    },
    {
      id: "orcish-captain",
      nombre: "Orcish Captain",
      coleccion: "Fallen Empires",
      artista: "Mark Tedin",
      arte: "e/4/e43cf61d-b4d6-4461-a228-47fd8b026d33.jpg?1783947892",
      resumen: "Pagando 1: cara, un Orco gana +2/+0; cruz, se queda en -0/-2",
      texto: "{1}: Flip a coin. If you win the flip, target Orc creature gets +2/+0 until end of turn. If you lose the flip, it gets -0/-2 until end of turn.",
      modo: "simple",
      gana: "El Orco gana +2/+0 hasta el final del turno.",
      pierde: "El Orco se queda con -0/-2 hasta el final del turno.",
    },
    {
      id: "goblin-kites",
      nombre: "Goblin Kites",
      coleccion: "Fallen Empires",
      artista: "Anson Maddocks",
      arte: "a/0/a0a27ac3-2273-469a-92ba-3f4a3d55de6f.jpg?1783947894",
      resumen: "Le das vuelo; al final del turno, si pierdes la tirada, la sacrificas",
      texto: "{R}: Target creature you control with toughness 2 or less gains flying until end of turn. Flip a coin at the beginning of the next end step. If you lose the flip, sacrifice that creature.",
      modo: "simple",
      gana: "La criatura se queda contigo.",
      pierde: "Sacrificas la criatura.",
      nota: "La tirada es al principio del paso final del turno.",
    },
    {
      id: "descarte-al-azar",
      nombre: "Mind Twist",
      menu: "Descarte al azar",
      coleccion: "Unlimited",
      artista: "Julie Baroh",
      arte: "f/3/f3d7381b-9075-4c9b-adf5-a0d1c26fab67.jpg?1783948565",
      resumen: "Para Mind Twist y Hymn to Tourach: saca las cartas sin mirarlas",
      texto: "Target player discards X cards at random.",
      modo: "descarte",
    },
  ];

  // ---------------------------------------------------------------------
  //  Logica (sin navegador: se prueba aparte)
  // ---------------------------------------------------------------------
  var logica = {
    // Mana Clash, una tirada con las dos monedas ya caidas: 1 daño a quien
    // saque cruz y se acaba cuando las dos salen cara a la vez.
    tirada: function (caraYo, caraRival) {
      return { dano: [caraYo ? 0 : 1, caraRival ? 0 : 1], fin: Boolean(caraYo && caraRival) };
    },
    // Descarte al azar: "cuantas" posiciones distintas de 1 a "mano", en orden.
    // "sorteo" devuelve un entero de 0 a n-1 (se cambia en las pruebas).
    posiciones: function (mano, cuantas, sorteo) {
      var elegir = sorteo || entero;
      var bolsa = [];
      var i;
      for (i = 1; i <= mano; i++) bolsa.push(i);
      var sacadas = [];
      var total = Math.max(0, Math.min(cuantas, bolsa.length));
      for (i = 0; i < total; i++) sacadas.push(bolsa.splice(elegir(bolsa.length), 1)[0]);
      return sacadas.sort(function (a, b) { return a - b; });
    },
  };

  // ---------------------------------------------------------------------
  //  Utilidades
  // ---------------------------------------------------------------------
  var api = null; // lo pasa contador.js al abrir
  var puesto = false;

  function t(texto) { return api && api.t ? api.t(texto) : texto; }

  function el(etiqueta, clase, texto) {
    var e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  // Texto que no se traduce: nombres de cartas, numeros y nombres de jugador.
  function crudo(etiqueta, clase, texto) {
    var e = el(etiqueta, clase, texto);
    e.setAttribute("data-sin-traducir", "");
    return e;
  }

  function boton(texto, accion, clase) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "az-boton" + (clase ? " " + clase : "");
    b.textContent = texto;
    b.addEventListener("click", accion);
    return b;
  }

  function bit() { return api && api.bit ? api.bit() : (Math.random() < 0.5 ? 1 : 0); }

  // Entero de 0 a n-1 sin sesgo (descartando los restos de arriba).
  function entero(n) {
    if (n <= 1) return 0;
    try {
      var tope = Math.floor(4294967296 / n) * n;
      var b = new Uint32Array(1);
      do { crypto.getRandomValues(b); } while (b[0] >= tope);
      return b[0] % n;
    } catch (e) {
      return Math.floor(Math.random() * n);
    }
  }

  // ---------------------------------------------------------------------
  //  La moneda: usa el aspecto y la animacion de contador.js, pero cada una
  //  lleva su propio giro para que puedan volar dos a la vez.
  // ---------------------------------------------------------------------
  function moneda(duracion) {
    var escena = el("div", "ct-escena");
    escena.setAttribute("role", "button");
    escena.setAttribute("aria-label", t("Lanzar moneda"));
    escena.innerHTML =
      '<div class="ct-vuelo"><div class="ct-moneda" style="transform:rotateY(0deg)">' +
      '<div class="ct-cara"><img src="' + api.moneda.cara + '" alt=""></div>' +
      '<div class="ct-cruz"><img src="' + api.moneda.cruz + '" alt=""></div></div></div>';
    var cuerpo = escena.querySelector(".ct-moneda");
    var vuelo = escena.querySelector(".ct-vuelo");
    var giro = 0;
    var enElAire = false;

    function lanzar(despues) {
      if (enElAire) return false;
      enElAire = true;
      var cruz = bit() === 1;
      var ahoraCruz = ((giro % 360) + 360) % 360 === 180;
      giro += 360 * 6 + (cruz !== ahoraCruz ? 180 : 0);
      cuerpo.style.transform = "rotateY(" + giro + "deg)";
      vuelo.classList.remove("tirada");
      void vuelo.offsetWidth;
      vuelo.classList.add("tirada");
      api.sonar("moneda", true);
      api.vibrar(15);
      setTimeout(function () {
        enElAire = false;
        // Si se ha cerrado la pantalla mientras volaba, no se toca nada.
        if (!document.body.contains(escena)) return;
        api.vibrar([30, 40, 30]);
        if (despues) despues(!cruz);
      }, duracion);
      return true;
    }

    escena.addEventListener("click", function () { if (escena.alPulsar) escena.alPulsar(); });
    escena.lanzar = lanzar;
    escena.enElAire = function () { return enElAire; };
    return escena;
  }

  // ---------------------------------------------------------------------
  //  Menu de cartas
  // ---------------------------------------------------------------------
  function abrirMenu(nueva) {
    if (nueva) api = nueva;
    if (!api) return;
    ponerEstilo();
    var lista = el("div", "az-lista");
    lista.appendChild(el("h3", null, t("Cartas de azar")));
    lista.appendChild(el("p", "az-pie", t("Las cartas de Old School que piden tirar moneda.")));
    CARTAS.forEach(function (carta) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "az-item";
      var arte = el("span", "az-item-arte");
      arte.style.backgroundImage = "url('" + ARTE + carta.arte + "')";
      var texto = el("span", "az-item-texto");
      texto.appendChild(crudo("strong", null, carta.menu ? t(carta.menu) : carta.nombre));
      texto.appendChild(el("span", null, t(carta.resumen)));
      b.appendChild(arte);
      b.appendChild(texto);
      b.addEventListener("click", function () { abrirCarta(carta); });
      lista.appendChild(b);
    });
    lista.appendChild(boton(t("Volver a las opciones"), function () { api.opciones(); }));
    lista.appendChild(boton(t("Seguir jugando"), api.cerrarCapa));
    api.capa(lista);
  }

  function abrirCarta(carta) {
    if (!api) return null;
    if (carta.modo === "mana-clash") return abrirManaClash(carta);
    if (carta.modo === "descarte") return abrirDescarte(carta);
    return abrirTirada(carta);
  }

  // Cabecera comun: nombre de la carta, coleccion y artista.
  function cabecera(carta, titulo) {
    var caja = el("div", "az-cabecera");
    caja.appendChild(crudo("div", "az-titulo", titulo || carta.nombre));
    var sub = el("div", "az-sub");
    sub.appendChild(crudo("span", null, carta.coleccion + " · "));
    // "Ilus. <artista>" ya lo traduce idioma.js con su patron.
    sub.appendChild(el("span", null, "Ilus. " + carta.artista));
    caja.appendChild(sub);
    return caja;
  }

  // ---------------------------------------------------------------------
  //  Una carta, una moneda: la imagen de la carta con la moneda encima.
  // ---------------------------------------------------------------------
  function abrirTirada(carta) {
    var pantalla = el("div", "az-pantalla az-carta");
    pantalla.appendChild(cabecera(carta));

    var lienzo = el("div", "az-lienzo");
    var imagen = document.createElement("img");
    imagen.className = "az-imagen";
    imagen.src = CARTA + carta.arte;
    imagen.alt = carta.nombre;
    imagen.setAttribute("data-sin-traducir", "");
    lienzo.appendChild(imagen);
    var pieza = moneda(TIRADA);
    lienzo.appendChild(pieza);
    pantalla.appendChild(lienzo);

    var tirada = crudo("div", "az-tirada");
    var juicio = el("div", "az-juicio");
    var quePasa = el("div", "az-que-pasa");
    var extra = el("div", "az-extra");
    pantalla.appendChild(tirada);
    pantalla.appendChild(juicio);
    pantalla.appendChild(quePasa);
    pantalla.appendChild(extra);
    if (carta.nota) pantalla.appendChild(el("div", "az-nota", t(carta.nota)));

    var otra = boton(t("Otra tirada"), function () { tirar(); }, "oro");
    pantalla.appendChild(otra);
    pantalla.appendChild(boton(t("Volver a las cartas"), function () { abrirMenu(); }));
    pantalla.appendChild(boton(t("Seguir jugando"), api.cerrarCapa));

    function tirar() {
      if (!pieza.lanzar(resolver)) return;
      tirada.textContent = "";
      tirada.className = "az-tirada";
      juicio.textContent = "";
      quePasa.textContent = "";
      extra.textContent = "";
    }

    function resolver(cara) {
      tirada.textContent = t(cara ? "¡Cara!" : "¡Cruz!");
      tirada.className = "az-tirada ver " + (cara ? "gana" : "pierde");
      juicio.textContent = t(cara ? "Ganas la tirada" : "Pierdes la tirada");
      quePasa.textContent = t(cara ? carta.gana : carta.pierde);
      api.sonar(cara ? "cura" : "dano", true);
      if (carta.modo !== "botella") return;
      if (cara) extra.appendChild(fichaDjinn(carta));
      else extra.appendChild(boton(t("Quitarme 5 vidas"), function () {
        api.danar(0, 5);
        api.cerrarCapa();
      }, "sangre"));
    }

    pieza.alPulsar = tirar;
    api.capa(pantalla);
    // Se ve un momento la carta y la moneda sale sola.
    setTimeout(tirar, 300);
  }

  // La ficha que sale de la botella: 5/5 incolora con vuelo.
  function fichaDjinn(carta) {
    var ficha = el("div", "az-ficha");
    var arte = el("div", "az-ficha-arte");
    arte.style.backgroundImage = "url('" + ARTE + carta.arte + "')";
    ficha.appendChild(arte);
    ficha.appendChild(crudo("div", "az-ficha-nombre", "Djinn"));
    ficha.appendChild(el("div", "az-ficha-tipo", t("Ficha de criatura artefacto incolora")));
    var pie = el("div", "az-ficha-pie");
    pie.appendChild(el("span", "az-ficha-vuelo", t("Vuela")));
    pie.appendChild(crudo("span", "az-ficha-pt", "5/5"));
    ficha.appendChild(pie);
    return ficha;
  }

  // ---------------------------------------------------------------------
  //  Mana Clash: la pantalla partida en dos, una moneda por jugador.
  // ---------------------------------------------------------------------
  function abrirManaClash(carta) {
    var nombres = api.nombres();
    var vidas = api.vidas();
    var dano = [0, 0];
    var caras = [null, null];
    var terminado = false;

    var pantalla = el("div", "az-pantalla az-partida");
    var mitades = [mitad(0), mitad(1)];
    var barra = el("div", "az-barra");
    pantalla.appendChild(mitades[1].nodo); // el rival arriba, del reves
    pantalla.appendChild(barra);
    pantalla.appendChild(mitades[0].nodo);

    function mitad(i) {
      var nodo = el("div", "az-media" + (i === 1 ? " rival" : ""));
      nodo.style.backgroundImage = "url('" + ARTE + carta.arte + "')";
      nodo.appendChild(crudo("div", "az-quien", nombres[i]));
      var pieza = moneda(TIRADA_CORTA);
      nodo.appendChild(pieza);
      var resultado = crudo("div", "az-tirada chica");
      var marcador = crudo("div", "az-marcador");
      var vida = crudo("div", "az-vida");
      nodo.appendChild(resultado);
      nodo.appendChild(marcador);
      nodo.appendChild(vida);
      pieza.alPulsar = function () { lanzar(i); };
      return { nodo: nodo, pieza: pieza, resultado: resultado, marcador: marcador, vida: vida };
    }

    function pintar() {
      [0, 1].forEach(function (i) {
        var m = mitades[i];
        m.marcador.textContent = dano[i] ? "−" + dano[i] : "";
        m.vida.textContent = dano[i] ? vidas[i] + " → " + (vidas[i] - dano[i]) : "";
        m.vida.className = "az-vida" + (vidas[i] - dano[i] <= 0 ? " muerto" : "");
      });
    }

    function lanzar(i) {
      if (terminado || caras[i] !== null) return;
      mitades[i].resultado.textContent = "";
      mitades[i].pieza.lanzar(function (cara) {
        caras[i] = cara;
        mitades[i].resultado.textContent = t(cara ? "¡Cara!" : "¡Cruz!");
        mitades[i].resultado.className = "az-tirada chica ver " + (cara ? "gana" : "pierde");
        if (caras[0] === null || caras[1] === null) {
          estado(t(caras[0] === null ? "Falta tu moneda" : "Falta la del rival"));
          return;
        }
        resolver();
      });
      estado(t("Que vuele la otra"));
    }

    function resolver() {
      var r = logica.tirada(caras[0], caras[1]);
      dano[0] += r.dano[0];
      dano[1] += r.dano[1];
      pintar();
      if (r.dano[0] || r.dano[1]) {
        api.sonar("dano", true);
        [0, 1].forEach(function (i) {
          if (!r.dano[i]) return;
          var m = mitades[i].marcador;
          m.classList.remove("duele");
          void m.offsetWidth;
          m.classList.add("duele");
        });
      } else {
        api.sonar("cura", true);
      }
      if (r.fin) return acabar();
      caras = [null, null];
      estado(t("Otra vez: las dos monedas"));
    }

    function acabar() {
      terminado = true;
      api.sonar("derrota", true);
      barra.textContent = "";
      barra.appendChild(el("div", "az-estado fin", t("Las dos cara: se acabó")));
      if (dano[0] || dano[1]) {
        barra.appendChild(boton(t("Apuntar en las vidas"), function () {
          if (dano[0]) api.danar(0, dano[0]);
          if (dano[1]) api.danar(1, dano[1]);
          api.cerrarCapa();
        }, "oro"));
      }
      var dos = el("div", "az-dos");
      dos.appendChild(boton(t("Otro Mana Clash"), function () { abrirManaClash(carta); }));
      dos.appendChild(boton(t("Volver a las cartas"), function () { abrirMenu(); }));
      barra.appendChild(dos);
      barra.appendChild(boton(t("Seguir jugando"), api.cerrarCapa));
    }

    var textoEstado = el("div", "az-estado");
    function estado(texto) { textoEstado.textContent = texto; }

    barra.appendChild(crudo("div", "az-barra-titulo", carta.nombre));
    barra.appendChild(textoEstado);
    barra.appendChild(boton(t("Lanzar las dos"), function () {
      [0, 1].forEach(function (i) { lanzar(i); });
    }));
    barra.appendChild(boton(t("Seguir jugando"), api.cerrarCapa));

    estado(t("Cada uno toca su moneda"));
    pintar();
    api.capa(pantalla).classList.add("az-llena");
  }

  // ---------------------------------------------------------------------
  //  Descarte al azar (Mind Twist, Hymn to Tourach): saca las posiciones.
  // ---------------------------------------------------------------------
  function abrirDescarte(carta) {
    var mano = 7;
    var cuantas = 2;

    var pantalla = el("div", "az-pantalla az-carta");
    pantalla.appendChild(cabecera(carta, t("Descarte al azar")));

    var arte = el("div", "az-tira-arte");
    arte.style.backgroundImage = "url('" + ARTE + carta.arte + "')";
    pantalla.appendChild(arte);

    var fichas = el("div", "az-fichas");
    var aviso = el("div", "az-nota", t("Ordena la mano boca abajo de izquierda a derecha y descarta esas posiciones."));

    var filaMano = contador(t("Cartas en la mano"), function () { return mano; }, function (v) {
      mano = Math.max(1, Math.min(20, v));
      if (cuantas > mano) cuantas = mano;
      refrescar();
    });
    var filaCuantas = contador(t("Cuántas descarta"), function () { return cuantas; }, function (v) {
      cuantas = Math.max(1, Math.min(mano, v));
      refrescar();
    });
    pantalla.appendChild(filaMano.nodo);
    pantalla.appendChild(filaCuantas.nodo);
    pantalla.appendChild(boton(t("Sacar al azar"), sacar, "oro"));
    pantalla.appendChild(fichas);
    pantalla.appendChild(aviso);
    pantalla.appendChild(boton(t("Volver a las cartas"), function () { abrirMenu(); }));
    pantalla.appendChild(boton(t("Seguir jugando"), api.cerrarCapa));

    function contador(etiqueta, leer, escribir) {
      var fila = el("div", "az-fila");
      fila.appendChild(el("span", "az-fila-texto", etiqueta));
      var menos = boton("−", function () { escribir(leer() - 1); }, "mini");
      var valor = crudo("span", "az-fila-valor", String(leer()));
      var mas = boton("+", function () { escribir(leer() + 1); }, "mini");
      menos.setAttribute("aria-label", t("Una menos"));
      mas.setAttribute("aria-label", t("Una más"));
      fila.appendChild(menos);
      fila.appendChild(valor);
      fila.appendChild(mas);
      return { nodo: fila, pintar: function () { valor.textContent = String(leer()); } };
    }

    function refrescar() {
      filaMano.pintar();
      filaCuantas.pintar();
      fichas.textContent = "";
    }

    function sacar() {
      var salen = logica.posiciones(mano, cuantas);
      fichas.textContent = "";
      for (var i = 1; i <= mano; i++) {
        var marcada = salen.indexOf(i) >= 0;
        fichas.appendChild(crudo("span", "az-ficha-num" + (marcada ? " fuera" : ""), String(i)));
      }
      api.sonar("dano", true);
      api.vibrar([30, 40, 30]);
    }

    api.capa(pantalla);
  }

  // ---------------------------------------------------------------------
  //  Estilo (se pone una sola vez, al abrir por primera vez)
  // ---------------------------------------------------------------------
  var ESTILO =
    ".ct-capa.az-llena{padding:0}" +
    ".az-boton{min-height:3.1rem;border-radius:18px;border:none;background:#1d1d22;color:#fff;font:inherit;font-size:1.05rem;font-weight:700;box-shadow:inset 0 0 0 2px rgba(255,255,255,.08);cursor:pointer;width:100%}" +
    ".az-boton.oro{background:linear-gradient(#f6e3ad,#c8952f);color:#2a1d0a;box-shadow:none}" +
    ".az-boton.sangre{background:linear-gradient(#e2705f,#8d2417);color:#fff;box-shadow:none}" +
    ".az-boton.mini{width:3rem;min-height:2.6rem;font-size:1.4rem;line-height:1}" +
    // Menu de cartas
    ".az-lista{width:100%;max-width:26rem;max-height:100%;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;display:grid;gap:.5rem;padding:.2rem}" +
    ".az-lista h3{margin:0;text-align:center;color:#f0d38c;font-family:'Planewalker',Georgia,serif;font-weight:normal;font-size:1.5rem}" +
    ".az-pie{margin:0 0 .2rem;text-align:center;color:rgba(255,255,255,.55);font-size:.9rem}" +
    ".az-item{display:flex;align-items:center;gap:.7rem;text-align:left;padding:.45rem;border:none;border-radius:16px;background:#1d1d22;color:#fff;font:inherit;box-shadow:inset 0 0 0 2px rgba(255,255,255,.08);cursor:pointer}" +
    ".az-item-arte{flex:none;width:3.5rem;height:3.5rem;border-radius:12px;background:#0d0806 center / cover;box-shadow:inset 0 0 0 1px rgba(240,211,140,.35)}" +
    ".az-item-texto{display:flex;flex-direction:column;gap:.15rem;min-width:0}" +
    ".az-item-texto strong{font-family:'Planewalker',Georgia,serif;font-weight:normal;font-size:1.05rem;color:#f0d38c}" +
    ".az-item-texto span{font-size:.82rem;line-height:1.25;color:rgba(255,255,255,.72)}" +
    // Carta con moneda
    ".az-carta{width:100%;max-width:26rem;max-height:100%;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;align-items:center;gap:.5rem;padding:.3rem .2rem}" +
    ".az-cabecera{text-align:center}" +
    ".az-titulo{font-family:'Planewalker',Georgia,serif;font-size:1.5rem;color:#f0d38c;line-height:1.1}" +
    ".az-sub{font-size:.75rem;color:rgba(255,255,255,.5);font-style:italic}" +
    ".az-lienzo{position:relative;display:flex;justify-content:center;width:100%;padding-bottom:3.2rem}" +
    ".az-imagen{max-height:36vh;max-width:min(70vw,16rem);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.75)}" +
    ".az-carta .ct-escena{position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:min(32vw,9rem);height:min(32vw,9rem)}" +
    ".az-carta .ct-vuelo.tirada{animation:azsalto 1.75s cubic-bezier(.3,.7,.4,1)}" +
    "@keyframes azsalto{0%{transform:translateY(0) scale(1)}40%{transform:translateY(-22vh) scale(1.12)}80%{transform:translateY(0) scale(1)}88%{transform:translateY(-2vh)}100%{transform:translateY(0)}}" +
    ".az-tirada{min-height:2.2rem;font-size:2rem;font-weight:700;color:#e3e8ee;opacity:0;transform:scale(.8);transition:opacity .2s,transform .2s}" +
    ".az-tirada.ver{opacity:1;transform:scale(1)}" +
    ".az-tirada.gana{color:#f6e3ad}.az-tirada.pierde{color:#ff9a86}" +
    ".az-tirada.chica{font-size:1.2rem;min-height:1.5rem}" +
    ".az-juicio{font-family:'Planewalker',Georgia,serif;font-size:1.1rem;color:rgba(255,255,255,.8)}" +
    ".az-que-pasa{text-align:center;font-size:1rem;line-height:1.3;color:#fff;max-width:22rem}" +
    ".az-nota{text-align:center;font-size:.8rem;line-height:1.3;color:rgba(255,255,255,.55);max-width:22rem}" +
    ".az-extra{display:grid;gap:.6rem;justify-items:center;width:100%}" +
    // La ficha del Djinn
    ".az-ficha{width:min(62vw,13rem);border-radius:14px;padding:.5rem;background:linear-gradient(#2b2118,#140d08);box-shadow:0 0 0 2px #c8952f,0 10px 26px rgba(0,0,0,.7);animation:azaparece .45s ease-out}" +
    "@keyframes azaparece{0%{opacity:0;transform:scale(.6) rotate(-6deg)}100%{opacity:1;transform:scale(1) rotate(0)}}" +
    ".az-ficha-arte{width:100%;aspect-ratio:4/3;border-radius:9px;background:#0d0806 center / cover}" +
    ".az-ficha-nombre{font-family:'Planewalker',Georgia,serif;font-size:1.3rem;color:#f0d38c;margin-top:.3rem}" +
    ".az-ficha-tipo{font-size:.72rem;color:rgba(255,255,255,.6);line-height:1.2}" +
    ".az-ficha-pie{display:flex;align-items:baseline;justify-content:space-between;margin-top:.25rem}" +
    ".az-ficha-vuelo{font-size:.9rem;color:#cfe3ff}" +
    ".az-ficha-pt{font-family:'Planewalker',Georgia,serif;font-size:1.5rem;color:#f6ebcf}" +
    // Mana Clash
    ".az-partida{width:100%;height:100%;display:flex;flex-direction:column}" +
    ".az-media{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.25rem;background:#0d0806 center / cover;overflow:hidden}" +
    ".az-media::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse 60% 55% at 50% 50%,rgba(0,0,0,.82),rgba(0,0,0,.6) 80%)}" +
    ".az-media > *{position:relative;z-index:1}" +
    ".az-media.rival{transform:rotate(180deg)}" +
    ".az-media .ct-escena{width:min(27vw,13vh);height:min(27vw,13vh)}" +
    ".az-media .ct-moneda{transition-duration:1.05s}" +
    ".az-media .ct-vuelo.tirada{animation:azsaltito 1.15s cubic-bezier(.3,.7,.4,1)}" +
    "@keyframes azsaltito{0%{transform:translateY(0) scale(1)}40%{transform:translateY(-9vh) scale(1.12)}80%{transform:translateY(0) scale(1)}88%{transform:translateY(-1.5vh)}100%{transform:translateY(0)}}" +
    ".az-quien{font-family:'Planewalker',Georgia,serif;font-size:1.05rem;color:#f0d38c;max-width:80%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".az-marcador{font-family:'Planewalker',Georgia,serif;font-size:1.9rem;line-height:1;color:#ff9a86;min-height:1.9rem}" +
    ".az-marcador.duele{animation:azgolpe .35s}" +
    "@keyframes azgolpe{0%,100%{transform:scale(1)}40%{transform:scale(1.35)}}" +
    ".az-vida{font-size:.8rem;color:rgba(255,255,255,.6);min-height:1rem}" +
    ".az-vida.muerto{color:#ff6a52;font-weight:700}" +
    ".az-barra{flex:none;display:grid;gap:.45rem;justify-items:center;padding:.6rem .8rem calc(.6rem + env(safe-area-inset-bottom));background:rgba(0,0,0,.72);border-top:1px solid rgba(240,211,140,.25);border-bottom:1px solid rgba(240,211,140,.25)}" +
    ".az-barra .az-boton{max-width:22rem}" +
    ".az-barra-titulo{font-family:'Planewalker',Georgia,serif;font-size:1.2rem;color:#f0d38c}" +
    ".az-estado{font-size:.9rem;color:rgba(255,255,255,.75);text-align:center}" +
    ".az-estado.fin{font-family:'Planewalker',Georgia,serif;font-size:1.25rem;color:#f6e3ad}" +
    // Descarte al azar
    ".az-tira-arte{width:min(70vw,16rem);aspect-ratio:16/9;border-radius:12px;background:#0d0806 center / cover;box-shadow:0 8px 22px rgba(0,0,0,.7)}" +
    ".az-fila{display:flex;align-items:center;gap:.5rem;width:100%;max-width:22rem}" +
    ".az-fila-texto{flex:1;font-size:.95rem;color:rgba(255,255,255,.85)}" +
    ".az-fila-valor{min-width:2.2rem;text-align:center;font-family:'Planewalker',Georgia,serif;font-size:1.6rem;color:#f6ebcf}" +
    ".az-fichas{display:flex;flex-wrap:wrap;gap:.4rem;justify-content:center;min-height:2.6rem}" +
    ".az-ficha-num{width:2.4rem;height:2.4rem;display:flex;align-items:center;justify-content:center;border-radius:9px;background:#1d1d22;color:rgba(255,255,255,.45);font-family:'Planewalker',Georgia,serif;font-size:1.2rem;box-shadow:inset 0 0 0 2px rgba(255,255,255,.08)}" +
    ".az-ficha-num.fuera{background:linear-gradient(#e2705f,#8d2417);color:#fff;box-shadow:0 0 14px rgba(226,112,95,.55)}" +
    ".az-dos{display:flex;gap:.45rem;width:100%;max-width:22rem}" +
    ".az-dos .az-boton{flex:1;font-size:.95rem}" +
    // Moviles pequenos y telefono en horizontal: todo mas apretado, para que
    // los botones y los marcadores quepan sin recortarse.
    "@media (max-height:700px){.az-boton{min-height:2.7rem;font-size:.98rem}.az-barra{gap:.35rem;padding:.4rem .6rem calc(.4rem + env(safe-area-inset-bottom))}.az-barra-titulo{font-size:1.05rem}.az-estado{font-size:.82rem}.az-media{gap:.1rem}.az-media .ct-escena{width:min(24vw,11vh);height:min(24vw,11vh)}.az-quien{font-size:.9rem}.az-marcador{font-size:1.5rem;min-height:1.5rem}.az-tirada.chica{font-size:1rem;min-height:1.25rem}.az-vida{font-size:.72rem;min-height:.9rem}.az-imagen{max-height:30vh}.az-titulo{font-size:1.3rem}}" +
    "@media (max-height:560px){.az-boton{min-height:2.4rem;font-size:.9rem}.az-barra-titulo{display:none}.az-media .ct-escena{width:min(20vw,13vh);height:min(20vw,13vh)}.az-quien{font-size:.8rem}.az-marcador{font-size:1.25rem;min-height:1.25rem}.az-tirada.chica{font-size:.9rem;min-height:1.1rem}}" +
    // Telefono tumbado: la barra pasa a una fila de botones y las mitades
    // se quedan con lo justo (nombre, moneda, resultado y dano).
    "@media (max-height:450px){.az-barra{display:flex;flex-direction:row;flex-wrap:wrap;justify-content:center;gap:.3rem;padding:.3rem .5rem calc(.3rem + env(safe-area-inset-bottom))}.az-barra .az-boton{width:auto;max-width:none;flex:1 1 7rem;min-height:2.2rem;font-size:.85rem;padding:0 .5rem}.az-dos{width:auto;max-width:none;flex:2 1 14rem}.az-estado{flex:1 1 100%;font-size:.78rem}.az-media{gap:0}.az-media .ct-escena{width:min(16vw,22vh);height:min(16vw,22vh)}.az-quien{font-size:.75rem}.az-marcador{font-size:1.1rem;min-height:1.1rem}.az-vida{font-size:.68rem;min-height:.8rem}.az-tirada.chica{font-size:.8rem;min-height:1rem}}" +
    "@media (prefers-reduced-motion:reduce){.az-carta .ct-vuelo.tirada,.az-media .ct-vuelo.tirada,.az-ficha,.az-marcador.duele{animation:none}}";

  function ponerEstilo() {
    if (puesto) return;
    puesto = true;
    var e = document.createElement("style");
    e.textContent = ESTILO;
    document.head.appendChild(e);
  }

  // Todo el castellano que sale por pantalla, para comprobar en las pruebas que
  // esta traducido (tests/evento/cartas-azar.test.js).
  function textos() {
    var lista = [
      "Cartas de azar", "Las cartas de Old School que piden tirar moneda.", "Volver a las opciones",
      "Volver a las cartas", "Seguir jugando", "Otra tirada", "Lanzar moneda",
      "¡Cara!", "¡Cruz!", "Ganas la tirada", "Pierdes la tirada", "Quitarme 5 vidas",
      "Ficha de criatura artefacto incolora", "Vuela",
      "Cada uno toca su moneda", "Que vuele la otra", "Falta tu moneda", "Falta la del rival",
      "Otra vez: las dos monedas", "Las dos cara: se acabó", "Apuntar en las vidas",
      "Otro Mana Clash", "Lanzar las dos",
      "Descarte al azar", "Cartas en la mano", "Cuántas descarta", "Sacar al azar",
      "Ordena la mano boca abajo de izquierda a derecha y descarta esas posiciones.",
      "Una menos", "Una más",
    ];
    CARTAS.forEach(function (c) {
      lista.push(c.resumen);
      if (c.gana) lista.push(c.gana);
      if (c.pierde) lista.push(c.pierde);
      if (c.nota) lista.push(c.nota);
      if (c.menu) lista.push(c.menu);
    });
    return lista;
  }

  window.CartasAzar = {
    abrir: abrirMenu,
    cartas: CARTAS,
    logica: logica,
    textos: textos,
    // Para abrir una carta sin pasar por el menu (pruebas a mano).
    carta: function (id, nueva) {
      if (nueva) api = nueva;
      ponerEstilo();
      for (var i = 0; i < CARTAS.length; i++) if (CARTAS[i].id === id) return abrirCarta(CARTAS[i]);
      return null;
    },
  };
})();
