import { supabase } from "./supabaseClient";

// Data layer for the site. It used to talk to Firebase (Auth, Firestore, Storage);
// it now talks to Supabase. Function names and the shapes they return are kept the
// same so the components barely had to change.

const THEMES_BUCKET = "themes";
const AVATARS_BUCKET = "avatars";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Error helpers ---

// Turn a Supabase error into an Error with a Firebase-style `code`, so the
// login/register pages keep their friendly messages.
const AUTH_CODE_MAP = {
  invalid_credentials: "auth/invalid-credential",
  user_not_found: "auth/user-not-found",
  email_not_confirmed: "auth/email-not-confirmed",
  user_already_exists: "auth/email-already-in-use",
  email_exists: "auth/email-already-in-use",
  weak_password: "auth/weak-password",
  email_address_invalid: "auth/invalid-email",
  over_request_rate_limit: "auth/too-many-requests",
  over_email_send_rate_limit: "auth/too-many-requests",
};

export function toAuthError(error) {
  const err = new Error(error?.message || "Authentication failed.");
  if (error?.code && AUTH_CODE_MAP[error.code]) {
    err.code = AUTH_CODE_MAP[error.code];
  } else if (error?.name === "AuthRetryableFetchError" || error?.status === 0) {
    err.code = "auth/network-request-failed";
  } else {
    err.code = error?.code ? `auth/${error.code}` : "auth/unknown";
  }
  return err;
}

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// --- Shape mappers (database rows -> the objects the components expect) ---

export function mapUser(user) {
  if (!user) return null;
  const meta = user.user_metadata || {};
  return {
    uid: user.id,
    email: user.email || "",
    displayName: meta.display_name || "",
    photoURL: meta.avatar_url || "",
  };
}

function mapProfile(row) {
  if (!row) return null;
  return {
    id: row.id,
    uid: row.id,
    displayName: row.display_name || "",
    bio: row.bio || "",
    photoURL: row.photo_url || "",
    updated_at: row.updated_at,
  };
}

function mapTheme(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    author: row.author,
    uid: row.user_id,
    thumbnail_url: row.thumbnail_url,
    wallpaper_url: row.wallpaper_url,
    type: row.type,
    tags: row.tags || [],
    donation_url: row.donation_url,
    donation_label: row.donation_label,
    downloads: row.downloads || 0,
    likes: row.likes || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapComment(row) {
  return {
    id: row.id,
    uid: row.user_id,
    author: row.author,
    text: row.text,
    avatarURL: row.avatar_url || "",
    created_at: row.created_at,
  };
}

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function extOf(file, fallback) {
  const parts = (file?.name || "").split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : fallback;
}

// --- Auth ---

export async function register(email, password, displayName) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName || "" },
      emailRedirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  if (error) throw toAuthError(error);
  const user = mapUser(data.user);
  // With "Confirm email" on (the Supabase default) there is no session until the
  // user clicks the link in the confirmation email.
  return { ...user, needsConfirmation: !data.session };
}

export async function login(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw toAuthError(error);
  return mapUser(data.user);
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function sendPasswordReset(email) {
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw toAuthError(error);
}

export async function updatePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw toAuthError(error);
}

export async function updateAuthProfile(displayName, photoURL) {
  const data = {};
  if (displayName !== undefined) data.display_name = displayName;
  if (photoURL !== undefined) data.avatar_url = photoURL;
  if (Object.keys(data).length === 0) return;
  const { error } = await supabase.auth.updateUser({ data });
  if (error) throw error;
}

// Supabase sends a confirmation link before the new address takes effect.
export async function updateAuthEmail(newEmail, currentPassword) {
  const { data: current } = await supabase.auth.getUser();
  const email = current?.user?.email;
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (reauthError) throw toAuthError(reauthError);

  const { error } = await supabase.auth.updateUser(
    { email: newEmail },
    { emailRedirectTo: typeof window !== "undefined" ? `${window.location.origin}/profile` : undefined }
  );
  if (error) throw toAuthError(error);
  return { pendingConfirmation: true };
}

// --- Storage ---

