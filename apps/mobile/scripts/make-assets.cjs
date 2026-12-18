// Run with Node after replacing the original Ordery PNG.
const path = require('node:path');
const sharp = require(require.resolve('sharp', { paths: [path.resolve(__dirname, '../../web')] }));

const mobile = path.resolve(__dirname, '../assets');
const web = path.resolve(__dirname, '../../web/src');
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

async function generate() {
  const artwork = await sharp(path.join(mobile, 'ordery-source.png'))
    .trim({ threshold: 1 })
    .png()
    .toBuffer();

  // Keep the entire tile proportional. The OS supplies the launcher mask.
  async function write(file, size, inset = 0, opaque = false) {
    const background = opaque ? '#ffffff' : transparent;
    const width = size - inset * 2;
    const image = sharp(artwork).resize(width, width, { fit: 'contain', background });
    if (inset) image.extend({ top: inset, bottom: inset, left: inset, right: inset, background });
    if (opaque) image.flatten({ background });
    await image.png().toFile(file);
  }

  await write(path.join(mobile, 'icon.png'), 1024, 64, true);
  await write(path.join(mobile, 'adaptive-icon.png'), 1024, 246);
  await write(path.join(mobile, 'splash.png'), 1024, 64);
  await write(path.join(mobile, 'logo.png'), 192);
  await write(path.join(web, '../public/ordery.png'), 192);
  await write(path.join(web, 'app/icon.png'), 64);
  await write(path.join(web, 'app/apple-icon.png'), 180, 12, true);
}

generate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
