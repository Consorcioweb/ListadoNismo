# Listado unificado · Publicaciones suspendidas

**Sitio publicado:** <https://consorcioweb.github.io/ListadoNismo/>

Interfaz web que reúne en un solo listado las publicaciones suspendidas de las páginas 1 a 4 de:

```
https://vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER&page=N&sort=BIGGEST_PRICE&tab=ALL
```

Cada publicación se muestra **solamente** con su **imagen**, su **descripción** y su **precio**, tal como se pidió.

---

## Acceso con clave

La página pide una clave única antes de mostrar el listado.

- La sesión se guarda solo en la pestaña actual (`sessionStorage`): al cerrar el navegador se vuelve a pedir.
- El botón **Salir** del encabezado cierra la sesión.
- La clave no se guarda en texto plano: se compara contra un hash SHA-256 en `assets/js/app.js`.

> **Importante:** es una barrera de acceso visual, no seguridad real. Al ser un sitio estático
> en GitHub Pages, los archivos (`data/items.json`, `data/items.js` y las imágenes) son públicos
> y se pueden abrir por URL directa sin pasar por la pantalla de clave. Para protegerlos de verdad
> hace falta autenticación del lado del servidor (Cloudflare Access, Netlify con contraseña,
> un backend propio, o un repositorio privado con GitHub Pages de pago).

---

## Backend con usuarios (cambios compartidos)

Esta es la forma recomendada cuando varias personas usan el listado: los cambios se guardan en el
servidor y los ve todo el mundo al instante, sin publicar nada a mano.

### Ejecutar

```bash
node servidor/servidor.js
# abrir http://localhost:8100
```

Usuario inicial: **admin** / **nismoshop01** (o la clave que definas en `ADMIN_CLAVE`).
En Windows PowerShell:

```powershell
$env:ADMIN_CLAVE="otraClave"; node servidor/servidor.js
```

Crear más usuarios:

```bash
node servidor/crear-usuario.js maria "ClaveSegura123" usuario
```

### Cómo funciona

- Login con usuario y clave; cookie de sesión `HttpOnly` de 12 horas.
- `GET /api/items` entrega el listado con los precios y las eliminaciones ya aplicados.
- Cada cambio se guarda al instante en `servidor/estado.json` y lo ven todos; la página se
  actualiza sola cada 20 segundos.
- Los datos base (`data/items.json`) no se tocan: el servidor aplica los cambios encima, así que
  una nueva extracción no borra lo editado.
- Historial de cambios (usuario, fecha, antes/después) disponible en `GET /api/historial`.

### Persistencia

Todo el estado vive en `servidor/estado.json` (usuarios en `servidor/usuarios.json`).
En un equipo con disco normal queda guardado; en hosting con contenedores hay que montar un
volumen y apuntar `ESTADO_PATH` / `USUARIOS_PATH` ahí (por ejemplo `/var/data/...`).

### Desplegar

- **VPS (Ubuntu/Debian), un comando:**

  ```bash
  curl -fsSLO https://raw.githubusercontent.com/Consorcioweb/ListadoNismo/main/servidor/instalar.sh
  sudo bash instalar.sh --clave "TuClaveSegura"
  ```

  Deja el listado en `http://IP-DEL-VPS:8100`, con servicio `systemd`, usuario `admin`
  y los datos en `/var/lib/listado-nismo`.

  Para HTTPS con dominio propio (Caddy lo gestiona solo):

  ```bash
  sudo bash instalar.sh --clave "TuClaveSegura" --dominio listado.tudominio.com
  ```

- **Docker:** `docker build -t listado-nismo .` y luego
  `docker run -p 8080:8080 -v datos:/var/data -e ADMIN_CLAVE=tuClave listado-nismo`
- **Render:** el `render.yaml` incluido crea el servicio con un disco en `/var/data`
  (el plan free no incluye disco persistente).

> Si ya existe `usuarios.json`, `ADMIN_CLAVE` no cambia la clave: usá
> `node servidor/crear-usuario.js admin NuevaClave admin` para actualizarla.

### Actualizar sin tocar la data

