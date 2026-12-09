#!/usr/bin/env node
/* ============================================================
   Extrae el código NIS desde la descripción de cada publicación
   y lo agrega a data/items.json y data/items.js como campo "nis".

   Uso:
     node herramientas/extraer-nis.js
     node herramientas/extraer-nis.js --limite 10
     node herramientas/extraer-nis.js --solo-reporte
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const DATOS = path.join(RAIZ, 'data');
const PERFIL = path.join(RAIZ, '.perfil-ml');

const args = process.argv.slice(2);
const idxLimite = args.indexOf('--limite');
const limite = idxLimite !== -1 ? Math.max(1, parseInt(args[idxLimite + 1], 10) || 0) : 0;
const soloReporte = args.includes('--solo-reporte');

function cargarPlaywright() {
  const candidatos = [
    process.env.PLAYWRIGHT_MODULE,
    path.join(RAIZ, 'node_modules', 'playwright'),
    path.join(process.env.LOCALAPPDATA || '', 'hermes', 'hermes-agent', 'node_modules', '.pnpm',
      'playwright@1.65.0', 'node_modules', 'playwright')
  ].filter(Boolean);
  for (const c of candidatos) {
    try { return require(c); } catch (e) { /* siguiente */ }
  }
  console.error('\nNo se encontró "playwright". Instalalo con: npm install playwright\n');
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
  for (const r of rutas) {
    try { if (fs.existsSync(r)) return r; } catch (e) { /* ignorar */ }
  }
  return null;
}

/* ---------- Extracción del NIS ---------- */

function normalizarNis(codigo) {
  const numeros = String(codigo || '').replace(/\D/g, '');
  if (!numeros) return '';
  return 'NIS' + numeros.padStart(6, '0').slice(-6);
}

function extraerNis(html) {
  // 1) Buscar la descripción (textarea del formulario de edición)
  const marca = html.indexOf('"textarea":{"value":"');
  if (marca !== -1) {
    const trozo = html.slice(marca, marca + 40000);
    const m = trozo.match(/NIS\s*[-_ ]?\s*(\d{4,8})/i);
    if (m) return { nis: normalizarNis(m[1]), origen: 'descripcion' };
  }

  // 2) Respaldo: primer NIS de toda la página (suele ser el SKU)
  const general = html.match(/NIS\s*[-_ ]?\s*(\d{4,8})/i);
  if (general) return { nis: normalizarNis(general[1]), origen: 'respaldo' };

  return { nis: '', origen: 'no encontrado' };
}

function urlDelItem(item) {
  const id = String(item.id || '');
  if (/^MLV\d+$/.test(id)) {
    return 'https://www.mercadolibre.com.ve/syi/core/modify?itemId=' + id;
  }
  return item.url || '';
}

/* ---------- Flujo ---------- */

(async () => {
  const { chromium } = cargarPlaywright();

  if (!fs.existsSync(PERFIL)) {
    console.error('\nNo hay sesión guardada. Ejecutá primero: node herramientas/extraer.js\n');
    process.exit(1);
  }

  const paquete = JSON.parse(fs.readFileSync(path.join(DATOS, 'items.json'), 'utf8'));
  const items = paquete.items || [];
  const objetivo = limite ? items.slice(0, limite) : items;

  const chrome = detectarChrome();
  const opciones = {
    headless: false,
    viewport: null,
    args: ['--no-first-run'],
    ignoreDefaultArgs: ['--enable-automation'],
    locale: 'es-VE'
  };
  if (chrome) opciones.executablePath = chrome;

  const contexto = await chromium.launchPersistentContext(PERFIL, opciones);

  console.log('\nLeyendo descripciones de ' + objetivo.length + ' publicaciones…\n');

  const resultados = [];
  const concurrencia = 4;

  async function procesar(item) {
    const url = urlDelItem(item);
    if (!url) return { item, nis: '', origen: 'sin url' };

    try {
      const respuesta = await contexto.request.get(url, { timeout: 45000, maxRedirects: 5 });
      if (!respuesta.ok()) return { item, nis: '', origen: 'http ' + respuesta.status() };
      const html = await respuesta.text();
      const { nis, origen } = extraerNis(html);
      return { item, nis, origen };
    } catch (e) {
      return { item, nis: '', origen: 'error: ' + e.message };
    }
  }

  let siguiente = 0;
  let procesadas = 0;

  async function trabajador() {
    while (siguiente < objetivo.length) {
      const indice = siguiente++;
      const resultado = await procesar(objetivo[indice]);
      resultados[indice] = resultado;
      procesadas++;
      if (procesadas % 10 === 0 || procesadas === objetivo.length) {
        process.stdout.write('  ' + procesadas + '/' + objetivo.length + '\r');
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrencia, objetivo.length) }, trabajador));
  console.log('  ' + procesadas + ' descripciones leídas.');

  // Aplicar resultados
  const sinNis = [];
  const origenConteo = {};

  resultados.forEach(function (r) {
    if (!r) return;
    origenConteo[r.origen] = (origenConteo[r.origen] || 0) + 1;
    r.item.nis = r.nis || null;
    if (!r.nis) sinNis.push(r.item);
    else if (r.origen !== 'descripcion') sinNis.push(r.item);
  });

  console.log('\nResultado por origen: ' + JSON.stringify(origenConteo));
  const conNis = items.filter(i => i.nis).length;
  console.log('Con NIS: ' + conNis + ' de ' + items.length);

  const codigos = {};
  items.forEach(function (i) {
    if (!i.nis) return;
    codigos[i.nis] = (codigos[i.nis] || 0) + 1;
  });
  const repetidos = Object.keys(codigos).filter(c => codigos[c] > 1);
  if (repetidos.length) {
    console.log('NIS repetidos: ' + repetidos.map(c => c + '×' + codigos[c]).join(', '));
  }

  if (sinNis.length) {
    console.log('\nSin NIS en la descripción (' + sinNis.length + '):');
    sinNis.slice(0, 15).forEach(function (i) {
      console.log('  ' + i.id + ' | ' + String(i.descripcion).slice(0, 60));
    });
    if (sinNis.length > 15) console.log('  … y ' + (sinNis.length - 15) + ' más');
  }

  // Muestra
  console.log('\nEjemplos:');
  items.slice(0, 5).forEach(function (i) {
    console.log('  ' + i.id + ' | ' + (i.nis || '—') + ' | ' + String(i.descripcion).slice(0, 55));
  });

  if (!soloReporte) {
    paquete.generado = new Date().toISOString();
    paquete.demo = false;

    fs.writeFileSync(path.join(DATOS, 'items.json'), JSON.stringify(paquete, null, 2), 'utf8');
    fs.writeFileSync(
      path.join(DATOS, 'items.js'),
      '/* Archivo generado automáticamente por herramientas/extraer-nis.js */\nwindow.ITEMS = ' +
        JSON.stringify(paquete, null, 2) + ';\n',
      'utf8'
    );
    console.log('\nGuardado en data/items.json y data/items.js\n');
  }

  await contexto.close();
})().catch(async (error) => {
  console.error('\nError: ' + error.message);
  process.exitCode = 1;
});
