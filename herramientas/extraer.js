#!/usr/bin/env node
/* ============================================================
   Extractor de publicaciones suspendidas · Mercado Libre Venezuela
   Unifica las páginas 1 a 4 de:
   vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER

   Uso:
     node herramientas/extraer.js            (abre ventana para iniciar sesión)
     node herramientas/extraer.js --debug    (guarda HTML y capturas)
     node herramientas/extraer.js --paginas 1,2
     node herramientas/extraer.js --sin-imagenes

   La primera vez hay que iniciar sesión en la ventana que se abre.
   La sesión queda guardada en .perfil-ml y no se vuelve a pedir.
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const DATOS = path.join(RAIZ, 'data');
const IMAGENES = path.join(DATOS, 'img');
const PERFIL = path.join(RAIZ, '.perfil-ml');
const DEPURACION = path.join(__dirname, '_depuracion');

const BASE = 'https://vendedores.mercadolibre.com.ve/publicaciones' +
  '?filters=OMNI_SUSPENDED_BY_USER&sort=BIGGEST_PRICE&tab=ALL&page=';

/* ---------- Argumentos ---------- */

const args = process.argv.slice(2);
const opciones = {
  debug: args.includes('--debug'),
  sinImagenes: args.includes('--sin-imagenes'),
  paginas: [1, 2, 3, 4],
  esperaMinutos: 15
};

const idxPaginas = args.indexOf('--paginas');
if (idxPaginas !== -1 && args[idxPaginas + 1]) {
  opciones.paginas = args[idxPaginas + 1]
    .split(',')
    .map(n => parseInt(n, 10))
    .filter(n => n >= 1 && n <= 50);
}

const idxEspera = args.indexOf('--espera');
if (idxEspera !== -1 && args[idxEspera + 1]) {
  opciones.esperaMinutos = Math.max(1, parseInt(args[idxEspera + 1], 10) || 15);
}

/* ---------- Resolución de Playwright ---------- */

function cargarPlaywright() {
  const candidatos = [
    process.env.PLAYWRIGHT_MODULE,
    path.join(RAIZ, 'node_modules', 'playwright'),
    path.join(process.env.LOCALAPPDATA || '', 'hermes', 'hermes-agent', 'node_modules', '.pnpm',
      'playwright@1.65.0', 'node_modules', 'playwright')
  ].filter(Boolean);

  for (const candidato of candidatos) {
    try {
      return require(candidato);
    } catch (e) { /* siguiente candidato */ }
  }

  console.error('\nNo se encontró el paquete "playwright".');
  console.error('Instalalo con:  npm install playwright\n');
  process.exit(1);
}

function detectarChrome() {
  const rutas = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ].filter(Boolean);

  for (const ruta of rutas) {
    try {
      if (fs.existsSync(ruta)) return ruta;
    } catch (e) { /* ignorar */ }
  }
  return null;
}

/* ---------- Extracción dentro de la página ---------- */