Para desplegar cambios de código sin modificar `data/items.json` ni el estado de los usuarios:

```bash
curl -fsSLO https://raw.githubusercontent.com/Consorcioweb/ListadoNismo/main/servidor/actualizar.sh
sudo bash actualizar.sh
```

El script hace copia de seguridad de `estado.json`, aborta si hay cambios locales en `data/`
o si la actualización trae cambios en `data/`, y solo entonces actualiza el código y reinicia.

### Restaurar datos

Si hay que volver atrás con precios, cantidades o eliminaciones (se guardan en
`/var/lib/listado-nismo/estado.json`, no en `data/`):

```bash
curl -fsSLO https://raw.githubusercontent.com/Consorcioweb/ListadoNismo/main/servidor/restaurar-datos.sh

sudo bash restaurar-datos.sh                    # muestra el estado y los respaldos
sudo bash restaurar-datos.sh --cantidades       # vuelve a las cantidades del inventario
sudo bash restaurar-datos.sh --precios          # vuelve a los precios base
sudo bash restaurar-datos.sh --todo             # precios, cantidades y eliminadas
sudo bash restaurar-datos.sh --desde /root/backups-listado/estado-XXXX.json
```

Siempre guarda una copia del estado actual antes de tocar nada.

### Cambiar una clave

```bash
# En el VPS (los datos están en /var/lib/listado-nismo)
sudo -u listado env USUARIOS_PATH=/var/lib/listado-nismo/usuarios.json \
  node /opt/listado-nismo/servidor/crear-usuario.js admin "NuevaClaveSegura" admin
sudo systemctl restart listado-nismo
```

El servidor recarga `usuarios.json` cuando cambia, así que después de la primera actualización
del código ya no hace falta reiniciar para cambiar claves.

Para empezar de cero con los usuarios: borrá `/var/lib/listado-nismo/usuarios.json`,
cambiá `ADMIN_CLAVE` en `/etc/listado-nismo.env` y reiniciá el servicio.

### Seguridad

- Claves con `scrypt` + sal, sesiones en memoria y límite de intentos por IP.
- `data/items.json` y `data/items.js` requieren sesión cuando los sirve el backend.
- Usá siempre HTTPS en producción.

> GitHub Pages (modo estático) sigue funcionando con la clave y el botón **Publicar cambios**,
> pero para cambios compartidos entre usuarios conviene este backend.

---

## Publicar cambios para todos

Las ediciones de precio y las eliminaciones se guardan primero en el navegador. Para que las vea
todo el mundo hay que **publicarlas**: el botón **Publicar cambios** escribe `data/items.json` y
`data/items.js` en el repositorio de GitHub y Pages se actualiza en 1–2 minutos.

### Preparar el token (una sola vez)

El botón solo aparece cuando este navegador tiene un token guardado, o si abrís el sitio con
`?admin=1`. Para crearlo:

1. Entrá a <https://github.com/settings/personal-access-tokens/new>.
2. **Repository access:** *Only select repositories* → `Consorcioweb/ListadoNismo`.
3. **Permissions → Repository permissions → Contents:** *Read and write*.
4. Generá el token y pegalo en el cuadro de **Publicar cambios**.

El token queda guardado solo en este navegador (`localStorage`), nunca en el repositorio.
Con **Olvidar token** se borra.

### Flujo

1. Editá precios y/o eliminá publicaciones.
2. Presioná **Publicar cambios** (o abrí el sitio con `?admin=1`).
3. Revisá el resumen y confirmá con **Publicar ahora**.
4. Esperá 1–2 minutos: el listado queda actualizado para todos los visitantes.

> Si el token no tiene permiso de escritura, GitHub devuelve 403 y el modal lo indica.
> Si cambiaste el repositorio, ajustá `REPO_GITHUB` en `assets/js/app.js`.

---

## Cómo abrir la interfaz

**Opción 1 (la más simple):** hacer doble clic en `index.html`.

**Opción 2 (servidor local, recomendado):**

```bash
node herramientas/servidor.js
# abrir http://localhost:8099
```

---

## Cómo cargar tus publicaciones reales

Los datos se obtienen con el extractor incluido, porque el panel de vendedores exige sesión iniciada.

