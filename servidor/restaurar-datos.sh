#!/usr/bin/env bash
# ============================================================
# Restaura los datos del Listado NISMO a su estado anterior
#
# Uso:
#   sudo bash restaurar-datos.sh                    (muestra el estado actual)
#   sudo bash restaurar-datos.sh --cantidades       (borra cantidades editadas)
#   sudo bash restaurar-datos.sh --precios          (borra precios editados)
#   sudo bash restaurar-datos.sh --eliminados       (restaura publicaciones eliminadas)
#   sudo bash restaurar-datos.sh --todo             (todo lo anterior)
#   sudo bash restaurar-datos.sh --desde ARCHIVO    (restaura un respaldo de estado)
#
# No toca data/items.json ni data/items.js.
# ============================================================

set -euo pipefail

DATOS="/var/lib/listado-nismo"
ESTADO="$DATOS/estado.json"
SERVICIO="listado-nismo"
RESPALDOS="/root/backups-listado"

CANTIDADES=0
PRECIOS=0
ELIMINADOS=0
ARCHIVO=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --cantidades) CANTIDADES=1; shift ;;
    --precios)    PRECIOS=1; shift ;;
    --eliminados) ELIMINADOS=1; shift ;;
    --todo)       CANTIDADES=1; PRECIOS=1; ELIMINADOS=1; shift ;;
    --desde)      ARCHIVO="${2:-}"; shift 2 ;;
    --ayuda|-h)   sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Opción desconocida: $1"; exit 1 ;;
  esac
done

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecutá con sudo."
  exit 1
fi

resumen() {
  node -e '
    const fs = require("fs");
    let e = { precios: {}, cantidades: {}, eliminados: {}, historial: [] };
    try { e = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch (error) {}
    const n = (o) => (o && typeof o === "object") ? Object.keys(o).length : 0;
    console.log("    precios editados:      " + n(e.precios));
    console.log("    cantidades editadas:   " + n(e.cantidades));
    console.log("    publicaciones eliminadas: " + n(e.eliminados));
    console.log("    cambios en historial:  " + (Array.isArray(e.historial) ? e.historial.length : 0));
  ' "$ESTADO"
}

if [[ -z "$ARCHIVO" && "$CANTIDADES" -eq 0 && "$PRECIOS" -eq 0 && "$ELIMINADOS" -eq 0 ]]; then
  echo "Estado actual ($ESTADO):"
  [[ -f "$ESTADO" ]] && resumen || echo "    (todavía no existe estado.json)"
  echo ""
  echo "Respaldos disponibles:"
  if [[ -d "$RESPALDOS" ]]; then
    ls -1t "$RESPALDOS" | head -n 10 | sed 's/^/    /' || true
  else
    echo "    (sin respaldos)"
  fi
  echo ""
  echo "Para restaurar: --cantidades, --precios, --eliminados, --todo o --desde ARCHIVO"
  exit 0
fi

if [[ -n "$ARCHIVO" && ! -f "$ARCHIVO" ]]; then
  echo "No existe el archivo: $ARCHIVO"
  exit 1
fi

echo "==> Copia de seguridad del estado actual"
mkdir -p "$RESPALDOS"
if [[ -f "$ESTADO" ]]; then
  COPIA="$RESPALDOS/estado-antes-de-restaurar-$(date +%Y%m%d-%H%M%S).json"
  cp -a "$ESTADO" "$COPIA"
  echo "    $COPIA"
fi

echo "==> Deteniendo el servicio"
systemctl stop "$SERVICIO" || true

if [[ -n "$ARCHIVO" ]]; then
  echo "==> Restaurando el respaldo $ARCHIVO"
  cp -a "$ARCHIVO" "$ESTADO"
else
  echo "==> Quitando cambios seleccionados"
  MODO_CANTIDADES="$CANTIDADES" MODO_PRECIOS="$PRECIOS" MODO_ELIMINADOS="$ELIMINADOS" node -e '
    const fs = require("fs");
    const ruta = process.argv[1];
    let e = { precios: {}, cantidades: {}, eliminados: {}, historial: [] };
    try { e = JSON.parse(fs.readFileSync(ruta, "utf8")); } catch (error) {}
    e.precios = e.precios || {};
    e.cantidades = e.cantidades || {};
    e.eliminados = e.eliminados || {};
    e.historial = Array.isArray(e.historial) ? e.historial : [];
    if (process.env.MODO_PRECIOS === "1") e.precios = {};
    if (process.env.MODO_CANTIDADES === "1") e.cantidades = {};
    if (process.env.MODO_ELIMINADOS === "1") e.eliminados = {};
    fs.writeFileSync(ruta, JSON.stringify(e, null, 2), "utf8");
    console.log("    listo");
  ' "$ESTADO"
fi

chown listado:listado "$ESTADO" 2>/dev/null || true
chmod 600 "$ESTADO" 2>/dev/null || true

echo "==> Iniciando el servicio"
systemctl start "$SERVICIO"
sleep 2

echo ""
echo "==> Estado resultante"
resumen

echo ""
echo "============================================================"
echo " Restauración lista."
echo " - data/items.json y data/items.js: sin cambios"
echo " - Copia del estado anterior en: $RESPALDOS"
systemctl --no-pager --lines=0 status "$SERVICIO" || true
echo "============================================================"
