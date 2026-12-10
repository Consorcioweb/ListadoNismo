#!/usr/bin/env node
/* ============================================================
   Backend del Listado NISMO
   - Sirve la interfaz y las imágenes.
   - Login con usuario y clave (cookie de sesión).
   - Guarda precios y eliminaciones de forma global y las comparte
     con todos los usuarios.
   Sin dependencias externas: solo módulos de Node.

   Uso:
     node servidor/servidor.js            (puerto 8100)
     PORT=8080 node servidor/servidor.js
   Variables:
     PORT            puerto (por defecto 8100)
     ADMIN_CLAVE     clave del usuario admin si todavía no existe
     ESTADO_PATH     ruta del archivo de estado (para volúmenes)
     USUARIOS_PATH   ruta del archivo de usuarios
   ============================================================ */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RAIZ = path.join(__dirname, '..');
const DATOS = path.join(RAIZ, 'data');
const CARPETA_SERVIDOR = __dirname;

const PUERTO = parseInt(process.env.PORT || process.argv[2] || '8100', 10);
const ESTADO_RUTA = process.env.ESTADO_PATH || path.join(CARPETA_SERVIDOR, 'estado.json');
const USUARIOS_RUTA = process.env.USUARIOS_PATH || path.join(CARPETA_SERVIDOR, 'usuarios.json');
const DURACION_SESION = 12 * 60 * 60 * 1000;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8'
};

/* ------------------------------------------------------------
   Estado persistente (precios, eliminados, historial)
   ------------------------------------------------------------ */

let estado = { precios: {}, cantidades: {}, eliminados: {}, historial: [] };
let guardando = Promise.resolve();

function cargarEstado() {
  try {
    if (fs.existsSync(ESTADO_RUTA)) {
      const crudo = JSON.parse(fs.readFileSync(ESTADO_RUTA, 'utf8'));
      estado = {
        precios: crudo.precios && typeof crudo.precios === 'object' ? crudo.precios : {},
        cantidades: crudo.cantidades && typeof crudo.cantidades === 'object' ? crudo.cantidades : {},
        eliminados: crudo.eliminados && typeof crudo.eliminados === 'object' ? crudo.eliminados : {},
        historial: Array.isArray(crudo.historial) ? crudo.historial : []
      };
    }
  } catch (error) {
    console.error('No se pudo leer el estado, se arranca vacío:', error.message);
  }
}

function guardarEstado() {
  // Escritura atómica y en cola para no pisar cambios concurrentes
  guardando = guardando.then(function () {
    return new Promise(function (resolver) {
      const temporal = ESTADO_RUTA + '.tmp';
      const contenido = JSON.stringify(estado, null, 2);
      fs.mkdirSync(path.dirname(ESTADO_RUTA), { recursive: true });
      fs.writeFile(temporal, contenido, 'utf8', function (error) {
        if (error) {
          console.error('Error al escribir el estado:', error.message);
          return resolver();
        }
        fs.rename(temporal, ESTADO_RUTA, function (error2) {
          if (error2) console.error('Error al renombrar el estado:', error2.message);
          resolver();
        });
      });
    });
  });
  return guardando;
}

function registrar(usuario, accion, id, antes, despues) {
  estado.historial.push({
    fecha: new Date().toISOString(),
    usuario: usuario,
    accion: accion,
    id: id,
    antes: antes,
    despues: despues
  });
  if (estado.historial.length > 2000) {
    estado.historial = estado.historial.slice(-1500);
  }
}

/* ------------------------------------------------------------
   Publicaciones: base + cambios globales
   ------------------------------------------------------------ */

function itemsBase() {
  try {
    const paquete = JSON.parse(fs.readFileSync(path.join(DATOS, 'items.json'), 'utf8'));
    return Array.isArray(paquete.items) ? paquete.items : [];
  } catch (error) {
    console.error('No se pudo leer data/items.json:', error.message);
    return [];
  }
}