```bash
node herramientas/extraer.js
```

1. Se abre una ventana de Chrome con un perfil propio del proyecto (`.perfil-ml`).
2. Si Mercado Libre pide iniciar sesión, ingresá tus datos **en esa ventana**.
   El extractor detecta la sesión y sigue solo (espera hasta 15 minutos).
3. Recorre las páginas 1 a 4, toma imagen, descripción y precio, descarga las imágenes
   en `data/img/` y escribe `data/items.json` + `data/items.js`.
4. Al terminar, refrescá `index.html`: el aviso de demostración desaparece y se ve tu listado real.

La sesión queda guardada en `.perfil-ml`, así que las próximas ejecuciones no piden login.
Esa carpeta contiene las cookies de tu cuenta: no la compartas ni la subas a internet.

> El panel muestra **30 publicaciones por página**, así que las 4 páginas dan **120 publicaciones**.
> El filtro completo puede tener más; si querés sumar más páginas usá `--paginas 1,2,3,4,5,6`.

### Opciones del extractor

| Opción | Para qué sirve |
| --- | --- |
| `--paginas 1,2` | Extraer solo algunas páginas |
| `--sin-imagenes` | No descargar imágenes (más rápido; usa las URLs de Mercado Libre) |
| `--debug` | Guarda HTML y capturas de cada página en `herramientas/_depuracion/` |
| `--espera 5` | Minutos de espera para el inicio de sesión (por defecto 15) |

Si no encuentra publicaciones, revisá `herramientas/_depuracion/pagina-1.png`
(se genera automáticamente cuando no hay resultados) para ver qué mostró Mercado Libre:
un captcha o la pantalla de login se resuelven en la ventana y se vuelve a ejecutar.

### Requisitos

- Node.js 18 o superior.
- Google Chrome (o Edge) instalado.
- Playwright: `npm install playwright`
  (si ya está instalado en otro proyecto, se puede indicar con la variable
  `PLAYWRIGHT_MODULE=C:\ruta\a\playwright`).

---

## Uso de la interfaz

| Acción | Cómo |
| --- | --- |
| Seleccionar | Clic sobre la tarjeta o sobre la casilla de la esquina |
| Seleccionar todo | Botón **Seleccionar todo** (o `Ctrl/Cmd + A`) |
| Eliminar | Botón **Eliminar (n)** — quita del listado las publicaciones seleccionadas |
| Deshacer | Botón **Deshacer** del aviso que aparece abajo (6 segundos) |
| Buscar | Campo de búsqueda por descripción |
| Ordenar | Mayor/menor precio, descripción A–Z / Z–A |
| Filtrar por origen | Página 1, 2, 3 o 4 |
| Importar | Carga un JSON con el mismo formato de `data/items.json` |
| Exportar | Descarga el listado visible en JSON |
| Quitar selección | Tecla `Esc` |

## Editar precios

El botón **Editar precios** convierte cada precio en un campo editable:

1. Presioná **Editar precios**.
2. Escribí los valores nuevos (podés usar coma o punto decimal: `800,50`).
3. Guardá con **Guardar precios** o la tecla `Enter` de cualquier campo.
4. `Esc` o **Cancelar** salen sin guardar.

- Los precios inválidos se marcan en rojo y no dejan guardar hasta corregirlos.
- Cada guardado se puede deshacer desde el aviso inferior (**Deshacer**).
- Los cambios quedan guardados en el navegador (`localStorage`) y sobreviven al recargar.
- El botón **Restaurar precios (n)** vuelve a los precios originales de Mercado Libre.
- Al **Exportar**, el JSON sale con los precios editados.
- Los cambios **no** modifican las publicaciones en Mercado Libre: son parte de este listado.

Las publicaciones eliminadas y los precios editados se recuerdan en el navegador (`localStorage`),
así que al volver a abrir la página se mantienen. La eliminación es definitiva dentro del listado:
solo se puede revertir con **Deshacer** mientras el aviso está visible.
Para que esos cambios los vea todo el mundo usá **Publicar cambios** (ver más abajo).
Una nueva extracción con `herramientas/extraer.js` reemplaza los precios por los de Mercado Libre.

