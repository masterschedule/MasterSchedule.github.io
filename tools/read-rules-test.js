// Checks the rules-in-words reader (src/planner.js, readRule) on a made-up roster. Run: node tools/read-rules-test.js
const P = require('../src/planner.js');
const people = [
  { id: 'a', name: 'Sam Carter', kind: 'driver', cls: 'AZ', shift: 'AM', agency: 'NRV' },
  { id: 'b', name: 'Sam Patel', kind: 'driver', cls: 'DZ', shift: 'AM', agency: 'MLD' },
  { id: 'c', name: 'Lee To', kind: 'driver', cls: 'BOTH', shift: 'NT', agency: 'GS' },
  { id: 'd', name: 'Jean-Luc Moreau', kind: 'driver', cls: 'AZ', shift: 'PM', agency: 'NRV' },
  { id: 'e', name: 'Priya Nair', kind: 'dispatcher', cls: '', shift: 'AM', agency: 'NRV' },
  { id: 'f', name: 'Omar Haddad', kind: 'driver', cls: 'DZ', shift: 'AM', agency: 'ONSTAFF', active: false },
  { id: 'g', name: 'Omar Siddiqui', kind: 'driver', cls: 'AZ', shift: 'NT', agency: 'MLD' }
];
const units = ['203', '204', '180', '812', 'OWN'].map(u => ({ unit: u, type: u === '812' ? 'S' : 'T', depot: 'KEL' }));
const X = P.make({ people, units, cfg: {} });
// [what is typed, what the planner should read (its own words), or ['error', words the error must contain]]
const cases = [
  ['Sam Carter never works Fridays', 'Sam Carter never works on Fridays'],
  ['carter is off on fridays and saturdays', 'Sam Carter never works on Fridays and Saturdays'],
  ["Sam Carter's days off are Sundays", 'Sam Carter never works on Sundays'],
  ['Sam never works Fridays', ['error', 'Sam Carter or Sam Patel']],
  ['Jean-Luc only works Monday to Wednesday', 'Jean-Luc Moreau works only on Mondays, Tuesdays and Wednesdays'],
  ['Moreau works weekdays only', 'Jean-Luc Moreau works only on Monday to Friday'],
  ['Lee To works every day except Sunday', 'Lee To never works on Sundays'],
  ['Omar never works weekends', 'Omar Siddiqui never works on weekends'],
  ['Patel and Siddiqui never work Sundays', 'Sam Patel, Omar Siddiqui never work on Sundays'],
  ['Night drivers work at most 3 days in a row', 'Night drivers work at most 3 days in a row'],
  ['Night AZ drivers max 4 days a week', 'Night AZ drivers work at most 4 days a week'],
  ['MLD drivers never work in Provincial', 'Drivers from MLD never work in Provincial'],
  ['Everyone from GS never works Sundays', 'Everyone from GS never works on Sundays'],
  ['MLD never works Sundays', 'Everyone from MLD never works on Sundays'],
  ['AZ/DZ drivers no more than five days per week', 'AZ/DZ drivers work at most 5 days a week'],
  ['Sam Carter only 4 days a week', 'Sam Carter works at most 4 days a week'],
  ['Sam Patel always works in Kelfield DSD', 'Sam Patel always works in Kelfield DSD'],
  ['Keep Sam Patel out of Provincial', 'Sam Patel never works in Provincial'],
  ['Moreau never works at Provincial or Zenway', ['rules', 2]],
  ['Sam Carter always starts at 7am', 'Sam Carter always starts at 7 AM'],
  ['Moreau starts at 2', 'Jean-Luc Moreau always starts at 2 PM'],
  ['Siddiqui start time 18:30', 'Omar Siddiqui always starts at 6:30 PM'],
  ['Sam Carter always drives truck 203', 'Sam Carter always drives truck 203'],
  ['Give unit 180 to Moreau', 'Jean-Luc Moreau always drives truck 180'],
  ['Lee To drives 204', 'Lee To always drives truck 204'],
  ['Sam Carter drives truck 999', ['error', 'no truck 999']],
  ['Kelfield DSD needs at least 3 DZ drivers on Mondays', 'Kelfield DSD needs at least 3 DZ drivers on Mondays'],
  ['At least 2 AZ drivers in Zenway Night AZ every day', 'Zenway Night AZ needs at least 2 AZ drivers on every day'],
  ['Fortinos takes no more than 8 AZ drivers', 'Kelfield Fortinos takes at most 8 AZ drivers on every day'],
  ['Zenway Morning DZ needs 5 drivers on weekdays', 'Zenway Morning DZ needs at least 5 DZ drivers on Monday to Friday'],
  ['Fortinos needs 2 DZ drivers', ['error', 'only takes AZ']],
  ['Kelfield needs at least 3 drivers', ['error', 'Which group at Kelfield']],
  ['Kelfield DSD starts between 6 AM and 8 PM', 'Drivers in Kelfield DSD start between 6 AM and 8 PM'],
  ['DSD start window 6 to 20', 'Drivers in Kelfield DSD start between 6 AM and 8 PM'],
  ['Zenway night desk needs 2 dispatchers', '2 dispatchers on Zenway night dispatch every day'],
  ['No dispatcher on the Kelfield desk', '0 dispatchers on Kelfield dispatch every day'],
  ['Priya never works Saturdays', 'Priya Nair never works on Saturdays'],
  ['Dispatchers never work Sundays', 'Dispatchers never work on Sundays'],
  ['Omar Haddad never works Fridays', 'Omar Haddad never works on Fridays'],
  ['Jonh never works Fridays', ['error', 'could not find “Jonh”']],
  ['Sam Carter and Lee To never work together', ['error', 'not a kind of rule']],
  ['Sam Carter works Mondays', ['error', 'Say “only” or “never”']],
  ['Sam Carter is on vacation next week', ['error', 'View Schedule']],
  ['Sam Carter never drives 203', ['error', 'off a truck']],
  ['Zenway Morning DZ needs 1 straight truck with 12 pallets', ['error', 'Truck size rules']],
  ['Zenway Night AZ drivers never work Sundays', ['error', 'by the group they work in']],
  ['never works Fridays', ['error', 'Say who']],
  ['', ['error', 'Type a rule']]
];
let bad = 0;
for (const [txt, want] of cases) {
  const r = X.readRule(txt);
  let ok;
  if (Array.isArray(want) && want[0] === 'error') ok = !!r.err && r.err.includes(want[1]);
  else if (Array.isArray(want) && want[0] === 'rules') ok = !r.err && r.rules.length === want[1];
  else ok = !r.err && r.texts.length === 1 && r.texts[0] === want;
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + JSON.stringify(txt) + '\n      ' + (r.err ? 'error: ' + r.err : r.texts.join(' | ')));
}
console.log(bad ? `\n${bad} of ${cases.length} failed` : `\nAll ${cases.length} passed`);
process.exit(bad ? 1 : 0);
