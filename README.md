# Master Schedule

The NRV driver and dispatcher schedule, served by GitHub Pages at https://masterschedule.github.io/.

- **No schedule data is stored in this repository.** Everything (roster, trucks, weeks, day changes, settings) lives in
  Firebase Cloud Firestore (project `master-schedule-98b9c`) and is read only after sign-in.
- **Sign-in:** each person signs in with their own email address via an emailed link (no password).
- **Live:** a change saved by one person shows on everyone's open page within a second or two.
- **Who can do what:** set by an admin with the **Access** button (admins, editors, viewers, whole email domains).
- **Change log:** every save is stamped with who made it and when, and added to a log shown by the **History** button.
  Log entries can't be edited or deleted.

## Files
| File | What it is |
|---|---|
| `index.html` | The built page (made by `tools/build.js`, do not edit by hand) |
| `src/firebase-shell.js` | Sign-in, the database connection, change log, History and Access panels |
| `firestore.rules` | Firestore security rules (paste into Firebase console â†’ Firestore â†’ Rules, then Publish) |
| `tools/build.js` | `node tools/build.js <path to nrv-weekly-schedule.html>` rebuilds `index.html` |

Never commit backup files (`*.json`): they contain staff names and emails.
