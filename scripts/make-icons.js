// Draws Seshd's app icon and writes every format the packagers need into assets/:
//   icon.icns (macOS), icon.ico (Windows), icon.png (Linux and the window icon).
// Run with: npm run icons   (needs macOS for iconutil)
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ASSETS = path.join(__dirname, '..', 'assets');

// inset: space around the tile. macOS icons sit inside a 1024 canvas with ~100px of margin;
// Windows and Linux icons fill more of the square.
function iconSvg(inset) {
  const size = 1024 - inset * 2;
  const radius = size * 0.225;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#25352a"/>
      <stop offset="1" stop-color="#121813"/>
    </linearGradient>
    <radialGradient id="glow" cx=".5" cy=".42" r=".55">
      <stop offset="0" stop-color="#a4c3a2" stop-opacity=".22"/>
      <stop offset="1" stop-color="#a4c3a2" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="leaf-left" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8fb88a"/>
      <stop offset="1" stop-color="#6f9d6a"/>
    </linearGradient>
    <linearGradient id="leaf-right" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#c9e0c4"/>
      <stop offset="1" stop-color="#a4c3a2"/>
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
      <feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#000" flood-opacity=".35"/>
    </filter>
  </defs>
  <g filter="url(#shadow)">
    <rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${radius}" fill="url(#tile)"/>
  </g>
  <rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${radius}" fill="url(#glow)"/>
  <rect x="${inset + 3}" y="${inset + 3}" width="${size - 6}" height="${size - 6}" rx="${radius - 3}" fill="none" stroke="#ffffff" stroke-opacity=".07" stroke-width="6"/>
  <!-- The seedling from the app's logo, scaled so the art fills about 58% of the tile. -->
  <g transform="translate(512 520) scale(${(size * 0.58) / 17}) translate(-12 -12.5)" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 13.5C12 9.6 9.3 7 4.8 7c0 3.9 2.7 6.5 7.2 6.5Z" fill="url(#leaf-left)"/>
    <path d="M12 10.5c0-3.7 2.5-6.5 6.9-6.5 0 3.8-2.5 6.5-6.9 6.5Z" fill="url(#leaf-right)"/>
    <path d="M12 21V10" fill="none" stroke="#efe7d6" stroke-width="1.5"/>
    <path d="M8.2 21h7.6" fill="none" stroke="#d8cbb8" stroke-width="1.5"/>
  </g>
</svg>`;
}

// Draws the SVG onto a canvas at the exact size, so small icons are rendered at that size, not shrunk from a big one.
async function render(window, svg, size) {
  const base64 = await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = ${size};
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size});
      resolve(canvas.toDataURL('image/png').split(',')[1]);
    };
    image.onerror = () => reject(new Error('Could not draw the icon'));
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)});
  })`);
  return Buffer.from(base64, 'base64');
}

// An .ico is a small directory of images; each entry here is a whole PNG file.
function icoFrom(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pngs.map(({ png }) => png)]);
}

// Never leave a hung Electron behind if drawing fails.
setTimeout(() => { console.error('Timed out making icons'); app.exit(1); }, 60000);

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  fs.mkdirSync(ASSETS, { recursive: true });

  const macSvg = iconSvg(100);
  const squareSvg = iconSvg(24);
  fs.writeFileSync(path.join(ASSETS, 'icon.svg'), macSvg);

  // macOS: an .iconset folder of fixed sizes, packed by iconutil.
  const iconset = fs.mkdtempSync(path.join(os.tmpdir(), 'seshd-')) + '/icon.iconset';
  fs.mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    fs.writeFileSync(path.join(iconset, `icon_${size}x${size}.png`), await render(window, macSvg, size));
    fs.writeFileSync(path.join(iconset, `icon_${size}x${size}@2x.png`), await render(window, macSvg, size * 2));
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(ASSETS, 'icon.icns')]);

  // Windows and Linux.
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoImages = [];
  for (const size of icoSizes) icoImages.push({ size, png: await render(window, squareSvg, size) });
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), icoFrom(icoImages));
  fs.writeFileSync(path.join(ASSETS, 'icon.png'), await render(window, squareSvg, 512));

  console.log('Wrote assets/icon.svg, icon.icns, icon.ico and icon.png');
  app.exit(0);
});
