#!/usr/bin/env bash
# ============================================================
# Resetea la clave del usuario admin del Listado NISMO en el VPS
#
# Uso:
#   sudo bash reset-admin.sh 'NuevaClaveSegura'
#
# Hace: valida usuarios.json, reescribe la clave de admin,
# arregla permisos, reinicia el servicio y prueba el login local.
# ============================================================

set -euo pipefail

CLAVE="${1:-}"
if [[ -z "$CLAVE" ]]; then
  echo "Uso: sudo bash reset-admin.sh 'NuevaClaveSegura'"
  exit 1
fi

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecutá con sudo."
  exit 1
fi

DATOS="/var/lib/listado-nismo"
DIR="/opt/listado-nismo"
USUARIOS="$DATOS/usuarios.json"
SERVICIO="listado-nismo"

echo "==> Leyendo configuración del servicio"
PUERTO_APP="8100"
if [[ -f /etc/listado-nismo.env ]]; then
  ENV_PORT="$(grep -E '^PORT=' /etc/listado-nismo.env | tail -n1 | cut -d= -f2 || true)"
  ENV_USUARIOS="$(grep -E '^USUARIOS_PATH=' /etc/listado-nismo.env | tail -n1 | cut -d= -f2 || true)"
  if [[ -n "${ENV_PORT:-}" ]]; then PUERTO_APP="$ENV_PORT"; fi
  if [[ -n "${ENV_USUARIOS:-}" ]]; then USUARIOS="$ENV_USUARIOS"; fi
fi
echo "    puerto: $PUERTO_APP"
echo "    usuarios: $USUARIOS"

echo "==> Deteniendo el servicio"
systemctl stop "$SERVICIO" || true

echo "==> Preparando archivo de usuarios"
mkdir -p "$DATOS"
if [[ -f "$USUARIOS" ]]; then
  if ! node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$USUARIOS" 2>/dev/null; then
    COPIA="$USUARIOS.bak.$(date +%s)"
    mv "$USUARIOS" "$COPIA"
    echo "    usuarios.json inválido: copia en $COPIA"
  fi
fi

echo "==> Asignando la nueva clave a admin"
USUARIOS_PATH="$USUARIOS" node "$DIR/servidor/crear-usuario.js" admin "$CLAVE" admin

echo "==> Ajustando permisos"
chown -R listado:listado "$DATOS" 2>/dev/null || true
chmod 700 "$DATOS"
if [[ -f "$USUARIOS" ]]; then chmod 600 "$USUARIOS"; fi

echo "==> Iniciando el servicio"
systemctl start "$SERVICIO"
sleep 3

echo "==> Probando el login local"
CLAVE_PRUEBA="$CLAVE" PUERTO_PRUEBA="$PUERTO_APP" node -e '
const http = require("http");
const cuerpo = JSON.stringify({ usuario: "admin", clave: process.env.CLAVE_PRUEBA });
const peticion = http.request({
  host: "127.0.0.1",
  port: Number(process.env.PUERTO_PRUEBA),
  path: "/api/login",
  method: "POST",
  headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(cuerpo) }
}, function (respuesta) {
  let datos = "";
  respuesta.on("data", function (trozo) { datos += trozo; });
  respuesta.on("end", function () {
    console.log("    HTTP " + respuesta.statusCode + " " + datos);
    process.exit(respuesta.statusCode === 200 ? 0 : 1);
  });
});
peticion.on("error", function (error) {
  console.error("    Error: " + error.message);
  process.exit(1);
});
peticion.write(cuerpo);
peticion.end();
'

echo ""
echo "============================================================"
echo " Clave de admin actualizada"
echo " Usuario: admin"
echo " Clave:   $CLAVE"
echo " URL:     http://$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}'):$PUERTO_APP"
echo ""
echo " Si el login local falló, revisá los registros:"
echo "   systemctl status $SERVICIO --no-pager"
echo "   journalctl -u $SERVICIO -n 40 --no-pager"
echo "============================================================"