## Editar cantidades

El botón **Editar cantidades** permite corregir el stock de cada publicación:

1. Presioná **Editar cantidades**.
2. Escribí la cantidad nueva (solo números enteros). Dejá el campo vacío para quitarla.
3. Guardá con **Guardar cantidades** o `Enter`.
4. `Esc` o **Cancelar** salen sin guardar.

- En el **backend** (con usuarios) el cambio se guarda en el servidor y lo ve todo el mundo.
- En el modo estático queda en el navegador hasta que uses **Publicar cambios**.
- Los valores inválidos se marcan en rojo y el guardado se bloquea hasta corregirlos.

---

## Inventario: número de parte y cantidad

Cada publicación muestra el **número de parte** y la **cantidad disponible**, tomados de
`InventarioRepuestos2026.xlsx` (hoja de inventario):

| Columna | Dato |
| --- | --- |
| A | NIS |
| B | N° de parte |
| C | Ubicación |
| E | Cantidad (Caracas) |

```bash
node herramientas/agregar-inventario.js
```

- Busca el NIS de cada publicación en la columna A y agrega el parte (B), la ubicación (C)
  y la cantidad (E).
- Si el NIS no está en el inventario, la tarjeta muestra **«Sin N° de parte»**.
- Lee el `.xlsx` directamente, sin librerías externas.
- Después de una extracción nueva: `extraer.js` → `extraer-nis.js` → `agregar-inventario.js`.
- Si hay NIS repetidos en el inventario, se suman las cantidades.
- El archivo del inventario **no se publica** en el repositorio (datos internos).

---

## Código NIS en cada título

Cada publicación muestra su código **NIS** (formato `NIS000000`) debajo del título.
El código se lee de la **descripción** de la publicación en Mercado Libre y se agrega al
archivo de datos como campo `nis`.

Para extraerlo (después de `extraer.js`):

```bash
node herramientas/extraer-nis.js
```

- Recorre las 120 publicaciones con la sesión guardada y actualiza `data/items.json` y `data/items.js`.
- Las que no tienen NIS en la descripción muestran **«Sin NIS»** en gris.
- `--solo-reporte` muestra el resultado sin escribir archivos.
- `--limite 10` procesa solo las primeras 10.

---

## Estructura

```
ListadoNismo/
├─ index.html                  Interfaz
├─ captura-acceso.png          Pantalla de clave
├─ captura-interfaz.png        Vista previa del listado
├─ captura-edicion.png         Vista previa del modo edición de precios
├─ assets/
│  ├─ css/estilos.css          Estilos, incluida la marca de agua
│  └─ js/app.js                Filtros, selección, eliminación, persistencia
├─ data/
│  ├─ items.json               Datos del listado
│  ├─ items.js                 Los mismos datos para abrir sin servidor
│  └─ img/                     Imágenes descargadas por el extractor
├─ herramientas/
│  ├─ extraer.js               Extractor de Mercado Libre (Playwright)
│  ├─ extraer-nis.js           Lee el NIS de cada descripción
│  ├─ agregar-inventario.js    Agrega número de parte y cantidad desde el Excel
│  ├─ generar-demo.js          Datos de ejemplo (requiere --confirmar)
│  └─ servidor.js              Servidor local opcional
├─ servidor/
│  ├─ servidor.js              Backend con login y cambios compartidos
│  └─ crear-usuario.js         Crea o actualiza usuarios
├─ Dockerfile
├─ render.yaml
└─ .perfil-ml/                 Sesión de Mercado Libre (privada, no compartir)
```

> `generar-demo.js` reemplaza el listado por 24 publicaciones de ejemplo.
> Solo se ejecuta con `node herramientas/generar-demo.js --confirmar`.

---

## Pie de página

La frase **«Realizado por Consorcioweb»** se muestra como marca de agua fija al pie,
en un bloque de exactamente **8 cm de ancho × 1 cm de alto** (302,36 × 37,79 px a 96 dpi).
También aparece al imprimir o guardar como PDF.

---

*Realizado por Consorcioweb*