function itemsActuales() {
  const base = itemsBase();
  return base
    .filter(function (item) { return !estado.eliminados[item.id]; })
    .map(function (item) {
      const editado = estado.precios[item.id];
      const cantidadEditada = Object.prototype.hasOwnProperty.call(estado.cantidades, item.id)
        ? estado.cantidades[item.id]
        : (item.cantidad != null ? item.cantidad : null);
      return {
        id: item.id,
        descripcion: item.descripcion,
        precio: editado != null ? editado : item.precio,
        moneda: item.moneda || 'USD',
        imagen: item.imagen || '',
        pagina: item.pagina || 1,
        url: item.url || '',
        nis: item.nis || null,
        parte: item.parte || '',
        ubicacion: item.ubicacion || '',
        cantidad: cantidadEditada
      };
    });
}

/* ------------------------------------------------------------
   Usuarios y sesiones
   ------------------------------------------------------------ */

const sesiones = new Map();
const intentos = new Map();

function hashClave(clave, sal) {
  return crypto.scryptSync(String(clave), sal, 64).toString('hex');
}

function cargarUsuarios() {
  try {
    if (fs.existsSync(USUARIOS_RUTA)) {
      const lista = JSON.parse(fs.readFileSync(USUARIOS_RUTA, 'utf8'));
      if (Array.isArray(lista) && lista.length) return lista;
    }
  } catch (error) {
    console.error('No se pudieron leer los usuarios:', error.message);
  }

  const sal = crypto.randomBytes(16).toString('hex');
  const clave = process.env.ADMIN_CLAVE || 'nismoshop01';
  const usuarios = [{
    usuario: 'admin',
    rol: 'admin',
    sal: sal,
    hash: hashClave(clave, sal),
    creado: new Date().toISOString()
  }];
  fs.mkdirSync(path.dirname(USUARIOS_RUTA), { recursive: true });
  fs.writeFileSync(USUARIOS_RUTA, JSON.stringify(usuarios, null, 2), 'utf8');
  console.log('Usuarios creados. Usuario: admin — clave: ' + clave);
  if (!process.env.ADMIN_CLAVE) {
    console.log('ATENCIÓN: se usó la clave por defecto. Cambiala con la variable ADMIN_CLAVE.');
  }
  return usuarios;
}

let usuarios = cargarUsuarios();
let usuariosMtime = 0;

try { usuariosMtime = fs.statSync(USUARIOS_RUTA).mtimeMs; } catch (e) { usuariosMtime = 0; }

// Recarga usuarios.json si cambió (permite cambiar claves sin reiniciar)
function recargarUsuarios() {
  let mtime = 0;
  try { mtime = fs.statSync(USUARIOS_RUTA).mtimeMs; } catch (e) { return; }
  if (!mtime || mtime === usuariosMtime) return;

  try {
    const lista = JSON.parse(fs.readFileSync(USUARIOS_RUTA, 'utf8'));
    if (Array.isArray(lista) && lista.length) {
      usuarios = lista;
      usuariosMtime = mtime;
      console.log('Usuarios recargados desde ' + USUARIOS_RUTA);
    }
  } catch (error) {
    console.error('No se pudieron recargar los usuarios:', error.message);
  }
}

function buscarUsuario(nombre) {
  recargarUsuarios();
  const buscado = String(nombre || '').toLowerCase();
  return usuarios.find(function (u) { return u.usuario.toLowerCase() === buscado; });
}

function claveCorrecta(usuario, clave) {
  const calculado = Buffer.from(hashClave(clave, usuario.sal), 'hex');
  const guardado = Buffer.from(usuario.hash, 'hex');
  if (calculado.length !== guardado.length) return false;
  return crypto.timingSafeEqual(calculado, guardado);
}

function crearSesion(usuario) {
  const id = crypto.randomBytes(32).toString('hex');
  sesiones.set(id, { usuario: usuario.usuario, rol: usuario.rol, expira: Date.now() + DURACION_SESION });
  return id;
}

