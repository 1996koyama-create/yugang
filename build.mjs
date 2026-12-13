import { build } from 'esbuild';
import fs from 'fs';
import crypto from 'crypto';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'esm', target: ['es2020', 'safari15'], write: false, legalComments: 'none' });
const js = r.outputFiles[0].text;
const ver = crypto.createHash('sha1').update(js + fs.readFileSync('src/index.html')).digest('hex').slice(0, 10);
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/app.js', js);
const html = fs.readFileSync('src/index.html', 'utf8');
fs.writeFileSync('docs/index.html', html.replace('<!--APP-->', `<script type="module" src="app.js?v=${ver}"></script>`));
fs.writeFileSync('docs/sw.js', fs.readFileSync('src/sw.js', 'utf8').replace('__VERSION__', ver));
fs.copyFileSync('src/manifest.webmanifest', 'docs/manifest.webmanifest');
// 单文件预览版（给 artifact 用）
fs.mkdirSync('preview', { recursive: true });
fs.writeFileSync('preview/index.html', html.replace(/<link rel="manifest"[^>]*>\n|<link rel="(icon|apple-touch-icon)"[^>]*>\n/g, '').replace('<!--APP-->', () => `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>`));
console.log('built', ver, (js.length / 1024).toFixed(0) + 'KB');
