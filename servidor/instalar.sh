#!/usr/bin/env bash
# ============================================================
# Instalador del Listado NISMO en un VPS (Ubuntu/Debian)
#
# Uso:
#   sudo bash instalar.sh --clave "TuClaveSegura"
#   sudo bash instalar.sh --clave "TuClaveSegura" --dominio listado.midominio.com
#
# Opciones:
#   --clave    (obligatoria) clave del usuario admin
#   --dominio  dominio para HTTPS automático con Caddy (opcional)
#   --puerto   puerto interno (por defecto 8100)
# ============================================================

set -euo pipefail

DOMINIO=""
CLAVE=""
PUERTO_APP="8100"
REPO="https://github.com/Consorcioweb/ListadoNismo.git"
DIR="/opt/listado-nismo"
DATOS="/var/lib/listado-nismo"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --clave)   CLAVE="${2:-}"; shift 2 ;;
    --dominio) DOMINIO="${2:-}"; shift 2 ;;
    --puerto)  PUERTO_APP="${2:-}"; shift 2 ;;
    *) echo "Opción desconocida: $1"; shift ;;
  esac
done

if [[ "${EUID}" -ne 0 ]]; then
  echo "Ejecutá el instalador como root:  sudo bash instalar.sh --clave \"...\""
  exit 1
fi

if [[ -z "$CLAVE" ]]; then
  echo "Falta la clave del admin. Ejemplo:"
  echo "  sudo bash instalar.sh --clave \"MiClaveSegura123\""
  exit 1
fi

echo "==> Instalando paquetes base"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates git ufw gnupg

echo "==> Verificando Node.js"
NODE_OK=0
if command -v node >/dev/null 2>&1; then
  VERSION="$(node -v | sed 's/^v//' | cut -d. -f1)"
  if [[ "$VERSION" =~ ^[0-9]+$ ]] && [[ "$VERSION" -ge 18 ]]; then NODE_OK=1; fi
fi
if [[ "$NODE_OK" -eq 0 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Descargando la aplicación"
mkdir -p /opt
if [[ -d "$DIR/.git" ]]; then
  git config --global --add safe.directory "$DIR" || true
  git -C "$DIR" pull --ff-only || true
else
  rm -rf "$DIR"
  git clone "$REPO" "$DIR"
fi

echo "==> Preparando datos persistentes"
mkdir -p "$DATOS"
chmod 700 "$DATOS"

if ! id -u listado >/dev/null 2>&1; then
  useradd --system --home "$DATOS" --shell /usr/sbin/nologin listado
fi

echo "==> Configurando variables de entorno"
cat > /etc/listado-nismo.env <<EOF
PORT=$PUERTO_APP
ADMIN_CLAVE=$CLAVE
ESTADO_PATH=$DATOS/estado.json
USUARIOS_PATH=$DATOS/usuarios.json
EOF
chmod 600 /etc/listado-nismo.env

chown -R listado:listado "$DATOS" "$DIR"

echo "==> Creando servicio systemd"
NODE_BIN="$(command -v node)"
cat > /etc/systemd/system/listado-nismo.service <<EOF
[Unit]
Description=Listado NISMO
After=network.target

[Service]
Type=simple
User=listado
WorkingDirectory=$DIR
EnvironmentFile=/etc/listado-nismo.env
ExecStart=$NODE_BIN servidor/servidor.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now listado-nismo || true
systemctl restart listado-nismo || true

echo "==> Firewall"
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ufw allow "$PUERTO_APP"/tcp >/dev/null 2>&1 || true
fi

if [[ -n "$DOMINIO" ]]; then
  echo "==> Instalando Caddy para HTTPS en $DOMINIO"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https || true
  if [[ ! -f /usr/share/keyrings/caddy-stable-archive-keyring.gpg ]]; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  fi
  apt-get update -y
  apt-get install -y caddy || true

  cat > /etc/caddy/Caddyfile <<EOF
$DOMINIO {
  reverse_proxy 127.0.0.1:$PUERTO_APP
}
EOF
  systemctl enable --now caddy || true
  systemctl restart caddy || true
fi

sleep 2
IP_PUBLICA="$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"

echo ""
echo "============================================================"
echo " Listado NISMO instalado"
echo "============================================================"
systemctl --no-pager --lines=0 status listado-nismo || true
echo ""
if [[ -n "$DOMINIO" ]]; then
  echo " URL:   https://$DOMINIO"
else
  echo " URL:   http://$IP_PUBLICA:$PUERTO_APP"
  echo ""
  echo " Aviso: esto es HTTP sin cifrar (la clave viaja en claro)."
  echo " Para producción volvé a ejecutar con --dominio tudominio.com y usá HTTPS."
fi
echo " Usuario: admin"
echo " Clave:   $CLAVE"
echo ""
echo " Estado y usuarios se guardan en: $DATOS"
echo " Ver registros:  journalctl -u listado-nismo -f"
echo " Reiniciar:      systemctl restart listado-nismo"
echo " Crear usuarios: sudo -u listado env USUARIOS_PATH=$DATOS/usuarios.json node $DIR/servidor/crear-usuario.js usuario Clave123 usuario"
echo "============================================================"