function sesionDe(peticion) {
  const cookies = peticion.headers.cookie || '';
  const trozo = cookies.split(';').map(function (c) { return c.trim(); })
    .find(function (c) { return c.startsWith('sid='); });
  if (!trozo) return null;
  const id = decodeURIComponent(trozo.slice(4));
  const sesion = sesiones.get(id);
  if (!sesion) return null;
  if (sesion.expira < Date.now()) {
    sesiones.delete(id);
    return null;
  }
  return sesion;
}

/* ------------------------------------------------------------
   Utilidades HTTP
   ------------------------------------------------------------ */

function responderJson(respuesta, codigo, datos, extra) {
  const cuerpo = JSON.stringify(datos);
  respuesta.writeHead(codigo, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(cuerpo),
    'Cache-Control': 'no-store'
  }, extra || {}));
  respuesta.end(cuerpo);
}

function leerCuerpo(peticion, limite) {
  return new Promise(function (resolver, rechazar) {
    let total = 0;
    const trozos = [];
    peticion.on('data', function (trozo) {
      total += trozo.length;
      if (total > (limite || 65536)) {
        rechazar(new Error('Cuerpo demasiado grande'));
        peticion.destroy();
        return;
      }
      trozos.push(trozo);
    });
    peticion.on('end', function () {
      if (!trozos.length) return resolver({});
      try {
        resolver(JSON.parse(Buffer.concat(trozos).toString('utf8')));
      } catch (error) {
        rechazar(new Error('JSON inválido'));
      }
    });
    peticion.on('error', rechazar);
  });
}

