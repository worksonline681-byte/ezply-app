import { mkdir, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import sharp from "sharp";

const res = "android/app/src/main/res";
const BG = "#090C15";
const art = `<rect width="100" height="100" fill="url(#g)"/>
<path d="M0 62Q28 42 52 62T100 56V100H0Z" fill="#fff" opacity=".13"/>
<path d="M0 76Q30 60 58 78T100 72V100H0Z" fill="#fff" opacity=".13"/>
<path d="M37 30L73 50L37 70Z" fill="#fff" stroke="#fff" stroke-width="9" stroke-linejoin="round"/>`;
const svg = (px, shape, scale = 1) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 100 100">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FF4D5A"/><stop offset=".5" stop-color="#8B5CF6"/><stop offset="1" stop-color="#2563EB"/></linearGradient>
<clipPath id="c">${shape === "round" ? '<circle cx="50" cy="50" r="50"/>' : '<rect width="100" height="100" rx="28"/>'}</clipPath></defs>
<g transform="translate(${50 - 50 * scale} ${50 - 50 * scale}) scale(${scale})"><g clip-path="url(#c)">${art}</g></g></svg>`);
const png = (buf, file) => sharp(buf).png().toFile(file);

for (const [name, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const dir = `${res}/mipmap-${name}`;
  await mkdir(dir, { recursive: true });
  await png(svg(48 * k, "square"), `${dir}/ic_launcher.png`);
  await png(svg(48 * k, "round"), `${dir}/ic_launcher_round.png`);
  // Adaptive canvas is 108dp: the logo is scaled so launcher masks don't clip it
  await png(svg(108 * k, "square", 0.56), `${dir}/ic_launcher_foreground.png`);
}

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
await mkdir(`${res}/mipmap-anydpi-v26`, { recursive: true });
for (const n of ["ic_launcher", "ic_launcher_round"]) await writeFile(`${res}/mipmap-anydpi-v26/${n}.xml`, adaptive);
await writeFile(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${BG}</color>
</resources>
`);

// Replace Capacitor's default splash images too
for (const dir of await readdir(res)) {
  const file = `${res}/${dir}/splash.png`;
  if (!existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  const side = Math.round(Math.min(width, height) * 0.3);
  const logo = await sharp(svg(side, "square")).png().toBuffer();
  await sharp({ create: { width, height, channels: 4, background: BG } }).composite([{ input: logo }]).png().toFile(file);
}
console.log("EzPly icons generated");
