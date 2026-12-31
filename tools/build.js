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
const live = fs.readFileSync(path.join(root, 'src', 'live-link.js'), 'utf8').replace(/\r\n/g, '\n');// private read-only link for Claude
const inject = '<head>\n' +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-app-compat.js"></script>\n` +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-auth-compat.js"></script>\n` +
  `<script src="https://www.gstatic.com/firebasejs/${V}/firebase-firestore-compat.js"></script>\n` +
  '<script>\n' + shell + '\n</script>\n<script>\n' + live + '\n</script>';
// The app's code sits inside a { } block, so the sign-in layer cannot see its names. Hand it the few it needs:
// the app state (read-only mode for viewers), the formatters (names and times in History) and the restore hook
// (one History entry per backup import).
const BOOT = '\nboot();\n}\n</script>';
if (html.split(BOOT).length !== 2) { console.error('Could not find the end of the app script'); process.exit(1); }
html = html.replace(BOOT, '\nwindow.__nrv={get S(){return S},fmtT,GM,DAYF,day:d=>dayData(d),spare:d=>spareUnits(d),getRestore:()=>restoreBackup,setRestore:f=>{restoreBackup=f}};' + BOOT);
// The planner (src/planner.js) goes into the page itself, so the page and its planner are always the same version.
const PLAN_TAG = '<script src="../MasterSchedule.github.io/src/planner.js" data-planner></script>';
if (html.split(PLAN_TAG).length !== 2) { console.error('Could not find the planner script tag'); process.exit(1); }
const planner = fs.readFileSync(path.join(root, 'src', 'planner.js'), 'utf8').replace(/\r\n/g, '\n');
html = html.replace(PLAN_TAG, () => '<script>\n' + planner + '\n</script>');
const i = html.indexOf('<head>');
if (i < 0) { console.error('No <head> in source'); process.exit(1); }
html = html.slice(0, i) + inject + html.slice(i + 6);
// An id for this build, in the page and in version.txt: open copies reload when the two differ (Auto update, firebase-shell.js)
const id = require('crypto').createHash('sha256').update(html).digest('hex').slice(0, 12);
html = html.replace('<head>\n', () => `<head>\n<meta name="build" content="${id}">\n`);
fs.writeFileSync(path.join(root, 'version.txt'), id + '\n');
fs.writeFileSync(path.join(root, 'index.html'), html);
console.log('index.html', html.length, 'chars');
