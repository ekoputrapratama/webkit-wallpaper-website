// One-time cleanup: removes email addresses from public data in Firestore.
//
// Profiles in `users` used to store the user's email, and themes or comments
// could carry an email as their author name. All of these are publicly readable.
// This script deletes the `email` field from every profile, and replaces an
// author name that is that user's email with their display name.
//
// Run it with a service account key for the Firebase project:
//
//   npm install
//   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\path\to\service-account.json"   # PowerShell
//   node scripts/remove-profile-emails.mjs            # shows what would change
//   node scripts/remove-profile-emails.mjs --apply    # makes the changes
//
// Options: --database <id> (default: webkit-wallpaper, as in firebase.json).

import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dbIndex = args.indexOf("--database");
const databaseId = dbIndex >= 0 ? args[dbIndex + 1] : "webkit-wallpaper";

const app = initializeApp({ credential: applicationDefault() });
const db = getFirestore(app, databaseId);

const users = await db.collection("users").get();
const emailOf = new Map();
const nameOf = new Map();
for (const doc of users.docs) {
  const data = doc.data();
  if (typeof data.email === "string" && data.email) emailOf.set(doc.id, data.email.toLowerCase());
  nameOf.set(doc.id, data.displayName || "Anonymous");
}

const changes = [];
for (const doc of users.docs) {
  if ("email" in doc.data()) {
    changes.push({ ref: doc.ref, update: { email: FieldValue.delete() }, what: `profile ${doc.id}: remove email` });
  }
}

// Themes and comments whose author name is the poster's email address.
const isTheirEmail = (uid, author) =>
  typeof author === "string" && author.includes("@") && emailOf.get(uid) === author.toLowerCase();

for (const doc of (await db.collection("wallpapers").get()).docs) {
  const { uid, author } = doc.data();
  if (isTheirEmail(uid, author)) {
    changes.push({ ref: doc.ref, update: { author: nameOf.get(uid) }, what: `theme ${doc.id}: author -> ${nameOf.get(uid)}` });
  }
}
for (const doc of (await db.collectionGroup("comments").get()).docs) {
  const { uid, author } = doc.data();
  if (isTheirEmail(uid, author)) {
    changes.push({ ref: doc.ref, update: { author: nameOf.get(uid) }, what: `comment ${doc.ref.path}: author -> ${nameOf.get(uid)}` });
  }
}

for (const c of changes) console.log(c.what);
console.log(`${changes.length} change(s) in database ${databaseId}.`);

if (!apply) {
  console.log("Nothing was changed. Run again with --apply to make these changes.");
  process.exit(0);
}

for (let i = 0; i < changes.length; i += 400) {
  const batch = db.batch();
  for (const c of changes.slice(i, i + 400)) batch.update(c.ref, c.update);
  await batch.commit();
}
console.log("Done.");
