// Builds index.html for GitHub Pages from the schedule app source.
// Usage: node tools/build.js <path to nrv-weekly-schedule.html>
// The page holds no schedule data: everything is read from Firebase after sign-in.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = process.argv[2];
if (!src) { console.error('Give the path to nrv-weekly-schedule.html'); process.exit(1); }
let html = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
// the Claude artifact manifest means nothing outside Claude
html = html.replace(/<script type="application\/json" id="claude-artifacts-manifest">[^<]*<\/script>\n/, '');
if (/NRV_DATA/.test(html)) { console.error('Source contains built-in data; refusing to build.'); process.exit(1); }
const V = '13.5.1';
const shell = fs.readFileSync(path.join(root, 'src', 'firebase-shell.js'), 'utf8');
const inject = '<head>\n' +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-app-compat.js"></script>\n` +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-auth-compat.js"></script>\n` +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-firestore-compat.js"></script>\n` +
  '<script>\n' + shell + '\n</script>';
const i = html.indexOf('<head>');
if (i < 0) { console.error('No <head> in source'); process.exit(1); }
html = html.slice(0, i) + inject + html.slice(i + 6);
fs.writeFileSync(path.join(root, 'index.html'), html);
console.log('index.html', html.length, 'chars');
