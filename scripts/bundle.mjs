import fs from 'node:fs';
import path from 'node:path';

const uiHtml = fs.readFileSync('ui/index.html', 'utf8');
const uiCss = fs.readFileSync('ui/index.css', 'utf8');
const uiJs = fs.readFileSync('ui/index.js', 'utf8');
const uiRtc = fs.readFileSync('ui/rtc.js', 'utf8');
const portraits = Array.from({ length: 4 }, (_, i) => fs.readFileSync('ui/portrait-' + i + '.jpg'));
const welcome = fs.readFileSync('ui/welcome-roommates.jpg');

const workerCode = [
  fs.readFileSync('worker/firebase.js', 'utf8'),
  fs.readFileSync('worker/firebase-routes.js', 'utf8'),
  fs.readFileSync('worker/index.js', 'utf8'),
].join('\n');

// 1. Cloudflare Worker bundle (dist/server/index.js)
const entries = [
  'const UI_HTML=' + JSON.stringify(uiHtml) + ';',
  'const UI_CSS=' + JSON.stringify(uiCss) + ';',
  'const UI_JS=' + JSON.stringify(uiJs) + ';',
  'const UI_RTC=' + JSON.stringify(uiRtc) + ';',
];
fs.writeFileSync(
  'dist/server/index.js',
  entries.join('\n') +
    '\nconst PORTRAITS=' + JSON.stringify(portraits.map(b => b.toString('base64'))) + ';\n' +
    'const WELCOME_IMAGE=' + JSON.stringify(welcome.toString('base64')) + ';\n' +
    workerCode
);

// 2. Vercel static output (public/) and slim serverless worker module (api/_worker.mjs)
fs.rmSync('public', { recursive: true, force: true });
fs.mkdirSync('public', { recursive: true });
fs.writeFileSync(path.join('public', 'index.html'), uiHtml);
fs.writeFileSync(path.join('public', 'app.css'), uiCss);
fs.writeFileSync(path.join('public', 'app.js'), uiJs);
fs.writeFileSync(path.join('public', 'rtc.js'), uiRtc);
fs.writeFileSync(path.join('public', 'welcome-roommates.jpg'), welcome);
portraits.forEach((buf, i) => fs.writeFileSync(path.join('public', `portrait-${i}.jpg`), buf));

fs.mkdirSync('api', { recursive: true });
fs.writeFileSync(
  path.join('api', '_worker.mjs'),
  "const UI_HTML='',UI_CSS='',UI_JS='',UI_RTC='',PORTRAITS=[],WELCOME_IMAGE='';\n" + workerCode
);
