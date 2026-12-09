#!/usr/bin/env node
/* Servidor local mínimo para abrir el listado en http://localhost:8099
   Uso: node herramientas/servidor.js [puerto] */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const PUERTO = parseInt(process.argv[2], 10) || 8099;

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
  '.ico': 'image/x-icon'
};

const servidor = http.createServer((peticion, respuesta) => {
  const url = decodeURIComponent((peticion.url || '/').split('?')[0]);
  let relativa = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
  const destino = path.join(RAIZ, relativa);

  if (!destino.startsWith(RAIZ)) {
    respuesta.writeHead(403).end('Prohibido');
    return;
  }

  fs.stat(destino, (error, info) => {
    if (error || !info.isFile()) {
      respuesta.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No encontrado');
      return;
    }
    respuesta.writeHead(200, {
      'Content-Type': TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(destino).pipe(respuesta);
  });
});

servidor.listen(PUERTO, '127.0.0.1', () => {
  console.log('Listado disponible en http://localhost:' + PUERTO);
  console.log('Detené el servidor con Ctrl+C.');
});
