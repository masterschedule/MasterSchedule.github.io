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
const X = P.make({ people, units, cfg: {}, now: () => '2026-12-17 09:00' });// dates are read from Dec 17, 2026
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
  ['At least 2 AZ drivers in Zenway Night AZ every day', 'Zenway Night AZ needs at least 2 AZ drivers every day'],
  ['Fortinos takes no more than 8 AZ drivers', 'Kelfield Fortinos takes at most 8 AZ drivers every day'],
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
  ['Sam Carter and Lee To never work together', 'Sam Carter and Lee To never work on the same day'],
  ['Sam Carter works Mondays', 'Sam Carter always works on Mondays'],
  ['Sam Carter is on vacation next week', ['error', 'View Schedule']],
  ['Sam Carter never drives 203', 'Sam Carter never drives truck 203'],
  ['Zenway Morning DZ needs 1 straight truck with 12 pallets', ['error', 'Truck size rules']],
  ['Zenway Night AZ drivers never work Sundays', 'Drivers in Zenway Night AZ never work on Sundays'],
  // always works these days
  ['Sam Carter always works Mondays', 'Sam Carter always works on Mondays'],
  ['Moreau must work Tuesdays and Thursdays', 'Jean-Luc Moreau always works on Tuesdays and Thursdays'],
  // never on the same day, or on the same days
  ['Keep Patel and Siddiqui apart', 'Sam Patel and Omar Siddiqui never work on the same day'],
  ['Sam Carter works the same days as Moreau', 'Sam Carter and Jean-Luc Moreau work on the same days where they can'],
  ['Lee To is off when Siddiqui works', 'Lee To and Omar Siddiqui never work on the same day'],
  ['Sam Carter, Lee To and Moreau never work the same day', 'Sam Carter, Lee To and Jean-Luc Moreau never work on the same day'],
  ['Sam Carter and Lee To never drive the same truck', ['error', 'sharing a truck']],
  ['Sam Carter never works the same day', ['error', 'Name two or more']],
  // everyone in a group or depot
  ['Provincial drivers max 4 days a week', 'Drivers in Provincial work at most 4 days a week'],
  ['Everyone at Kelfield never works Sundays', 'Everyone in Kelfield never works on Sundays'],
  ['Drivers who work in Kelfield DSD never work Saturdays', 'Drivers in Kelfield DSD never work on Saturdays'],
  ['MLD drivers in Zenway never work Sundays', 'Drivers in Zenway from MLD never work on Sundays'],
  // start time limits
  ['Sam Carter never starts before 7', 'Sam Carter never starts before 7 AM'],
  ['Moreau never starts after 3pm', 'Jean-Luc Moreau never starts after 3 PM'],
  ['Sam Patel starts between 6 and 8', 'Sam Patel starts only between 6 AM and 8 AM'],
  ['Siddiqui starts no earlier than 6 pm', 'Omar Siddiqui never starts before 6 PM'],
  ['Lee To starts at 7 at the latest', 'Lee To never starts after 7 AM'],
  ['Sam Carter never starts at 5am', ['error', 'never before']],
  // never this truck
  ['Keep Moreau off truck 180', 'Jean-Luc Moreau never drives truck 180'],
  ['Night drivers never use unit 812', 'Night drivers never drive truck 812'],
  ['Sam Carter never drives truck 999', ['error', 'no truck 999']],
  ['Sam Carter always drives 203 and 204', ['error', 'only one truck']],
  // dates
  ['Sam Carter never works Fridays until Jan 31', 'Sam Carter never works on Fridays (until Jan 31, 2027)'],
  ['Moreau works in Provincial from Jan 4 to Jan 15', 'Jean-Luc Moreau always works in Provincial (from Jan 4, 2027 to Jan 15, 2027)'],
  ['Lee To is off Dec 24', 'Lee To is off (on Dec 24, 2026 only)'],
  ['Sam Patel works December 26th', 'Sam Patel works every day (on Dec 26, 2026 only)'],
  ['Night drivers never work Saturdays starting 1/3', 'Night drivers never work on Saturdays (from Jan 3, 2027)'],
  ['Sam Patel never works Mondays for 2 weeks', 'Sam Patel never works on Mondays (from Dec 17, 2026 to Dec 30, 2026)'],
  ['Siddiqui never works Sundays until further notice', 'Omar Siddiqui never works on Sundays'],
  ['Kelfield DSD needs 10 DZ drivers until 2027-02-28', 'Kelfield DSD needs at least 10 DZ drivers every day (until Feb 28, 2027)'],
  ['Sam Carter never works Fridays until Dec 1', ['error', 'already passed']],
  ['Sam Carter is off from Jan 9 to Jan 2', ['error', 'end date comes before']],
  ['Sam Carter never works Fridays until Feb 30', ['error', 'does not exist']],
  // some days only
  ['Moreau works in Provincial on Fridays', 'Jean-Luc Moreau always works in Provincial on Fridays'],
  ['Sam Patel never works in Kelfield DSD on Tuesdays', 'Sam Patel never works in Kelfield DSD on Tuesdays'],
  ['2 dispatchers on the Kelfield desk on Mondays', '2 dispatchers on Kelfield dispatch on Mondays'],
  ['Sam Carter starts at 5am on Fridays', 'Sam Carter always starts at 5 AM on Fridays'],
  ['Sam Carter never starts before 7 on Mondays', ['error', 'some days only']],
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
