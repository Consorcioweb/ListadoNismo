#!/usr/bin/env bash
# ============================================================
# Actualiza el código del Listado NISMO sin tocar la data
#
# - Copia de seguridad del estado (precios/cantidades/eliminados)
# - Aborta si hay cambios locales en data/
# - Aborta si la actualización trae cambios en data/
# - Actualiza solo código y reinicia el servicio
#
# Uso: sudo bash actualizar.sh
# ============================================================

set -euo pipefail

DIR="/opt/listado-nismo"
DATOS="/var/lib/listado-nismo"
SERVICIO="listado-nismo"
RESPALDOS="/root/backups-listado"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecutá con sudo:  sudo bash actualizar.sh"
  exit 1
fi

if [[ ! -d "$DIR/.git" ]]; then
  echo "No se encontró el repositorio en $DIR"
  exit 1
fi

git config --global --add safe.directory "$DIR" 2>/dev/null || true
cd "$DIR"

echo "==> Copia de seguridad del estado"
mkdir -p "$RESPALDOS"
if [[ -f "$DATOS/estado.json" ]]; then
  COPIA="$RESPALDOS/estado-$(date +%Y%m%d-%H%M%S).json"
  cp -a "$DATOS/estado.json" "$COPIA"
  echo "    $COPIA"
else
  echo "    (todavía no hay estado guardado)"
fi

echo "==> Verificando cambios locales en data/"
if [[ -n "$(git status --porcelain -- data/)" ]]; then
  echo "    Hay cambios locales sin confirmar en data/. No se actualiza para no pisarlos:"
  git status --short -- data/
  exit 1
fi
echo "    sin cambios locales en data/"

echo "==> Buscando actualizaciones"
git fetch origin

if [[ -n "$(git diff --name-only HEAD origin/main -- data/)" ]]; then
  echo "    La actualización incluye cambios en data/:"
  git diff --stat HEAD origin/main -- data/
  echo "    Abortado: no se modifica la data del servidor."
  exit 1
fi
echo "    la actualización no toca data/"

echo "==> Actualizando código"
git pull --ff-only

echo "==> Reiniciando el servicio"
systemctl restart "$SERVICIO"
sleep 2

echo ""
echo "============================================================"
echo " Actualización lista"
echo " - data/items.json y data/items.js: sin cambios"
echo " - Estado de usuarios: $DATOS/estado.json (intacto)"
echo " - Respaldos: $RESPALDOS"
systemctl --no-pager --lines=0 status "$SERVICIO" || true
echo "============================================================"
