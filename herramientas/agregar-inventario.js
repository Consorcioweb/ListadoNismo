#!/usr/bin/env node
/* ============================================================
   Agrega número de parte y cantidad a cada publicación
   usando el inventario en Excel.

   Uso:
     node herramientas/agregar-inventario.js
     node herramientas/agregar-inventario.js InventarioRepuestos2026.xlsx

   Columnas del Excel (hoja de inventario):
     A = NIS          B = N° DE PARTE        C = ubicación
     E = cantidad (Caracas)

   Escribe data/items.json y data/items.js con los campos
   "parte", "ubicacion" y "cantidad" en cada publicación.
   ============================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const RAIZ = path.join(__dirname, '..');
const DATOS = path.join(RAIZ, 'data');
const archivoExcel = process.argv[2] || path.join(RAIZ, 'InventarioRepuestos2026.xlsx');

/* ---------- Lector mínimo de XLSX (ZIP + XML, sin dependencias) ---------- */

function leerZip(buffer) {
  let eocd = -1;
  const limite = Math.max(0, buffer.length - 65558);
  for (let i = buffer.length - 22; i >= limite; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('El archivo no parece un XLSX válido (ZIP no encontrado)');

  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const archivos = new Map();

  for (let i = 0; i < total; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

    const metodo = buffer.readUInt16LE(offset + 10);
    const comprimido = buffer.readUInt32LE(offset + 20);
    const largoNombre = buffer.readUInt16LE(offset + 28);
    const extra = buffer.readUInt16LE(offset + 30);
    const comentario = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const nombre = buffer.toString('utf8', offset + 46, offset + 46 + largoNombre);

    const nombreLocal = buffer.readUInt16LE(local + 26);
    const extraLocal = buffer.readUInt16LE(local + 28);
    const inicio = local + 30 + nombreLocal + extraLocal;
    const datos = buffer.subarray(inicio, inicio + comprimido);

    let contenido;
    if (metodo === 0) contenido = Buffer.from(datos);
    else if (metodo === 8) contenido = zlib.inflateRawSync(datos);
    else throw new Error('Compresión no soportada en ' + nombre);

    archivos.set(nombre, contenido);
    offset += 46 + largoNombre + extra + comentario;
  }

  return archivos;
}

function decodificar(texto) {
  return String(texto)
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) { return String.fromCodePoint(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (m, num) { return String.fromCodePoint(Number(num)); })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function leerCadenas(xml) {
  const salida = [];
  const regex = /<si>([\s\S]*?)<\/si>/g;
  let coincidencia;
  while ((coincidencia = regex.exec(xml))) {
    const trozos = [];
    const regexTexto = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let texto;
    while ((texto = regexTexto.exec(coincidencia[1]))) trozos.push(decodificar(texto[1]));
    salida.push(trozos.join(''));
  }
  return salida;
}

function rutaPrimeraHoja(archivos) {
  try {
    const libro = archivos.get('xl/workbook.xml').toString('utf8');
    const relaciones = archivos.get('xl/_rels/workbook.xml.rels').toString('utf8');
    const hoja = libro.match(/<sheet[^>]*r:id="([^"]+)"/);
    if (!hoja) return 'xl/worksheets/sheet1.xml';

    const id = hoja[1];
    const bloque = relaciones.match(new RegExp('<Relationship[^>]*Id="' + id + '"[^>]*>'));
    if (!bloque) return 'xl/worksheets/sheet1.xml';

    let destino = (bloque[0].match(/Target="([^"]+)"/) || [])[1] || 'worksheets/sheet1.xml';
    if (destino.startsWith('/')) destino = destino.slice(1);
    if (!destino.startsWith('xl/')) destino = 'xl/' + destino;
    return destino;
  } catch (error) {
    return 'xl/worksheets/sheet1.xml';
  }
}

function leerFilas(xml, cadenas) {
  const filas = [];
  const regexFila = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let coincidencia;

  while ((coincidencia = regexFila.exec(xml))) {
    const celdas = {};
    const regexCelda = /<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let celda;

    while ((celda = regexCelda.exec(coincidencia[1]))) {
      const atributos = celda[1];
      const contenido = celda[2] || '';
      const referencia = (atributos.match(/r="([A-Z]+)\d+"/) || [])[1];
      if (!referencia) continue;

      const tipo = (atributos.match(/t="([^"]+)"/) || [])[1] || 'n';
      const valor = contenido.match(/<v>([\s\S]*?)<\/v>/);
      let texto = '';

      if (tipo === 's') {
        texto = cadenas[Number(valor && valor[1])] || '';
      } else if (tipo === 'inlineStr') {
        const enLinea = contenido.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        texto = enLinea ? decodificar(enLinea[1]) : '';
      } else if (tipo === 'str') {
        texto = valor ? decodificar(valor[1]) : '';
      } else {
        texto = valor ? valor[1] : '';
      }

      celdas[referencia] = texto;
    }

    filas.push(celdas);
  }

  return filas;
}

/* ---------- Normalización ---------- */

function normalizarNis(valor) {
  const texto = String(valor == null ? '' : valor).toUpperCase().replace(/\s+/g, '');
  const coincide = texto.match(/NIS[-_ ]?(\d{4,8})/);
  if (!coincide) return '';
  return 'NIS' + coincide[1].padStart(6, '0').slice(-6);
}

function numero(valor) {
  if (valor == null || valor === '') return null;
  const n = Number(String(valor).replace(',', '.'));
  return isFinite(n) ? n : null;
}

/* ---------- Flujo ---------- */

try {
  console.log('\nLeyendo ' + path.basename(archivoExcel) + '…');

  const archivos = leerZip(fs.readFileSync(archivoExcel));
  const rutaHoja = rutaPrimeraHoja(archivos);
  const hoja = archivos.get(rutaHoja);
  if (!hoja) throw new Error('No se encontró la hoja de cálculo (' + rutaHoja + ')');

  const cadenasXml = archivos.get('xl/sharedStrings.xml');
  const cadenas = cadenasXml ? leerCadenas(cadenasXml.toString('utf8')) : [];
  const filas = leerFilas(hoja.toString('utf8'), cadenas);

  const inventario = new Map();
  let filasConNis = 0;
  let duplicados = 0;

  filas.forEach(function (celdas) {
    const nis = normalizarNis(celdas.A);
    if (!nis) return;

    filasConNis++;
    const parte = String(celdas.B || '').trim();
    const ubicacion = String(celdas.C || '').trim();
    const cantidad = numero(celdas.E);

    if (inventario.has(nis)) {
      duplicados++;
      const actual = inventario.get(nis);
      if (!actual.parte && parte) actual.parte = parte;
      if (!actual.ubicacion && ubicacion) actual.ubicacion = ubicacion;
      if (cantidad != null) actual.cantidad = (actual.cantidad || 0) + cantidad;
      return;
    }

    inventario.set(nis, { parte: parte, ubicacion: ubicacion, cantidad: cantidad });
  });

  console.log('  Filas con NIS: ' + filasConNis + ' | NIS distintos: ' + inventario.size +
    (duplicados ? ' | duplicados sumados: ' + duplicados : ''));

  const rutaJson = path.join(DATOS, 'items.json');
  const paquete = JSON.parse(fs.readFileSync(rutaJson, 'utf8'));
  const items = paquete.items || [];

  let conParte = 0;
  let conUbicacion = 0;
  let sinParte = 0;
  let conCantidad = 0;
  const faltantes = [];

  items.forEach(function (item) {
    const datos = inventario.get(normalizarNis(item.nis));
    if (datos && datos.parte) {
      item.parte = datos.parte;
      item.ubicacion = datos.ubicacion || item.ubicacion || '';
      item.cantidad = datos.cantidad;
      conParte++;
      if (datos.ubicacion) conUbicacion++;
      if (datos.cantidad != null) conCantidad++;
    } else {
      item.parte = item.parte || '';
      item.ubicacion = item.ubicacion || '';
      if (item.cantidad == null) item.cantidad = null;
      sinParte++;
      if (item.nis) faltantes.push(item.nis + ' · ' + String(item.descripcion).slice(0, 50));
    }
  });

  paquete.generado = new Date().toISOString();
  paquete.demo = false;

  fs.writeFileSync(rutaJson, JSON.stringify(paquete, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(DATOS, 'items.js'),
    '/* Archivo generado automáticamente. No editar a mano. */\nwindow.ITEMS = ' +
      JSON.stringify(paquete, null, 2) + ';\n',
    'utf8'
  );

  console.log('  Con número de parte: ' + conParte + ' de ' + items.length);
  console.log('  Con ubicación: ' + conUbicacion);
  console.log('  Con cantidad: ' + conCantidad);
  console.log('  Sin coincidencia en el inventario: ' + sinParte);

  if (faltantes.length) {
    console.log('\n  NIS sin coincidencia (primeros 10):');
    faltantes.slice(0, 10).forEach(function (linea) { console.log('    ' + linea); });
  }

  console.log('\nGuardado en data/items.json y data/items.js\n');
} catch (error) {
  console.error('\nError: ' + error.message + '\n');
  process.exitCode = 1;
}
