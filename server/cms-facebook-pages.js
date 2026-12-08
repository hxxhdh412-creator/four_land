// ============================================================================
// FOURLAND CMS — FACEBOOK PAGES STORE (SERVER 50 · 8889 NATIVE SYNC)
// ============================================================================

const DEFAULT_PAGE_ID = process.env.FACEBOOK_PAGE_ID || "104363431784609";
const DEFAULT_PAGE_NAME = process.env.FACEBOOK_PAGE_NAME || "FourLand";

const CANONICAL_AVATARS_BY_ID = {
  "104363431784609": "/assets/brand/channels/page-fourland.jpg",
  "100066639715025": "/assets/brand/channels/page-fourland.jpg",
  "106656702112510": "/assets/brand/channels/page-ngoc-nha-tot.jpg",
  "100083339924743": "/assets/brand/channels/page-ngoc-nha-tot.jpg",
  "61583865746141": "/assets/brand/channels/page-tram-nha-tot-sg.jpg",
  "100063820399874": "/assets/brand/channels/page-vinhomes.jpg",
  "61560150341552": "/assets/brand/channels/page-alpha.jpg",
  "61566534021649": "/assets/brand/channels/page-ai-business-hub.jpg",
  "profile:acc_5f43157de5020f44": "/assets/brand/channels/fb-nguyen-ngoc.jpg",
  "acc_5f43157de5020f44": "/assets/brand/channels/fb-nguyen-ngoc.jpg",
  "100023413875667": "/assets/brand/channels/fb-nguyen-ngoc.jpg",
  "profile:acc_4285d32cedffb51f": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "acc_4285d32cedffb51f": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "100004410069738": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "profile:acc_27f816e68b109c33": "/assets/brand/channels/fb-tram-nha-tot-sg.jpg",
  "acc_27f816e68b109c33": "/assets/brand/channels/fb-tram-nha-tot-sg.jpg",
  "61583352946170": "/assets/brand/channels/fb-tram-nha-tot-sg.jpg",
  "threads:acc_f36e9f891e8afc27": "/assets/brand/threads-icon.svg",
  "acc_f36e9f891e8afc27": "/assets/brand/threads-icon.svg"
};

const CANONICAL_AVATARS_BY_NAME = {
  "fourland": "/assets/brand/channels/page-fourland.jpg",
  "page · fourland": "/assets/brand/channels/page-fourland.jpg",
  "ngọc nhà tốt": "/assets/brand/channels/page-ngoc-nha-tot.jpg",
  "page · ngọc nhà tốt": "/assets/brand/channels/page-ngoc-nha-tot.jpg",
  "tram nha tot sg": "/assets/brand/channels/page-tram-nha-tot-sg.jpg",
  "page · tram nha tot sg": "/assets/brand/channels/page-tram-nha-tot-sg.jpg",
  "vinhomes green paradise": "/assets/brand/channels/page-vinhomes.jpg",
  "page · vinhomes green paradise": "/assets/brand/channels/page-vinhomes.jpg",
  "alpha - giải pháp không gian sáng tạo": "/assets/brand/channels/page-alpha.jpg",
  "page · alpha - giải pháp không gian sáng tạo": "/assets/brand/channels/page-alpha.jpg",
  "ai business hub": "/assets/brand/channels/page-ai-business-hub.jpg",
  "page · ai business hub": "/assets/brand/channels/page-ai-business-hub.jpg",
  "nguyễn ngọc": "/assets/brand/channels/fb-nguyen-ngoc.jpg",
  "fb · nguyễn ngọc": "/assets/brand/channels/fb-nguyen-ngoc.jpg",
  "nguyễn bích ngọc": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "fb · nguyễn bích ngọc": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "fourland bds 2": "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
  "trâm nhà tốt sg": "/assets/brand/channels/fb-tram-nha-tot-sg.jpg",
  "fb · trâm nhà tốt sg": "/assets/brand/channels/fb-tram-nha-tot-sg.jpg"
};

