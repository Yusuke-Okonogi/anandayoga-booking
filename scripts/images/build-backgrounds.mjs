// Builds the lightweight copies of the full-page background photo used by the
// top page and /program (CSS backgrounds cannot go through next/image).
//
//   node scripts/images/build-backgrounds.mjs
//   -> public/img/opt/bg_main2-1920.{avif,webp,jpg}
//
// The source stays untouched (public/img/bg_main2.jpg, 2048x2730). The photo is
// shown with `background-size: cover` beside the 480px column, so 1920px wide is
// enough for a 1920x1080 screen; phones (<= 480px) do not load it at all (the
// column covers the whole screen, see .site-bg in app/globals.css).
// Output is deterministic for a given sharp version; commit the generated files.
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';

const SRC = 'public/img/bg_main2.jpg';
const OUT = 'public/img/opt';
const WIDTH = 1920;
mkdirSync(OUT, { recursive: true });

const resized = () => sharp(SRC).rotate().resize({ width: WIDTH, withoutEnlargement: true });
const jobs = [
  ['avif', (s) => s.avif({ quality: 50, effort: 6 })],
  ['webp', (s) => s.webp({ quality: 72, effort: 6 })],
  ['jpg', (s) => s.jpeg({ quality: 76, mozjpeg: true, progressive: true })],
];
for (const [ext, encode] of jobs) {
  const file = `${OUT}/bg_main2-${WIDTH}.${ext}`;
  await encode(resized()).toFile(file);
  console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
}
console.log(`source ${SRC}  ${Math.round(statSync(SRC).size / 1024)} KB`);