function ipDe(peticion) {
  return (peticion.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    peticion.socket.remoteAddress || 'desconocida';
}

function demasiadosIntentos(ip) {
  const registro = intentos.get(ip);
  if (!registro) return false;
  if (Date.now() - registro.desde > 10 * 60 * 1000) {
    intentos.delete(ip);
    return false;
  }
  return registro.cantidad >= 8;
}

function anotarIntento(ip) {
  const registro = intentos.get(ip) || { cantidad: 0, desde: Date.now() };
  registro.cantidad += 1;
  intentos.set(ip, registro);
}

function quitarIntentos(ip) {
  intentos.delete(ip);
}

/* ------------------------------------------------------------
   Archivos estáticos
   ------------------------------------------------------------ */

function servirArchivo(peticion, respuesta, rutaUrl) {
  // Los datos base solo se entregan con sesión iniciada
  if (/^\/data\/items\.(json|js)$/i.test(rutaUrl) && !sesionDe(peticion)) {
    respuesta.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    respuesta.end('Sesión requerida');
    return;
  }

  let relativa = rutaUrl === '/' ? 'index.html' : rutaUrl.replace(/^\/+/, '');
  const destino = path.join(RAIZ, relativa);

  if (!destino.startsWith(RAIZ) || destino.startsWith(CARPETA_SERVIDOR) ||
      relativa.startsWith('.') || relativa.includes('..')) {
    respuesta.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    respuesta.end('Prohibido');
    return;
  }

  fs.stat(destino, function (error, info) {
    if (error || !info.isFile()) {
      respuesta.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      respuesta.end('No encontrado');
      return;
    }
    const extension = path.extname(destino).toLowerCase();
    respuesta.writeHead(200, {
      'Content-Type': TIPOS[extension] || 'application/octet-stream',
      'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=300'
    });
    fs.createReadStream(destino).pipe(respuesta);
  });
}

/* ------------------------------------------------------------
   API
   ------------------------------------------------------------ */

async function manejarApi(peticion, respuesta, ruta) {
  const metodo = peticion.method;

  if (ruta === '/api/sesion' && metodo === 'GET') {
    const sesion = sesionDe(peticion);
    return responderJson(respuesta, 200, {
      api: true,
      autenticado: !!sesion,
      usuario: sesion ? sesion.usuario : null,
      rol: sesion ? sesion.rol : null
    });
  }

  if (ruta === '/api/login' && metodo === 'POST') {
    const ip = ipDe(peticion);
    if (demasiadosIntentos(ip)) {
      return responderJson(respuesta, 429, { error: 'Demasiados intentos. Esperá unos minutos.' });
    }

    let cuerpo;
    try { cuerpo = await leerCuerpo(peticion); }
    catch (error) { return responderJson(respuesta, 400, { error: 'Datos inválidos' }); }

    const usuario = buscarUsuario(cuerpo.usuario);
    if (!usuario || !claveCorrecta(usuario, cuerpo.clave || '')) {
      anotarIntento(ip);
      return responderJson(respuesta, 401, { error: 'Usuario o clave incorrectos.' });
    }

    quitarIntentos(ip);
    const id = crearSesion(usuario);
    return responderJson(respuesta, 200, {
      autenticado: true,
      usuario: usuario.usuario,
      rol: usuario.rol
    }, {
      'Set-Cookie': 'sid=' + id + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (DURACION_SESION / 1000)
    });
  }

  if (ruta === '/api/logout' && metodo === 'POST') {
    const cookies = peticion.headers.cookie || '';
    const trozo = cookies.split(';').map(function (c) { return c.trim(); })
      .find(function (c) { return c.startsWith('sid='); });
    if (trozo) sesiones.delete(decodeURIComponent(trozo.slice(4)));
    return responderJson(respuesta, 200, { autenticado: false }, {
      'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
    });
  }

  const sesion = sesionDe(peticion);
  if (!sesion) return responderJson(respuesta, 401, { error: 'Sesión no iniciada.' });

  if (ruta === '/api/items' && metodo === 'GET') {
    return responderJson(respuesta, 200, { items: itemsActuales(), actualizado: new Date().toISOString() });
  }

  if (ruta === '/api/precios' && metodo === 'POST') {
    let cuerpo;
    try { cuerpo = await leerCuerpo(peticion); }
    catch (error) { return responderJson(respuesta, 400, { error: 'Datos inválidos' }); }

    const cambios = Array.isArray(cuerpo.cambios) ? cuerpo.cambios : [];
    if (!cambios.length) return responderJson(respuesta, 400, { error: 'Sin cambios' });

    const base = itemsBase();
    const porId = new Map(base.map(function (i) { return [i.id, i]; }));
    let aplicados = 0;

    for (const cambio of cambios) {
      const item = porId.get(String(cambio.id));
      const precio = Number(cambio.precio);
      if (!item || !isFinite(precio) || precio < 0 || precio > 1e9) continue;
      const antes = estado.precios[item.id] != null ? estado.precios[item.id] : item.precio;
      if (antes === precio) continue;

      if (precio === item.precio) delete estado.precios[item.id];
      else estado.precios[item.id] = precio;

      registrar(sesion.usuario, 'precio', item.id, antes, precio);
      aplicados++;
    }

    if (!aplicados) return responderJson(respuesta, 200, { aplicados: 0 });

    await guardarEstado();
    return responderJson(respuesta, 200, { aplicados: aplicados, items: itemsActuales() });
  }

  if (ruta === '/api/cantidades' && metodo === 'POST') {
    let cuerpo;
    try { cuerpo = await leerCuerpo(peticion); }
    catch (error) { return responderJson(respuesta, 400, { error: 'Datos inválidos' }); }

    const cambios = Array.isArray(cuerpo.cambios) ? cuerpo.cambios : [];
    if (!cambios.length) return responderJson(respuesta, 400, { error: 'Sin cambios' });

    const base = itemsBase();
    const porId = new Map(base.map(function (i) { return [i.id, i]; }));
    let aplicados = 0;

    for (const cambio of cambios) {
      const item = porId.get(String(cambio.id));
      if (!item) continue;

      let cantidad = null;
      if (cambio.cantidad !== null && cambio.cantidad !== '' && cambio.cantidad !== undefined) {
        cantidad = Number(cambio.cantidad);
        if (!isFinite(cantidad) || cantidad < 0 || cantidad > 1e6 || cantidad % 1 !== 0) continue;
      }

      const antes = Object.prototype.hasOwnProperty.call(estado.cantidades, item.id)
        ? estado.cantidades[item.id]
        : (item.cantidad != null ? item.cantidad : null);

      if (antes === cantidad) continue;

      const baseCantidad = item.cantidad != null ? item.cantidad : null;
      if (baseCantidad === cantidad) delete estado.cantidades[item.id];
      else estado.cantidades[item.id] = cantidad;

      registrar(sesion.usuario, 'cantidad', item.id, antes, cantidad);
      aplicados++;
    }

    if (!aplicados) return responderJson(respuesta, 200, { aplicados: 0 });

    await guardarEstado();
    return responderJson(respuesta, 200, { aplicados: aplicados, items: itemsActuales() });
  }

  if (ruta === '/api/eliminar' && metodo === 'POST') {
    let cuerpo;
    try { cuerpo = await leerCuerpo(peticion); }
    catch (error) { return responderJson(respuesta, 400, { error: 'Datos inválidos' }); }

    const ids = Array.isArray(cuerpo.ids) ? cuerpo.ids : [];
    if (!ids.length) return responderJson(respuesta, 400, { error: 'Sin publicaciones' });

    const validos = new Set(itemsBase().map(function (i) { return i.id; }));
    let eliminados = 0;

    for (const id of ids) {
      const clave = String(id);
      if (!validos.has(clave) || estado.eliminados[clave]) continue;
      estado.eliminados[clave] = { usuario: sesion.usuario, fecha: new Date().toISOString() };
      registrar(sesion.usuario, 'eliminar', clave, null, null);
      eliminados++;
    }

    if (!eliminados) return responderJson(respuesta, 200, { eliminados: 0 });

    await guardarEstado();
    return responderJson(respuesta, 200, { eliminados: eliminados, items: itemsActuales() });
  }

  if (ruta === '/api/restaurar' && metodo === 'POST') {
    let cuerpo;
    try { cuerpo = await leerCuerpo(peticion); }
    catch (error) { return responderJson(respuesta, 400, { error: 'Datos inválidos' }); }

    const ids = Array.isArray(cuerpo.ids) ? cuerpo.ids : [];
    let restaurados = 0;

    for (const id of ids) {
      const clave = String(id);
      if (!estado.eliminados[clave]) continue;
      delete estado.eliminados[clave];
      registrar(sesion.usuario, 'restaurar', clave, null, null);
      restaurados++;
    }

    if (!restaurados) return responderJson(respuesta, 200, { restaurados: 0 });

    await guardarEstado();
    return responderJson(respuesta, 200, { restaurados: restaurados, items: itemsActuales() });
  }

  if (ruta === '/api/historial' && metodo === 'GET') {
    return responderJson(respuesta, 200, { historial: estado.historial.slice(-200).reverse() });
  }

  return responderJson(respuesta, 404, { error: 'No encontrado' });
}

/* ------------------------------------------------------------
   Servidor
   ------------------------------------------------------------ */

const servidor = http.createServer(async function (peticion, respuesta) {
  const url = new URL(peticion.url, 'http://localhost');
  const ruta = decodeURIComponent(url.pathname);

  if (ruta.startsWith('/api/')) {
    try {
      await manejarApi(peticion, respuesta, ruta);
    } catch (error) {
      console.error('Error en API:', error);
      if (!respuesta.headersSent) {
        responderJson(respuesta, 500, { error: 'Error interno' });
      }
    }
    return;
  }

  servirArchivo(peticion, respuesta, ruta);
});

servidor.listen(PUERTO, '0.0.0.0', function () {
  console.log('Listado NISMO servidor en http://localhost:' + PUERTO);
  console.log('Estado:', ESTADO_RUTA);
  console.log('Usuarios:', USUARIOS_RUTA);
});