function resolveChannelAvatarUrl({ id = "", pageId = "", server50PageId = "", name = "", type = "", avatarUrl = "" } = {}) {
  for (const rawKey of [id, pageId, server50PageId]) {
    const k = String(rawKey || "").trim();
    if (!k) continue;
    if (CANONICAL_AVATARS_BY_ID[k]) return CANONICAL_AVATARS_BY_ID[k];
    if (k.includes("::")) {
      const [accPart, actPart] = k.split("::");
      if (actPart && CANONICAL_AVATARS_BY_ID[actPart]) return CANONICAL_AVATARS_BY_ID[actPart];
      if (!actPart && accPart && CANONICAL_AVATARS_BY_ID[accPart]) return CANONICAL_AVATARS_BY_ID[accPart];
    }
  }
  const rawName = String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (rawName) {
    const prefixed = type === "page" && !rawName.startsWith("page") ? `page · ${rawName}` : (type === "profile" && !rawName.startsWith("fb") ? `fb · ${rawName}` : rawName);
    if (CANONICAL_AVATARS_BY_NAME[prefixed]) return CANONICAL_AVATARS_BY_NAME[prefixed];
    if (CANONICAL_AVATARS_BY_NAME[rawName]) return CANONICAL_AVATARS_BY_NAME[rawName];
    if (/^threads\b/i.test(rawName)) return "/assets/brand/threads-icon.svg";
  }

  // For newly onboarded future Facebook accounts/Fanpages: avoid graph.facebook.com silhouette & expired scontent URLs
  const cleanAvatar = String(avatarUrl || "").trim();
  if (cleanAvatar.startsWith("/assets/brand/channels/") || cleanAvatar.startsWith("/api/admin/v1/facebook/poster-node?avatar=")) {
    return cleanAvatar;
  }
  const graphUidMatch = cleanAvatar.match(/graph\.facebook\.com\/(\d{6,25})\/picture/i);
  if (graphUidMatch) {
    return `/api/admin/v1/facebook/poster-node?avatar=${graphUidMatch[1]}`;
  }
  for (const candidateId of [server50PageId, pageId, id]) {
    const cid = String(candidateId || "").trim();
    if (/^\d{6,25}$/.test(cid)) {
      return `/api/admin/v1/facebook/poster-node?avatar=${cid}`;
    }
  }
  if (cleanAvatar && !cleanAvatar.includes("/deleted/picture")) {
    return cleanAvatar;
  }
  return "/assets/brand/fourland-icon-192.png";
}

