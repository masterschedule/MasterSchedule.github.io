// Runs the planner (src/planner.js) on a PC, from a backup file, without touching the live schedule.
// Usage:  node tools/plan.js "<Master Schedule backup ….json>" [first week Sunday, e.g. 2026-12-20] [number of weeks]
// The backup is the file Export Backup saves (Roster, Units, Settings). Nothing is written anywhere.
const fs = require('fs'), path = require('path');
const P = require(path.join(__dirname, '..', 'src', 'planner.js'));
const [file, start, count] = process.argv.slice(2);
if (!file) { console.error('Usage: node tools/plan.js "<backup.json>" [2026-12-20] [weeks]'); process.exit(1); }
const b = JSON.parse(fs.readFileSync(file, 'utf8'));
const people = Object.entries(b.people || {}).map(([id, p]) => ({ ...p, id }));
const units = Object.entries(b.units || {}).map(([id, u]) => ({ ...u, unit: String(u.unit ?? id), id }));
const cfg = b.config || {};
const cal = Object.entries(b.cal || {}).map(([id, e]) => ({ ...e, id }));// time off from the Calendar tab
const X = P.make({ people, units, cfg, cal });
let w = start ? P.parse(start) : P.addD(P.sunOf(new Date()), 7);
w = P.sunOf(w);
const n = Math.max(1, Math.min(12, Number(count) || 1));

const rules = (Array.isArray(cfg.frules) ? cfg.frules : []).map(x => X.ruleText(x) || '(skipped: names something that is gone)');
console.log(`Roster ${people.filter(p => p.active !== false).length} people · Units ${units.length} trucks · added rules ${rules.length}`);
rules.forEach(t => console.log('  rule: ' + t));
const off = X.stdCfg().off;
if (off.length) console.log('  standing rules switched off: ' + off.join(', '));

const pad = (s, k) => String(s).padEnd(k).slice(0, k);
for (let i = 0; i < n; i++, w = P.addD(w, 7)) {
  const week = P.ymd(w), R = X.base(week), D = X.planDays(R, { week });
  const rows = D.all.sort((a, c) => (a.p.kind === 'dispatcher') - (c.p.kind === 'dispatcher') || String(a.p.name).localeCompare(c.p.name));
  console.log(`\nWeek of ${week} (${P.wkType(week, cfg) ? 'W2' : 'W1'})`);
  console.log(pad('Name', 24) + pad('Start', 7) + P.DAYS.map(d => pad(d, 11)).join('') + 'Days');
  for (const r of rows) {
    const cells = r.cells.map(c => c.st !== 'W' ? (c.st === 'R' ? 'off*' : '-') : c.role === 'dispatch' ? 'DISP' : (P.GM[c.grp] ? P.GM[c.grp].s : '?') + (c.u ? ' ' + c.u : ' NO TRUCK'));
    const note = [r.moved.length ? 'moved ' + r.moved.map(([a, c]) => P.DAYS[a] + '>' + P.DAYS[c]).join(',') : '', r.short.length ? 'short ' + r.short.map(x => P.DAYS[x]).join(',') : ''].filter(Boolean).join(' ');
    console.log(pad(r.p.name, 24) + pad(P.fmtT(r.start), 7) + cells.map(c => pad(c, 11)).join('') + r.work.filter(Boolean).length + '/' + r.days + (note ? '  ' + note : ''));
  }
  console.log('off* = asked off (Roster).');
}
