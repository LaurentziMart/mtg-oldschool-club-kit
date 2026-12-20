// Automatizacion del DOM de WhatsApp Web.
//
// Script clasico: define globalThis.WhatsAppDom. Lo usa el content script de la
// extension y tambien las pruebas contra una imitacion local de WhatsApp Web.
//
// PRINCIPIO: FALLAR CERRADO. Ante cualquier duda (chat equivocado, caja con
// texto del usuario, texto que no quedo escrito tal cual, boton que no aparece)
// NO se envia: se devuelve el motivo y el mensaje sigue en la cola, donde el
// organizador puede copiarlo y mandarlo a mano.
//
// WhatsApp Web cambia su DOM con frecuencia y usa clases ofuscadas. Por eso
// los selectores se apoyan en ids, roles, aria-label y data-icon, con varias
// alternativas, y hay un diagnostico que dice cual encuentra y cual no.
//
// Su editor aplica los cambios EN DIFERIDO: justo despues de pegar, la caja aun
// parece vacia, y el boton de enviar tarda un momento en aparecer. Cada paso
// espera a ver el efecto del anterior antes de decidir nada.

(function (global) {
  "use strict";

  var SELECTORES = {
    panelChat: ["#main"],
    tituloChat: ["#main header span[title]", "#main header [dir='auto']"],
    cajaTexto: [
      "#main footer div[contenteditable='true'][role='textbox']",
      "#main footer div[contenteditable='true'][data-tab]",
      "#main footer div[contenteditable='true']"
    ],
    botonEnviar: [
      "#main footer button[aria-label='Enviar']",
      "#main footer button[aria-label='Send']",
      "#main footer [data-icon='wds-ic-send-filled']",
      "#main footer [data-icon='send']"
    ],
    mensajesSalientes: ["#main div.message-out", "#main [data-id^='true_']"],
    // Respaldo si no se encuentra ningun saliente: el bloque de texto de
    // cualquier mensaje. Solo sirve para reconocer uno NUEVO con nuestro texto
    // justo despues de pulsar Enviar.
    bloquesDeMensaje: ["#main [data-pre-plain-text]"],
    textoMensaje: ["span.selectable-text", "[data-pre-plain-text] span", "span[dir='ltr']", "span[dir='auto']"],
    iconoEstado: ["[data-icon]"],
    // Editor de imagen: se abre al pegar o soltar un fichero en el chat, con
    // vista previa, caja para el pie de foto y su propio boton de enviar.
    editorImagen: {
      enviar: [
        "[role='button'][aria-label='Enviar']", "button[aria-label='Enviar']",
        "[role='button'][aria-label='Send']", "button[aria-label='Send']",
        "[data-icon='wds-ic-send-filled']", "[data-icon='send']"
      ],
      cerrar: [
        "[role='button'][aria-label='Cerrar']", "button[aria-label='Cerrar']",
        "[role='button'][aria-label='Close']", "button[aria-label='Close']",
        "[data-icon='x']", "[data-icon='x-alt']", "[data-icon='close']", "[data-icon='wds-ic-close']"
      ],
      vistaPrevia: ["img", "canvas", "video"],
      // Texto del boton si WhatsApp pregunta antes de descartar lo preparado.
      descartar: /^(descartar|discard)$/i
    }
  };

  function primero(raiz, lista) {
    for (var i = 0; i < lista.length; i++) {
      var el = raiz.querySelector(lista[i]);
      if (el) return { el: el, indice: i };
    }
    return { el: null, indice: -1 };
  }

  function todos(raiz, lista) {
    for (var i = 0; i < lista.length; i++) {
      var els = raiz.querySelectorAll(lista[i]);
      if (els.length) return Array.prototype.slice.call(els);
    }
    return [];
  }

  // Normaliza para comparar texto sin que importen espacios duros, espacios al
  // final de linea, caracteres invisibles de direccion o union, ni la forma
  // Unicode de las tildes.
  function normalizar(texto) {
    return String(texto == null ? "" : texto)
      .normalize("NFC")
      .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map(function (l) { return l.replace(/[ \t]+/g, " ").trim(); })
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Para RECONOCER un mensaje ya enviado en el chat se ignoran las lineas en
  // blanco: segun como pinte WhatsApp la burbuja, puede duplicar los saltos. No
  // da falsos positivos porque los mensajes difieren por contenido. La caja de
  // texto, antes de enviar, se sigue comparando de forma exacta.
  function compactar(texto) {
    return normalizar(texto).replace(/\n+/g, "\n");
  }

  function raizObservada(doc) {
    return doc.querySelector("#main") || doc.body || doc.documentElement;
  }

  // Espera a que la condicion devuelva algo. No sondea con temporizadores
  // encadenados: con WhatsApp Web en una pestana de fondo, Chrome retrasa esos
  // temporizadores hasta un minuto cada uno y un envio podia tardar minutos. Se
  // comprueba en cada cambio del chat (MutationObserver no se frena en segundo
  // plano) y un unico temporizador pone el limite.
  // `raiz` es opcional: el editor de imagen puede pintarse fuera de #main y
  // entonces se observa el documento entero.
  function esperar(doc, condicion, limiteMs, raiz) {
    return new Promise(function (resolver) {
      var hecho = false;
      var observador = null;
      var limite = null;
      function valor() {
        try { return condicion(); } catch (e) { return null; }
      }
      function terminar(v) {
        if (hecho) return;
        hecho = true;
        if (observador) observador.disconnect();
        clearTimeout(limite);
        resolver(v || null);
      }
      var inicial = valor();
      if (inicial) return terminar(inicial);
      observador = new MutationObserver(function () {
        var v = valor();
        if (v) terminar(v);
      });
      observador.observe(raiz || raizObservada(doc), { childList: true, subtree: true, characterData: true, attributes: true });
      limite = setTimeout(function () { terminar(valor()); }, limiteMs);
    });
  }

  function pausa(ms) {
    return new Promise(function (resolver) { setTimeout(resolver, ms); });
  }

  // ---------------------------------------------------------------------
  //  Lectura
  // ---------------------------------------------------------------------
  function tituloChatAbierto(doc) {
    var r = primero(doc, SELECTORES.tituloChat);
    if (!r.el) return null;
    return r.el.getAttribute("title") || r.el.textContent || "";
  }

  // Texto tal como se ve. WhatsApp pinta los emoji como <img alt="🧙">, que
  // textContent e innerText se saltan, y puede partir lineas con <br>. Sin esto,
  // un nombre o un mensaje con emoji no se reconoceria nunca.
  function textoVisible(el) {
    var partes = [];
    (function recorrer(nodo) {
      for (var hijo = nodo.firstChild; hijo; hijo = hijo.nextSibling) {
        if (hijo.nodeType === 3) partes.push(hijo.nodeValue);
        else if (hijo.nodeType !== 1) continue;
        else if (hijo.tagName === "IMG") partes.push(hijo.getAttribute("alt") || "");
        else if (hijo.tagName === "BR") partes.push("\n");
        else recorrer(hijo);
      }
    })(el);
    return partes.join("");
  }

  // Textos candidatos a ser el nombre del chat en la cabecera.
  //
  // No basta con el primer span[title]: en un grupo, la cabecera tiene el
  // nombre y la lista de participantes, y en las versiones actuales de WhatsApp
  // Web solo la lista lleva el atributo title. Leer solo ese primer elemento
  // daba "Tu, Ana, Bruno..." en vez del nombre, y la extension se negaba a
  // publicar con el grupo abierto. Se revisan todos los textos de la cabecera.
  function textosDeCabecera(doc) {
    var cabecera = doc.querySelector("#main header");
    if (!cabecera) return null;
    var textos = [];
    var candidatos = cabecera.querySelectorAll("span, [title], [dir='auto']");
    for (var i = 0; i < candidatos.length; i++) {
      var el = candidatos[i];
      var titulo = el.getAttribute("title");
      if (titulo) textos.push(titulo);
      var visible = textoVisible(el);
      if (visible) textos.push(visible);
    }
    return textos;
  }

  // El chat abierto es el grupo si ALGUN texto de la cabecera coincide
  // exactamente (tras normalizar) con el nombre configurado. Un nombre parecido
  // o que solo lo contenga no vale.
  function esElGrupo(doc, nombre) {
    var objetivo = normalizar(nombre);
    if (!objetivo) return false;
    var textos = textosDeCabecera(doc);
    if (!textos) return false;
    for (var i = 0; i < textos.length; i++) {
      if (normalizar(textos[i]) === objetivo) return true;
    }
    return false;
  }

  function cajaTexto(doc) {
    return primero(doc, SELECTORES.cajaTexto).el;
  }

  // El editor de WhatsApp Web pinta cada linea como un parrafo <p>, y innerText
  // mete DOS saltos de linea entre parrafos: "A\n\nB" en vez de "A\nB". Si se
  // comparara con innerText, ningun mensaje de varias lineas pasaria la
  // verificacion. Se reconstruye el texto parrafo a parrafo. Un <br> al final
  // de un parrafo es relleno del editor (el de un parrafo vacio, o el que
  // acompana a un salto final), no un salto escrito por nadie.
  function textoDeCaja(caja) {
    if (!caja) return "";
    var parrafos = caja.querySelectorAll("p");
    if (!parrafos.length) return normalizar(textoVisible(caja));
    return normalizar(Array.prototype.map.call(parrafos, function (p) {
      return textoVisible(p).replace(/\n$/, "");
    }).join("\n"));
  }

  function esVisible(el) {
    return Boolean(el) && !el.closest("[hidden]") && el.getClientRects().length > 0;
  }

  // Nunca se pulsa un boton invisible: que exista en el DOM no significa que
  // WhatsApp lo este ofreciendo.
  function botonEnviar(doc) {
    for (var i = 0; i < SELECTORES.botonEnviar.length; i++) {
      var candidatos = doc.querySelectorAll(SELECTORES.botonEnviar[i]);
      for (var j = 0; j < candidatos.length; j++) {
        var el = candidatos[j];
        var boton = el.tagName === "BUTTON" ? el : el.closest("button, [role='button']") || el.parentElement;
        if (esVisible(boton)) return boton;
      }
    }
    return null;
  }

  // Un elemento que envuelve filas o varios mensajes es un contenedor (la
  // conversacion entera, por ejemplo), no un mensaje.
  function esContenedor(el) {
    return Boolean(el.querySelector("[role='row']")) ||
      el.querySelectorAll("div.message-out").length > 1 ||
      el.querySelectorAll("[data-pre-plain-text]").length > 1;
  }

  function mensajesSalientes(doc) {
    for (var i = 0; i < SELECTORES.mensajesSalientes.length; i++) {
      var lista = Array.prototype.filter.call(doc.querySelectorAll(SELECTORES.mensajesSalientes[i]), function (el) {
        return !esContenedor(el);
      });
      if (lista.length) return lista;
    }
    return [];
  }

  function textoDeMensaje(el) {
    var r = primero(el, SELECTORES.textoMensaje);
    return normalizar(textoVisible(r.el || el));
  }

  // Lecturas posibles del texto de un mensaje. Segun la version de WhatsApp,
  // el elemento de texto puede llevar nodos que no se ven (que innerText
  // descarta) o los emoji como imagen (que innerText se salta).
  function lecturasDeMensaje(el) {
    var r = primero(el, SELECTORES.textoMensaje);
    var nodo = r.el || el;
    return [textoVisible(nodo), nodo.innerText || "", textoVisible(el), el.innerText || ""];
  }

  function coincideExacto(el, objetivo) {
    var buscado = compactar(objetivo);
    return lecturasDeMensaje(el).some(function (t) { return compactar(t) === buscado; });
  }

  // La fila completa del mensaje. Los iconos de estado no siempre estan dentro
  // del elemento que lleva el texto (en la prueba real la extension reconocia
  // la burbuja pero no veia ningun icono dentro y esperaba en vano).
  function filaDeMensaje(el) {
    return el.closest("[role='row']") || el.closest("div.message-out, div.message-in") || el;
  }

  // Estado segun el icono de la burbuja: reloj = saliendo; una o dos marcas =
  // WhatsApp lo acepto. Se admiten variantes del nombre del icono
  // ("msg-check", "msg-dblcheck", y los nuevos con prefijo).
  function estadoDeMensaje(el) {
    var iconos = filaDeMensaje(el).querySelectorAll(SELECTORES.iconoEstado[0]);
    var estado = null;
    for (var i = 0; i < iconos.length; i++) {
      var nombre = (iconos[i].getAttribute("data-icon") || "").toLowerCase();
      if (/error|failed/.test(nombre)) return "error";
      if (/check/.test(nombre)) estado = "enviado";
      else if (/time|clock/.test(nombre)) estado = estado || "pendiente";
    }
    return estado;
  }

  function idDeMensaje(el) {
    var conId = el.closest("[data-id]");
    return conId && !esContenedor(conId) ? conId.getAttribute("data-id") : null;
  }

  function mensajesParaReconocer(doc) {
    var lista = mensajesSalientes(doc);
    return lista.length ? lista : todos(doc, SELECTORES.bloquesDeMensaje);
  }

  // Foto de los mensajes que ya estaban antes de enviar: sus elementos y sus
  // data-id.
  function fotoDeMensajes(doc) {
    var lista = mensajesParaReconocer(doc);
    var ids = new Set();
    lista.forEach(function (el) { var id = idDeMensaje(el); if (id) ids.add(id); });
    return { total: lista.length, elementos: new Set(lista), ids: ids };
  }

  function idsRepetidos(lista) {
    var vistos = new Set();
    var repetidos = new Set();
    lista.forEach(function (el) {
      var id = idDeMensaje(el);
      if (!id) return;
      if (vistos.has(id)) repetidos.add(id);
      vistos.add(id);
    });
    return repetidos;
  }

  // Un mensaje es nuevo si su elemento no estaba y, cuando tiene un data-id
  // propio, ese id tampoco estaba. WhatsApp puede volver a pintar un mensaje
  // antiguo con otro elemento: el id evita tomarlo por nuevo. Pero un id que
  // comparten varios mensajes es de un contenedor comun y no distingue nada
  // (con el, ningun mensaje pareceria nuevo): entonces cuenta solo el elemento.
  function esNuevo(el, previos, repetidos) {
    if (previos.elementos.has(el)) return false;
    var id = idDeMensaje(el);
    return !(id && !repetidos.has(id) && previos.ids.has(id));
  }

  // Nuestro mensaje recien enviado: uno que no estaba antes y con nuestro
  // texto. Como es nuevo y acabamos de pulsar Enviar, basta con que la burbuja
  // contenga el texto completo (lleva ademas la hora). Se busca de nuevo en
  // cada comprobacion porque WhatsApp puede sustituir el elemento de la burbuja,
  // por ejemplo al marcarla como entregada.
  function burbujaNueva(doc, previos, objetivo) {
    var buscado = compactar(objetivo);
    var lista = mensajesParaReconocer(doc);
    var repetidos = idsRepetidos(lista);
    for (var i = lista.length - 1; i >= 0; i--) {
      var el = lista[i];
      if (!esNuevo(el, previos, repetidos)) continue;
      if (coincideExacto(el, objetivo)) return el;
      if (compactar(el.innerText || "").indexOf(buscado) !== -1) return el;
    }
    return null;
  }

  // Por que no se reconoce el mensaje, sin copiar textos: cuantos mensajes hay,
  // cuantos nuevos y que longitud de texto se lee del ultimo nuevo.
  function explicarAusencia(doc, previos, objetivo) {
    var salientes = mensajesSalientes(doc);
    var lista = salientes.length ? salientes : todos(doc, SELECTORES.bloquesDeMensaje);
    var repetidos = idsRepetidos(lista);
    var nuevos = lista.filter(function (el) { return esNuevo(el, previos, repetidos); });
    var partes = [
      salientes.length ? "salientes " + lista.length : "sin salientes, bloques " + lista.length,
      "antes " + previos.total,
      "nuevos " + nuevos.length,
      "ids " + estadoDeIds(lista)
    ];
    if (nuevos.length) {
      var ultimo = nuevos[nuevos.length - 1];
      var largos = lecturasDeMensaje(ultimo).map(function (t) { return compactar(t).length; });
      partes.push("largos del ultimo nuevo " + largos.join("/") + " de " + compactar(objetivo).length);
      partes.push("iconos " + (iconosDe(ultimo) || "ninguno"));
    }
    return partes.join(", ");
  }

  function estadoDeIds(lista) {
    if (!lista.length) return "sin mensajes";
    var conId = lista.filter(function (el) { return idDeMensaje(el); }).length;
    if (conId === 0) return "sin id";
    if (idsRepetidos(lista).size) return "repetidos";
    return conId === lista.length ? "unicos" : "parciales";
  }

  function iconosDe(el) {
    return Array.prototype.map.call(filaDeMensaje(el).querySelectorAll("[data-icon]"), function (i) { return i.getAttribute("data-icon"); }).join(" ");
  }

  /**
   * Busca entre los ultimos mensajes salientes uno con este texto exacto.
   * Sirve para no reenviar algo que ya se llego a mandar. Aqui no vale que
   * solo lo contenga: un mensaje distinto que lo cite no cuenta.
   */
  function buscarEnviado(doc, texto, ultimos) {
    var lista = mensajesParaReconocer(doc).slice(-(ultimos || 40));
    for (var i = lista.length - 1; i >= 0; i--) {
      if (coincideExacto(lista[i], texto)) return lista[i];
    }
    return null;
  }

  // ---------------------------------------------------------------------
  //  Escritura
  // ---------------------------------------------------------------------

  // El editor de WhatsApp Web ignora cambios directos del DOM: hay que
  // entregarle el texto como lo haria el usuario. Primero como pegado (respeta
  // los saltos de linea); solo si eso no hace nada, con insertText. Tras el foco
  // se da un momento al editor para que tome la seleccion: sin ella ignora el
  // pegado.
  async function pegar(caja, texto) {
    caja.focus();
    await pausa(80);
    var dt = new DataTransfer();
    dt.setData("text/plain", texto);
    caja.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }

  async function insertar(doc, caja, texto) {
    caja.focus();
    await pausa(80);
    doc.execCommand("insertText", false, texto);
  }

  // Espera a que la caja muestre el texto. Si aparece justo el esperado, en el
  // acto; si aparece otro, cuando deje de cambiar. Devuelve lo que haya ("" si
  // sigue vacia al acabar el plazo). Sin temporizadores encadenados: ver esperar().
  // `lector` y `raiz` son opcionales: por defecto, la caja del chat dentro de #main.
  function textoAsentado(doc, objetivo, limiteMs, lector, raiz) {
    return new Promise(function (resolver) {
      var hecho = false;
      var observador = null;
      var limite = null;
      var calma = null;
      function leer() { return lector ? lector() : textoDeCaja(cajaTexto(doc)); }
      function terminar(t) {
        if (hecho) return;
        hecho = true;
        if (observador) observador.disconnect();
        clearTimeout(limite);
        clearTimeout(calma);
        resolver(t);
      }
      function mirar() {
        var t = leer();
        if (t === objetivo) return terminar(t);
        if (t !== "") {
          clearTimeout(calma);
          calma = setTimeout(function () { terminar(leer()); }, 400);
        }
      }
      mirar();
      if (hecho) return;
      observador = new MutationObserver(mirar);
      observador.observe(raiz || raizObservada(doc), { childList: true, subtree: true, characterData: true });
      limite = setTimeout(function () { terminar(leer()); }, limiteMs);
    });
  }

  // Escribe el texto UNA vez y confirma que la caja contiene exactamente eso.
  // Devuelve true o, si no, que ha pasado (sin copiar el texto).
  //
  // Antes se miraba la caja en el mismo instante de pegar. Como el editor de
  // WhatsApp aplica lo pegado en diferido, la caja aun parecia vacia, se
  // escribia otra vez con insertText y el texto acababa DUPLICADO. Ahora solo se
  // recurre a insertText si la caja sigue vacia pasado el plazo.
  async function escribir(doc, texto, objetivo, limiteMs) {
    var caja = cajaTexto(doc);
    if (!caja) return "la caja de texto desaparecio";
    await pegar(caja, texto);
    var tras = await textoAsentado(doc, objetivo, limiteMs);
    if (tras === objetivo) return true;
    if (tras !== "") return describirDiferencia("al pegar", tras, objetivo);

    caja = cajaTexto(doc);
    if (!caja) return "la caja de texto desaparecio";
    await insertar(doc, caja, texto);
    tras = await textoAsentado(doc, objetivo, limiteMs);
    if (tras === objetivo) return true;
    if (tras === "") return "la caja siguio vacia al pegar y con insertText";
    return describirDiferencia("con insertText", tras, objetivo);
  }

  // Para la mesa de control: que salio mal, sin copiar el texto.
  function describirDiferencia(como, actual, objetivo) {
    var veces = actual.split(objetivo).length - 1;
    if (veces > 1) return como + ", el texto quedo " + veces + " veces";
    return como + ", la caja tiene " + actual.length + " caracteres y se esperaban " + objetivo.length;
  }

  // Vacia la caja como lo haria el usuario: seleccionar todo y borrar. El
  // editor de WhatsApp borra atendiendo a "beforeinput" y puede deshacer un
  // borrado nativo que no ha hecho el; si no atiende ese evento, se borra con
  // execCommand. Devuelve si la caja ha quedado vacia.
  async function vaciar(doc, limiteMs) {
    var caja = cajaTexto(doc);
    if (!caja || textoDeCaja(caja) === "") return true;
    caja.focus();
    doc.execCommand("selectAll", false, null);
    await pausa(80);
    var evento = new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true });
    caja.dispatchEvent(evento);
    var vacia = function () { return textoDeCaja(cajaTexto(doc)) === ""; };
    if (evento.defaultPrevented && (await esperar(doc, vacia, limiteMs))) return true;
    if (vacia()) return true;
    caja = cajaTexto(doc);
    if (!caja) return true;
    caja.focus();
    doc.execCommand("selectAll", false, null);
    await pausa(80);
    doc.execCommand("delete", false, null);
    return Boolean(await esperar(doc, vacia, limiteMs));
  }

  // Borra lo que escribio la extension, pero solo si el chat sigue siendo el
  // grupo: en otro chat, la caja puede tener un borrador del organizador.
  async function deshacer(doc, grupo, limiteMs) {
    if (!esElGrupo(doc, grupo)) return false;
    return vaciar(doc, limiteMs);
  }

  // ---------------------------------------------------------------------
  //  Imagenes
  // ---------------------------------------------------------------------
  // WhatsApp Web envia imagenes desde su editor de imagen. La extension le
  // entrega el fichero como lo haria el usuario (pegarlo en la caja del chat y,
  // si no reacciona, soltarlo sobre la conversacion), escribe el pie de foto,
  // comprueba que ha quedado tal cual y pulsa el enviar DEL EDITOR. Ante
  // cualquier duda cierra el editor sin enviar nada.

  function ficheroDeImagen(imagen) {
    var binario = atob(imagen.base64);
    var bytes = new Uint8Array(binario.length);
    for (var i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new File([bytes], imagen.nombre || "imagen.jpg", { type: imagen.tipo || "image/jpeg" });
  }

  function transferenciaCon(fichero) {
    var dt = new DataTransfer();
    dt.items.add(fichero);
    return dt;
  }

  async function pegarFichero(doc, fichero) {
    var caja = cajaTexto(doc);
    if (!caja) return false;
    caja.focus();
    await pausa(80);
    caja.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transferenciaCon(fichero), bubbles: true, cancelable: true }));
    return true;
  }

  // Se suelta sobre el elemento mas profundo del centro de la conversacion: los
  // eventos suben desde ahi y pasan por quien atienda el soltado.
  function soltarFichero(doc, fichero) {
    var main = doc.querySelector("#main");
    if (!main) return false;
    var r = main.getBoundingClientRect();
    var destino = (doc.elementFromPoint && doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) || main;
    if (!main.contains(destino)) destino = main;
    var dt = transferenciaCon(fichero);
    ["dragenter", "dragover", "drop"].forEach(function (tipo) {
      destino.dispatchEvent(new DragEvent(tipo, { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    return true;
  }

  function editablesVisibles(doc) {
    return Array.prototype.filter.call(doc.querySelectorAll("[contenteditable='true']"), esVisible);
  }

  function botonVisibleEn(raiz, lista, excluirChat) {
    for (var i = 0; i < lista.length; i++) {
      var candidatos = raiz.querySelectorAll(lista[i]);
      for (var j = 0; j < candidatos.length; j++) {
        var el = candidatos[j];
        var boton = el.tagName === "BUTTON" || el.getAttribute("role") === "button" ? el : el.closest("button, [role='button']") || el.parentElement;
        if (boton && esVisible(boton) && !(excluirChat && boton.closest("#main footer"))) return boton;
      }
    }
    return null;
  }

  // El editor de imagen: una caja de texto visible que NO estaba antes de
  // entregar el fichero (ni la del chat ni la del buscador de chats) y, subiendo
  // desde ella, el primer contenedor con un boton de enviar visible fuera de la
  // caja del chat.
  function editorDeImagen(doc, editablesPrevios) {
    var candidatas = editablesVisibles(doc).filter(function (el) {
      return !editablesPrevios.has(el) && !el.closest("#side") && !el.closest("#main footer");
    });
    for (var i = 0; i < candidatas.length; i++) {
      var raiz = candidatas[i].parentElement;
      for (var nivel = 0; raiz && raiz !== doc.body && nivel < 14; nivel++, raiz = raiz.parentElement) {
        var boton = botonVisibleEn(raiz, SELECTORES.editorImagen.enviar, true);
        if (boton) return { caja: candidatas[i], raiz: raiz, boton: boton };
      }
    }
    return null;
  }

  function editorSigueAbierto(editor) {
    return editor.caja.isConnected && esVisible(editor.caja);
  }

  // Con el editor abierto, WhatsApp puede tapar o desmontar la cabecera del
  // chat. Si esta, tiene que seguir siendo el grupo; si no esta, vale la
  // comprobacion hecha antes de abrir el editor, que pertenece a ese chat.
  function chatSigueSiendoElGrupo(doc, grupo) {
    return !doc.querySelector("#main header") || esElGrupo(doc, grupo);
  }

  async function cerrarEditor(doc, editor, limiteMs) {
    if (!editorSigueAbierto(editor)) return true;
    var cerrado = function () { return editorSigueAbierto(editor) ? null : true; };

    // 1. Su boton de cerrar (puede estar en una cabecera por encima del contenedor).
    var raiz = editor.raiz;
    var pulsado = false;
    for (var nivel = 0; raiz && raiz !== doc.body && nivel < 6 && !pulsado; nivel++, raiz = raiz.parentElement) {
      var boton = botonVisibleEn(raiz, SELECTORES.editorImagen.cerrar, true);
      if (boton && !boton.closest("#side") && !boton.closest("#main header")) {
        boton.click();
        pulsado = true;
      }
    }
    if (pulsado && (await esperar(doc, function () { return cerrado() || botonDescartar(doc); }, limiteMs, doc.body))) {
      if (await confirmarDescarte(doc, cerrado, limiteMs)) return true;
    }

    // 2. Escape, como haria el usuario.
    if (editorSigueAbierto(editor)) {
      ["keydown", "keyup"].forEach(function (tipo) {
        (editor.caja.isConnected ? editor.caja : doc.body).dispatchEvent(new KeyboardEvent(tipo, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
      });
      await esperar(doc, function () { return cerrado() || botonDescartar(doc); }, limiteMs, doc.body);
      if (await confirmarDescarte(doc, cerrado, limiteMs)) return true;
    }
    return !editorSigueAbierto(editor);
  }

  function botonDescartar(doc) {
    var botones = doc.querySelectorAll("button, [role='button']");
    for (var i = 0; i < botones.length; i++) {
      if (esVisible(botones[i]) && SELECTORES.editorImagen.descartar.test(normalizar(botones[i].textContent))) return botones[i];
    }
    return null;
  }

  // Si WhatsApp pregunta si se descarta lo preparado, se descarta: no se ha enviado nada.
  async function confirmarDescarte(doc, cerrado, limiteMs) {
    if (cerrado()) return true;
    var boton = botonDescartar(doc);
    if (!boton) return false;
    boton.click();
    return Boolean(await esperar(doc, cerrado, limiteMs, doc.body));
  }

  async function escribirPie(doc, editor, texto, objetivo, limiteMs) {
    var leer = function () { return editor.caja.isConnected ? textoDeCaja(editor.caja) : ""; };
    await pegar(editor.caja, texto);
    var tras = await textoAsentado(doc, objetivo, limiteMs, leer, doc.body);
    if (tras === objetivo) return true;
    if (tras !== "") return describirDiferencia("al pegar el pie de foto", tras, objetivo);
    if (!editor.caja.isConnected) return "el editor de imagen se cerro";
    await insertar(doc, editor.caja, texto);
    tras = await textoAsentado(doc, objetivo, limiteMs, leer, doc.body);
    if (tras === objetivo) return true;
    if (tras === "") return "el pie de foto siguio vacio al pegar y con insertText";
    return describirDiferencia("con insertText en el pie de foto", tras, objetivo);
  }

  /**
   * Envia una imagen con su pie de foto al grupo abierto. Mismos resultados que
   * enviar(). El pie es obligatorio: es lo que permite reconocer el mensaje.
   */
  async function enviarImagen(doc, texto, grupo, opciones) {
    var limiteEditorMs = opciones.limiteEditorMs || 4000;
    var limiteAbrirMs = opciones.limiteAbrirEditorMs || 6000;
    var limiteBurbujaMs = opciones.limiteBurbujaImagenMs || 30000;
    var limiteAckMs = opciones.limiteAckMs || 3000;
    var limiteManualMs = opciones.limiteManualMs || 10 * 60000;
    var objetivo = normalizar(texto);
    var pulsado = false;
    var editor = null;

    async function abortar(resultado, motivo, detalle) {
      var cerrado = editor ? await cerrarEditor(doc, editor, limiteEditorMs) : true;
      return { resultado: resultado, motivo: motivo, detalle: detalle + (cerrado ? "" : ". No se pudo cerrar el editor de imagen: ciérralo a mano") };
    }

    try {
      if (!objetivo) return { resultado: "error", motivo: "texto_vacio", detalle: "Una imagen necesita pie de foto" };
      var fichero = ficheroDeImagen(opciones.imagen);

      // 1. Mismo grupo y caja del chat vacia, como con el texto.
      if (!esElGrupo(doc, grupo)) {
        return { resultado: "no_enviado", motivo: "chat_incorrecto", detalle: "El chat abierto no es el grupo configurado" };
      }
      var caja = cajaTexto(doc);
      if (!caja) return { resultado: "error", motivo: "sin_caja", detalle: "No se encontro la caja de texto" };
      if (textoDeCaja(caja) !== "") {
        return { resultado: "no_enviado", motivo: "caja_ocupada", detalle: "Hay texto sin enviar en la caja" };
      }

      var previos = fotoDeMensajes(doc);
      var editablesPrevios = new Set(editablesVisibles(doc));
      var buscarEditor = function () { return editorDeImagen(doc, editablesPrevios); };

      // 2. Abrir el editor: pegando el fichero y, si no reacciona, soltandolo.
      await pegarFichero(doc, fichero);
      editor = await esperar(doc, buscarEditor, limiteAbrirMs, doc.body);
      if (!editor) {
        soltarFichero(doc, fichero);
        editor = await esperar(doc, buscarEditor, limiteAbrirMs, doc.body);
      }
      if (!editor) {
        // Si el pegado dejo algo escrito en la caja del chat, se limpia.
        if (textoDeCaja(cajaTexto(doc)) !== "") await deshacer(doc, grupo, limiteEditorMs);
        return {
          resultado: "error",
          motivo: "sin_editor_de_imagen",
          detalle: "WhatsApp no abrio el editor de imagen al pegar ni al soltar el fichero (cajas editables " +
            editablesVisibles(doc).length + ", antes " + editablesPrevios.size + "); no se ha enviado nada"
        };
      }

      // 3. El pie de foto, escrito UNA vez y verificado.
      var escrito = await escribirPie(doc, editor, texto, objetivo, limiteEditorMs);
      if (escrito !== true) {
        return await abortar("error", "no_se_pudo_escribir", "El pie de foto no quedo escrito tal cual (" + escrito + "); no se ha enviado nada");
      }
      if (!chatSigueSiendoElGrupo(doc, grupo)) {
        return await abortar("no_enviado", "chat_incorrecto", "El chat cambio mientras se preparaba la imagen; no se ha enviado nada");
      }

      // 4a. Modo "yo pulso Enviar": el editor queda preparado para el organizador.
      if (opciones.confirmarManual) {
        var propia = await esperar(doc, function () { return burbujaNueva(doc, previos, objetivo); }, limiteManualMs, doc.body);
        if (!propia) return await abortar("no_enviado", "sin_pulsar", "No se pulso Enviar a tiempo");
        pulsado = true;
        return await esperarAck(doc, previos, objetivo, limiteAckMs);
      }

      // 4b. Automatico: ultima comprobacion y enviar desde el editor.
      var boton = botonVisibleEn(editor.raiz, SELECTORES.editorImagen.enviar, true);
      if (!boton) return await abortar("error", "sin_boton", "No aparecio el boton de enviar del editor de imagen; no se ha enviado nada");
      if (!editorSigueAbierto(editor) || textoDeCaja(editor.caja) !== objetivo) {
        return await abortar("no_enviado", "caja_cambiada", "El pie de foto cambio antes de enviar; no se ha enviado nada");
      }
      if (!chatSigueSiendoElGrupo(doc, grupo)) {
        return await abortar("no_enviado", "chat_incorrecto", "El chat cambio justo antes de enviar la imagen; no se ha enviado nada");
      }
      pulsado = true;
      boton.click();

      // 5. La burbuja con la imagen y su pie. Subir la imagen tarda mas que un texto.
      var burbuja = await esperar(doc, function () { return burbujaNueva(doc, previos, objetivo); }, limiteBurbujaMs, doc.body);
      if (!burbuja) {
        return {
          resultado: "sin_confirmar",
          motivo: "no_aparece",
          detalle: "Se pulso Enviar en el editor de imagen pero no se reconoce el mensaje en el chat (" + explicarAusencia(doc, previos, objetivo) +
            (editorSigueAbierto(editor) ? ", el editor sigue abierto" : "") + ")"
        };
      }
      return await esperarAck(doc, previos, objetivo, limiteAckMs);
    } catch (e) {
      var detalle = String((e && e.message) || e);
      if (!pulsado) return await abortar("error", "excepcion", "Fallo al preparar la imagen (" + detalle + "); no se ha enviado nada");
      return { resultado: "sin_confirmar", motivo: "excepcion", detalle: detalle };
    }
  }

  /**
   * Envia un mensaje al grupo abierto.
   *
   * @returns {Promise<{resultado, motivo, detalle}>}
   *   resultado: "enviado" | "no_enviado" | "error" | "sin_confirmar"
   *   (los mismos valores que entiende el servidor)
   */
  async function enviar(doc, texto, grupo, opciones) {
    opciones = opciones || {};
    if (opciones.imagen) return enviarImagen(doc, texto, grupo, opciones);
    var limiteEditorMs = opciones.limiteEditorMs || 4000;
    var limiteBurbujaMs = opciones.limiteBurbujaMs || 15000;
    // Espera corta por el icono de estado: la burbuja ya en el chat basta (ver
    // esperarAck). Antes eran 60 s y bloqueaban la cola en cada mensaje.
    var limiteAckMs = opciones.limiteAckMs || 3000;
    var limiteManualMs = opciones.limiteManualMs || 10 * 60000;
    var objetivo = normalizar(texto);
    var pulsado = false;

    try {
      if (!objetivo) return { resultado: "error", motivo: "texto_vacio" };

      // 1. El chat abierto tiene que ser EXACTAMENTE el grupo configurado.
      if (!esElGrupo(doc, grupo)) {
        return { resultado: "no_enviado", motivo: "chat_incorrecto", detalle: "El chat abierto no es el grupo configurado" };
      }

      // 2. La caja de texto tiene que existir y estar vacia: si el organizador
      //    esta escribiendo algo, no se mezcla con su texto.
      var caja = cajaTexto(doc);
      if (!caja) return { resultado: "error", motivo: "sin_caja", detalle: "No se encontro la caja de texto" };
      if (textoDeCaja(caja) !== "") {
        return { resultado: "no_enviado", motivo: "caja_ocupada", detalle: "Hay texto sin enviar en la caja" };
      }

      // Mensajes salientes que ya estaban: el nuestro sera uno que no este aqui.
      var previos = fotoDeMensajes(doc);

      // 3. Escribir UNA vez y verificar que ha quedado EXACTAMENTE nuestro texto.
      var escrito = await escribir(doc, texto, objetivo, limiteEditorMs);
      if (escrito !== true) {
        var limpia = await deshacer(doc, grupo, limiteEditorMs);
        return {
          resultado: "error",
          motivo: "no_se_pudo_escribir",
          detalle: "El texto no quedo escrito tal cual (" + escrito + "); no se ha enviado nada" +
            (limpia ? "" : ". No se pudo vaciar la caja: borrala a mano")
        };
      }

      // 4. Volver a comprobar el chat, por si cambio mientras se escribia.
      //    WhatsApp guarda el borrador en el grupo; en otro chat no se toca nada.
      if (!esElGrupo(doc, grupo)) {
        return { resultado: "no_enviado", motivo: "chat_incorrecto", detalle: "El chat cambio mientras se preparaba el mensaje; revisa la caja del grupo" };
      }

      // 5a. Modo "yo pulso Enviar": se deja preparado y se espera al organizador.
      if (opciones.confirmarManual) {
        var propia = await esperar(doc, function () { return burbujaNueva(doc, previos, objetivo); }, limiteManualMs);
        if (!propia) {
          if (esElGrupo(doc, grupo) && textoDeCaja(cajaTexto(doc)) === objetivo) await vaciar(doc, limiteEditorMs);
          return { resultado: "no_enviado", motivo: "sin_pulsar", detalle: "No se pulso Enviar a tiempo" };
        }
        pulsado = true;
        return await esperarAck(doc, previos, objetivo, limiteAckMs);
      }

      // 5b. Modo automatico. El boton de enviar aparece un momento DESPUES de
      //     que la caja muestre el texto.
      var boton = await esperar(doc, function () { return botonEnviar(doc); }, limiteEditorMs);
      if (!boton) {
        await deshacer(doc, grupo, limiteEditorMs);
        return { resultado: "error", motivo: "sin_boton", detalle: "No aparecio el boton de enviar" };
      }

      // 6. Ultima comprobacion justo antes de pulsar: mismo grupo y mismo texto.
      if (!esElGrupo(doc, grupo)) {
        return { resultado: "no_enviado", motivo: "chat_incorrecto", detalle: "El chat cambio justo antes de enviar; revisa la caja del grupo" };
      }
      if (textoDeCaja(cajaTexto(doc)) !== objetivo) {
        return { resultado: "no_enviado", motivo: "caja_cambiada", detalle: "El texto de la caja cambio antes de enviar; no se ha enviado nada" };
      }
      pulsado = true;
      boton.click();

      // 7. Confirmar que el mensaje aparece en el chat y que WhatsApp lo
      //    acepta. A partir de aqui ya se pulso Enviar: si no hay certeza, se
      //    informa como incierto y el servidor NO lo reintentara solo.
      var burbuja = await esperar(doc, function () { return burbujaNueva(doc, previos, objetivo); }, limiteBurbujaMs);
      if (!burbuja) {
        return {
          resultado: "sin_confirmar",
          motivo: "no_aparece",
          detalle: "Se pulso Enviar pero no se reconoce el mensaje en el chat (" + explicarAusencia(doc, previos, objetivo) + ")"
        };
      }
      return await esperarAck(doc, previos, objetivo, limiteAckMs);
    } catch (e) {
      var detalle = String((e && e.message) || e);
      // Antes de pulsar Enviar no ha salido nada: se puede reintentar.
      if (!pulsado) return { resultado: "error", motivo: "excepcion", detalle: "Fallo al preparar el mensaje (" + detalle + "); no se ha enviado nada" };
      return { resultado: "sin_confirmar", motivo: "excepcion", detalle: detalle };
    }
  }

  // Con la burbuja ya en el chat, el mensaje esta en manos de WhatsApp: lo
  // entrega el aunque tarde (sin conexion, lo reintenta solo). Por eso cuenta
  // como enviado. Solo se espera un momento por si WhatsApp lo marca con error,
  // que es lo unico que lo convierte en incierto. Antes se exigia ver la marca
  // de enviado: en la prueba real no se encontraba, cada mensaje esperaba 60 s,
  // quedaba como fallido y la cola entera se atascaba.
  async function esperarAck(doc, previos, objetivo, limiteMs) {
    var estado = await esperar(doc, function () {
      var burbuja = burbujaNueva(doc, previos, objetivo);
      var e = burbuja ? estadoDeMensaje(burbuja) : null;
      return e === "enviado" || e === "error" ? e : null;
    }, limiteMs);
    if (estado === "error") return { resultado: "sin_confirmar", motivo: "error_whatsapp", detalle: "WhatsApp marco el mensaje con error" };
    return { resultado: "enviado" };
  }

  /**
   * Diagnostico estructural para ajustar selectores si WhatsApp cambia.
   * No devuelve texto de mensajes ni nombres de contactos: solo si encuentra
   * cada pieza y con que alternativa.
   */
  function diagnostico(doc, grupo) {
    var titulo = primero(doc, SELECTORES.tituloChat);
    var caja = primero(doc, SELECTORES.cajaTexto);
    var boton = primero(doc, SELECTORES.botonEnviar);
    var salientes = mensajesSalientes(doc);
    var textosCabecera = textosDeCabecera(doc);
    var reconocibles = mensajesParaReconocer(doc);
    var ultimo = reconocibles.length ? reconocibles[reconocibles.length - 1] : null;
    var textoUltimo = ultimo ? primero(ultimo, SELECTORES.textoMensaje) : { indice: -1 };
    return {
      panel_chat: Boolean(primero(doc, SELECTORES.panelChat).el),
      cabecera_encontrada: textosCabecera !== null,
      // Cuantos textos candidatos hay en la cabecera. Nunca se devuelven: son
      // nombres de chats y de personas.
      textos_en_cabecera: textosCabecera ? textosCabecera.length : 0,
      titulo_encontrado: Boolean(titulo.el),
      titulo_selector: titulo.indice,
      grupo_configurado: normalizar(grupo) !== "",
      chat_abierto_es_el_grupo: esElGrupo(doc, grupo),
      caja_encontrada: Boolean(caja.el),
      caja_selector: caja.indice,
      caja_vacia: caja.el ? textoDeCaja(caja.el) === "" : null,
      boton_enviar_visible: Boolean(botonEnviar(doc)),
      boton_selector: boton.indice,
      mensajes_salientes_visibles: salientes.length,
      salientes_por_selector: SELECTORES.mensajesSalientes.map(function (s) { return doc.querySelectorAll(s).length; }),
      bloques_de_mensaje: doc.querySelectorAll(SELECTORES.bloquesDeMensaje[0]).length,
      ids_de_mensaje: estadoDeIds(reconocibles),
      ultimo_saliente_con_estado: salientes.length ? estadoDeMensaje(salientes[salientes.length - 1]) : null,
      // Del ultimo mensaje reconocible: con que selector se lee su texto, que
      // longitud sale con cada lectura y que iconos lleva. Nunca el texto.
      ultimo_texto_selector: textoUltimo.indice,
      ultimo_largos_texto: ultimo ? lecturasDeMensaje(ultimo).map(function (t) { return compactar(t).length; }) : [],
      ultimo_iconos: ultimo ? iconosDe(ultimo) : ""
    };
  }

  global.WhatsAppDom = {
    SELECTORES: SELECTORES,
    normalizar: normalizar,
    tituloChatAbierto: tituloChatAbierto,
    esElGrupo: esElGrupo,
    buscarEnviado: buscarEnviado,
    enviar: enviar,
    diagnostico: diagnostico
  };
})(globalThis);