const INITIAL_PAGES = [
  {
    id: DEFAULT_PAGE_ID,
    pageId: DEFAULT_PAGE_ID,
    server50PageId: "100066639715025",
    name: DEFAULT_PAGE_NAME,
    token: "",
    isDefault: true,
    source: "server50-8889",
    category: "Công ty phát triển bất động sản",
    avatarUrl: "/assets/brand/channels/page-fourland.jpg",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "106656702112510",
    pageId: "106656702112510",
    server50PageId: "100083339924743",
    name: "Ngọc Nhà Tốt",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Người môi giới bất động sản",
    avatarUrl: "/assets/brand/channels/page-ngoc-nha-tot.jpg",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "profile:acc_5f43157de5020f44",
    pageId: "profile:acc_5f43157de5020f44",
    server50PageId: "profile:acc_5f43157de5020f44",
    platform: "fb_profile",
    name: "FB · Nguyễn Ngọc",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Trang cá nhân Facebook",
    avatarUrl: "/assets/brand/channels/fb-nguyen-ngoc.jpg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-12-03T00:00:00.000Z"
  },
  {
    id: "profile:acc_4285d32cedffb51f",
    pageId: "profile:acc_4285d32cedffb51f",
    server50PageId: "profile:acc_4285d32cedffb51f",
    platform: "fb_profile",
    name: "FB · Nguyễn Bích Ngọc",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Trang cá nhân Facebook",
    avatarUrl: "/assets/brand/channels/fb-nguyen-bich-ngoc.jpg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "profile:acc_27f816e68b109c33",
    pageId: "profile:acc_27f816e68b109c33",
    server50PageId: "profile:acc_27f816e68b109c33",
    platform: "fb_profile",
    name: "FB · Trâm Nhà Tốt SG",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Trang cá nhân Facebook",
    avatarUrl: "/assets/brand/channels/fb-tram-nha-tot-sg.jpg",
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:00.000Z"
  },
  {
    id: "61583865746141",
    pageId: "61583865746141",
    server50PageId: "61583865746141",
    name: "TRAM NHA TOT SG",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Người môi giới bất động sản",
    avatarUrl: "/assets/brand/channels/page-tram-nha-tot-sg.jpg",
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z"
  },
  {
    id: "100063820399874",
    pageId: "100063820399874",
    server50PageId: "100063820399874",
    name: "Vinhomes Green Paradise",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Bất động sản",
    avatarUrl: "/assets/brand/channels/page-vinhomes.jpg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "61560150341552",
    pageId: "61560150341552",
    server50PageId: "61560150341552",
    name: "Alpha - Giải Pháp Không Gian Sáng Tạo",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Thiết kế & Kiến trúc",
    avatarUrl: "/assets/brand/channels/page-alpha.jpg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "61566534021649",
    pageId: "61566534021649",
    server50PageId: "61566534021649",
    name: "AI Business Hub",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Doanh nghiệp & Công nghệ",
    avatarUrl: "/assets/brand/channels/page-ai-business-hub.jpg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  },
  {
    id: "threads:acc_f36e9f891e8afc27",
    pageId: "threads:acc_f36e9f891e8afc27",
    server50PageId: "threads:acc_f36e9f891e8afc27",
    platform: "threads",
    name: "Threads · @peter.digital_art",
    token: "",
    isDefault: false,
    source: "server50-8889",
    category: "Kênh Threads",
    avatarUrl: "/assets/brand/threads-icon.svg",
    createdAt: "2026-11-25T00:00:00.000Z",
    updatedAt: "2026-11-25T00:00:00.000Z"
  }
];

function normalizePageNameKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function dedupePages(rawPages = []) {
  const list = Array.isArray(rawPages) ? rawPages.filter(Boolean) : [];
  const byName = new Map();
  const byId = new Set();

  // Sort so server50-8889 and custom pages win over any legacy composio entries
  const prioritized = [...list].sort((a, b) => {
    const score = (p) => (p.source === "composio" ? 0 : p.source === "custom" ? 2 : 3);
    return score(b) - score(a);
  });

  const result = [];
  for (const item of prioritized) {
    // Skip legacy composio-synced duplicates when we already have canonical pages
    const pid = String(item.pageId || item.id || "").trim();
    const s50Id = String(item.server50PageId || "").trim();
    const nameKey = normalizePageNameKey(item.name);
    if (!pid || !nameKey) continue;

    // Skip stale removed accounts if replaced
    if (
      pid === "threads:acc_bad950fd100190ff" ||
      pid === "profile:acc_7d96c28078d8a956" ||
      pid === "profile:acc_b9004ab45df614b1"
    ) continue;
    const builtin = INITIAL_PAGES.find(
      (ip) =>
        ip.pageId === pid ||
        ip.server50PageId === pid ||
        (s50Id && ip.server50PageId === s50Id) ||
        normalizePageNameKey(ip.name) === nameKey
    );

    const canonicalId = builtin ? builtin.pageId : pid;
    const canonicalS50 = builtin ? builtin.server50PageId : (s50Id || pid);

    if (byId.has(canonicalId) || (canonicalS50 && byId.has(canonicalS50)) || byName.has(nameKey)) {
      const existing = byName.get(nameKey);
      if (existing) {
        if (item.isDefault) existing.isDefault = true;
        existing.avatarUrl = resolveChannelAvatarUrl(existing);
      }
      continue;
    }

    if (item.source === "composio" && !builtin) {
      continue;
    }

    const resolvedName = String(item.name || builtin?.name || "Fanpage").trim();
    const merged = {
      ...(builtin || {}),
      ...item,
      id: canonicalId,
      pageId: canonicalId,
      server50PageId: canonicalS50,
      name: resolvedName,
      source: item.source === "composio" ? "server50-8889" : (item.source || "server50-8889"),
      avatarUrl: resolveChannelAvatarUrl({
        id: canonicalId,
        pageId: canonicalId,
        server50PageId: canonicalS50,
        name: resolvedName,
        avatarUrl: builtin?.avatarUrl || item.avatarUrl
      })
    };

    byId.add(canonicalId);
    if (canonicalS50) byId.add(canonicalS50);
    byName.set(nameKey, merged);
    result.push(merged);
  }

  // Keep stable order: INITIAL_PAGES order first, then any custom pages
  const ordered = [];
  for (const initPg of INITIAL_PAGES) {
    const found = result.find((p) => p.pageId === initPg.pageId);
    if (found) ordered.push(found);
  }
  for (const p of result) {
    if (!ordered.includes(p)) ordered.push(p);
  }

  if (ordered.length > 0 && !ordered.some((p) => p.isDefault)) {
    const fl = ordered.find((p) => normalizePageNameKey(p.name) === "fourland") || ordered[0];
    fl.isDefault = true;
  }

  return ordered;
}

let dynamicPagesStore = dedupePages(INITIAL_PAGES);
let lastSyncTime = 0;
const SYNC_TTL_MS = 5 * 60 * 1000; // 5 minutes background SWR
let syncInFlight = null;
let memoryCachedPages = null;
let lastPersistentLoadTime = 0;
const PERSISTENT_CACHE_TTL_MS = 120000; // 2 minutes memory cache
let appSettingsTableMissing = false;

async function loadPersistentPages() {
  const now = Date.now();
  if (memoryCachedPages && (now - lastPersistentLoadTime < PERSISTENT_CACHE_TTL_MS)) {
    return memoryCachedPages;
  }

  try {
    const { supabaseRequest } = require("../api/_supabase");
    // 1. Primary guaranteed table: SYSTEM_APP_SETTINGS in properties.data_json (avoids 404 round-trip on missing app_settings)
    const sysRowRes = await supabaseRequest("properties?select=property_id,data_json,updated_at&property_id=eq.SYSTEM_APP_SETTINGS&limit=1").catch(() => null);
    if (sysRowRes && Array.isArray(sysRowRes.data) && sysRowRes.data.length > 0) {
      const data = sysRowRes.data[0].data_json || {};
      if (Array.isArray(data.facebook_pages_config) && data.facebook_pages_config.length > 0) {
        const cleaned = dedupePages(data.facebook_pages_config);
        memoryCachedPages = cleaned;
        dynamicPagesStore = [...cleaned];
        lastPersistentLoadTime = now;
        if (cleaned.length !== data.facebook_pages_config.length) {
          savePersistentPages(cleaned).catch(() => {});
        }
        return memoryCachedPages;
      }
    }

    if (!appSettingsTableMissing) {
      const appRes = await supabaseRequest("app_settings?select=key,value,updated_at&key=eq.facebook_pages_config").catch((err) => {
        if (/app_settings/i.test(String(err?.message || ""))) appSettingsTableMissing = true;
        return null;
      });
      if (appRes && Array.isArray(appRes.data) && appRes.data.length > 0 && appRes.data[0].value) {
        let pages = null;
        try {
          pages = typeof appRes.data[0].value === "string" ? JSON.parse(appRes.data[0].value) : appRes.data[0].value;
        } catch (_) {}
        if (Array.isArray(pages) && pages.length > 0) {
          const cleaned = dedupePages(pages);
          memoryCachedPages = cleaned;
          dynamicPagesStore = [...cleaned];
          lastPersistentLoadTime = now;
          return memoryCachedPages;
        }
      }
    }
  } catch (_) {}

  if (!memoryCachedPages) {
    memoryCachedPages = dedupePages(dynamicPagesStore.length > 0 ? dynamicPagesStore : INITIAL_PAGES);
  }
  lastPersistentLoadTime = now;
  return memoryCachedPages;
}

async function savePersistentPages(pages) {
  if (!Array.isArray(pages)) return;
  const cleaned = dedupePages(pages);
  memoryCachedPages = [...cleaned];
  dynamicPagesStore = [...cleaned];
  lastPersistentLoadTime = Date.now();

  try {
    const { supabaseRequest } = require("../api/_supabase");
    const now = new Date().toISOString();
    let saved = false;

    const sysRow = await supabaseRequest("properties?select=property_id,data_json&property_id=eq.SYSTEM_APP_SETTINGS&limit=1").catch(() => null);
    if (sysRow) {
      const existingData = (sysRow?.data?.[0]?.data_json) || {};
      const nextDataJson = {
        ...existingData,
        facebook_pages_config: cleaned,
        updated_at: now
      };
      const sysPayload = {
        property_id: "SYSTEM_APP_SETTINGS",
        address: "Cấu hình hệ thống Fourland",
        status: "archived",
        content_status: "archived",
        data_json: nextDataJson,
        updated_at: now
      };
      await supabaseRequest("properties", {
        method: "POST",
        body: sysPayload,
        prefer: "resolution=merge-duplicates"
      }).catch(async () => {
        await supabaseRequest("properties?property_id=eq.SYSTEM_APP_SETTINGS", {
          method: "PATCH",
          body: {
            data_json: nextDataJson,
            updated_at: now
          }
        });
      });
      saved = true;
    }

    if (!saved && !appSettingsTableMissing) {
      await supabaseRequest("app_settings", {
        method: "POST",
        body: [{
          key: "facebook_pages_config",
          value: JSON.stringify(cleaned),
          updated_at: now
        }],
        prefer: "resolution=merge-duplicates"
      }).catch((err) => {
        if (/app_settings/i.test(String(err?.message || ""))) appSettingsTableMissing = true;
      });
    }
  } catch (_) {}
}

function sanitizePage(page) {
  if (!page) return null;
  const pid = String(page.pageId || page.id);
  const s50Id = page.server50PageId ? String(page.server50PageId) : "";
  const cleanName = String(page.name || "Fanpage").trim();
  return {
    id: String(page.id || page.pageId),
    pageId: pid,
    ...(s50Id ? { server50PageId: s50Id } : {}),
    name: cleanName,
    isDefault: Boolean(page.isDefault),
    hasToken: Boolean(page.token && page.token.trim()),
    source: page.source || "server50-8889",
    category: page.category || "Trang Facebook",
    avatarUrl: resolveChannelAvatarUrl({
      id: page.id,
      pageId: pid,
      server50PageId: s50Id,
      name: cleanName,
      avatarUrl: page.avatarUrl
    }),
    createdAt: page.createdAt || new Date().toISOString(),
    updatedAt: page.updatedAt || new Date().toISOString()
  };
}

async function fetchServer50Pages({ fetchImpl = fetch } = {}) {
  const candidates = [
    process.env.FOURLAND_SOCIAL_TUNNEL_URL || "https://comparing-assisted-gathered-genre.trycloudflare.com",
    ...(!process.env.VERCEL ? [process.env.FOURLAND_SOCIAL_LAN_URL || "http://192.168.1.50:8889"] : [])
  ].filter(Boolean);

  try {
    const { supabaseRequest } = require("../api/_supabase");
    const sysRes = await supabaseRequest("properties?select=property_id,data_json&property_id=eq.SYSTEM_APP_SETTINGS&limit=1").catch(() => null);
    const rawSys = sysRes?.data?.[0]?.data_json?.facebook_poster_node;
    if (rawSys) {
      const parsed = typeof rawSys === "string" ? JSON.parse(rawSys) : rawSys;
      if (parsed?.tunnelUrl && !candidates.includes(parsed.tunnelUrl)) candidates.unshift(parsed.tunnelUrl);
    } else if (!appSettingsTableMissing) {
      const appRes = await supabaseRequest("app_settings?select=key,value&key=eq.facebook_poster_node&limit=1").catch((err) => {
        if (/app_settings/i.test(String(err?.message || ""))) appSettingsTableMissing = true;
        return null;
      });
      const rawApp = appRes?.data?.[0]?.value;
      if (rawApp) {
        const parsed = typeof rawApp === "string" ? JSON.parse(rawApp) : rawApp;
        if (parsed?.tunnelUrl && !candidates.includes(parsed.tunnelUrl)) candidates.unshift(parsed.tunnelUrl);
      }
    }
  } catch (_) {}

  for (const baseUrl of candidates) {
    try {
      const isPrivateLan = /^http:\/\/(?:192\.168\.|10\.|127\.)/i.test(baseUrl);
      const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/api/accounts`, {
        signal: AbortSignal.timeout(isPrivateLan ? 1500 : 5000)
      });
      if (!res || !res.ok) continue;
      const accounts = await res.json();
      if (!Array.isArray(accounts) || !accounts.length) continue;
      const allPages = [];
      for (const acc of accounts) {
        if (acc.platform === "facebook" && acc.id) {
          const pName = String(acc.profileName || acc.label || "Cá nhân").trim();
          allPages.push({
            id: `profile:${acc.id}`,
            name: `FB · ${pName}`,
            picture: acc.picture || "/assets/brand/fourland-icon-192.png",
            platform: "fb_profile"
          });
          for (const pg of acc.pages || []) {
            if (pg?.id && pg?.name) allPages.push({ ...pg, platform: "facebook" });
          }
        } else if (acc.platform === "threads" && acc.id) {
          const handleMatch = String(acc.label || "").match(/@([\w.]+)/);
          const display = handleMatch ? `Threads · @${handleMatch[1]}` : (acc.label || "Threads");
          allPages.push({
            id: `threads:${acc.id}`,
            name: display,
            picture: acc.picture || "/assets/brand/threads-icon.svg",
            platform: "threads"
          });
        }
      }
      if (!allPages.length) continue;

      allPages.forEach((sp) => {
        const pid = String(sp.id);
        const normName = normalizePageNameKey(sp.name);
        const existingIndex = dynamicPagesStore.findIndex(
          (p) =>
            String(p.pageId) === pid ||
            String(p.id) === pid ||
            String(p.server50PageId || "") === pid ||
            normalizePageNameKey(p.name) === normName
        );
        const keepId = (pid.startsWith("profile:") || pid.startsWith("threads:"))
          ? pid
          : (existingIndex >= 0 ? dynamicPagesStore[existingIndex].pageId : pid);
        const cleanSpName = String(sp.name || "").trim();
        const pageObj = {
          id: keepId,
          pageId: keepId,
          server50PageId: pid,
          name: cleanSpName,
          token: existingIndex >= 0 ? dynamicPagesStore[existingIndex].token : "",
          source: "server50-8889",
          category: "Fanpage kết nối Máy 50 (8889)",
          avatarUrl: resolveChannelAvatarUrl({
            id: keepId,
            pageId: keepId,
            server50PageId: pid,
            name: cleanSpName,
            avatarUrl: sp.picture
          }),
          isDefault: existingIndex >= 0 ? dynamicPagesStore[existingIndex].isDefault : normName === "fourland",
          createdAt: existingIndex >= 0 ? dynamicPagesStore[existingIndex].createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        if (existingIndex >= 0) {
          dynamicPagesStore[existingIndex] = { ...dynamicPagesStore[existingIndex], ...pageObj };
        } else {
          dynamicPagesStore.push(pageObj);
        }
      });

      dynamicPagesStore = dedupePages(dynamicPagesStore);
      lastSyncTime = Date.now();
      return { syncedFrom: "server50-8889", pages: dynamicPagesStore.map(sanitizePage) };
    } catch (_) {}
  }
  return { syncedFrom: null, pages: null };
}

async function getFacebookPages({ forceRefresh = false, fetchImpl = fetch } = {}) {
  await loadPersistentPages();
  const isNodeTest =
    (Array.isArray(process.execArgv) && process.execArgv.some((a) => String(a).startsWith("--test"))) ||
    Boolean(process.env.NODE_TEST_CONTEXT);
  const ensureInitialMerged = () => {
    for (const initPg of INITIAL_PAGES) {
      const pid = String(initPg.pageId);
      const norm = normalizePageNameKey(initPg.name);
      const exists = dynamicPagesStore.some(
        (p) =>
          String(p.pageId) === pid ||
          String(p.id) === pid ||
          String(p.server50PageId || "") === String(initPg.server50PageId || "") ||
          normalizePageNameKey(p.name) === norm
      );
      if (!exists) {
        dynamicPagesStore.push({ ...initPg, isDefault: false });
      }
    }
    dynamicPagesStore = dedupePages(dynamicPagesStore);
  };

  if (forceRefresh) {
    await fetchServer50Pages({ fetchImpl });
    ensureInitialMerged();
    await savePersistentPages(dynamicPagesStore);
    return dynamicPagesStore.map(sanitizePage);
  }

  ensureInitialMerged();
  if (!isNodeTest && (Date.now() - lastSyncTime > SYNC_TTL_MS) && !syncInFlight) {
    lastSyncTime = Date.now();
    syncInFlight = (async () => {
      try {
        const r = await fetchServer50Pages({ fetchImpl });
        if (r?.syncedFrom) {
          ensureInitialMerged();
          await savePersistentPages(dynamicPagesStore);
        }
      } finally {
        syncInFlight = null;
      }
    })().catch(() => {});
  }
  return dynamicPagesStore.map(sanitizePage);
}

async function getFacebookPageById(pageId) {
  if (!pageId) return null;
  await loadPersistentPages();
  const target = String(pageId).trim();
  const found = dynamicPagesStore.find(
    (p) =>
      String(p.pageId) === target ||
      String(p.id) === target ||
      String(p.server50PageId || "") === target
  );
  if (found) return found;
  const initMatch = INITIAL_PAGES.find(
    (p) => String(p.pageId) === target || String(p.server50PageId || "") === target
  );
  return initMatch || null;
}

async function getDefaultFacebookPage() {
  await loadPersistentPages();
  const defaultPage = dynamicPagesStore.find((p) => p.isDefault) || dynamicPagesStore[0] || INITIAL_PAGES[0];
  return defaultPage;
}

async function addFacebookPage({ name, pageId, token = "", isDefault = false }) {
  await loadPersistentPages();
  const cleanId = String(pageId || "").trim();
  const cleanName = String(name || "").trim();
  const cleanToken = String(token || "").trim();

  if (!cleanId) throw new Error("Mã Page ID không được để trống");
  if (!cleanName) throw new Error("Tên Fanpage không được để trống");

  const normName = normalizePageNameKey(cleanName);
  const existingIndex = dynamicPagesStore.findIndex(
    (p) => String(p.pageId) === cleanId || normalizePageNameKey(p.name) === normName
  );
  const now = new Date().toISOString();

  if (isDefault) {
    dynamicPagesStore.forEach((p) => { p.isDefault = false; });
  }

  const newPage = {
    id: cleanId,
    pageId: cleanId,
    server50PageId: cleanId,
    name: cleanName,
    token: cleanToken || (existingIndex >= 0 ? dynamicPagesStore[existingIndex].token : ""),
    source: "custom",
    isDefault: isDefault || dynamicPagesStore.length === 0,
    avatarUrl: `https://graph.facebook.com/${cleanId}/picture?type=large`,
    createdAt: now,
    updatedAt: now
  };

  if (existingIndex >= 0) {
    dynamicPagesStore[existingIndex] = { ...dynamicPagesStore[existingIndex], ...newPage, updatedAt: now };
    await savePersistentPages(dynamicPagesStore);
    return sanitizePage(dynamicPagesStore.find((p) => String(p.pageId) === cleanId) || newPage);
  }

  dynamicPagesStore.push(newPage);
  await savePersistentPages(dynamicPagesStore);
  return sanitizePage(newPage);
}

async function updateFacebookPage(pageId, updates = {}) {
  await loadPersistentPages();
  const cleanId = String(pageId || "").trim();
  const page = dynamicPagesStore.find((p) => String(p.pageId) === cleanId || String(p.id) === cleanId);
  if (!page) throw new Error("Không tìm thấy Fanpage");

  const now = new Date().toISOString();

  if (updates.isDefault) {
    dynamicPagesStore.forEach((p) => { p.isDefault = false; });
    page.isDefault = true;
  }

  if (updates.name && updates.name.trim()) {
    page.name = updates.name.trim();
  }

  if (updates.token !== undefined && updates.token.trim()) {
    page.token = updates.token.trim();
  }

  page.updatedAt = now;
  await savePersistentPages(dynamicPagesStore);
  return sanitizePage(page);
}

async function deleteFacebookPage(pageId) {
  await loadPersistentPages();
  const cleanId = String(pageId || "").trim();
  if (cleanId === DEFAULT_PAGE_ID) {
    throw new Error("Không thể xóa Fanpage mặc định của hệ thống");
  }

  const initialLength = dynamicPagesStore.length;
  dynamicPagesStore = dynamicPagesStore.filter((p) => String(p.pageId) !== cleanId && String(p.id) !== cleanId);
  if (dynamicPagesStore.length === initialLength) {
    throw new Error("Không tìm thấy Fanpage để xóa");
  }

  if (!dynamicPagesStore.some((p) => p.isDefault) && dynamicPagesStore.length > 0) {
    dynamicPagesStore[0].isDefault = true;
  }

  await savePersistentPages(dynamicPagesStore);
  return { ok: true, message: "Đã xóa Fanpage thành công" };
}

module.exports = {
  getFacebookPages,
  getFacebookPageById,
  getDefaultFacebookPage,
  dedupePages,
  addFacebookPage,
  updateFacebookPage,
  deleteFacebookPage,
  sanitizePage,
  loadPersistentPages,
  savePersistentPages,
  resolveChannelAvatarUrl
};
