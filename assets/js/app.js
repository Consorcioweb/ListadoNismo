/* ============================================================
   Listado unificado · Publicaciones suspendidas
   Lógica de la interfaz: filtros, selección, eliminación y
   persistencia local del listado.
   ============================================================ */

(function () {
  'use strict';

  var CLAVE_ELIMINADAS = 'listadonismo:eliminadas:v2';
  var CLAVE_ITEMS = 'listadonismo:items:v1';
  var CLAVE_PRECIOS = 'listadonismo:precios:v1';
  var CLAVE_CANTIDADES = 'listadonismo:cantidades:v1';

  var modoApi = false;
  var firmaActual = '';
  var sondeoIniciado = false;

  function api(ruta, opciones) {
    var config = Object.assign({ credentials: 'same-origin' }, opciones || {});
    config.headers = Object.assign({ 'Content-Type': 'application/json' }, (opciones && opciones.headers) || {});
    return fetch(ruta, config).then(function (respuesta) {
      return respuesta.json().catch(function () { return {}; }).then(function (datos) {
        if (!respuesta.ok) {
          var mensaje = (datos && datos.error) || 'Error de conexión con el servidor';
          if (respuesta.status === 404) {
            mensaje = 'El servidor no está actualizado. Reiniciá el servicio y volvé a intentar.';
          }
          var error = new Error(mensaje);
          error.estado = respuesta.status;
          throw error;
        }
        return datos;
      });
    });
  }

  function firmaDe(items) {
    return items.map(function (item) { return item.id + ':' + item.precio; }).join('|');
  }

  var estado = {
    items: [],          // publicaciones cargadas
    demo: false,        // true cuando los datos son de demostración
    seleccion: new Set(),
    eliminadas: new Set(),
    preciosBase: new Map(),
    editando: false,
    editandoCantidad: false,
    consulta: '',
    orden: 'precio-desc',
    pagina: 'todas'
  };

  var el = {
    grilla: document.getElementById('grilla'),
    vacio: document.getElementById('vacio'),
    vacioTitulo: document.getElementById('vacioTitulo'),
    vacioTexto: document.getElementById('vacioTexto'),
    resumen: document.getElementById('resumen'),
    buscar: document.getElementById('buscar'),
    orden: document.getElementById('orden'),
    pagina: document.getElementById('pagina'),
    btnSeleccionarTodo: document.getElementById('btnSeleccionarTodo'),
    btnEditarPrecios: document.getElementById('btnEditarPrecios'),
    btnEditarPreciosTexto: document.getElementById('btnEditarPreciosTexto'),
    btnEditarCantidades: document.getElementById('btnEditarCantidades'),
    btnEditarCantidadesTexto: document.getElementById('btnEditarCantidadesTexto'),
    avisoCantidad: document.getElementById('avisoCantidad'),
    btnCancelarEdicion: document.getElementById('btnCancelarEdicion'),
    btnRestaurarPrecios: document.getElementById('btnRestaurarPrecios'),
    avisoEdicion: document.getElementById('avisoEdicion'),
    btnEliminar: document.getElementById('btnEliminar'),
    btnEliminarTexto: document.getElementById('btnEliminarTexto'),
    btnImportar: document.getElementById('btnImportar'),
    archivo: document.getElementById('archivo'),
    avisoDemo: document.getElementById('avisoDemo'),
    cerrarAviso: document.getElementById('cerrarAviso'),
    mTotal: document.getElementById('mTotal'),
    mSeleccion: document.getElementById('mSeleccion'),
    mPaginas: document.getElementById('mPaginas'),
    toast: document.getElementById('toast'),
    toastTexto: document.getElementById('toastTexto'),
    toastAccion: document.getElementById('toastAccion'),
    acceso: document.getElementById('acceso'),
    formAcceso: document.getElementById('formAcceso'),
    accesoTexto: document.getElementById('accesoTexto'),
    campoUsuario: document.getElementById('campoUsuario'),
    usuario: document.getElementById('usuario'),
    etiquetaClave: document.getElementById('etiquetaClave'),
    clave: document.getElementById('clave'),
    errorAcceso: document.getElementById('errorAcceso'),
    btnIngresar: document.getElementById('btnIngresar'),
    btnSalir: document.getElementById('btnSalir')
  };

  var temporizadorToast = null;
  var accionDeshacer = null;

  /* ---------------------------------------------------------
     Utilidades
     --------------------------------------------------------- */

  function normalizar(texto) {
    return String(texto == null ? '' : texto)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function formatoPrecio(valor, moneda) {
    var numero = Number(valor);
    if (!isFinite(numero)) return '—';

    var cifra;
    try {
      cifra = new Intl.NumberFormat('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(numero);
    } catch (e) {
      cifra = numero.toFixed(2);
    }

    return (moneda === 'VES' ? 'Bs. ' : 'US$ ') + cifra;
  }

  function formatearNumero(valor) {
    if (valor == null || !isFinite(Number(valor))) return '';
    var numero = Number(valor);
    try {
      return new Intl.NumberFormat('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(numero);
    } catch (e) {
      return numero.toFixed(2).replace('.', ',');
    }
  }

  function formatearCantidad(valor) {
    if (valor == null || !isFinite(Number(valor))) return '';
    var numero = Number(valor);
    return numero % 1 === 0 ? String(numero) : numero.toFixed(2).replace('.', ',');
  }

  function buscarItem(id) {
    for (var i = 0; i < estado.items.length; i++) {
      if (estado.items[i].id === id) return estado.items[i];
    }
    return null;
  }

  function colorDeSemilla(semilla) {
    var h = 0;
    var texto = String(semilla || 'x');
    for (var i = 0; i < texto.length; i++) {
      h = (h * 31 + texto.charCodeAt(i)) % 360;
    }
    return h;
  }

  function imagenRespaldo(item) {
    var tono = colorDeSemilla(item.id || item.descripcion);
    var tono2 = (tono + 38) % 360;
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="hsl(' + tono + ',28%,90%)"/>' +
      '<stop offset="1" stop-color="hsl(' + tono2 + ',22%,78%)"/>' +
      '</linearGradient></defs>' +
      '<rect width="400" height="400" fill="url(#g)"/>' +
      '<g fill="none" stroke="hsl(' + tono + ',18%,52%)" stroke-width="9" ' +
      'stroke-linecap="round" stroke-linejoin="round" opacity="0.5">' +
      '<rect x="128" y="132" width="144" height="136" rx="16"/>' +
      '<path d="m136 236 38-40 30 30 26-24 34 34"/>' +
      '<circle cx="196" cy="176" r="13"/>' +
      '</g>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function leerClave(clave) {
    try {
      var crudo = localStorage.getItem(clave);
      return crudo ? JSON.parse(crudo) : null;
    } catch (e) {
      return null;
    }
  }

  function guardarClave(clave, valor) {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
      return true;
    } catch (e) {
      return false;
    }
  }

  function paginasUnicas() {
    var paginas = [];
    estado.items.forEach(function (item) {
      if (paginas.indexOf(item.pagina) === -1) paginas.push(item.pagina);
    });
    return paginas.sort(function (a, b) { return a - b; });
  }

  /* ---------------------------------------------------------
     Datos
     --------------------------------------------------------- */

  function analizarPrecio(entrada) {
    if (entrada == null || entrada === '') return { valor: null, moneda: '' };
    if (typeof entrada === 'number') {
      return { valor: isFinite(entrada) ? entrada : null, moneda: '' };
    }

    var texto = String(entrada);
    var moneda = /Bs\.?|VES|bol[ií]var/i.test(texto) ? 'VES' : 'USD';

    // Quedarse solo con la primera cifra con formato numérico
    var coincidencia = texto.match(/\d[\d.,\s]*/);
    var numero = coincidencia ? coincidencia[0].replace(/[\s]/g, '').replace(/[.,]+$/, '') : '';
    if (!numero) return { valor: null, moneda: moneda };

    var ultimaComa = numero.lastIndexOf(',');
    var ultimoPunto = numero.lastIndexOf('.');

    if (ultimaComa !== -1 && ultimoPunto !== -1) {
      if (ultimaComa > ultimoPunto) {
        numero = numero.replace(/\./g, '').replace(',', '.');
      } else {
        numero = numero.replace(/,/g, '');
      }
    } else if (ultimaComa !== -1) {
      var decimalesComa = numero.length - ultimaComa - 1;
      numero = decimalesComa === 3 ? numero.replace(/,/g, '') : numero.replace(',', '.');
    } else if (ultimoPunto !== -1) {
      var decimalesPunto = numero.length - ultimoPunto - 1;
      if (decimalesPunto === 3) numero = numero.replace(/\./g, '');
    }

    var valor = parseFloat(numero);
    return { valor: isFinite(valor) ? valor : null, moneda: moneda };
  }

  function normalizarNis(valor) {
    var texto = String(valor == null ? '' : valor).toUpperCase().replace(/\s+/g, '');
    var coincide = texto.match(/NIS[-_ ]?(\d{4,8})/);
    if (!coincide) return '';
    return 'NIS' + coincide[1].padStart(6, '0').slice(-6);
  }

  function normalizarItem(bruto, indice) {
    if (!bruto) return null;
    var descripcion = bruto.descripcion || bruto.titulo || bruto.title || '';
    if (!descripcion && !bruto.imagen) return null;

    var precio = analizarPrecio(bruto.precio);

    return {
      id: String(bruto.id || ('item-' + indice)),
      descripcion: String(descripcion).trim(),
      precio: precio.valor,
      moneda: bruto.moneda || precio.moneda || 'USD',
      imagen: bruto.imagen || bruto.imagenUrl || '',
      pagina: Number(bruto.pagina) || 1,
      url: bruto.url || '',
      nis: normalizarNis(bruto.nis),
      parte: String(bruto.parte == null ? '' : bruto.parte).trim(),
      ubicacion: String(bruto.ubicacion == null ? '' : bruto.ubicacion).trim(),
      cantidad: (function () {
        if (bruto.cantidad == null || bruto.cantidad === '') return null;
        var n = Number(String(bruto.cantidad).replace(',', '.'));
        return isFinite(n) ? n : null;
      })()
    };
  }

  function normalizarLista(lista) {
    var salida = [];
    var vistos = {};
    (Array.isArray(lista) ? lista : []).forEach(function (bruto, i) {
      var item = normalizarItem(bruto, i);
      if (!item) return;
      var clave = item.id;
      if (vistos[clave]) {
        clave = clave + '-' + i;
        item.id = clave;
      }
      vistos[clave] = true;
      salida.push(item);
    });
    return salida;
  }

  function cargar() {
    var guardadas = leerClave(CLAVE_ITEMS);
    var archivo = (!Array.isArray(window.ITEMS) && window.ITEMS) ? window.ITEMS : null;
    var listaArchivo = archivo && Array.isArray(archivo.items) ? archivo.items
      : (Array.isArray(window.ITEMS) ? window.ITEMS : null);

    var origen = null;
    var demo = false;

    // Si el archivo data/items.js es más reciente que lo guardado (por ejemplo,
    // después de volver a ejecutar el extractor o de publicar cambios), el archivo manda.
    var archivoMasNuevo = false;
    if (guardadas && archivo && archivo.generado) {
      var horaGuardada = Date.parse(guardadas.generado) || 0;
      var horaArchivo = Date.parse(archivo.generado) || 0;
      archivoMasNuevo = horaArchivo > horaGuardada;
    }

    if (archivoMasNuevo && listaArchivo && listaArchivo.length) {
      origen = listaArchivo;
      demo = !!archivo.demo;
      guardarClave(CLAVE_ITEMS, { items: origen, demo: demo, generado: archivo.generado });
      // Una extracción nueva es la fuente de verdad también para precios y cantidades
      guardarClave(CLAVE_PRECIOS, {});
      guardarClave(CLAVE_CANTIDADES, {});
    } else if (guardadas && Array.isArray(guardadas.items) && guardadas.items.length) {
      origen = guardadas.items;
      demo = !!guardadas.demo;
    } else if (listaArchivo && listaArchivo.length) {
      origen = listaArchivo;
      demo = archivo ? !!archivo.demo : false;
    }

    estado.items = normalizarLista(origen);
    estado.demo = demo;

    estado.preciosBase = new Map();
    estado.items.forEach(function (item) {
      estado.preciosBase.set(item.id, item.precio);
    });
    aplicarPreciosGuardados();
    aplicarCantidadesGuardadas();

    // El contador de eliminadas arranca en cero: se descarta el historial anterior
    try { localStorage.removeItem('listadonismo:eliminadas:v1'); } catch (e) { /* sin almacenamiento */ }

    var eliminadas = leerClave(CLAVE_ELIMINADAS);
    estado.eliminadas = new Set(Array.isArray(eliminadas) ? eliminadas : []);

    // Descartar selecciones de publicaciones que ya no existen
    var ids = new Set(estado.items.map(function (i) { return i.id; }));
    estado.seleccion.forEach(function (id) {
      if (!ids.has(id)) estado.seleccion.delete(id);
    });

    if (el.avisoDemo) {
      var oculto = false;
      try { oculto = sessionStorage.getItem('listadonismo:aviso:oculto') === '1'; } catch (e) {}
      el.avisoDemo.hidden = !(estado.demo && !oculto);
    }
  }

  /* ---------------------------------------------------------
     Filtro + orden
     --------------------------------------------------------- */

  function visibles() {
    var consulta = normalizar(estado.consulta);
    var lista = estado.items.filter(function (item) {
      if (estado.eliminadas.has(item.id)) return false;
      if (estado.pagina !== 'todas' && String(item.pagina) !== String(estado.pagina)) return false;
      if (consulta) {
        var texto = normalizar(item.descripcion) + ' ' + normalizar(item.nis) + ' ' +
          normalizar(item.parte) + ' ' + normalizar(item.ubicacion);
        if (texto.indexOf(consulta) === -1) return false;
      }
      return true;
    });

    var factor = estado.orden === 'precio-asc' ? 1 : -1;
    lista.sort(function (a, b) {
      if (estado.orden === 'desc-asc' || estado.orden === 'desc-desc') {
        var cmp = a.descripcion.localeCompare(b.descripcion, 'es', { sensitivity: 'base' });
        return estado.orden === 'desc-asc' ? cmp : -cmp;
      }
      var pa = a.precio == null ? -Infinity : a.precio;
      var pb = b.precio == null ? -Infinity : b.precio;
      if (pa === pb) return a.descripcion.localeCompare(b.descripcion, 'es');
      return (pa - pb) * factor;
    });

    return lista;
  }

  /* ---------------------------------------------------------
     Render
     --------------------------------------------------------- */

  function crearTarjeta(item) {
    var articulo = document.createElement('article');
    articulo.className = 'tarjeta' + (estado.seleccion.has(item.id) ? ' tarjeta--sel' : '');
    articulo.dataset.id = item.id;

    var figura = document.createElement('figure');
    figura.className = 'tarjeta__figura';

    var img = document.createElement('img');
    img.className = 'tarjeta__imagen';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = item.descripcion;
    img.referrerPolicy = 'no-referrer';
    img.src = item.imagen || imagenRespaldo(item);
    img.addEventListener('error', function manejarError() {
      img.removeEventListener('error', manejarError);
      img.src = imagenRespaldo(item);
    });

    var check = document.createElement('button');
    check.type = 'button';
    check.className = 'tarjeta__check';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', estado.seleccion.has(item.id) ? 'true' : 'false');
    check.setAttribute('aria-label', 'Seleccionar: ' + item.descripcion);
    check.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="m5 13 4 4L19 7"/></svg>';
    check.addEventListener('click', function (evento) {
      evento.stopPropagation();
      alternarSeleccion(item.id);
    });

    figura.appendChild(img);
    figura.appendChild(check);

    var cuerpo = document.createElement('div');
    cuerpo.className = 'tarjeta__cuerpo';

    var precio;
    if (estado.editando) {
      precio = document.createElement('div');
      precio.className = 'precio-editor';

      var moneda = document.createElement('span');
      moneda.className = 'precio-editor__moneda';
      moneda.textContent = item.moneda === 'VES' ? 'Bs.' : 'US$';

      var entrada = document.createElement('input');
      entrada.type = 'text';
      entrada.inputMode = 'decimal';
      entrada.autocomplete = 'off';
      entrada.className = 'precio-editor__input';
      entrada.value = formatearNumero(item.precio);
      entrada.dataset.id = item.id;
      entrada.setAttribute('aria-label', 'Precio de ' + item.descripcion);

      entrada.addEventListener('input', function () {
        entrada.classList.remove('precio-editor__input--error');
      });
      entrada.addEventListener('click', function (evento) { evento.stopPropagation(); });
      entrada.addEventListener('keydown', function (evento) {
        if (evento.key === 'Enter') {
          evento.preventDefault();
          evento.stopPropagation();
          guardarPrecios();
        } else if (evento.key === 'Escape') {
          evento.preventDefault();
          evento.stopPropagation();
          cancelarEdicion();
        }
      });

      precio.appendChild(moneda);
      precio.appendChild(entrada);
    } else {
      precio = document.createElement('p');
      precio.className = 'tarjeta__precio';
      precio.textContent = formatoPrecio(item.precio, item.moneda);
    }

    var descripcion = document.createElement('p');
    descripcion.className = 'tarjeta__desc';
    descripcion.textContent = item.descripcion;
    descripcion.title = item.descripcion;

    var nis = document.createElement('p');
    nis.className = 'tarjeta__nis' + (item.nis ? '' : ' tarjeta__nis--vacio');
    nis.textContent = item.nis || 'Sin NIS';
    nis.title = item.nis ? 'Código NIS de la publicación' : 'La descripción de esta publicación no incluye un código NIS';

    var datos = document.createElement('div');
    datos.className = 'tarjeta__datos';

    var parte = document.createElement('span');
    parte.className = 'tarjeta__parte' + (item.parte ? '' : ' tarjeta__parte--vacio');
    parte.textContent = item.parte || 'Sin N° de parte';
    parte.title = item.parte ? 'Número de parte' : 'No figura en el inventario';
    datos.appendChild(parte);

    if (item.ubicacion) {
      var ubicacion = document.createElement('span');
      ubicacion.className = 'tarjeta__ubicacion';
      ubicacion.textContent = 'Ubic. ' + item.ubicacion;
      ubicacion.title = 'Ubicación en el depósito';
      datos.appendChild(ubicacion);
    }

    if (estado.editandoCantidad) {
      var editorCantidad = document.createElement('span');
      editorCantidad.className = 'cantidad-editor';

      var etiquetaCantidad = document.createElement('span');
      etiquetaCantidad.className = 'cantidad-editor__etiqueta';
      etiquetaCantidad.textContent = 'Cant.';

      var entradaCantidad = document.createElement('input');
      entradaCantidad.type = 'text';
      entradaCantidad.inputMode = 'numeric';
      entradaCantidad.autocomplete = 'off';
      entradaCantidad.className = 'cantidad-editor__input';
      entradaCantidad.value = item.cantidad == null ? '' : String(item.cantidad);
      entradaCantidad.dataset.id = item.id;
      entradaCantidad.setAttribute('aria-label', 'Cantidad de ' + item.descripcion);

      entradaCantidad.addEventListener('input', function () {
        entradaCantidad.classList.remove('cantidad-editor__input--error');
      });
      entradaCantidad.addEventListener('click', function (evento) { evento.stopPropagation(); });
      entradaCantidad.addEventListener('keydown', function (evento) {
        if (evento.key === 'Enter') {
          evento.preventDefault();
          evento.stopPropagation();
          guardarCantidades();
        } else if (evento.key === 'Escape') {
          evento.preventDefault();
          evento.stopPropagation();
          cancelarEdicion();
        }
      });

      editorCantidad.appendChild(etiquetaCantidad);
      editorCantidad.appendChild(entradaCantidad);
      datos.appendChild(editorCantidad);
    } else if (item.cantidad != null) {
      var cantidad = document.createElement('span');
      cantidad.className = 'tarjeta__cantidad' + (item.cantidad <= 0 ? ' tarjeta__cantidad--cero' : '');
      cantidad.textContent = 'Cant. ' + formatearCantidad(item.cantidad);
      cantidad.title = 'Cantidad en inventario';
      datos.appendChild(cantidad);
    }

    cuerpo.appendChild(precio);
    cuerpo.appendChild(descripcion);
    cuerpo.appendChild(nis);
    cuerpo.appendChild(datos);

    articulo.appendChild(figura);
    articulo.appendChild(cuerpo);

    articulo.addEventListener('click', function () {
      if (enEdicion()) return;
      alternarSeleccion(item.id);
    });

    return articulo;
  }

  function render() {
    var lista = visibles();
    var fragmento = document.createDocumentFragment();

    el.grilla.textContent = '';

    lista.forEach(function (item) {
      fragmento.appendChild(crearTarjeta(item));
    });

    el.grilla.appendChild(fragmento);

    var hayItems = estado.items.length > 0;
    var hayVisibles = lista.length > 0;

    el.vacio.hidden = hayVisibles;

    if (!hayVisibles) {
      if (!hayItems) {
        el.vacioTitulo.textContent = 'Todavía no hay publicaciones';
        el.vacioTexto.textContent = 'Ejecutá node herramientas/extraer.js para cargar tus publicaciones suspendidas, o importá un archivo JSON.';
      } else if (estado.eliminadas.size >= estado.items.length) {
        el.vacioTitulo.textContent = 'No quedan publicaciones';
        el.vacioTexto.textContent = 'Todas las publicaciones de este listado fueron eliminadas.';
      } else {
        el.vacioTitulo.textContent = 'Sin resultados';
        el.vacioTexto.textContent = 'Ninguna publicación coincide con la búsqueda o el filtro aplicado.';
      }
    }

    var total = estado.items.length;
    var eliminadas = estado.eliminadas.size;
    var visiblesN = lista.length;

    el.mTotal.textContent = total - eliminadas;
    el.mSeleccion.textContent = estado.seleccion.size;
    el.mPaginas.textContent = paginasUnicas().length || 0;

    var partes = ['<strong>' + visiblesN + '</strong> de ' + total + ' publicaciones'];
    if (estado.consulta) partes.push('búsqueda: «' + escaparHtml(estado.consulta) + '»');
    if (estado.pagina !== 'todas') partes.push('página ' + estado.pagina);
    el.resumen.innerHTML = partes.join(' · ');

    var todosSeleccionados = visiblesN > 0 && lista.every(function (item) {
      return estado.seleccion.has(item.id);
    });

    el.btnSeleccionarTodo.textContent = todosSeleccionados ? 'Quitar selección' : 'Seleccionar todo';
    el.btnSeleccionarTodo.disabled = visiblesN === 0;

    var n = estado.seleccion.size;
    el.btnEliminar.disabled = n === 0;
    el.btnEliminarTexto.textContent = n > 0 ? 'Eliminar (' + n + ')' : 'Eliminar';

    var editando = enEdicion();

    document.body.classList.toggle('modo-edicion', estado.editando);
    document.body.classList.toggle('modo-edicion-cantidad', estado.editandoCantidad);
    el.avisoEdicion.hidden = !estado.editando;
    el.avisoCantidad.hidden = !estado.editandoCantidad;

    el.btnEditarPrecios.setAttribute('aria-pressed', estado.editando ? 'true' : 'false');
    el.btnEditarPreciosTexto.textContent = estado.editando ? 'Guardar precios' : 'Editar precios';
    el.btnEditarPrecios.disabled = estado.editandoCantidad;

    el.btnEditarCantidades.setAttribute('aria-pressed', estado.editandoCantidad ? 'true' : 'false');
    el.btnEditarCantidadesTexto.textContent = estado.editandoCantidad ? 'Guardar cantidades' : 'Editar cantidades';
    el.btnEditarCantidades.disabled = estado.editando;

    el.btnCancelarEdicion.hidden = !editando;

    var preciosEditados = Object.keys(leerClave(CLAVE_PRECIOS) || {}).length;
    el.btnRestaurarPrecios.hidden = modoApi || editando || preciosEditados === 0;
    if (preciosEditados) {
      el.btnRestaurarPrecios.textContent = 'Restaurar precios (' + preciosEditados + ')';
    }

    // Mientras se edita no se permiten acciones que descarten los cambios
    el.buscar.disabled = editando;
    el.orden.disabled = editando;
    el.pagina.disabled = editando;
    el.btnSeleccionarTodo.disabled = editando || visiblesN === 0;
    el.btnEliminar.disabled = editando || n === 0;
    el.btnImportar.disabled = editando;
    if (el.btnExportar) el.btnExportar.disabled = editando;
    if (el.btnPublicar) el.btnPublicar.disabled = editando;
  }

  function escaparHtml(texto) {
    return String(texto).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------------------------------------------------
     Selección
     --------------------------------------------------------- */

  function alternarSeleccion(id) {
    if (estado.seleccion.has(id)) {
      estado.seleccion.delete(id);
    } else {
      estado.seleccion.add(id);
    }
    var tarjeta = el.grilla.querySelector('[data-id="' + cssEscape(id) + '"]');
    if (tarjeta) {
      var activa = estado.seleccion.has(id);
      tarjeta.classList.toggle('tarjeta--sel', activa);
      var check = tarjeta.querySelector('.tarjeta__check');
      if (check) check.setAttribute('aria-checked', activa ? 'true' : 'false');
    }
    actualizarContadores();
  }

  function cssEscape(valor) {
    if (window.CSS && CSS.escape) return CSS.escape(valor);
    return String(valor).replace(/["\\]/g, '\\$&');
  }

  function actualizarContadores() {
    var n = estado.seleccion.size;
    el.mSeleccion.textContent = n;
    el.btnEliminar.disabled = n === 0;
    el.btnEliminarTexto.textContent = n > 0 ? 'Eliminar (' + n + ')' : 'Eliminar';

    var lista = visibles();
    var todos = lista.length > 0 && lista.every(function (item) {
      return estado.seleccion.has(item.id);
    });
    el.btnSeleccionarTodo.textContent = todos ? 'Quitar selección' : 'Seleccionar todo';
  }

  /* ---------------------------------------------------------
     Eliminar / restaurar
     --------------------------------------------------------- */

  function eliminarSeleccionadas() {
    if (estado.seleccion.size === 0) return;

    var ids = Array.from(estado.seleccion);

    if (modoApi) {
      estado.seleccion.clear();
      render();

      api('/api/eliminar', { method: 'POST', body: JSON.stringify({ ids: ids }) })
        .then(function (datos) {
          estado.items = normalizarLista(datos.items);
          firmaActual = firmaDe(estado.items);
          render();
          mostrarToast(
            ids.length + (ids.length === 1 ? ' publicación eliminada' : ' publicaciones eliminadas'),
            'Deshacer',
            function () {
              api('/api/restaurar', { method: 'POST', body: JSON.stringify({ ids: ids }) })
                .then(function (restaurado) {
                  estado.items = normalizarLista(restaurado.items);
                  firmaActual = firmaDe(estado.items);
                  render();
                })
                .catch(function (error) { mostrarToast(error.message); });
            }
          );
        })
        .catch(function (error) { mostrarToast(error.message); });
      return;
    }

    ids.forEach(function (id) { estado.eliminadas.add(id); });
    estado.seleccion.clear();

    guardarClave(CLAVE_ELIMINADAS, Array.from(estado.eliminadas));

    render();

    mostrarToast(
      ids.length + (ids.length === 1 ? ' publicación eliminada' : ' publicaciones eliminadas'),
      'Deshacer',
      function () {
        ids.forEach(function (id) { estado.eliminadas.delete(id); });
        guardarClave(CLAVE_ELIMINADAS, Array.from(estado.eliminadas));
        render();
      }
    );
  }

  /* ---------------------------------------------------------
     Edición de precios
     --------------------------------------------------------- */

  function aplicarPreciosGuardados() {
    var guardados = leerClave(CLAVE_PRECIOS);
    if (!guardados || typeof guardados !== 'object') return;

    Object.keys(guardados).forEach(function (id) {
      var item = buscarItem(id);
      var valor = Number(guardados[id]);
      if (item && isFinite(valor) && valor >= 0) item.precio = valor;
    });
  }

  function aplicarCantidadesGuardadas() {
    var guardadas = leerClave(CLAVE_CANTIDADES);
    if (!guardadas || typeof guardadas !== 'object') return;

    Object.keys(guardadas).forEach(function (id) {
      var item = buscarItem(id);
      if (!item) return;
      if (guardadas[id] === null) {
        item.cantidad = null;
        return;
      }
      var valor = Number(guardadas[id]);
      if (isFinite(valor) && valor >= 0) item.cantidad = valor;
    });
  }

  function enEdicion() {
    return estado.editando || estado.editandoCantidad;
  }

  function entrarEdicion() {
    if (!visibles().length) {
      mostrarToast('No hay publicaciones para editar');
      return;
    }
    estado.editando = true;
    estado.editandoCantidad = false;
    estado.seleccion.clear();
    render();

    var primero = el.grilla.querySelector('.precio-editor__input');
    if (primero) {
      primero.focus();
      primero.select();
    }
  }

  function cancelarEdicion() {
    if (!enEdicion()) return;
    estado.editando = false;
    estado.editandoCantidad = false;
    render();
    mostrarToast('Edición cancelada');
  }

  function guardarPrecios() {
    var entradas = Array.prototype.slice.call(el.grilla.querySelectorAll('.precio-editor__input'));
    if (!entradas.length) {
      estado.editando = false;
      render();
      return;
    }

    var invalidos = [];
    var analizados = [];

    entradas.forEach(function (entrada) {
      var item = buscarItem(entrada.dataset.id);
      if (!item) return;
      var resultado = analizarPrecio(entrada.value);
      if (resultado.valor == null || resultado.valor < 0) {
        invalidos.push(entrada);
        return;
      }
      entrada.classList.remove('precio-editor__input--error');
      analizados.push({ item: item, valor: resultado.valor });
    });

    if (invalidos.length) {
      invalidos.forEach(function (entrada) {
        entrada.classList.add('precio-editor__input--error');
      });
      invalidos[0].focus();
      mostrarToast('Revisá los precios marcados en rojo');
      return;
    }

    var cambios = [];
    analizados.forEach(function (par) {
      if (par.valor !== par.item.precio) {
        cambios.push({ id: par.item.id, antes: par.item.precio, despues: par.valor });
        par.item.precio = par.valor;
      }
    });

    if (modoApi) {
      if (!cambios.length) {
        estado.editando = false;
        render();
        mostrarToast('No hubo cambios de precio');
        return;
      }

      estado.editando = false;
      render();

      api('/api/precios', {
        method: 'POST',
        body: JSON.stringify({
          cambios: cambios.map(function (cambio) {
            return { id: cambio.id, precio: cambio.despues };
          })
        })
      })
        .then(function (datos) {
          estado.items = normalizarLista(datos.items);
          firmaActual = firmaDe(estado.items);
          render();
          mostrarToast(cambios.length + (cambios.length === 1 ? ' precio actualizado' : ' precios actualizados'));
        })
        .catch(function (error) {
          cambios.forEach(function (cambio) {
            var item = buscarItem(cambio.id);
            if (item) item.precio = cambio.antes;
          });
          render();
          mostrarToast(error.message);
        });
      return;
    }

    var guardados = leerClave(CLAVE_PRECIOS) || {};
    cambios.forEach(function (cambio) {
      var base = estado.preciosBase.get(cambio.id);
      if (base != null && cambio.despues === base) delete guardados[cambio.id];
      else guardados[cambio.id] = cambio.despues;
    });
    guardarClave(CLAVE_PRECIOS, guardados);

    estado.editando = false;
    render();

    if (!cambios.length) {
      mostrarToast('No hubo cambios de precio');
      return;
    }

    mostrarToast(
      cambios.length + (cambios.length === 1 ? ' precio actualizado' : ' precios actualizados'),
      'Deshacer',
      function () {
        var actuales = leerClave(CLAVE_PRECIOS) || {};
        cambios.forEach(function (cambio) {
          var item = buscarItem(cambio.id);
          if (item) item.precio = cambio.antes;
          var base = estado.preciosBase.get(cambio.id);
          if (base != null && cambio.antes === base) delete actuales[cambio.id];
          else actuales[cambio.id] = cambio.antes;
        });
        guardarClave(CLAVE_PRECIOS, actuales);
        render();
      }
    );
  }

  function restaurarPrecios() {
    var guardados = leerClave(CLAVE_PRECIOS) || {};
    var ids = Object.keys(guardados);
    if (!ids.length) return;

    ids.forEach(function (id) {
      var item = buscarItem(id);
      var base = estado.preciosBase.get(id);
      if (item && base != null) item.precio = base;
    });

    guardarClave(CLAVE_PRECIOS, {});
    render();
    mostrarToast('Se restauraron los precios originales');
  }

  /* ---------------------------------------------------------
     Edición de cantidades
     --------------------------------------------------------- */

  function entrarEdicionCantidades() {
    if (!visibles().length) {
      mostrarToast('No hay publicaciones para editar');
      return;
    }
    estado.editando = false;
    estado.editandoCantidad = true;
    estado.seleccion.clear();
    render();

    var primero = el.grilla.querySelector('.cantidad-editor__input');
    if (primero) {
      primero.focus();
      primero.select();
    }
  }

  function guardarCantidades() {
    var entradas = Array.prototype.slice.call(el.grilla.querySelectorAll('.cantidad-editor__input'));
    if (!entradas.length) {
      estado.editandoCantidad = false;
      render();
      return;
    }

    var invalidos = [];
    var analizados = [];

    entradas.forEach(function (entrada) {
      var item = buscarItem(entrada.dataset.id);
      if (!item) return;

      var texto = String(entrada.value == null ? '' : entrada.value).trim();
      var cantidad = null;

      if (texto !== '') {
        if (!/^\d+$/.test(texto)) {
          invalidos.push(entrada);
          return;
        }
        cantidad = Number(texto);
        if (!isFinite(cantidad) || cantidad < 0 || cantidad > 1e6) {
          invalidos.push(entrada);
          return;
        }
      }

      entrada.classList.remove('cantidad-editor__input--error');
      analizados.push({ item: item, valor: cantidad });
    });

    if (invalidos.length) {
      invalidos.forEach(function (entrada) {
        entrada.classList.add('cantidad-editor__input--error');
      });
      invalidos[0].focus();
      mostrarToast('Revisá las cantidades marcadas en rojo (números enteros)');
      return;
    }

    var cambios = [];
    analizados.forEach(function (par) {
      if (par.valor !== par.item.cantidad) {
        cambios.push({ id: par.item.id, antes: par.item.cantidad, despues: par.valor });
        par.item.cantidad = par.valor;
      }
    });

    if (modoApi) {
      if (!cambios.length) {
        estado.editandoCantidad = false;
        render();
        mostrarToast('No hubo cambios de cantidad');
        return;
      }

      estado.editandoCantidad = false;
      render();

      api('/api/cantidades', {
        method: 'POST',
        body: JSON.stringify({
          cambios: cambios.map(function (cambio) {
            return { id: cambio.id, cantidad: cambio.despues };
          })
        })
      })
        .then(function (datos) {
          estado.items = normalizarLista(datos.items);
          firmaActual = firmaDe(estado.items);
          render();
          mostrarToast(cambios.length + (cambios.length === 1 ? ' cantidad actualizada' : ' cantidades actualizadas'));
        })
        .catch(function (error) {
          cambios.forEach(function (cambio) {
            var item = buscarItem(cambio.id);
            if (item) item.cantidad = cambio.antes;
          });
          render();
          mostrarToast(error.message);
        });
      return;
    }

    var guardadas = leerClave(CLAVE_CANTIDADES) || {};
    cambios.forEach(function (cambio) {
      guardadas[cambio.id] = cambio.despues;
    });
    guardarClave(CLAVE_CANTIDADES, guardadas);

    estado.editandoCantidad = false;
    render();

    if (!cambios.length) {
      mostrarToast('No hubo cambios de cantidad');
      return;
    }

    mostrarToast(
      cambios.length + (cambios.length === 1 ? ' cantidad actualizada' : ' cantidades actualizadas'),
      'Deshacer',
      function () {
        var actuales = leerClave(CLAVE_CANTIDADES) || {};
        cambios.forEach(function (cambio) {
          var item = buscarItem(cambio.id);
          if (item) item.cantidad = cambio.antes;
          actuales[cambio.id] = cambio.antes;
        });
        guardarClave(CLAVE_CANTIDADES, actuales);
        render();
      }
    );
  }

  /* ---------------------------------------------------------
     Toast
     --------------------------------------------------------- */

  function mostrarToast(texto, etiquetaAccion, accion) {
    clearTimeout(temporizadorToast);
    el.toastTexto.textContent = texto;

    if (etiquetaAccion && accion) {
      el.toastAccion.hidden = false;
      el.toastAccion.textContent = etiquetaAccion;
      accionDeshacer = accion;
    } else {
      el.toastAccion.hidden = true;
      accionDeshacer = null;
    }

    el.toast.hidden = false;
    requestAnimationFrame(function () { el.toast.classList.add('toast--visible'); });

    temporizadorToast = setTimeout(function () { ocultarToast(); }, 6500);
  }

  function ocultarToast() {
    el.toast.classList.remove('toast--visible');
    accionDeshacer = null;
    setTimeout(function () {
      if (!el.toast.classList.contains('toast--visible')) el.toast.hidden = true;
    }, 220);
  }

  /* ---------------------------------------------------------
     Importar / exportar
     --------------------------------------------------------- */

  function importarArchivo(archivo) {
    if (!archivo) return;
    var lector = new FileReader();

    lector.onload = function () {
      try {
        var datos = JSON.parse(String(lector.result));
        var lista = Array.isArray(datos) ? datos : (datos && (datos.items || datos.publicaciones));
        var normalizados = normalizarLista(lista);

        if (!normalizados.length) {
          mostrarToast('El archivo no contiene publicaciones válidas');
          return;
        }

        estado.items = normalizados;
        estado.seleccion.clear();
        estado.demo = false;
        estado.editando = false;
        estado.preciosBase = new Map();
        estado.items.forEach(function (item) {
          estado.preciosBase.set(item.id, item.precio);
        });
        guardarClave(CLAVE_PRECIOS, {});
        guardarClave(CLAVE_CANTIDADES, {});
        el.avisoDemo.hidden = true;

        guardarClave(CLAVE_ITEMS, {
          items: estado.items,
          demo: false,
          generado: (window.ITEMS && window.ITEMS.generado) || null
        });
        render();
        mostrarToast(normalizados.length + ' publicaciones importadas');
      } catch (e) {
        mostrarToast('No se pudo leer el archivo JSON');
      }
    };

    lector.onerror = function () { mostrarToast('No se pudo leer el archivo'); };
    lector.readAsText(archivo, 'utf-8');
  }

  function exportar() {
    var lista = visibles().map(function (item) {
      return {
        id: item.id,
        descripcion: item.descripcion,
        nis: item.nis,
        parte: item.parte,
        ubicacion: item.ubicacion,
        cantidad: item.cantidad,
        precio: item.precio,
        moneda: item.moneda,
        imagen: item.imagen,
        pagina: item.pagina,
        url: item.url
      };
    });

    var contenido = JSON.stringify({ generado: new Date().toISOString(), items: lista }, null, 2);
    var blob = new Blob([contenido], { type: 'application/json' });
    var enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = 'listado-publicaciones-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
    setTimeout(function () { URL.revokeObjectURL(enlace.href); }, 1500);
  }

  /* ---------------------------------------------------------
     Eventos
     --------------------------------------------------------- */

  el.buscar.addEventListener('input', function () {
    estado.consulta = el.buscar.value;
    render();
  });

  el.orden.addEventListener('change', function () {
    estado.orden = el.orden.value;
    render();
  });

  el.pagina.addEventListener('change', function () {
    estado.pagina = el.pagina.value;
    estado.seleccion.clear();
    render();
  });

  el.btnSeleccionarTodo.addEventListener('click', function () {
    var lista = visibles();
    var todos = lista.length > 0 && lista.every(function (item) {
      return estado.seleccion.has(item.id);
    });

    if (todos) {
      lista.forEach(function (item) { estado.seleccion.delete(item.id); });
    } else {
      lista.forEach(function (item) { estado.seleccion.add(item.id); });
    }
    render();
  });

  el.btnEliminar.addEventListener('click', eliminarSeleccionadas);
  el.btnRestaurarPrecios.addEventListener('click', restaurarPrecios);

  el.btnEditarPrecios.addEventListener('click', function () {
    if (estado.editando) guardarPrecios();
    else entrarEdicion();
  });

  el.btnEditarCantidades.addEventListener('click', function () {
    if (estado.editandoCantidad) guardarCantidades();
    else entrarEdicionCantidades();
  });

  el.btnCancelarEdicion.addEventListener('click', cancelarEdicion);

  el.btnImportar.addEventListener('click', function () { el.archivo.click(); });

  el.archivo.addEventListener('change', function () {
    importarArchivo(el.archivo.files && el.archivo.files[0]);
    el.archivo.value = '';
  });

  el.toastAccion.addEventListener('click', function () {
    if (typeof accionDeshacer === 'function') {
      var accion = accionDeshacer;
      ocultarToast();
      accion();
    }
  });

  if (el.cerrarAviso) {
    el.cerrarAviso.addEventListener('click', function () {
      el.avisoDemo.hidden = true;
      try { sessionStorage.setItem('listadonismo:aviso:oculto', '1'); } catch (e) {}
    });
  }

  document.addEventListener('keydown', function (evento) {
    if (evento.key === 'Escape') {
      if (enEdicion()) {
        cancelarEdicion();
        return;
      }
      if (estado.seleccion.size > 0) {
        estado.seleccion.clear();
        render();
      }
    }

    if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'a') {
      if (enEdicion()) return;
      var activo = document.activeElement;
      if (activo && (activo.tagName === 'INPUT' || activo.tagName === 'SELECT')) return;
      evento.preventDefault();
      el.btnSeleccionarTodo.click();
    }
  });

  // Atajo de exportación con la barra espaciadora sobre el resumen no aplica;
  // se expone en la consola para automatizaciones.
  window.ListadoNismo = {
    exportar: exportar,
    estado: estado,
    render: render,
    // Recuperación manual (consola del navegador): ListadoNismo.limpiarEliminadas()
    limpiarEliminadas: function () {
      estado.eliminadas.clear();
      guardarClave(CLAVE_ELIMINADAS, []);
      render();
    }
  };

  /* ---------------------------------------------------------
     Arranque
     --------------------------------------------------------- */

  var botonExportar = document.createElement('button');
  botonExportar.type = 'button';
  botonExportar.id = 'btnExportar';
  botonExportar.className = 'btn btn--fantasma';
  botonExportar.textContent = 'Exportar';
  botonExportar.title = 'Descargar el listado visible en formato JSON';
  botonExportar.addEventListener('click', exportar);
  document.querySelector('.barra__acciones').appendChild(botonExportar);
  el.btnExportar = botonExportar;

  /* ---------------------------------------------------------
     Publicar cambios en GitHub
     --------------------------------------------------------- */

  var REPO_GITHUB = 'Consorcioweb/ListadoNismo';
  var RAMA_GITHUB = 'main';
  var RUTA_GITHUB_JSON = 'data/items.json';
  var RUTA_GITHUB_JS = 'data/items.js';
  var CLAVE_TOKEN = 'listadonismo:github-token';
  var CLAVE_LOGIN = 'listadonismo:github-login';

  function leerToken() {
    try { return localStorage.getItem(CLAVE_TOKEN) || ''; } catch (e) { return ''; }
  }

  function leerLogin() {
    try { return localStorage.getItem(CLAVE_LOGIN) || ''; } catch (e) { return ''; }
  }

  function guardarToken(token, login) {
    try {
      localStorage.setItem(CLAVE_TOKEN, token);
      if (login) localStorage.setItem(CLAVE_LOGIN, login);
    } catch (e) { /* sin almacenamiento */ }
  }

  function olvidarToken() {
    try {
      localStorage.removeItem(CLAVE_TOKEN);
      localStorage.removeItem(CLAVE_LOGIN);
    } catch (e) { /* sin almacenamiento */ }
  }

  function base64Utf8(texto) {
    var bytes = new TextEncoder().encode(texto);
    var binario = '';
    for (var i = 0; i < bytes.length; i++) binario += String.fromCharCode(bytes[i]);
    return btoa(binario);
  }

  function cabecerasGitHub(token) {
    return {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  function mensajeErrorGitHub(estado, datos) {
    if (estado === 401) return 'Token inválido o vencido.';
    if (estado === 403) return 'El token no tiene permiso de escritura (Contents: Read and write).';
    if (estado === 404) return 'No se encontró el repositorio o el archivo en GitHub.';
    if (estado === 409) return 'El archivo cambió mientras publicabas. Volvé a intentar.';
    if (datos && datos.message) return datos.message;
    return 'GitHub respondió con error ' + estado + '.';
  }

  function publicarArchivo(token, ruta, contenido, mensaje) {
    var url = 'https://api.github.com/repos/' + REPO_GITHUB + '/contents/' + ruta;

    return fetch(url + '?ref=' + RAMA_GITHUB, { headers: cabecerasGitHub(token) })
      .then(function (respuesta) {
        if (respuesta.ok) return respuesta.json().then(function (datos) { return datos.sha; });
        if (respuesta.status === 404) return null;
        return respuesta.json().catch(function () { return {}; }).then(function (datos) {
          throw new Error(mensajeErrorGitHub(respuesta.status, datos));
        });
      })
      .then(function (sha) {
        var cuerpo = { message: mensaje, content: base64Utf8(contenido), branch: RAMA_GITHUB };
        if (sha) cuerpo.sha = sha;
        return fetch(url, {
          method: 'PUT',
          headers: Object.assign({ 'Content-Type': 'application/json' }, cabecerasGitHub(token)),
          body: JSON.stringify(cuerpo)
        });
      })
      .then(function (respuesta) {
        if (!respuesta.ok) {
          return respuesta.json().catch(function () { return {}; }).then(function (datos) {
            throw new Error(mensajeErrorGitHub(respuesta.status, datos));
          });
        }
        return true;
      });
  }

  function resumenPublicacion() {
    var visibles = estado.items.filter(function (item) { return !estado.eliminadas.has(item.id); });
    var eliminadas = estado.eliminadas.size;
    var precios = Object.keys(leerClave(CLAVE_PRECIOS) || {}).length;
    return {
      visibles: visibles,
      eliminadas: eliminadas,
      precios: precios,
      hayCambios: eliminadas > 0 || precios > 0
    };
  }

  function estadoPublicacion(texto, tipo) {
    el.pubEstado.textContent = texto || '';
    el.pubEstado.className = 'modal__estado' + (tipo ? ' modal__estado--' + tipo : '');
  }

  function refrescarModalPublicar() {
    var datos = resumenPublicacion();
    var token = leerToken();
    var login = leerLogin();

    var partes = [];
    if (datos.eliminadas) {
      partes.push('<strong>' + datos.eliminadas + '</strong> ' +
        (datos.eliminadas === 1 ? 'publicación eliminada' : 'publicaciones eliminadas'));
    }
    if (datos.precios) {
      partes.push('<strong>' + datos.precios + '</strong> ' +
        (datos.precios === 1 ? 'precio editado' : 'precios editados'));
    }

    if (datos.hayCambios) {
      el.pubResumen.innerHTML = 'Se van a publicar en GitHub ' + partes.join(' y ') +
        '. El listado resultante tendrá <strong>' + datos.visibles.length +
        '</strong> publicaciones y lo verán todos los visitantes en 1–2 minutos.';
    } else {
      el.pubResumen.innerHTML = 'No hay cambios locales pendientes: el listado publicado ya tiene ' +
        '<strong>' + datos.visibles.length + '</strong> publicaciones.';
    }

    el.pubConfirmar.disabled = !datos.hayCambios;
    el.pubTokenBloque.hidden = !!token;
    el.pubOlvidar.hidden = !token;

    if (token) {
      estadoPublicacion(login ? 'Token guardado para @' + login + '.' : 'Token guardado en este navegador.');
    } else {
      estadoPublicacion('');
    }
  }

  function abrirModalPublicar() {
    el.pubToken.value = '';
    el.modalPublicar.hidden = false;
    document.body.classList.add('modal-abierto');
    refrescarModalPublicar();
    if (!leerToken()) setTimeout(function () { el.pubToken.focus(); }, 60);
  }

  function cerrarModalPublicar() {
    el.modalPublicar.hidden = true;
    document.body.classList.remove('modal-abierto');
    estadoPublicacion('');
  }

  function publicarCambios() {
    var datos = resumenPublicacion();
    if (!datos.hayCambios) return;

    var token = leerToken() || el.pubToken.value.trim();
    if (!token) {
      estadoPublicacion('Ingresá tu token de GitHub.', 'error');
      el.pubToken.focus();
      return;
    }

    el.pubConfirmar.disabled = true;
    el.pubCancelar.disabled = true;
    estadoPublicacion('Verificando token…');

    fetch('https://api.github.com/user', { headers: cabecerasGitHub(token) })
      .then(function (respuesta) {
        if (!respuesta.ok) throw new Error(mensajeErrorGitHub(respuesta.status, null));
        return respuesta.json();
      })
      .then(function (usuario) {
        guardarToken(token, usuario.login);
        actualizarBotonPublicar();
        estadoPublicacion('Publicando cambios de ' + datos.visibles.length + ' publicaciones…');

        var paquete = {
          generado: new Date().toISOString(),
          demo: false,
          origen: (window.ITEMS && window.ITEMS.origen) || [],
          items: datos.visibles
        };
        var contenidoJson = JSON.stringify(paquete, null, 2);
        var contenidoJs = '/* Archivo generado automáticamente. No editar a mano. */\nwindow.ITEMS = ' +
          JSON.stringify(paquete, null, 2) + ';\n';

        return publicarArchivo(token, RUTA_GITHUB_JSON, contenidoJson, 'Actualizar listado de publicaciones')
          .then(function () {
            estadoPublicacion('Guardando datos del listado…');
            return publicarArchivo(token, RUTA_GITHUB_JS, contenidoJs, 'Actualizar listado de publicaciones');
          })
          .then(function () {
            // Los cambios pasan a ser el estado publicado
            estado.items = datos.visibles;
            estado.eliminadas.clear();
            estado.seleccion.clear();
            guardarClave(CLAVE_ELIMINADAS, []);
            guardarClave(CLAVE_PRECIOS, {});
            guardarClave(CLAVE_CANTIDADES, {});
            estado.preciosBase = new Map();
            estado.items.forEach(function (item) { estado.preciosBase.set(item.id, item.precio); });
            guardarClave(CLAVE_ITEMS, {
              items: estado.items,
              demo: false,
              generado: paquete.generado
            });
            render();

            estadoPublicacion('¡Publicado! GitHub Pages lo muestra para todos en 1–2 minutos.', 'ok');
            el.pubConfirmar.disabled = true;
            el.pubCancelar.disabled = false;

            mostrarToast('Cambios publicados en GitHub');
            setTimeout(cerrarModalPublicar, 2600);
          });
      })
      .catch(function (error) {
        estadoPublicacion(error.message || 'No se pudo publicar.', 'error');
        el.pubConfirmar.disabled = false;
        el.pubCancelar.disabled = false;
      });
  }

  document.querySelector('.barra__acciones').insertAdjacentHTML('beforeend',
    '<button type="button" class="btn btn--publicar" id="btnPublicar" ' +
    'title="Guardar los cambios en GitHub para que los vean todos">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>' +
    '</svg><span>Publicar cambios</span></button>');

  el.btnPublicar = document.getElementById('btnPublicar');
  el.btnPublicar.addEventListener('click', abrirModalPublicar);

  function actualizarBotonPublicar() {
    if (modoApi) {
      el.btnPublicar.hidden = true;
      return;
    }
    var modoAdmin = !!leerToken() || /[?&]admin=1\b/.test(window.location.search);
    el.btnPublicar.hidden = !modoAdmin;
  }
  actualizarBotonPublicar();

  el.modalPublicar = document.getElementById('modalPublicar');
  el.pubResumen = document.getElementById('pubResumen');
  el.pubTokenBloque = document.getElementById('pubTokenBloque');
  el.pubToken = document.getElementById('pubToken');
  el.pubEstado = document.getElementById('pubEstado');
  el.pubConfirmar = document.getElementById('pubConfirmar');
  el.pubCancelar = document.getElementById('pubCancelar');
  el.pubOlvidar = document.getElementById('pubOlvidar');

  el.pubConfirmar.addEventListener('click', publicarCambios);
  el.pubCancelar.addEventListener('click', cerrarModalPublicar);
  el.pubOlvidar.addEventListener('click', function () {
    olvidarToken();
    el.pubToken.value = '';
    actualizarBotonPublicar();
    refrescarModalPublicar();
    el.pubToken.focus();
    estadoPublicacion('Token olvidado.');
  });
  el.modalPublicar.addEventListener('click', function (evento) {
    if (evento.target === el.modalPublicar) cerrarModalPublicar();
  });
  document.addEventListener('keydown', function (evento) {
    if (evento.key === 'Escape' && !el.modalPublicar.hidden) cerrarModalPublicar();
  });

  /* ---------------------------------------------------------
     Modo API (backend con usuarios)
     --------------------------------------------------------- */

  function configurarModoApi() {
    document.body.classList.add('modo-api');
    el.campoUsuario.hidden = false;
    el.etiquetaClave.textContent = 'Clave';
    if (el.accesoTexto) el.accesoTexto.textContent = 'Ingresá tu usuario y clave para ver el listado de publicaciones.';
    if (el.btnPublicar) el.btnPublicar.hidden = true;
    if (el.btnImportar) el.btnImportar.hidden = true;
    el.btnRestaurarPrecios.hidden = true;
  }

  function cargarDesdeApi(avisar) {
    return api('/api/items').then(function (datos) {
      var lista = normalizarLista(datos.items);
      var firma = firmaDe(lista);
      if (firma === firmaActual) return;

      firmaActual = firma;
      estado.items = lista;
      estado.demo = false;
      estado.preciosBase = new Map();
      estado.items.forEach(function (item) {
        estado.preciosBase.set(item.id, item.precio);
      });

      var ids = new Set(estado.items.map(function (item) { return item.id; }));
      estado.seleccion.forEach(function (id) {
        if (!ids.has(id)) estado.seleccion.delete(id);
      });

      render();
      if (avisar) mostrarToast('Se actualizó el listado con cambios de otros usuarios');
    });
  }

  function iniciarSondeo() {
    if (sondeoIniciado) return;
    sondeoIniciado = true;
    setInterval(function () {
      if (enEdicion() || !el.modalPublicar.hidden || !el.acceso.hidden) return;
      cargarDesdeApi(true).catch(function () { /* sin conexión */ });
    }, 20000);
  }

  function detectarApi() {
    if (!window.fetch) return Promise.resolve(null);
    return new Promise(function (resolver) {
      var control = new AbortController();
      var temporizador = setTimeout(function () { control.abort(); }, 2500);

      fetch('/api/sesion', {
        headers: { Accept: 'application/json' },
        signal: control.signal,
        cache: 'no-store'
      })
        .then(function (respuesta) {
          clearTimeout(temporizador);
          if (!respuesta.ok) return null;
          return respuesta.json().catch(function () { return null; });
        })
        .then(function (datos) {
          resolver(datos && datos.api ? datos : null);
        })
        .catch(function () {
          clearTimeout(temporizador);
          resolver(null);
        });
    });
  }

  /* ---------------------------------------------------------
     Acceso con clave
     --------------------------------------------------------- */

  var CLAVE_HASH = '4cda2ba9a7b2dbf0b935a3adcf6271be0e29ff916c50d1f96f4c6f598a981a74';
  var CLAVE_SESION = 'listadonismo:acceso';
  var iniciada = false;

  function iniciarApp() {
    if (iniciada) return;
    iniciada = true;

    if (modoApi) {
      cargarDesdeApi(false)
        .then(iniciarSondeo)
        .catch(function (error) {
          iniciada = false;
          mostrarToast(error.message);
          mostrarAcceso();
        });
      return;
    }

    cargar();
    render();
  }

  function sesionActiva() {
    try { return sessionStorage.getItem(CLAVE_SESION) === '1'; } catch (e) { return false; }
  }

  function marcarSesion() {
    try { sessionStorage.setItem(CLAVE_SESION, '1'); } catch (e) { /* sin almacenamiento */ }
  }

  function calcularHash(texto) {
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) {
      return Promise.resolve(null);
    }
    var datos = new TextEncoder().encode(texto);
    return window.crypto.subtle.digest('SHA-256', datos).then(function (buffer) {
      return Array.prototype.map.call(new Uint8Array(buffer), function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join('');
    }).catch(function () { return null; });
  }

  function claveValida(valor) {
    return calcularHash(valor).then(function (hash) {
      if (hash) return hash === CLAVE_HASH;
      // Respaldo para contextos sin crypto.subtle
      try { return valor === atob('bmlzbW9zaG9wMDE='); } catch (e) { return false; }
    });
  }

  function mostrarAcceso() {
    el.errorAcceso.hidden = true;
    el.clave.value = '';
    el.clave.classList.remove('acceso__input--error');
    el.acceso.hidden = false;
    document.body.classList.add('acceso-activo');
    setTimeout(function () {
      if (modoApi && !el.usuario.value) el.usuario.focus();
      else el.clave.focus();
    }, 60);
  }

  function ocultarAcceso() {
    el.acceso.hidden = true;
    document.body.classList.remove('acceso-activo');
  }

  function mostrarErrorAcceso(mensaje) {
    el.errorAcceso.textContent = mensaje || 'Clave incorrecta. Intentá de nuevo.';
    el.errorAcceso.hidden = false;
    el.clave.classList.add('acceso__input--error');
    el.formAcceso.classList.remove('acceso__tarjeta--error');
    void el.formAcceso.offsetWidth;
    el.formAcceso.classList.add('acceso__tarjeta--error');
    el.clave.select();
  }

  el.formAcceso.addEventListener('submit', function (evento) {
    evento.preventDefault();
    var valor = el.clave.value.trim();
    if (!valor) {
      el.clave.focus();
      return;
    }

    if (modoApi) {
      var nombre = (el.usuario.value || '').trim();
      if (!nombre) {
        el.usuario.focus();
        mostrarErrorAcceso('Ingresá tu usuario.');
        return;
      }

      el.btnIngresar.disabled = true;
      api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ usuario: nombre, clave: valor })
      })
        .then(function () {
          el.btnIngresar.disabled = false;
          el.errorAcceso.hidden = true;
          el.clave.classList.remove('acceso__input--error');
          ocultarAcceso();
          iniciarApp();
        })
        .catch(function (error) {
          el.btnIngresar.disabled = false;
          mostrarErrorAcceso(error.message);
        });
      return;
    }

    el.btnIngresar.disabled = true;
    claveValida(valor).then(function (correcta) {
      el.btnIngresar.disabled = false;

      if (!correcta) {
        mostrarErrorAcceso('Clave incorrecta. Intentá de nuevo.');
        return;
      }

      el.errorAcceso.hidden = true;
      el.clave.classList.remove('acceso__input--error');
      marcarSesion();
      ocultarAcceso();
      iniciarApp();
    });
  });

  el.clave.addEventListener('input', function () {
    el.errorAcceso.hidden = true;
    el.clave.classList.remove('acceso__input--error');
  });

  el.btnSalir.addEventListener('click', function () {
    estado.seleccion.clear();
    estado.editando = false;
    estado.editandoCantidad = false;

    if (modoApi) {
      api('/api/logout', { method: 'POST' })
        .catch(function () { /* sin conexión */ })
        .then(function () {
          estado.items = [];
          firmaActual = '';
          iniciada = false;
          render();
          mostrarAcceso();
        });
      return;
    }

    try { sessionStorage.removeItem(CLAVE_SESION); } catch (e) { /* sin almacenamiento */ }
    mostrarAcceso();
  });

  detectarApi().then(function (sesionApi) {
    if (sesionApi) {
      modoApi = true;
      configurarModoApi();
      if (sesionApi.autenticado) {
        ocultarAcceso();
        iniciarApp();
      } else {
        mostrarAcceso();
        document.body.classList.add('acceso-activo');
      }
      return;
    }

    if (sesionActiva()) {
      ocultarAcceso();
      iniciarApp();
    } else {
      document.body.classList.add('acceso-activo');
      el.clave.focus();
    }
  });
})();