const GUION_EXTRACCION = function () {
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  // --- 1) Estado embebido del panel (Nordic): la vía confiable ---
  // Recorta el primer objeto JSON completo (el script continúa con más código)
  function extraerObjeto(texto) {
    const inicio = texto.indexOf('{');
    if (inicio === -1) return null;
    let profundidad = 0;
    let enCadena = false;
    let escape = false;
    for (let i = inicio; i < texto.length; i++) {
      const c = texto[i];
      if (enCadena) {
        if (escape) escape = false;
        else if (c === '\\') escape = true;
        else if (c === '"') enCadena = false;
      } else if (c === '"') {
        enCadena = true;
      } else if (c === '{') {
        profundidad++;
      } else if (c === '}') {
        profundidad--;
        if (profundidad === 0) return texto.slice(inicio, i + 1);
      }
    }
    return null;
  }

  function leerEstado() {
    const nodo = document.getElementById('__NORDIC_RENDERING_CTX__');
    if (!nodo) return null;
    const texto = (nodo.textContent || '').replace(/^\s*_n\.ctx\.r\s*=\s*/, '');
    const json = extraerObjeto(texto);
    if (!json) return null;
    try { return JSON.parse(json); } catch (e) { return null; }
  }

  function buscarFilas(obj, profundidad) {
    if (!obj || typeof obj !== 'object' || profundidad > 14) return null;

    if (Array.isArray(obj)) {
      if (obj.length && obj[0] && typeof obj[0] === 'object' &&
          obj[0].product && obj[0].product.title) return obj;
      for (const hijo of obj) {
        const encontrado = buscarFilas(hijo, profundidad + 1);
        if (encontrado) return encontrado;
      }
      return null;
    }

    if (obj.grid && Array.isArray(obj.grid.rows) && obj.grid.rows.length &&
        obj.grid.rows[0] && obj.grid.rows[0].product) {
      return obj.grid.rows;
    }

    for (const clave of Object.keys(obj)) {
      const encontrado = buscarFilas(obj[clave], profundidad + 1);
      if (encontrado) return encontrado;
    }
    return null;
  }

  const filas = [];
  const estado = leerEstado();

  if (estado) {
    const rows = buscarFilas(estado, 0) || [];
    for (const fila of rows) {
      const producto = fila.product || {};
      const meta = fila.metadata || producto.metadata || {};
      const lineas = (fila.price && fila.price.lines) || [];

      let precioTexto = '';
      for (const linea of lineas) {
        if (linea && linea.label && /\d/.test(linea.label)) { precioTexto = linea.label; break; }
      }

      const imagenes = (producto.pictures && producto.pictures.urls) || [];
      const id = meta.itemId || meta.documentId ||
        ('MLV' + String(producto.id || '').replace(/[^\d]/g, ''));

      filas.push({
        id: id,
        titulo: producto.title || '',
        precioTexto: precioTexto,
        imagen: imagenes[0] || '',
        href: producto.redirectUrl || ''
      });
    }
  }

  if (filas.length) return filas;

  // --- 2) Respaldo: leer la tabla ya renderizada ---
  const respaldo = [];
  const vistos = new Set();
  const filasDom = document.querySelectorAll('tr, [role="row"]');

  for (const fila of filasDom) {
    if (vistos.has(fila)) continue;
    vistos.add(fila);

    const texto = norm(fila.textContent);
    if (!/US\$|Bs\.|VES/.test(texto)) continue;

    const imagen = fila.querySelector('img[src*="mlstatic"]');
    const enlace = fila.querySelector('a[href*="itemId=MLV"], a[href*="MLV"]');
    const precio = texto.match(/(US\$|Bs\.?|VES)\s*[\d.,]+/i);
    const titulo = norm((fila.querySelector('a') && fila.querySelector('a').textContent) || '');

    if (!precio || !titulo) continue;

    respaldo.push({
      id: (enlace && (enlace.href.match(/MLV\d+/) || [])[0]) || '',
      titulo: titulo,
      precioTexto: precio[0],
      imagen: imagen ? (imagen.currentSrc || imagen.src) : '',
      href: enlace ? enlace.href : ''
    });
  }

  return respaldo;
};

/* ---------- Utilidades de normalización ---------- */

function parsearPrecio(texto) {
  const crudo = String(texto || '');
  const moneda = /Bs\.?|VES|bolívar/i.test(crudo) ? 'VES' : 'USD';

  // Solo la primera cifra: los rangos ("US$ 45 a US$ 69") toman el primer valor
  const coincidencia = crudo.match(/\d[\d.,\s]*/);
  let numero = coincidencia ? coincidencia[0].trim().replace(/[.,]+$/, '') : '';
  if (!numero) return { valor: null, moneda };

  const ultimaComa = numero.lastIndexOf(',');
  const ultimoPunto = numero.lastIndexOf('.');

  if (ultimaComa !== -1 && ultimoPunto !== -1) {
    if (ultimaComa > ultimoPunto) {
      numero = numero.replace(/\./g, '').replace(',', '.');
    } else {
      numero = numero.replace(/,/g, '');
    }
  } else if (ultimaComa !== -1) {
    const decimales = numero.length - ultimaComa - 1;
    numero = decimales === 3 ? numero.replace(/,/g, '') : numero.replace(',', '.');
  } else if (ultimoPunto !== -1) {
    const decimales = numero.length - ultimoPunto - 1;
    if (decimales === 3) numero = numero.replace(/\./g, '');
  }

  const valor = parseFloat(numero);
  return { valor: isFinite(valor) ? valor : null, moneda };
}

function normalizarImagen(url) {
  if (!url) return '';
  let limpia = String(url).trim();
  if (limpia.startsWith('//')) limpia = 'https:' + limpia;
  // Quitar transformaciones de tamaño de ML para obtener la imagen más grande disponible
  limpia = limpia.replace(/\/D_NQ_NP_\d+X\d+-/i, '/D_NQ_NP_2X-');
  return limpia;
}

