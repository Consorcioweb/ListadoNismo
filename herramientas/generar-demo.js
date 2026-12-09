/* Genera el listado de demostración (data/items.json y data/items.js).
   Uso: node herramientas/generar-demo.js
   Los datos reales se obtienen con herramientas/extraer.js */

const fs = require('fs');
const path = require('path');

if (!process.argv.includes('--confirmar')) {
  console.log('\nEste script REEMPLAZA data/items.json y data/items.js con 24 publicaciones de ejemplo.');
  console.log('Si ya extrajiste tus publicaciones reales, vas a perderlas.');
  console.log('Para continuar:  node herramientas/generar-demo.js --confirmar\n');
  process.exit(0);
}

const RAIZ = path.join(__dirname, '..');
const DATOS = path.join(RAIZ, 'data');

const productos = [
  ['Nevera Samsung No Frost 400 L', 780],
  ['Guitarra eléctrica Fender Stratocaster', 650],
  ['PlayStation 5 Slim 1 TB', 620],
  ['Cámara Canon EOS Rebel T7 con lente 18-55 mm', 560],
  ['Cama queen con colchón ortopédico', 540],
  ['iPhone 13 128 GB azul', 520],
  ['Lavadora automática 10 kg', 520],
  ['Laptop Lenovo IdeaPad 3 Ryzen 5 8 GB', 480],
  ['Aire acondicionado split inverter 12.000 BTU', 470],
  ['Smart TV LG 55" 4K UHD', 430],
  ['Patineta eléctrica 350 W', 390],
  ['Apple Watch Series 9 45 mm', 340],
  ['Bicicleta montañera rin 29 aluminio', 310],
  ['Xiaomi Redmi Note 13 Pro 256 GB', 285],
  ['Monitor gamer 27" 165 Hz', 245],
  ['Corneta amplificada 15" 800 W', 210],
  ['AirPods Pro 2.ª generación', 190],
  ['Impresora multifuncional Epson EcoTank', 185],
  ['Silla ergonómica de oficina con malla', 160],
  ['Reloj Casio G-Shock resistente al agua', 130],
  ['Juego de ollas de acero inoxidable 10 piezas', 120],
  ['Freidora de aire 5,5 L', 110],
  ['Taladro percutor Bosch 650 W', 95],
  ['Cafetera Oster 12 tazas', 75]
];

const POR_PAGINA = 6;

function slug(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

const items = productos.map(([descripcion, precio], indice) => {
  const pagina = Math.floor(indice / POR_PAGINA) + 1;
  const id = 'MLV' + String(2894771200 + indice * 37);
  return {
    id,
    descripcion,
    precio,
    moneda: 'USD',
    imagen: '',
    pagina,
    url: 'https://articulo.mercadolibre.com.ve/' + id + '-' + slug(descripcion)
  };
});

const paquete = {
  generado: new Date().toISOString(),
  demo: true,
  origen: [
    'https://vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER&page=1&sort=BIGGEST_PRICE&tab=ALL',
    'https://vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER&page=2&sort=BIGGEST_PRICE&tab=ALL',
    'https://vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER&page=3&sort=BIGGEST_PRICE&tab=ALL',
    'https://vendedores.mercadolibre.com.ve/publicaciones?filters=OMNI_SUSPENDED_BY_USER&page=4&sort=BIGGEST_PRICE&tab=ALL'
  ],
  items
};

fs.mkdirSync(DATOS, { recursive: true });
fs.writeFileSync(path.join(DATOS, 'items.json'), JSON.stringify(paquete, null, 2), 'utf8');
fs.writeFileSync(
  path.join(DATOS, 'items.js'),
  '/* Archivo generado automáticamente. No editar a mano. */\nwindow.ITEMS = ' +
    JSON.stringify(paquete, null, 2) +
    ';\n',
  'utf8'
);

console.log('Listo: ' + items.length + ' publicaciones de demostración en ' + DATOS);