export async function uploadFile(bucket, path, file, { upsert = false } = {}) {
  check(
    await supabase.storage.from(bucket).upload(path, file, {
      upsert,
      contentType: file.type || undefined,
      cacheControl: "3600",
    })
  );
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

// --- Profile ---

// Accepts a Supabase user id, or an old Firebase uid (so /author/<firebase uid>
// links from before the move still work).
export async function getProfile(uid) {
  if (!uid) return null;
  const column = UUID_RE.test(uid) ? "id" : "firebase_uid";
  const row = check(
    await supabase.from("profiles").select("*").eq(column, uid).maybeSingle()
  );
  return mapProfile(row);
}

export async function saveProfile(uid, data) {
  const updates = { updated_at: new Date().toISOString() };
  if (data.displayName !== undefined) updates.display_name = data.displayName;
  if (data.bio !== undefined) updates.bio = data.bio;
  if (data.photoURL !== undefined) updates.photo_url = data.photoURL;
  check(await supabase.from("profiles").update(updates).eq("id", uid));
}

export async function uploadAvatar(uid, file) {
  const path = `${uid}/avatar.${extOf(file, "png")}`;
  const url = await uploadFile(AVATARS_BUCKET, path, file, { upsert: true });
  // Same path on every upload, so bust caches.
  return `${url}?v=${Date.now()}`;
}

// --- Themes ---

export async function submitTheme(data, { thumbnailFile, wallpaperFile, uid }) {
  const folder = `${uid}/${slugify(data.name)}-${Date.now()}`;
  let thumbnailUrl = "";
  let wallpaperUrl = "";

  if (thumbnailFile) {
    thumbnailUrl = await uploadFile(
      THEMES_BUCKET,
      `${folder}/thumbnail.${extOf(thumbnailFile, "webp")}`,
      thumbnailFile
    );
  }

  if (wallpaperFile) {
    wallpaperUrl = await uploadFile(THEMES_BUCKET, `${folder}/wallpaper.zip`, wallpaperFile);
  }

  const row = check(
    await supabase
      .from("themes")
      .insert({
        name: data.name,
        description: data.description,
        author: data.author,
        user_id: uid,
        thumbnail_url: thumbnailUrl,
        wallpaper_url: wallpaperUrl,
        type: "theme",
        tags: data.tags,
        donation_url: data.donationUrl || "",
      })
      .select("id")
      .single()
  );
  return row.id;
}

export async function updateTheme(
  id,
  data,
  { thumbnailFile, wallpaperFile, uid, existingThumbnail, existingWallpaper }
) {
  const updates = {
    name: data.name,
    description: data.description,
    tags: data.tags,
    donation_url: data.donationUrl || "",
    updated_at: new Date().toISOString(),
  };

  const folder = `${uid}/${slugify(data.name)}-${Date.now()}`;

  if (thumbnailFile) {
    updates.thumbnail_url = await uploadFile(
      THEMES_BUCKET,
      `${folder}/thumbnail.${extOf(thumbnailFile, "webp")}`,
      thumbnailFile
    );
  } else if (existingThumbnail !== undefined) {
    updates.thumbnail_url = existingThumbnail;
  }

  if (wallpaperFile) {
    updates.wallpaper_url = await uploadFile(THEMES_BUCKET, `${folder}/wallpaper.zip`, wallpaperFile);
  } else if (existingWallpaper !== undefined) {
    updates.wallpaper_url = existingWallpaper;
  }

  check(await supabase.from("themes").update(updates).eq("id", id));
  return id;
}

export async function fetchThemes() {
  const rows = check(
    await supabase.from("themes").select("*").order("created_at", { ascending: false })
  );
  return rows.map(mapTheme);
}

export async function fetchThemeById(id) {
  const row = check(await supabase.from("themes").select("*").eq("id", id).maybeSingle());
  return mapTheme(row);
}

export async function fetchThemesByUser(uid) {
  const rows = check(
    await supabase
      .from("themes")
      .select("*")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
  );
  return rows.map(mapTheme);
}

export async function deleteTheme(id) {
  check(await supabase.from("themes").delete().eq("id", id));
}

// --- Likes ---
// themes.likes is kept in step by a database trigger on the likes table.

export async function likeTheme(themeId, uid) {
  const { error } = await supabase.from("likes").insert({ theme_id: themeId, user_id: uid });
  if (error) {
    if (error.code === "23505") return false; // already liked
    throw error;
  }
  return true;
}

export async function unlikeTheme(themeId, uid) {
  const rows = check(
    await supabase
      .from("likes")
      .delete()
      .eq("theme_id", themeId)
      .eq("user_id", uid)
      .select("theme_id")
  );
  return rows.length > 0;
}

export async function getLikeCount(themeId) {
  const { count, error } = await supabase
    .from("likes")
    .select("*", { count: "exact", head: true })
    .eq("theme_id", themeId);
  if (error) throw error;
  return count || 0;
}

export async function hasUserLiked(themeId, uid) {
  const row = check(
    await supabase
      .from("likes")
      .select("theme_id")
      .eq("theme_id", themeId)
      .eq("user_id", uid)
      .maybeSingle()
  );
  return Boolean(row);
}

export async function fetchLikeStatus(themeId, uid) {
  const [count, liked] = await Promise.all([
    getLikeCount(themeId),
    uid ? hasUserLiked(themeId, uid) : false,
  ]);
  return { count, liked };
}

// --- Comments ---

export async function addComment(themeId, { uid, author, text, avatarURL }) {
  const row = check(
    await supabase
      .from("comments")
      .insert({
        theme_id: themeId,
        user_id: uid,
        author,
        text,
        avatar_url: avatarURL || "",
      })
      .select("id")
      .single()
  );
  return row.id;
}

export async function fetchComments(themeId) {
  const rows = check(
    await supabase
      .from("comments")
      .select("*")
      .eq("theme_id", themeId)
      .order("created_at", { ascending: true })
  );
  return rows.map(mapComment);
}

// --- Downloads ---

export async function incrementDownload(themeId) {
  check(await supabase.rpc("increment_theme_downloads", { p_theme_id: themeId }));
}

// --- Popular Authors ---

export async function fetchPopularAuthors(limit = 12) {
  const rows = check(
    await supabase
      .from("popular_authors")
      .select("*")
      .order("theme_count", { ascending: false })
      .limit(limit)
  );
  return rows.map((r) => ({
    uid: r.id,
    displayName: r.display_name || "Unknown",
    photoURL: r.photo_url || "",
    bio: r.bio || "",
    themeCount: r.theme_count || 0,
  }));
}