function slug(texto) {
  return String(texto)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'publicacion';
}

async function descargarImagen(context, item) {
  if (!item.imagen) return '';
  const destino = path.join(IMAGENES, item.id + '.jpg');
  const relativa = 'img/' + item.id + '.jpg';

  if (fs.existsSync(destino) && fs.statSync(destino).size > 1024) return relativa;

  // El panel entrega miniaturas "-I.jpg"; se intenta primero la versión original "-O.jpg"
  const candidatas = [];
  const original = item.imagen.replace(/-I\.jpe?g$/i, '-O.jpg');
  if (original !== item.imagen) candidatas.push(original);
  candidatas.push(item.imagen);

  for (const url of candidatas) {
    try {
      const respuesta = await context.request.get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          'Referer': 'https://vendedores.mercadolibre.com.ve/'
        },
        timeout: 25000
      });
      if (!respuesta.ok()) continue;
      const buffer = await respuesta.body();
      if (!buffer || buffer.length < 1024) continue;
      fs.writeFileSync(destino, buffer);
      return relativa;
    } catch (e) { /* probar la siguiente variante */ }
  }

  return item.imagen;
}

/* ---------- Flujo principal ---------- */

(async () => {
  const { chromium } = cargarPlaywright();

  fs.mkdirSync(DATOS, { recursive: true });
  fs.mkdirSync(IMAGENES, { recursive: true });

  const chrome = detectarChrome();
  const opcionesLanzamiento = {
    headless: false,
    viewport: null,
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--start-maximized',
      '--lang=es-VE'
    ],
    ignoreDefaultArgs: ['--enable-automation'],
    locale: 'es-VE',
    timezoneId: 'America/Caracas'
  };
  if (chrome) opcionesLanzamiento.executablePath = chrome;

  console.log('\nAbriendo navegador con perfil: ' + PERFIL);
  if (!chrome) console.log('No se encontró Chrome/Edge; se usará el Chromium de Playwright.');

  const contexto = await chromium.launchPersistentContext(PERFIL, opcionesLanzamiento);

  await contexto.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    } catch (e) { /* ignorar */ }
  });

  const pagina = contexto.pages()[0] || await contexto.newPage();

  let recopilados = [];

  for (const numero of opciones.paginas) {
    const url = BASE + numero;
    console.log('\n— Página ' + numero + ' —');

    try {
      await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    } catch (e) {
      console.log('  No se pudo abrir: ' + e.message);
      continue;
    }

    await pagina.waitForTimeout(2500);

    // Esperar a que el listado se dibuje (si todavía no está)
    try {
      await pagina.waitForSelector(
        'div.poly-card, li.ui-search-layout__item, [data-testid="polycard"], a[href*="/MLV"]',
        { timeout: 15000 }
      );
    } catch (e) { /* pantalla de login, captcha o listado vacío */ }

    await pagina.waitForTimeout(800);

    // Espera de inicio de sesión si Mercado Libre lo pide
    if (/\/(login|identification|registration|jms\/)/i.test(pagina.url())) {
      console.log('\n  Iniciá sesión en la ventana del navegador.');
      console.log('  El extractor continúa solo cuando detecte la sesión iniciada.');
      const limite = Date.now() + opciones.esperaMinutos * 60 * 1000;
      let listo = false;

      while (Date.now() < limite) {
        await pagina.waitForTimeout(2500);
        if (!/\/(login|identification|registration|jms\/)/i.test(pagina.url())) {
          listo = true;
          break;
        }
        if (Date.now() % 30000 < 2500) console.log('  Esperando inicio de sesión…');
      }

      if (!listo) {
        console.log('\n  No se detectó el inicio de sesión. Volvé a ejecutar el extractor.');
        break;
      }

      await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await pagina.waitForTimeout(3000);
    }

    // Cerrar avisos de cookies si aparecen
    for (const texto of ['Aceptar cookies', 'Aceptar todo', 'Aceptar']) {
      try {
        const boton = pagina.getByRole('button', { name: texto, exact: false }).first();
        if (await boton.isVisible({ timeout: 800 })) {
          await boton.click({ timeout: 1500 });
          await pagina.waitForTimeout(400);
          break;
        }
      } catch (e) { /* sin aviso */ }
    }

    // Desplazamiento para activar la carga diferida de imágenes
    try {
      await pagina.evaluate(async () => {
        const pausa = (ms) => new Promise(r => setTimeout(r, ms));
        let anterior = 0;
        for (let i = 0; i < 14; i++) {
          window.scrollBy(0, Math.round(window.innerHeight * 0.85));
          await pausa(320);
          const alto = document.documentElement.scrollHeight;
          if (alto === anterior && i > 3) break;
          anterior = alto;
        }
        window.scrollTo(0, 0);
      });
    } catch (e) { /* ignorar */ }

    await pagina.waitForTimeout(900);

    let crudos = [];
    try {
      crudos = await pagina.evaluate(GUION_EXTRACCION);
    } catch (e) {
      console.log('  Error al leer la página: ' + e.message);
    }

    console.log('  Detectadas: ' + crudos.length + ' publicaciones');

    if (opciones.debug || crudos.length === 0) {
      try {
        fs.mkdirSync(DEPURACION, { recursive: true });
        const html = await pagina.content();
        fs.writeFileSync(path.join(DEPURACION, 'pagina-' + numero + '.html'), html, 'utf8');
        await pagina.screenshot({ path: path.join(DEPURACION, 'pagina-' + numero + '.png'), fullPage: false });
        console.log('  Depuración guardada en herramientas/_depuracion');
      } catch (e) { /* ignorar */ }
    }

    for (const crudo of crudos) {
      const { valor, moneda } = parsearPrecio(crudo.precioTexto);
      if (valor == null) continue;

      const id = crudo.id || ('MLV-' + slug(crudo.titulo).toUpperCase().slice(0, 18) + '-' + numero);
      recopilados.push({
        id,
        descripcion: String(crudo.titulo || '').replace(/\s+/g, ' ').trim(),
        precio: valor,
        moneda,
        imagen: normalizarImagen(crudo.imagen),
        pagina: numero,
        url: crudo.href || ('https://articulo.mercadolibre.com.ve/' + id)
      });
    }
  }

  // Deduplicar por id (o por descripción + precio si no hay id)
  const unicos = [];
  const vistos = new Set();
  for (const item of recopilados) {
    const clave = item.id ? item.id : (item.descripcion + '|' + item.precio);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    unicos.push(item);
  }

  if (unicos.length === 0) {
    console.log('\nNo se recuperó ninguna publicación.');
    console.log('Revisá herramientas/_depuracion/pagina-1.png para ver qué mostró Mercado Libre.');
    console.log('Si aparece la pantalla de inicio de sesión o un captcha, resolvelo en la ventana abierta');
    console.log('y volvé a ejecutar: node herramientas/extraer.js\n');
    await contexto.close();
    process.exitCode = 2;
    return;
  }

  // Imágenes locales
  if (!opciones.sinImagenes) {
    console.log('\nDescargando ' + unicos.length + ' imágenes…');
    let hechas = 0;
    for (const item of unicos) {
      const ruta = await descargarImagen(contexto, item);
      if (ruta) item.imagen = ruta.startsWith('img/') ? 'data/' + ruta : ruta;
      hechas++;
      if (hechas % 10 === 0) process.stdout.write('  ' + hechas + '/' + unicos.length + '\r');
    }
    console.log('  ' + hechas + ' imágenes procesadas.');
  }

  const paquete = {
    generado: new Date().toISOString(),
    demo: false,
    origen: opciones.paginas.map(n => BASE + n),
    items: unicos
  };

  fs.writeFileSync(path.join(DATOS, 'items.json'), JSON.stringify(paquete, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(DATOS, 'items.js'),
    '/* Archivo generado automáticamente por herramientas/extraer.js */\nwindow.ITEMS = ' +
      JSON.stringify(paquete, null, 2) + ';\n',
    'utf8'
  );

  const porPagina = {};
  unicos.forEach(i => { porPagina[i.pagina] = (porPagina[i.pagina] || 0) + 1; });

  console.log('\nListo: ' + unicos.length + ' publicaciones guardadas en data/items.json');
  console.log('Por página: ' + Object.keys(porPagina).sort().map(p => 'pág. ' + p + ': ' + porPagina[p]).join(' · '));
  console.log('Abrí index.html para ver el listado.');
  console.log('Para agregar el código NIS de cada descripción: node herramientas/extraer-nis.js\n');

  await contexto.close();
})().catch(async (error) => {
  console.error('\nError: ' + error.message);
  process.exitCode = 1;
});
