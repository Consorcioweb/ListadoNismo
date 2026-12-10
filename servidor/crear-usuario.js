#!/usr/bin/env node
/* Crea o actualiza un usuario del listado.
   Uso: node servidor/crear-usuario.js <usuario> <clave> [admin|usuario] */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const USUARIOS_RUTA = process.env.USUARIOS_PATH || path.join(__dirname, 'usuarios.json');

const [usuario, clave, rol = 'usuario'] = process.argv.slice(2);

if (!usuario || !clave) {
  console.log('\nUso: node servidor/crear-usuario.js <usuario> <clave> [admin|usuario]');
  console.log('Ejemplo: node servidor/crear-usuario.js maria ClaveSegura123 usuario\n');
  process.exit(0);
}

if (!['admin', 'usuario'].includes(rol)) {
  console.error('El rol debe ser "admin" o "usuario".');
  process.exit(1);
}

let usuarios = [];
try {
  if (fs.existsSync(USUARIOS_RUTA)) usuarios = JSON.parse(fs.readFileSync(USUARIOS_RUTA, 'utf8'));
} catch (error) {
  console.error('No se pudo leer usuarios.json:', error.message);
  process.exit(1);
}
if (!Array.isArray(usuarios)) usuarios = [];

const sal = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(String(clave), sal, 64).toString('hex');
const existente = usuarios.find(function (u) { return u.usuario.toLowerCase() === usuario.toLowerCase(); });

if (existente) {
  existente.sal = sal;
  existente.hash = hash;
  existente.rol = rol;
  existente.actualizado = new Date().toISOString();
  console.log('Usuario actualizado: ' + usuario + ' (' + rol + ')');
} else {
  usuarios.push({
    usuario: usuario,
    rol: rol,
    sal: sal,
    hash: hash,
    creado: new Date().toISOString()
  });
  console.log('Usuario creado: ' + usuario + ' (' + rol + ')');
}

fs.mkdirSync(path.dirname(USUARIOS_RUTA), { recursive: true });
fs.writeFileSync(USUARIOS_RUTA, JSON.stringify(usuarios, null, 2), 'utf8');
console.log('Archivo: ' + USUARIOS_RUTA);
