// One-off copy from Firebase to Supabase for webkit-wallpaper-website and
// webwallpaper-theme-studio. It only READS from Firebase and never changes or
// deletes anything there. It is safe to run more than once: rows are upserted
// by id and files are overwritten in place.
//
//   node migrate.mjs --dry-run            # count what would be copied
//   node migrate.mjs                      # users, then data, then files
//   node migrate.mjs --step users|data|files
//
// Settings come from environment variables; see .env.example.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createClient } from '@supabase/supabase-js';

// Read .env next to this script, so it works from any folder.
const ENV_FILE = new URL('./.env', import.meta.url);
if (fs.existsSync(ENV_FILE)) {
  if (typeof process.loadEnvFile !== 'function') {
    throw new Error('Node.js 20.12 or newer is needed to read .env (or run: node --env-file=.env migrate.mjs)');
  }
  process.loadEnvFile(ENV_FILE);
}
// A relative service account path is taken from this script's folder.
const gac = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (gac && !path.isAbsolute(gac)) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = fileURLToPath(new URL(gac, import.meta.url));
}

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const stepArg = args.includes('--step') ? args[args.indexOf('--step') + 1] : 'all';
const STEPS = stepArg === 'all' ? ['users', 'data', 'files'] : [stepArg];

function env(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing environment variable ${name} (see .env.example)`);
  }
  return v;
}

const FIREBASE_BUCKET = env('FIREBASE_STORAGE_BUCKET');
const WEBSITE_DB = env('FIRESTORE_DATABASE_ID', 'webkit-wallpaper');
const STUDIO_DB = env('STUDIO_FIRESTORE_DATABASE_ID', '');
const SUPABASE_URL = env('SUPABASE_URL');
const SUPABASE_SECRET_KEY = env('SUPABASE_SECRET_KEY');
const UID_MAP_FILE = new URL('./uid-map.json', import.meta.url);

const fbApp = initializeApp({
  credential: process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))
    : applicationDefault(),
  storageBucket: FIREBASE_BUCKET,
});
const fbAuth = getAuth(fbApp);
const websiteDb = getFirestore(fbApp, WEBSITE_DB);
const studioDb = STUDIO_DB ? getFirestore(fbApp, STUDIO_DB) : getFirestore(fbApp);
const fbBucket = getStorage(fbApp).bucket(FIREBASE_BUCKET);

const sb = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Firebase uid -> Supabase user id, kept on disk so reruns line up.
const uidMap = fs.existsSync(UID_MAP_FILE) ? JSON.parse(fs.readFileSync(UID_MAP_FILE, 'utf8')) : {};
function saveUidMap() {
  if (!DRY) fs.writeFileSync(UID_MAP_FILE, JSON.stringify(uidMap, null, 2));
}

const log = (...a) => console.log(...a);
const clamp = (s, max) => String(s ?? '').slice(0, max);
const iso = (t) => {
  if (!t) return null;
  if (typeof t.toDate === 'function') return t.toDate().toISOString();
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

async function upsertRows(table, rows, onConflict, opts = {}) {
  if (DRY || rows.length === 0) return;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 500), { onConflict, ...opts });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

// ---------------------------------------------------------------- files map

// Old Firebase Storage path -> { bucket, path } in Supabase, or null to skip.
function mapStoragePath(p) {
  const parts = p.split('/');
  const [top, owner, ...rest] = parts;
  if (!rest.length) return null;
  if (top === 'themes') {
    const uid = uidMap[owner];
    return uid ? { bucket: 'themes', path: [uid, ...rest].join('/') } : null;
  }
  if (top === 'users') {
    const uid = uidMap[owner];
    return uid ? { bucket: 'avatars', path: [uid, ...rest].join('/') } : null;
  }
  if (top === 'projects') return { bucket: 'studio', path: p };
  return null; // uploads/ holds temporary raw videos; not copied.
}

function firebasePathFromUrl(url) {
  const m = /\/v0\/b\/[^/]+\/o\/([^?]+)/.exec(url || '');
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

// Rewrites a Firebase download URL to the public Supabase URL of the copied file.
function rewriteUrl(url) {
  const p = firebasePathFromUrl(url);
  if (!p) return url || '';
  const mapped = mapStoragePath(p);
  if (!mapped || mapped.bucket === 'studio') return url;
  return sb.storage.from(mapped.bucket).getPublicUrl(mapped.path).data.publicUrl;
}

// -------------------------------------------------------------------- users

async function existingSupabaseUsersByEmail() {
  const byEmail = new Map();
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) if (u.email) byEmail.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) break;
  }
  return byEmail;
}

async function migrateUsers() {
  log('\n== Users ==');
  const existing = DRY ? new Map() : await existingSupabaseUsersByEmail();
  let created = 0;
  let linked = 0;
  let skipped = 0;
  let token;
  do {
    const page = await fbAuth.listUsers(1000, token);
    for (const u of page.users) {
      if (!u.email) {
        skipped++;
        log(`  skip ${u.uid}: no email (cannot sign in to Supabase without one)`);
        continue;
      }
      if (uidMap[u.uid]) continue;
      if (DRY) {
        // Stand-in id so the dry run can count data and files too.
        uidMap[u.uid] = `00000000-0000-4000-8000-${String(created).padStart(12, '0')}`;
        created++;
        continue;
      }
      const email = u.email.toLowerCase();
      let id = existing.get(email);
      if (id) {
        linked++;
      } else {
        // No password is copied: Firebase hashes cannot be checked by Supabase.
        // Email users set a new one with "Forgot password?" once; Google and
        // GitHub users just sign in again and are linked by their email.
        const { data, error } = await sb.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            display_name: u.displayName || email.split('@')[0],
            avatar_url: u.photoURL || undefined,
          },
        });
        if (error) {
          log(`  failed ${email}: ${error.message}`);
          continue;
        }
        id = data.user.id;
        created++;
      }
      uidMap[u.uid] = id;
      const { error: pe } = await sb.from('profiles').update({ firebase_uid: u.uid }).eq('id', id);
      if (pe) log(`  profile link failed for ${email}: ${pe.message}`);
    }
    token = page.pageToken;
    saveUidMap();
  } while (token);
  log(`  created ${created}, linked to existing ${linked}, skipped ${skipped}`);
}

// --------------------------------------------------------------------- data

async function migrateData() {
  log('\n== Data ==');

  // Profiles: website "users" collection.
  const usersSnap = await websiteDb.collection('users').get();
  let profiles = 0;
  for (const doc of usersSnap.docs) {
    const id = uidMap[doc.id];
    if (!id) continue;
    const d = doc.data();
    const patch = {
      display_name: clamp(d.displayName || d.email?.split('@')[0] || '', 100),
      bio: clamp(d.bio || '', 1000),
      photo_url: rewriteUrl(d.photoURL || ''),
    };
    profiles++;
    if (!DRY) {
      const { error } = await sb.from('profiles').update(patch).eq('id', id);
      if (error) log(`  profile ${doc.id}: ${error.message}`);
    }
  }
  log(`  profiles: ${profiles}`);

  // Themes: website "wallpapers" collection. Ids are kept, so /theme/:id
  // links keep working. Likes are counted by a trigger as they are inserted.
  const themesSnap = await websiteDb.collection('wallpapers').get();
  const themeRows = [];
  const themeIds = new Set();
  for (const doc of themesSnap.docs) {
    const d = doc.data();
    const userId = uidMap[d.uid];
    if (!userId) {
      log(`  skip theme ${doc.id}: owner ${d.uid} has no Supabase account`);
      continue;
    }
    themeIds.add(doc.id);
    themeRows.push({
      id: doc.id,
      user_id: userId,
      name: clamp(d.name || 'Untitled', 100) || 'Untitled',
      description: clamp(d.description || '', 1000),
      author: clamp(d.author || 'Unknown', 100) || 'Unknown',
      thumbnail_url: rewriteUrl(d.thumbnail_url),
      wallpaper_url: rewriteUrl(d.wallpaper_url),
      type: 'theme',
      tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 20) : [],
      donation_url: String(d.donation_url || ''),
      donation_label: String(d.donation_label || ''),
      downloads: Math.max(0, Number(d.downloads) || 0),
      created_at: iso(d.created_at) || new Date().toISOString(),
      updated_at: iso(d.updated_at),
    });
  }
  await upsertRows('themes', themeRows, 'id');
  log(`  themes: ${themeRows.length}`);

  // Likes.
  const likesSnap = await websiteDb.collection('likes').get();
  const likeRows = [];
  for (const doc of likesSnap.docs) {
    const d = doc.data();
    const userId = uidMap[d.uid];
    if (!userId || !themeIds.has(d.themeId)) continue;
    likeRows.push({ theme_id: d.themeId, user_id: userId, created_at: iso(d.created_at) || new Date().toISOString() });
  }
  await upsertRows('likes', likeRows, 'theme_id,user_id', { ignoreDuplicates: true });
  log(`  likes: ${likeRows.length}`);

  // Comments: wallpapers/{id}/comments sub-collections.
  const commentRows = [];
  for (const themeId of themeIds) {
    const snap = await websiteDb.collection('wallpapers').doc(themeId).collection('comments').get();
    for (const doc of snap.docs) {
      const d = doc.data();
      const userId = uidMap[d.uid];
      const text = clamp(d.text, 2000);
      if (!userId || !text.trim()) continue;
      commentRows.push({
        id: doc.id,
        theme_id: themeId,
        user_id: userId,
        author: clamp(d.author || 'Unknown', 100) || 'Unknown',
        text,
        avatar_url: rewriteUrl(d.avatarURL || ''),
        created_at: iso(d.created_at) || new Date().toISOString(),
      });
    }
  }
  await upsertRows('comments', commentRows, 'id');
  log(`  comments: ${commentRows.length}`);

  // Theme-studio projects.
  const projSnap = await studioDb.collection('projects').get();
  const projectRows = [];
  for (const doc of projSnap.docs) {
    const d = doc.data();
    const userId = uidMap[d.uid];
    if (!userId) {
      log(`  skip project ${doc.id}: owner ${d.uid} has no Supabase account`);
      continue;
    }
    const files = {};
    if (d.files && typeof d.files === 'object') {
      for (const [k, v] of Object.entries(d.files)) if (typeof v === 'string') files[k] = v;
    }
    projectRows.push({
      id: doc.id,
      user_id: userId,
      type: d.type === 'video' ? 'video' : 'html',
      name: String(d.name || doc.id),
      description: String(d.description || ''),
      author: String(d.author || ''),
      version: String(d.version || '1.0'),
      thumbnail: String(d.thumbnail || ''),
      entry: String(d.entry || 'index.html'),
      video: d.video ? String(d.video) : null,
      published_theme_id: d.publishedThemeId && themeIds.has(String(d.publishedThemeId)) ? String(d.publishedThemeId) : null,
      files,
      updated_at: iso(d.updatedAt) || new Date().toISOString(),
    });
  }
  await upsertRows('projects', projectRows, 'id');
  log(`  studio projects: ${projectRows.length}`);
}

// -------------------------------------------------------------------- files

async function migrateFiles() {
  log('\n== Files ==');
  let files;
  try {
    [files] = await fbBucket.getFiles();
  } catch (e) {
    if (e.code === 402 || e.code === 403) {
      throw new Error(
        `Firebase Storage refused access (${e.code}). Spark-plan projects can no longer read ` +
          'their Cloud Storage buckets; the project has to be on the Blaze plan to copy the files. ' +
          `Original error: ${e.message}`,
      );
    }
    throw e;
  }
  let copied = 0;
  let skipped = 0;
  let failed = 0;
  for (const f of files) {
    if (f.name.endsWith('/')) continue;
    const mapped = mapStoragePath(f.name);
    if (!mapped) {
      skipped++;
      continue;
    }
    if (DRY) {
      copied++;
      continue;
    }
    try {
      const [buf] = await f.download();
      const { error } = await sb.storage.from(mapped.bucket).upload(mapped.path, buf, {
        upsert: true,
        contentType: f.metadata?.contentType || 'application/octet-stream',
        cacheControl: '31536000',
      });
      if (error) throw error;
      copied++;
      if (copied % 50 === 0) log(`  ${copied} files copied…`);
    } catch (e) {
      failed++;
      log(`  failed ${f.name} -> ${mapped.bucket}/${mapped.path}: ${e.message}`);
    }
  }
  log(`  copied ${copied}, skipped ${skipped}, failed ${failed}`);
}

// --------------------------------------------------------------------- main

log(DRY ? 'Dry run: nothing is written to Supabase.' : 'Copying to Supabase. Firebase is only read.');
for (const step of STEPS) {
  if (step === 'users') await migrateUsers();
  else if (step === 'data') await migrateData();
  else if (step === 'files') await migrateFiles();
  else throw new Error(`Unknown step ${step}`);
}
log('\nDone.');
