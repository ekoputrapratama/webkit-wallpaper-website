import { describe, it, expect, vi, beforeEach } from "vitest";

// A tiny chainable stand-in for the Supabase query builder. Every chain method
// records its call and returns the same builder; awaiting the builder (or
// calling single/maybeSingle) resolves to `next` result.
const calls = [];
let results = [];

function nextResult() {
  return results.length ? results.shift() : { data: null, error: null };
}

function builder(table) {
  const b = {};
  for (const m of ["select", "insert", "update", "delete", "eq", "order", "limit"]) {
    b[m] = vi.fn((...args) => {
      calls.push({ table, method: m, args });
      return b;
    });
  }
  b.single = vi.fn(() => Promise.resolve(nextResult()));
  b.maybeSingle = vi.fn(() => Promise.resolve(nextResult()));
  b.then = (resolve, reject) => Promise.resolve(nextResult()).then(resolve, reject);
  return b;
}

const rpc = vi.fn(() => Promise.resolve(nextResult()));

vi.mock("../src/supabaseClient", () => ({
  supabase: {
    from: vi.fn((table) => builder(table)),
    rpc: (...args) => rpc(...args),
    auth: {},
    storage: { from: vi.fn() },
  },
}));

import {
  likeTheme,
  unlikeTheme,
  incrementDownload,
  hasUserLiked,
  getLikeCount,
  fetchLikeStatus,
  fetchThemes,
  getProfile,
  toAuthError,
} from "../src/api";

function callsFor(table) {
  return calls.filter((c) => c.table === table);
}

beforeEach(() => {
  calls.length = 0;
  results = [];
  vi.clearAllMocks();
});

describe("incrementDownload", () => {
  it("calls the increment_theme_downloads database function for the theme", async () => {
    results = [{ data: 5, error: null }];
    await incrementDownload("theme-123");
    expect(rpc).toHaveBeenCalledWith("increment_theme_downloads", { p_theme_id: "theme-123" });
  });

  it("throws when the database refuses", async () => {
    results = [{ data: null, error: new Error("nope") }];
    await expect(incrementDownload("theme-123")).rejects.toThrow("nope");
  });
});

describe("likeTheme", () => {
  it("inserts one like row for the user and theme", async () => {
    results = [{ data: null, error: null }];
    await expect(likeTheme("theme-123", "user-1")).resolves.toBe(true);
    expect(callsFor("likes")).toEqual([
      { table: "likes", method: "insert", args: [{ theme_id: "theme-123", user_id: "user-1" }] },
    ]);
  });

  it("returns false instead of failing when the user already liked it", async () => {
    results = [{ data: null, error: { code: "23505", message: "duplicate key" } }];
    await expect(likeTheme("theme-123", "user-1")).resolves.toBe(false);
  });
});

describe("unlikeTheme", () => {
  it("deletes the user's like and reports a change", async () => {
    results = [{ data: [{ theme_id: "theme-123" }], error: null }];
    await expect(unlikeTheme("theme-123", "user-1")).resolves.toBe(true);
    const methods = callsFor("likes").map((c) => [c.method, ...c.args]);
    expect(methods).toContainEqual(["delete"]);
    expect(methods).toContainEqual(["eq", "theme_id", "theme-123"]);
    expect(methods).toContainEqual(["eq", "user_id", "user-1"]);
  });

  it("reports no change if the user had not liked the theme", async () => {
    results = [{ data: [], error: null }];
    await expect(unlikeTheme("theme-123", "user-1")).resolves.toBe(false);
  });
});

describe("hasUserLiked", () => {
  it("returns true when a like row exists", async () => {
    results = [{ data: { theme_id: "theme-123" }, error: null }];
    await expect(hasUserLiked("theme-123", "user-1")).resolves.toBe(true);
  });

  it("returns false when no like row exists", async () => {
    results = [{ data: null, error: null }];
    await expect(hasUserLiked("theme-123", "user-1")).resolves.toBe(false);
  });
});

describe("getLikeCount", () => {
  it("counts like rows for the theme", async () => {
    results = [{ count: 7, error: null }];
    await expect(getLikeCount("theme-123")).resolves.toBe(7);
    expect(callsFor("likes")).toContainEqual({
      table: "likes",
      method: "eq",
      args: ["theme_id", "theme-123"],
    });
  });
});

describe("fetchLikeStatus", () => {
  it("returns count and liked status for a signed-in user", async () => {
    // hasUserLiked's maybeSingle() resolves before the awaited count query.
    results = [{ data: { theme_id: "theme-123" }, error: null }, { count: 3, error: null }];
    await expect(fetchLikeStatus("theme-123", "user-1")).resolves.toEqual({ count: 3, liked: true });
  });

  it("returns liked=false without asking when nobody is signed in", async () => {
    results = [{ count: 3, error: null }];
    await expect(fetchLikeStatus("theme-123", null)).resolves.toEqual({ count: 3, liked: false });
    expect(callsFor("likes").filter((c) => c.method === "eq")).toHaveLength(1);
  });
});

describe("fetchThemes", () => {
  it("maps database rows to the shape the components use", async () => {
    results = [
      {
        data: [
          {
            id: "abc",
            name: "Sunset",
            description: "d",
            author: "Jane",
            user_id: "11111111-1111-1111-1111-111111111111",
            thumbnail_url: "t",
            wallpaper_url: "w",
            type: "theme",
            tags: ["x"],
            donation_url: "",
            donation_label: "",
            downloads: 4,
            likes: 2,
            created_at: "2026-12-01T00:00:00Z",
          },
        ],
        error: null,
      },
    ];
    const [theme] = await fetchThemes();
    expect(theme).toMatchObject({
      id: "abc",
      uid: "11111111-1111-1111-1111-111111111111",
      downloads: 4,
      likes: 2,
      tags: ["x"],
      created_at: "2026-12-01T00:00:00Z",
    });
  });
});

describe("getProfile", () => {
  it("looks up a Supabase user id directly", async () => {
    results = [{ data: { id: "11111111-1111-1111-1111-111111111111", display_name: "Jane" }, error: null }];
    const p = await getProfile("11111111-1111-1111-1111-111111111111");
    expect(p.displayName).toBe("Jane");
    expect(callsFor("profiles")).toContainEqual({
      table: "profiles",
      method: "eq",
      args: ["id", "11111111-1111-1111-1111-111111111111"],
    });
  });

  it("resolves an old Firebase uid through firebase_uid", async () => {
    results = [{ data: { id: "11111111-1111-1111-1111-111111111111", display_name: "Jane" }, error: null }];
    await getProfile("aBcDeFgHiJkLmNoPqRsTuVwXyZ12");
    expect(callsFor("profiles")).toContainEqual({
      table: "profiles",
      method: "eq",
      args: ["firebase_uid", "aBcDeFgHiJkLmNoPqRsTuVwXyZ12"],
    });
  });
});

describe("toAuthError", () => {
  it("maps Supabase auth codes to the messages the pages already know", () => {
    expect(toAuthError({ code: "invalid_credentials" }).code).toBe("auth/invalid-credential");
    expect(toAuthError({ code: "user_already_exists" }).code).toBe("auth/email-already-in-use");
    expect(toAuthError({ code: "email_not_confirmed" }).code).toBe("auth/email-not-confirmed");
  });
});
