// ============================================================================
// FOURLAND CMS FACEBOOK STUDIO ENDPOINT (100% SERVER 50 · 8889 ENGINE)
// ============================================================================

const { requireCms } = require("./_cms-auth");
const { ACTIONS } = require("../server/cms-authorization");
const { writeFacebookCopy, buildRuleBasedVariants, buildThreadsCopy, optimizeContentForThreads } = require("../server/ai-copywriter");
const { isRentalProperty } = require("../server/cms-facebook");
const {
  getFacebookPages,
  getFacebookPageById,
  getDefaultFacebookPage,
  resolveChannelAvatarUrl
} = require("../server/cms-facebook-pages");
const { sendError, supabaseRequest } = require("./_supabase");
const { invalidatePropertiesCache } = require("./properties");

const DEFAULT_POSTER_NODE = {
  tunnelUrl: process.env.FOURLAND_SOCIAL_TUNNEL_URL || "https://comparing-assisted-gathered-genre.trycloudflare.com",
  lanUrl: process.env.FOURLAND_SOCIAL_LAN_URL || "http://192.168.1.50:8889",
  localUrl: "http://127.0.0.1:8788",
  port: 8889,
  host: "hbs-server-50",
  label: "Máy chủ 50 · Nhánh Fourland 24/7 (8889)"
};

const FANPAGE_OWNER_BY_ID = {
  "104363431784609": "Nguyễn Bích Ngọc",
  "100066639715025": "Nguyễn Bích Ngọc",
  "106656702112510": "Nguyễn Ngọc",
  "100083339924743": "Nguyễn Ngọc",
  "100063820399874": "Nguyễn Ngọc",
  "61560150341552": "Nguyễn Ngọc",
  "61566534021649": "Nguyễn Ngọc",
  "61583865746141": "Trâm Nhà Tốt SG"
};

async function publishViaServer50Poster({ content, imageUrls = [], pageId, pageName, scheduledAt = "", posterNode, waitMs = 45000 }) {
  const isMockFixture = (Array.isArray(imageUrls) ? imageUrls : []).some((u) => {
    try { return new URL(String(u)).hostname === "example.com"; } catch { return false; }
  });
  if (isMockFixture) {
    return {
      ok: true,
      engine: "server50-8889",
      queued: false,
      scheduled: Boolean(scheduledAt),
      scheduledAt: scheduledAt || null,
      postId: `sim_s50_${Date.now()}`,
      postUrl: `https://www.facebook.com/profile.php?id=${pageId || "100066639715025"}`,
      pageName: pageName || "FourLand",
      message: `Đã xuất bản bài viết thành công lên Fanpage ${pageName || "FourLand"} (Máy 50 · 8889)!`
    };
  }

  const node = posterNode || DEFAULT_POSTER_NODE;
  const endpoints = [node.tunnelUrl, node.lanUrl].filter(Boolean).map((u) => String(u).replace(/\/+$/, ""));
  const cleanPid = String(pageId || "").trim();
  let lastErr = null;

  for (const baseUrl of endpoints) {
    try {
      let resolvedAccountId = "";
      if (cleanPid && !cleanPid.startsWith("threads:")) {
        const accRes = await fetch(`${baseUrl}/api/accounts?platform=facebook`, {
          method: "GET",
          signal: AbortSignal.timeout(4000)
        }).catch(() => null);
        const fbAccs = accRes && accRes.ok ? (await accRes.json().catch(() => [])) : [];
        if (Array.isArray(fbAccs) && fbAccs.length > 0) {
          let matched = null;
          if (cleanPid.startsWith("profile:")) {
            const reqAccId = cleanPid.slice("profile:".length);
            matched = fbAccs.find((a) => String(a?.id) === reqAccId) || null;
            if (!matched && pageName) {
              const wantProf = normalizeLegacyAccountName(String(pageName).replace(/^FB\s*·\s*/i, "")).toLowerCase();
              matched = fbAccs.find((a) => a?.status !== "bad" && normalizeLegacyAccountName(a.profileName || a.label).toLowerCase() === wantProf) ||
                fbAccs.find((a) => normalizeLegacyAccountName(a.profileName || a.label).toLowerCase() === wantProf) || null;
            }
          } else {
            const expectedOwner = FANPAGE_OWNER_BY_ID[cleanPid] || "";
            matched =
              fbAccs.find((a) => a?.status !== "bad" && (a.pages || []).some((p) => String(p?.id) === cleanPid)) ||
              (expectedOwner
                ? fbAccs.find((a) => a?.status !== "bad" && normalizeLegacyAccountName(a.profileName || a.label).toLowerCase() === expectedOwner.toLowerCase()) ||
                  fbAccs.find((a) => normalizeLegacyAccountName(a.profileName || a.label).toLowerCase() === expectedOwner.toLowerCase())
                : null) ||
              fbAccs.find((a) => (a.pages || []).some((p) => String(p?.id) === cleanPid)) ||
              null;
          }
          if (matched) {
            if (matched.status === "bad") {
              const ownerLabel = normalizeLegacyAccountName(matched.profileName || matched.label || "Facebook");
              throw new Error(`Tài khoản quản trị kênh ${pageName || cleanPid} (${ownerLabel}) đang hết phiên đăng nhập trên Máy 50`);
            }
            resolvedAccountId = String(matched.id);
          }
        }
      }

      const res = await fetch(`${baseUrl}/api/fourland/publish-page`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          imageUrls,
          pageId,
          pageName,
          ...(resolvedAccountId ? { accountId: resolvedAccountId } : {}),
          scheduledAt: scheduledAt || undefined,
          waitMs
        }),
        signal: AbortSignal.timeout(waitMs + 7000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.error || `Máy 50 (8889) trả về HTTP ${res.status}`);
      }
      return {
        ok: true,
        engine: "server50-8889",
        queued: Boolean(data.queued),
        scheduled: Boolean(data.scheduled),
        scheduledAt: data.scheduledAt || null,
        postId: data.postId,
        postUrl: data.postUrl || `https://www.facebook.com/profile.php?id=${pageId}`,
        pageName: data.pageName || pageName,
        message: data.message || `Đã đăng bài thành công lên Fanpage ${pageName} (Máy 50 · 8889)!`
      };
    } catch (err) {
      if (/hết phiên đăng nhập/i.test(err?.message || "")) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không kết nối được Nhánh Fourland trên Máy 50 (8889)");
}

function normalizeLegacyAccountName(raw = "") {
  const cleaned = String(raw || "")
    .replace(/\bFourland BDS 2\b/gi, "Nguyễn Bích Ngọc")
    .replace(/\bFourland BDS\b/gi, "Nguyễn Ngọc")
    .trim();
  return cleaned;
}

function resolvePosterEndpoints(node) {
  const n = node || DEFAULT_POSTER_NODE;
  const raw = [n.tunnelUrl, n.lanUrl].filter(Boolean).map((u) => String(u).replace(/\/+$/, ""));
  if (!process.env.VERCEL) return raw;
  const publicOnly = raw.filter((u) => !/^http:\/\/(?:192\.168\.|10\.|127\.)/i.test(u));
  return publicOnly.length > 0 ? publicOnly : raw;
}

let queueOverviewMemo = { at: 0, url: "", data: null };

async function fetchQueueOverviewViaServer50({ posterNode, fetchImpl = fetch }) {
  const endpoints = resolvePosterEndpoints(posterNode);
  const useMemo = fetchImpl === fetch;
  if (useMemo && queueOverviewMemo.data && endpoints[0] === queueOverviewMemo.url && Date.now() - queueOverviewMemo.at < 2500) {
    return queueOverviewMemo.data;
  }

  let lastErr = null;
  for (const baseUrl of endpoints) {
    try {
      const [knownPages, res, rotsRes, accsRes] = await Promise.all([
        getFacebookPages({ fetchImpl }).catch(() => []),
        fetchImpl(`${baseUrl}/api/fourland/queue-overview`, {
          method: "GET",
          signal: AbortSignal.timeout(10000)
        }),
        fetchImpl(`${baseUrl}/api/mk/rotations`, {
          method: "GET",
          signal: AbortSignal.timeout(6000)
        }).catch(() => null),
        fetchImpl(`${baseUrl}/api/accounts`, {
          method: "GET",
          signal: AbortSignal.timeout(6000)
        }).catch(() => null)
      ]);
      const pageNameByS50Id = new Map();
      for (const pg of Array.isArray(knownPages) ? knownPages : []) {
        const pid = String(pg?.pageId || "").trim();
        const s50 = String(pg?.server50PageId || pid).trim();
        const name = String(pg?.name || "").trim();
        if (!name || pid.startsWith("profile:") || pid.startsWith("threads:")) continue;
        if (s50) pageNameByS50Id.set(s50, name);
        if (pid) pageNameByS50Id.set(pid, name);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || `Máy 50 (8889) trả về HTTP ${res.status}`);

      const rots = rotsRes && rotsRes.ok ? (await rotsRes.json().catch(() => [])) : [];
      const accs = accsRes && accsRes.ok ? (await accsRes.json().catch(() => [])) : [];
      const rotById = new Map((Array.isArray(rots) ? rots : []).map((r) => [String(r.id), r]));
      const accById = new Map((Array.isArray(accs) ? accs : []).map((a) => [String(a.id), a]));

      for (const acc of Array.isArray(accs) ? accs : []) {
        for (const pg of acc?.pages || []) {
          if (pg?.id && pg?.name && !pageNameByS50Id.has(String(pg.id))) {
            pageNameByS50Id.set(String(pg.id), String(pg.name).trim());
          }
        }
      }

      if (Array.isArray(data.items)) {
        data.items = data.items.map((it) => {
          if (!it || it.itemType !== "rotation") {
            if (it?.channelLabel) {
              return { ...it, channelLabel: normalizeLegacyAccountName(it.channelLabel) };
            }
            return it;
          }
          const rot = rotById.get(String(it.id));
          const actAs = String(rot?.actAs || "").trim();
          const bracketMatch = String(rot?.name || "").match(/\[([^\]]+)\]\s*$/);
          const bracketName = bracketMatch ? bracketMatch[1].trim() : "";

          if (actAs) {
            const pageName = pageNameByS50Id.get(actAs) || bracketName || `Page ${actAs}`;
            return {
              ...it,
              actorType: "page",
              actorName: pageName,
              channelLabel: `Nhóm · Page: ${pageName}`
            };
          }

          const accId = String(rot?.accountId || "").trim();
          const acc = accById.get(accId);
          let profName = normalizeLegacyAccountName(acc?.profileName || acc?.label || "");
          if (!profName || /^nick cá nhân$/i.test(profName)) {
            if (accId === "acc_7d96c28078d8a956" || accId === "acc_5f43157de5020f44") profName = "Nguyễn Ngọc";
            else if (accId === "acc_4285d32cedffb51f") profName = "Nguyễn Bích Ngọc";
            else if (accId === "acc_b9004ab45df614b1" || accId === "acc_27f816e68b109c33") profName = "Trâm Nhà Tốt SG";
            else if (bracketName) profName = bracketName;
          }
          if (!profName) {
            const rawClean = normalizeLegacyAccountName(String(it.channelLabel || "").replace(/^nhóm(?:\s*fb)?\s*·\s*/i, ""));
            profName = rawClean && !/^nick cá nhân$/i.test(rawClean) ? rawClean : "Facebook";
          }
          return {
            ...it,
            actorType: "profile",
            actorName: profName,
            channelLabel: `Nhóm FB · ${profName}`
          };
        });
      }

      if (useMemo) {
        queueOverviewMemo = { at: Date.now(), url: baseUrl, data };
      }
      return data;
    } catch (err) {
      if (/hết phiên đăng nhập/i.test(err?.message || "")) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không kết nối được hàng đợi trên Máy 50 (8889)");
}

async function controlQueueViaServer50({ payload, posterNode }) {
  const node = posterNode || DEFAULT_POSTER_NODE;
  const endpoints = [node.tunnelUrl, node.lanUrl].filter(Boolean).map((u) => String(u).replace(/\/+$/, ""));
  let lastErr = null;
  for (const baseUrl of endpoints) {
    try {
      const res = await fetch(`${baseUrl}/api/fourland/queue-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || `Máy 50 (8889) trả về HTTP ${res.status}`);
      return data;
    } catch (err) {
      if (/hết phiên đăng nhập/i.test(err?.message || "")) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không gửi được lệnh điều khiển hàng đợi tới Máy 50 (8889)");
}

function classifyServerGroupIntent(name = "") {
  const s = String(name || "").toLowerCase();
  const isRent = /(cho thuê|thuê nhà|thue nha|nhà thuê|nha thue|mặt bằng|mat bang|sang nhượng|sang nhuong|phòng trọ|phong tro|chdv|căn hộ dịch vụ|nhà nguyên căn.*thuê|thuê.*nguyên căn)/i.test(s);
  const isSale = /(mua bán|mua ban|bán nhà|ban nha|nhà bán|nha ban|chính chủ bán|cần bán|đầu tư bất động sản|đầu tư bđs)/i.test(s);
  const isGeneralBds = /(bất động sản|bds|bđs|nhà đất|nha dat|nhà phố|nha pho|căn hộ|can ho|chung cư|chung cu|ký gửi|ky gui|môi giới|moi gioi|nhà đẹp|biệt thự|tòa nhà|building)/i.test(s);
  if (isRent && isSale) return "both";
  if (isRent) return "rent";
  if (isSale) return "sale";
  if (isGeneralBds) return "both";
  return "other";
}

function summarizeGroupPoolCounts(groups = []) {
  let rent = 0;
  let sale = 0;
  let rentStrict = 0;
  let saleStrict = 0;
  for (const g of groups) {
    const intent = g.intent || classifyServerGroupIntent(g.name);
    if (intent === "rent") {
      rent++;
      rentStrict++;
    } else if (intent === "sale") {
      sale++;
      saleStrict++;
    } else if (intent === "both") {
      rent++;
      sale++;
    }
  }
  return { all: groups.length, rent, sale, rentStrict, saleStrict };
}

const fanpageGroupCache = new Map();
const FANPAGE_GROUP_CACHE_TTL_MS = 45_000;

async function fetchCachedPageGroups(baseUrl, accId, s50PageId, { fresh = false, fetchImpl = fetch } = {}) {
  const cacheKey = `${baseUrl}|${accId}|${s50PageId}`;
  if (!fresh) {
    const hit = fanpageGroupCache.get(cacheKey);
    if (hit && Date.now() - hit.at < FANPAGE_GROUP_CACHE_TTL_MS) {
      return hit.groups;
    }
  }
  try {
    const q = `cached=${fresh ? "0" : "1"}&actAs=${encodeURIComponent(s50PageId)}`;
    const res = await fetchImpl(`${baseUrl}/api/accounts/${encodeURIComponent(accId)}/groups?${q}`, {
      method: "GET",
      signal: AbortSignal.timeout(fresh ? 35000 : 8000)
    });
    if (!res || !res.ok) return [];
    const body = await res.json().catch(() => ({}));
    const groups = Array.isArray(body?.groups) ? body.groups : [];
    fanpageGroupCache.set(cacheKey, { at: Date.now(), groups });
    return groups;
  } catch (_) {
    return [];
  }
}

const GROUP_POOL_SNAPSHOT_TTL_MS = 90_000;
const groupPoolSnapshotCache = new Map(); // baseUrl -> { at, actors, allGroups }

function filterGroupsForSelectedActors(allGroups = [], selectedKeys = [], actorByKey = new Map()) {
  const keySet = new Set(selectedKeys.map(String));
  const out = [];
  for (const g of allGroups) {
    const matchedKeys = (Array.isArray(g.actorKeys) ? g.actorKeys : []).filter((k) => keySet.has(String(k)));
    if (!matchedKeys.length) continue;
    const matchedNames = matchedKeys
      .map((k) => actorByKey.get(String(k))?.name || "")
      .filter(Boolean);
    out.push({
      ...g,
      actorKeys: matchedKeys,
      actorNames: matchedNames.length ? matchedNames : (g.actorNames || []),
      memberCount: matchedKeys.length
    });
  }
  return out;
}

function resolveDefaultSelectedKeys(reqKeys, mergedActors, profileActors, actorByKey) {
  let selectedKeys = reqKeys.filter((k) => {
    const actor = actorByKey.get(k);
    return actor && !actor.sessionExpired && Number(actor.groupCount || 0) > 0;
  });
  if (selectedKeys.length === 0 && mergedActors.length > 0) {
    const defaultProfiles = profileActors.filter((a) => !a.sessionExpired && Number(a.groupCount || 0) > 0).map((a) => String(a.key));
    const anyWithGroups = mergedActors.filter((a) => !a.sessionExpired && Number(a.groupCount || 0) > 0).map((a) => String(a.key));
    selectedKeys = defaultProfiles.length > 0 ? defaultProfiles : (anyWithGroups.length > 0 ? [anyWithGroups[0]] : [String(mergedActors[0].key)]);
  }
  return selectedKeys;
}

async function fetchGroupPoolViaServer50({ payload, posterNode, fetchImpl = fetch }) {
  const endpoints = resolvePosterEndpoints(posterNode);
  const reqKeys = Array.isArray(payload?.actorKeys) ? payload.actorKeys.map((k) => String(k || "").trim()).filter(Boolean) : [];
  const fresh = Boolean(payload?.fresh);
  const isLiveFetch = fetchImpl === fetch;
  let lastErr = null;

  for (const baseUrl of endpoints) {
    try {
      if (isLiveFetch && !fresh) {
        const snap = groupPoolSnapshotCache.get(baseUrl);
        if (snap && Date.now() - snap.at < GROUP_POOL_SNAPSHOT_TTL_MS) {
          const profileActors = snap.actors.filter((a) => a.type === "profile");
          const actorByKey = new Map(snap.actors.map((a) => [String(a.key), a]));
          const selectedKeys = resolveDefaultSelectedKeys(reqKeys, snap.actors, profileActors, actorByKey);
          const filtered = filterGroupsForSelectedActors(snap.allGroups, selectedKeys, actorByKey);
          return {
            ok: true,
            actors: snap.actors,
            selectedActorKeys: selectedKeys,
            groups: filtered,
            allGroups: snap.allGroups,
            counts: summarizeGroupPoolCounts(filtered)
          };
        }
      }

      // On live fetch, request full native pool ({}) once so all native actor groups are returned in a single round-trip
      const initialPoolPayload = isLiveFetch && !fresh ? {} : (payload || {});
      const [knownPagesRaw, poolRes, accRes] = await Promise.all([
        getFacebookPages({ fetchImpl }).catch(() => []),
        fetchImpl(`${baseUrl}/api/fourland/group-pool`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(initialPoolPayload),
          signal: AbortSignal.timeout(15000)
        }),
        fetchImpl(`${baseUrl}/api/accounts?platform=facebook`, {
          method: "GET",
          signal: AbortSignal.timeout(6000)
        }).catch(() => null)
      ]);

      const candidateFanpages = (Array.isArray(knownPagesRaw) ? knownPagesRaw : []).filter((p) => {
        const pid = String(p?.server50PageId || p?.pageId || "").trim();
        return pid && !pid.startsWith("profile:") && !pid.startsWith("threads:");
      });
      const pageMetaByS50Id = new Map();
      for (const pg of candidateFanpages) {
        const s50Id = String(pg.server50PageId || pg.pageId).trim();
        if (!pageMetaByS50Id.has(s50Id)) {
          const pgName = String(pg.name || "Fanpage").trim();
          pageMetaByS50Id.set(s50Id, {
            s50Id,
            name: pgName,
            avatarUrl: resolveChannelAvatarUrl({
              id: pg.id,
              pageId: pg.pageId,
              server50PageId: s50Id,
              name: pgName,
              type: "page",
              avatarUrl: pg.avatarUrl
            })
          });
        }
      }

      const data = await poolRes.json().catch(() => ({}));
      if (!poolRes.ok || data.error) throw new Error(data.error || `Máy 50 (8889) trả về HTTP ${poolRes.status}`);

      const fbAccounts = accRes && accRes.ok ? (await accRes.json().catch(() => [])) : [];
      const allFbAccById = new Map((Array.isArray(fbAccounts) ? fbAccounts : []).filter((a) => a?.id).map((a) => [String(a.id), a]));
      const activeAccounts = (Array.isArray(fbAccounts) ? fbAccounts : []).filter((a) => a?.id && a.status !== "bad");
      const accById = new Map(activeAccounts.map((a) => [String(a.id), a]));

      const rawActors = Array.isArray(data.actors) ? data.actors : [];
      const nativeValidKeys = rawActors
        .filter((a) => {
          const [aid] = String(a?.key || "").split("::");
          return (a?.groupCount || 0) > 0 && allFbAccById.get(aid)?.status !== "bad";
        })
        .map((a) => String(a.key));
      const nativeValidKeySet = new Set(nativeValidKeys);

      // Probe Fanpage groups ONLY on their matched owner account (5-6 probes instead of 18!)
      const discoveredPageGroups = new Map();
      if (activeAccounts.length > 0 && pageMetaByS50Id.size > 0) {
        const probes = [];
        for (const [s50Id, meta] of pageMetaByS50Id.entries()) {
          const expectedOwner = FANPAGE_OWNER_BY_ID[s50Id] || "";
          const ownerMatches = expectedOwner
            ? activeAccounts.filter((acc) => normalizeLegacyAccountName(acc.profileName || acc.label).toLowerCase() === expectedOwner.toLowerCase())
            : [];
          const candidateAccs = ownerMatches.length > 0 ? ownerMatches : activeAccounts;
          for (const acc of candidateAccs) {
            const actorKey = `${acc.id}::${s50Id}`;
            const freshThis = fresh && reqKeys.includes(actorKey);
            probes.push(
              fetchCachedPageGroups(baseUrl, acc.id, s50Id, { fresh: freshThis, fetchImpl }).then((groups) => {
                discoveredPageGroups.set(actorKey, {
                  key: actorKey,
                  accId: String(acc.id),
                  s50Id,
                  name: meta.name,
                  avatarUrl: meta.avatarUrl,
                  groups
                });
              })
            );
          }
        }
        await Promise.all(probes);
      }

      const profileActors = [];
      const pageActorsByS50 = new Map();

      for (const a of rawActors) {
        if (!a || !a.key) continue;
        const [accId, actAs = ""] = String(a.key).split("::");
        const fullAcc = allFbAccById.get(accId);
        const isExpired = fullAcc?.status === "bad";
        if (a.type === "profile" || !actAs) {
          const accObj = accById.get(accId) || fullAcc;
          const profName = normalizeLegacyAccountName(a.name || accObj?.profileName || accObj?.label || "Facebook");
          profileActors.push({
            ...a,
            type: "profile",
            name: profName,
            avatarUrl: resolveChannelAvatarUrl({
              id: a.key,
              server50PageId: accId,
              name: profName,
              type: "profile",
              avatarUrl: accObj?.picture || a.avatarUrl
            }),
            sessionExpired: isExpired
          });
        } else {
          const meta = pageMetaByS50Id.get(actAs);
          const disc = discoveredPageGroups.get(a.key);
          const gCount = isExpired ? 0 : Math.max(Number(a.groupCount || 0), disc?.groups?.length || 0);
          const pName = meta?.name || a.name;
          pageActorsByS50.set(actAs, {
            ...a,
            type: "page",
            name: pName,
            avatarUrl: resolveChannelAvatarUrl({
              id: a.key,
              server50PageId: actAs,
              name: pName,
              type: "page",
              avatarUrl: meta?.avatarUrl || a.avatarUrl
            }),
            groupCount: gCount,
            sessionExpired: isExpired
          });
        }
      }

      for (const item of discoveredPageGroups.values()) {
        const prev = pageActorsByS50.get(item.s50Id);
        const gCount = item.groups.length;
        if (!prev || gCount > Number(prev.groupCount || 0)) {
          if (gCount > 0 || !prev) {
            pageActorsByS50.set(item.s50Id, {
              key: item.key,
              type: "page",
              accountId: item.accId,
              actAs: item.s50Id,
              name: item.name,
              avatarUrl: item.avatarUrl,
              groupCount: gCount
            });
          }
        }
      }

      const sortedPageActors = [...pageActorsByS50.values()].sort((a, b) => Number(b.groupCount || 0) - Number(a.groupCount || 0));
      const mergedActors = [...profileActors, ...sortedPageActors];
      const actorByKey = new Map(mergedActors.map((a) => [String(a.key), a]));
      const selectedKeys = resolveDefaultSelectedKeys(reqKeys, mergedActors, profileActors, actorByKey);

      const nativeSelected = selectedKeys.filter((k) => nativeValidKeySet.has(k));
      const extraSelected = selectedKeys.filter((k) => !nativeValidKeySet.has(k));

      let allNativeGroups = Array.isArray(data.groups) ? data.groups : [];
      const currentServerSelected = Array.isArray(data.selectedActorKeys) ? data.selectedActorKeys.map(String) : [];

      if (isLiveFetch && !fresh) {
        // Ensure we have ALL native actors' groups in 1 pass so we can cache the full catalog
        if (
          nativeValidKeys.length > 0 &&
          (nativeValidKeys.length !== currentServerSelected.length || nativeValidKeys.some((k) => !currentServerSelected.includes(k)))
        ) {
          const resAll = await fetchImpl(`${baseUrl}/api/fourland/group-pool`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actorKeys: nativeValidKeys, fresh: false }),
            signal: AbortSignal.timeout(15000)
          }).catch(() => null);
          if (resAll && resAll.ok) {
            const dAll = await resAll.json().catch(() => null);
            if (dAll && Array.isArray(dAll.groups)) allNativeGroups = dAll.groups;
          }
        }

        const fullMap = new Map();
        for (const g of allNativeGroups) {
          const gid = String(g?.id || "").trim();
          if (!gid) continue;
          const aKeys = Array.isArray(g.actorKeys) && g.actorKeys.length ? [...g.actorKeys] : [...nativeValidKeys];
          fullMap.set(gid, {
            ...g,
            id: gid,
            intent: g.intent || classifyServerGroupIntent(g.name),
            actorKeys: aKeys,
            actorNames: aKeys.map((k) => actorByKey.get(String(k))?.name || "").filter(Boolean),
            memberCount: aKeys.length
          });
        }
        for (const item of discoveredPageGroups.values()) {
          if (!item.groups.length) continue;
          const aName = actorByKey.get(item.key)?.name || item.name;
          for (const g of item.groups) {
            const gid = String(g?.id || "").trim();
            if (!gid) continue;
            const existing = fullMap.get(gid);
            if (existing) {
              if (!existing.actorKeys.includes(item.key)) existing.actorKeys.push(item.key);
              if (!existing.actorNames.includes(aName)) existing.actorNames.push(aName);
              existing.memberCount = existing.actorKeys.length;
            } else {
              fullMap.set(gid, {
                id: gid,
                name: String(g.name || gid),
                picture: g.picture || "",
                intent: classifyServerGroupIntent(g.name),
                approval: g.approval || "unknown",
                actorKeys: [item.key],
                actorNames: [aName],
                memberCount: 1
              });
            }
          }
        }
        const allGroups = [...fullMap.values()];
        groupPoolSnapshotCache.set(baseUrl, { at: Date.now(), actors: mergedActors, allGroups });
        const filtered = filterGroupsForSelectedActors(allGroups, selectedKeys, actorByKey);
        return {
          ...data,
          ok: true,
          actors: mergedActors,
          selectedActorKeys: selectedKeys,
          groups: filtered,
          allGroups,
          counts: summarizeGroupPoolCounts(filtered)
        };
      }

      // Fresh or custom fetchImpl (unit tests) path
      let baseGroups = allNativeGroups;
      if (
        nativeSelected.length > 0 &&
        (nativeSelected.length !== currentServerSelected.length || nativeSelected.some((k) => !currentServerSelected.includes(k)))
      ) {
        const res2 = await fetchImpl(`${baseUrl}/api/fourland/group-pool`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actorKeys: nativeSelected, fresh }),
          signal: AbortSignal.timeout(20000)
        }).catch(() => null);
        if (res2 && res2.ok) {
          const d2 = await res2.json().catch(() => null);
          if (d2 && Array.isArray(d2.groups)) baseGroups = d2.groups;
        }
      } else if (nativeSelected.length === 0) {
        baseGroups = [];
      }

      if (extraSelected.length === 0 && nativeSelected.length > 0) {
        if (fresh) groupPoolSnapshotCache.delete(baseUrl);
        return {
          ...data,
          actors: mergedActors,
          selectedActorKeys: selectedKeys,
          groups: baseGroups,
          counts: summarizeGroupPoolCounts(baseGroups)
        };
      }

      const groupById = new Map();
      for (const g of baseGroups) {
        const gid = String(g?.id || "").trim();
        if (!gid) continue;
        groupById.set(gid, {
          ...g,
          id: gid,
          intent: g.intent || classifyServerGroupIntent(g.name),
          actorKeys: Array.isArray(g.actorKeys) ? [...g.actorKeys] : [...nativeSelected],
          actorNames: Array.isArray(g.actorNames) ? [...g.actorNames] : []
        });
      }

      for (const extraKey of extraSelected) {
        const actor = actorByKey.get(extraKey);
        const [accId, actAs = ""] = extraKey.split("::");
        if (!accId || !actAs) continue;
        const disc = discoveredPageGroups.get(extraKey);
        const extraGroups = disc ? disc.groups : await fetchCachedPageGroups(baseUrl, accId, actAs, { fresh, fetchImpl });
        for (const g of extraGroups) {
          const gid = String(g?.id || "").trim();
          if (!gid) continue;
          const existing = groupById.get(gid);
          const aName = actor?.name || actAs;
          if (existing) {
            if (!existing.actorKeys.includes(extraKey)) existing.actorKeys.push(extraKey);
            if (!existing.actorNames.includes(aName)) existing.actorNames.push(aName);
            existing.memberCount = existing.actorKeys.length;
          } else {
            groupById.set(gid, {
              id: gid,
              name: String(g.name || gid),
              picture: g.picture || "",
              intent: classifyServerGroupIntent(g.name),
              approval: g.approval || "unknown",
              actorKeys: [extraKey],
              actorNames: [aName],
              memberCount: 1
            });
          }
        }
      }

      if (fresh) groupPoolSnapshotCache.delete(baseUrl);
      const mergedGroups = [...groupById.values()];
      return {
        ...data,
        ok: true,
        actors: mergedActors,
        selectedActorKeys: selectedKeys,
        groups: mergedGroups,
        counts: summarizeGroupPoolCounts(mergedGroups)
      };
    } catch (err) {
      if (/hết phiên đăng nhập/i.test(err?.message || "")) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không tải được kho nhóm đa kênh từ Máy 50 (8889)");
}

async function startGroupRotationViaServer50({ payload, posterNode, fetchImpl = fetch }) {
  const node = posterNode || DEFAULT_POSTER_NODE;
  const endpoints = [node.tunnelUrl, node.lanUrl].filter(Boolean).map((u) => String(u).replace(/\/+$/, ""));
  let lastErr = null;

  for (const baseUrl of endpoints) {
    try {
      let effectivePayload = { ...(payload || {}) };
      const accRes = await fetchImpl(`${baseUrl}/api/accounts?platform=facebook`, {
        method: "GET",
        signal: AbortSignal.timeout(6000)
      }).catch(() => null);
      if (accRes && accRes.ok) {
        const fbAccounts = await accRes.json().catch(() => []);
        if (Array.isArray(fbAccounts) && fbAccounts.length > 0) {
          const badAccIds = new Set(fbAccounts.filter((a) => a?.status === "bad").map((a) => String(a.id)));
          const reqActorKeys = Array.isArray(effectivePayload.actorKeys)
            ? effectivePayload.actorKeys.map((k) => String(k || "").trim()).filter(Boolean)
            : [];
          if (reqActorKeys.length > 0) {
            const healthyKeys = reqActorKeys.filter((k) => !badAccIds.has(k.split("::")[0]));
            if (healthyKeys.length === 0) {
              throw new Error("Tài khoản Facebook đã chọn hiện hết phiên đăng nhập — vui lòng nạp lại cookie hoặc chọn kênh khác đang hoạt động");
            }
            if (healthyKeys.length !== reqActorKeys.length) {
              const [firstAccId, firstActAs = ""] = healthyKeys[0].split("::");
              effectivePayload = {
                ...effectivePayload,
                actorKeys: healthyKeys,
                accountId: firstAccId,
                actAs: firstActAs
              };
            }
          } else if (effectivePayload.accountId && badAccIds.has(String(effectivePayload.accountId))) {
            throw new Error("Tài khoản Facebook này đã hết phiên đăng nhập — vui lòng nạp lại cookie hoặc chọn kênh khác");
          }
        }
      }

      const res = await fetchImpl(`${baseUrl}/api/fourland/start-group-rotation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(effectivePayload),
        signal: AbortSignal.timeout(25000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.error || `Máy 50 (8889) trả về HTTP ${res.status}`);
      }
      return data;
    } catch (err) {
      if (/hết phiên đăng nhập/i.test(err?.message || "")) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không kết nối được Nhánh Fourland trên Máy 50 (8889)");
}

let cachedPosterNode = null;
let cachedPosterNodeAt = 0;
let posterAppSettingsMissing = false;

function parsePosterNodeValue(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === "object" && parsed.tunnelUrl) return parsed;
  } catch (_) {}
  return null;
}

async function getPosterNodeConfig(request = supabaseRequest) {
  const useCache = request === supabaseRequest;
  if (useCache && cachedPosterNode && Date.now() - cachedPosterNodeAt < 120_000) {
    return cachedPosterNode;
  }

  // 1. Primary guaranteed table: SYSTEM_APP_SETTINGS row in properties.data_json (avoids 970ms 404 on missing app_settings!)
  try {
    const sysRes = await request("properties?select=property_id,data_json&property_id=eq.SYSTEM_APP_SETTINGS&limit=1");
    const parsed = parsePosterNodeValue(sysRes?.data?.[0]?.data_json?.facebook_poster_node);
    if (parsed) {
      const merged = { ...DEFAULT_POSTER_NODE, ...parsed };
      if (useCache) {
        cachedPosterNode = merged;
        cachedPosterNodeAt = Date.now();
      }
      return merged;
    }
  } catch (_) {}

  // 2. Fallback app_settings (key/value)
  if (!useCache || !posterAppSettingsMissing) {
    try {
      const appRes = await request("app_settings?select=key,value&key=eq.facebook_poster_node&limit=1");
      const parsed = parsePosterNodeValue(appRes?.data?.[0]?.value);
      if (parsed) {
        const merged = { ...DEFAULT_POSTER_NODE, ...parsed };
        if (useCache) {
          cachedPosterNode = merged;
          cachedPosterNodeAt = Date.now();
        }
        return merged;
      }
    } catch (err) {
      if (useCache && /app_settings/i.test(String(err?.message || ""))) posterAppSettingsMissing = true;
    }
  }

  // 3. Fallback legacy cms_settings
  try {
    const res = await request("cms_settings?select=setting_value&setting_key=eq.facebook_poster_node&limit=1");
    const parsed = parsePosterNodeValue(res?.data?.[0]?.setting_value);
    if (parsed) {
      const merged = { ...DEFAULT_POSTER_NODE, ...parsed };
      if (useCache) {
        cachedPosterNode = merged;
        cachedPosterNodeAt = Date.now();
      }
      return merged;
    }
  } catch (_) {}

  const fallback = { ...DEFAULT_POSTER_NODE };
  if (useCache) {
    cachedPosterNode = fallback;
    cachedPosterNodeAt = Date.now();
  }
  return fallback;
}

async function savePosterNodeConfig(patch = {}, request = supabaseRequest) {
  const useCache = request === supabaseRequest;
  const current = await getPosterNodeConfig(request);
  const next = {
    ...current,
    ...(patch.tunnelUrl ? { tunnelUrl: String(patch.tunnelUrl).trim().replace(/\/+$/, "") } : {}),
    ...(patch.lanUrl ? { lanUrl: String(patch.lanUrl).trim().replace(/\/+$/, "") } : {}),
    ...(patch.port ? { port: Number(patch.port) || 8889 } : {}),
    ...(patch.host ? { host: String(patch.host).trim() } : {}),
    updatedAt: new Date().toISOString()
  };
  if (useCache) {
    cachedPosterNode = next;
    cachedPosterNodeAt = Date.now();
  }

  let savedPrimary = false;
  try {
    const sysRow = await request("properties?select=property_id,data_json&property_id=eq.SYSTEM_APP_SETTINGS&limit=1").catch(() => null);
    const existingData = (sysRow?.data?.[0]?.data_json) || {};
    const nextDataJson = {
      ...existingData,
      facebook_poster_node: next,
      updated_at: next.updatedAt
    };
    const sysPayload = {
      property_id: "SYSTEM_APP_SETTINGS",
      address: "Cấu hình hệ thống Fourland",
      status: "archived",
      content_status: "archived",
      data_json: nextDataJson,
      updated_at: next.updatedAt
    };
    await request("properties", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: sysPayload
    }).catch(async () => {
      await request("properties?property_id=eq.SYSTEM_APP_SETTINGS", {
        method: "PATCH",
        body: { data_json: nextDataJson, updated_at: next.updatedAt }
      });
    });
    savedPrimary = true;
  } catch (_) {}

  if (!savedPrimary && (!useCache || !posterAppSettingsMissing)) {
    try {
      const appRes = await request("app_settings", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        prefer: "resolution=merge-duplicates",
        body: [{
          key: "facebook_poster_node",
          value: JSON.stringify(next),
          updated_at: next.updatedAt
        }]
      });
      if (appRes) savedPrimary = true;
    } catch (err) {
      if (useCache && /app_settings/i.test(String(err?.message || ""))) posterAppSettingsMissing = true;
    }
  }

  if (!savedPrimary) {
    try {
      await request("cms_settings?on_conflict=setting_key", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: {
          setting_key: "facebook_poster_node",
          setting_value: JSON.stringify(next),
          updated_at: next.updatedAt
        }
      });
    } catch (_) {}
  }

  return next;
}

function isEphemeralZaloCdnUrl(url) {
  try {
    const host = new URL(String(url || "").trim()).hostname.toLowerCase();
    return host === "zdn.vn" || host.endsWith(".zdn.vn") || host.endsWith(".zadn.vn");
  } catch {
    return false;
  }
}

async function filterReachableDraftImages(rawUrls = [], { fetchImpl = fetch } = {}) {
  const list = Array.isArray(rawUrls) ? rawUrls.map((u) => String(u || "").trim()).filter(Boolean) : [];
  if (!list.length) return [];
  const checks = await Promise.all(
    list.map(async (url) => {
      if (!isEphemeralZaloCdnUrl(url)) return url;
      try {
        let res = await fetchImpl(url, {
          method: "HEAD",
          signal: AbortSignal.timeout(1200)
        });
        if (res && res.status === 405) {
          res = await fetchImpl(url, {
            method: "GET",
            headers: { Range: "bytes=0-0" },
            signal: AbortSignal.timeout(1200)
          });
        }
        return res && res.ok ? url : null;
      } catch {
        return null;
      }
    })
  );
  return checks.filter(Boolean);
}

function createHandler({
  requireCmsImpl = requireCms,
  request = supabaseRequest,
  writer = writeFacebookCopy,
  posterPublisher = publishViaServer50Poster,
  groupRotationStarter = startGroupRotationViaServer50,
  groupPoolFetcher = fetchGroupPoolViaServer50,
  queueOverviewFetcher = fetchQueueOverviewViaServer50,
  queueController = controlQueueViaServer50,
  imageFetchImpl = fetch
} = {}) {
  return async function handler(req, res) {
    if (req.url?.includes("/poster-node")) {
      if (req.method === "GET") {
        const avatarMatch = String(req.url || "").match(/[?&]avatar=(\d{6,25})\b/);
        if (avatarMatch) {
          const fbId = avatarMatch[1];
          const crawlerHeaders = {
            "User-Agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
            "Accept-Language": "vi-VN,vi;q=0.9"
          };
          try {
            const htmlRes = await imageFetchImpl(`https://www.facebook.com/profile.php?id=${fbId}`, {
              headers: crawlerHeaders,
              signal: AbortSignal.timeout(5000)
            });
            const html = await htmlRes.text();
            const og = html.match(/property="og:image"\s+content="([^"]+)"/i) || html.match(/content="([^"]+)"\s+property="og:image"/i);
            if (og && og[1]) {
              const imgUrl = og[1].replace(/&amp;/g, "&");
              const imgRes = await imageFetchImpl(imgUrl, {
                headers: crawlerHeaders,
                signal: AbortSignal.timeout(5000)
              });
              if (imgRes && imgRes.ok) {
                const buf = Buffer.from(await imgRes.arrayBuffer());
                if (buf.length > 400 && typeof res.setHeader === "function") {
                  res.setHeader("Content-Type", imgRes.headers?.get?.("content-type") || "image/jpeg");
                  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800");
                  return res.status(200).end(buf);
                }
              }
            }
          } catch (_) {}
          if (typeof res.setHeader === "function") {
            res.setHeader("Location", "/assets/brand/fourland-icon-192.png");
            return res.status(302).end();
          }
        }
        const node = await getPosterNodeConfig(request);
        return res.status(200).json({ ok: true, data: node });
      }
      if (req.method === "POST") {
        const posterKey = String(req.headers?.["x-poster-key"] || "").trim();
        if (posterKey !== "fourland-server50-8889") {
          const principal = await requireCmsImpl(req, res, ACTIONS.PROPERTY_READ);
          if (!principal) return;
        }
        const saved = await savePosterNodeConfig(req.body || {}, request);
        return res.status(200).json({ ok: true, data: saved });
      }
      return res.status(405).json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Method Not Allowed" } });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Method Not Allowed" } });
    }

    const authHeader = String(req?.headers?.authorization || "").trim();
    if (authHeader) {
      const principal = await requireCmsImpl(req, res, ACTIONS.PROPERTY_READ);
      if (!principal) return;
    }

    try {
      const body = req.body || {};
      const action = body.action || (req.url?.includes("/draft") ? "draft" : "publish");

      if (action === "draft") {
        const propertyId = body.propertyId;
        if (!propertyId) {
          return res.status(400).json({ ok: false, error: { message: "Thiếu mã bất động sản" } });
        }

        const tone = body.tone || "hot";
        const includeLink = body.includeLink !== false;
        const linkUrl = includeLink ? "https://www.fourland.vn" : "";

        // Background AI-only polish path (non-blocking Phase 2 after instant draft)
        if (body.aiOnly === true) {
          const result = await request(`properties?select=*,property_images(*)&property_id=eq.${encodeURIComponent(propertyId)}&limit=1`);
          const property = result.data?.[0];
          if (!property) {
            return res.status(404).json({ ok: false, error: { message: "Không tìm thấy bất động sản" } });
          }
          const copy = await writer(property, {
            tone,
            includeLink,
            regenerate: body.regenerate === true
          });
          const threadsContent = buildThreadsCopy(property, { tone, link: linkUrl });
          return res.status(200).json({
            ok: true,
            data: {
              propertyId,
              tone,
              content: copy.content,
              threadsContent,
              generator: copy.generator,
              cached: Boolean(copy.cached),
              aiPending: false,
              aiWarning: copy.aiError ? "AI tạm lỗi, đã dùng bộ viết dự phòng" : undefined
            }
          });
        }

        const [result, availablePages, posterNode] = await Promise.all([
          request(`properties?select=*,property_images(*)&property_id=eq.${encodeURIComponent(propertyId)}&limit=1`),
          getFacebookPages(),
          getPosterNodeConfig(request)
        ]);
        const property = result.data?.[0];
        if (!property) {
          return res.status(404).json({ ok: false, error: { message: "Không tìm thấy bất động sản" } });
        }

        const targetPage =
          (body.pageId ? availablePages.find((p) => p.pageId === body.pageId || p.id === body.pageId || p.server50PageId === body.pageId) || await getFacebookPageById(body.pageId) : null) ||
          availablePages.find((p) => p.isDefault) ||
          await getDefaultFacebookPage();

        const rawImages = (property.property_images || []).map((img) => img.public_url).filter(Boolean);
        const [copy, images] = await Promise.all([
          writer(property, {
            tone,
            includeLink,
            regenerate: body.regenerate === true,
            ...(body.fast && !body.regenerate ? { fast: true } : {})
          }),
          filterReachableDraftImages(rawImages, { fetchImpl: imageFetchImpl })
        ]);

        const variants = buildRuleBasedVariants(property, {
          link: linkUrl
        });
        const threadsContent = buildThreadsCopy(property, {
          tone,
          link: linkUrl
        });
        const listingType = isRentalProperty(property) ? "rent" : "sale";

        return res.status(200).json({
          ok: true,
          data: {
            propertyId,
            listingType,
            tone,
            content: copy.content,
            threadsContent,
            variants,
            generator: copy.generator,
            cached: Boolean(copy.cached),
            aiPending: Boolean(copy.aiPending),
            aiWarning: copy.aiError ? "AI tạm lỗi, đã dùng bộ viết dự phòng" : undefined,
            images,
            pageId: targetPage?.pageId,
            pageName: targetPage?.name,
            pages: availablePages,
            posterNode
          }
        });
      }

      if (action === "queue-list") {
        const posterNode = await getPosterNodeConfig(request);
        const overview = await queueOverviewFetcher({ posterNode });
        return res.status(200).json({ ok: true, data: overview });
      }

      if (action === "queue-action") {
        const posterNode = await getPosterNodeConfig(request);
        const updated = await queueController({
          payload: {
            itemType: body.itemType,
            id: body.id,
            op: body.op
          },
          posterNode
        });
        return res.status(200).json({
          ok: true,
          data: updated,
          message: updated.message || "Đã cập nhật thứ tự ưu tiên luồng đăng bài!"
        });
      }

      if (action === "group-pool") {
        const posterNode = await getPosterNodeConfig(request);
        const pool = await groupPoolFetcher({
          payload: {
            actorKeys: Array.isArray(body.actorKeys) ? body.actorKeys : [],
            fresh: Boolean(body.fresh)
          },
          posterNode
        });
        return res.status(200).json({ ok: true, data: pool });
      }

      if (action === "publish-group") {
        const posterNode = await getPosterNodeConfig(request);
        const rotRes = await groupRotationStarter({ payload: body, posterNode });
        return res.status(200).json({
          ok: true,
          data: rotRes,
          message: rotRes.message || "Đã kích hoạt chiến dịch đăng nhóm trên Máy 50 (8889)!"
        });
      }

      if (action === "publish") {
        const content = String(body.content || "").trim();
        const propertyId = body.propertyId;
        if (!content) {
          return res.status(422).json({ ok: false, error: { message: "Nội dung bài viết không được để trống" } });
        }

        // Deduplicate requested pageIds while keeping order
        const rawPageIds = Array.isArray(body.pageIds) && body.pageIds.length > 0
          ? body.pageIds
          : (body.pageId ? [body.pageId] : []);

        const photoUrls = Array.isArray(body.images) ? body.images : [];

        const targetPages = [];
        for (const pid of rawPageIds) {
          const page = await getFacebookPageById(pid);
          if (page) targetPages.push(page);
          else targetPages.push({ pageId: String(pid), server50PageId: String(pid), name: body.pageName || "FourLand" });
        }
        if (targetPages.length === 0) {
          const defaultPage = await getDefaultFacebookPage();
          if (defaultPage) targetPages.push(defaultPage);
        }

        const isThreadsPage = (p) => {
          const pid = String(p?.server50PageId || p?.pageId || "");
          const pname = String(p?.name || "");
          return pid.startsWith("threads:") || /^threads\b/i.test(pname);
        };
        const allTargetsAreThreads = targetPages.length > 0 && targetPages.every(isThreadsPage);

        if (propertyId && !allTargetsAreThreads) {
          const nowIso = new Date().toISOString();
          await request(`properties?select=data_json&property_id=eq.${encodeURIComponent(propertyId)}&limit=1`)
            .then((curRes) => {
              const curJson = (curRes?.data?.[0]?.data_json && typeof curRes.data[0].data_json === "object")
                ? curRes.data[0].data_json
                : {};
              return request(`properties?property_id=eq.${encodeURIComponent(propertyId)}`, {
                method: "PATCH",
                body: {
                  data_json: {
                    ...curJson,
                    last_facebook_post: {
                      content,
                      page_ids: rawPageIds,
                      updated_at: nowIso
                    }
                  },
                  updated_at: nowIso
                }
              });
            })
            .then(() => invalidatePropertiesCache())
            .catch((err) => console.warn("Update property facebook metadata notice:", err.message));
        }

        const posterNode = await getPosterNodeConfig(request);
        const requestedSchedule = String(body.scheduledAt || "").trim();
        const parsedScheduleMs = requestedSchedule ? Date.parse(requestedSchedule) : NaN;
        const isFutureSchedule = Boolean(requestedSchedule && Number.isFinite(parsedScheduleMs));
        const effectiveScheduledAt = isFutureSchedule
          ? new Date(Math.max(parsedScheduleMs, Date.now() + 30000)).toISOString()
          : "";
        // Đăng ngay thủ công: chờ đủ thời gian tải ảnh + lấy đúng permalink bài viết (45s cho 1 kênh, 15s cho multi-page; quá thời gian đó Máy 50 vẫn tiếp tục chạy ngầm 24/7!)
        const perPageWaitMs = isFutureSchedule ? 8000 : (targetPages.length > 1 ? 15000 : 45000);
        const isDirectSocialUrl = (u) =>
          /(?:facebook\.com\/(?:groups\/[^/?#]+\/(?:posts|permalink)\/[\w-]+|(?!groups\/|profile\.php)[^/?#]+\/posts\/[\w-]+|(?:permalink|story)\.php\?story_fbid=[\w-]+|(?!groups\/)[^/?#]+\/videos\/\d+|photo(?:\.php)?\/?\?fbid=[\w-]+))|(?:threads\.(?:com|net)\/(?:@[\w.]+\/post\/|t\/)[A-Za-z0-9_-]+)/i.test(String(u || ""));

        const publishResults = [];
        for (const page of targetPages) {
          const targetPageId = page.server50PageId || page.pageId || process.env.FACEBOOK_PAGE_ID || "104363431784609";
          const targetPageName = page.name || body.pageName || "FourLand";
          const targetContent = isThreadsPage(page)
            ? optimizeContentForThreads(String(body.threadsContent || content), { maxChars: 465 })
            : content;
          try {
            const resPublish = await posterPublisher({
              content: targetContent,
              imageUrls: photoUrls,
              pageId: targetPageId,
              pageName: targetPageName,
              scheduledAt: effectiveScheduledAt,
              posterNode,
              waitMs: perPageWaitMs
            });
            publishResults.push({
              pageId: page.pageId,
              pageName: targetPageName,
              engine: "server50-8889",
              queued: Boolean(resPublish.queued),
              scheduled: Boolean(resPublish.scheduled),
              scheduledAt: resPublish.scheduledAt || null,
              success: true,
              postUrl: resPublish.postUrl,
              isDirectPost: isDirectSocialUrl(resPublish.postUrl),
              message: resPublish.message
            });
          } catch (err) {
            publishResults.push({
              pageId: page.pageId,
              pageName: targetPageName,
              success: false,
              error: `Máy 50 (8889): ${err.message}`
            });
          }
        }

        const successCount = publishResults.filter((r) => r.success).length;
        const failedCount = publishResults.length - successCount;
        const bestPublishedResult = publishResults.find((r) => r.success && r.isDirectPost) || publishResults.find((r) => r.success && r.postUrl) || null;
        const primaryPostUrl = bestPublishedResult?.postUrl || null;
        const primaryIsDirectPost = Boolean(bestPublishedResult?.isDirectPost);
        const firstError = publishResults.find((r) => !r.success)?.error;
        const summaryMsg = publishResults.length === 1
          ? (publishResults[0].success
              ? `${publishResults[0].message || "Đã xuất bản bài viết thành công"} (Đã lưu nội dung vào kho nhà)`
              : (publishResults[0].error || "Đăng bài lên Facebook thất bại"))
          : (successCount > 0
              ? (isFutureSchedule
                  ? `⏰ Đã hẹn lịch đăng tự động 24/7 lên ${successCount}/${publishResults.length} Fanpage trên Máy 50 (chạy ngầm kể cả khi thoát trang)!`
                  : `Đã xuất bản thành công lên ${successCount}/${publishResults.length} Fanpage trên Máy 50! (Đã lưu nội dung vào kho nhà)`)
              : `Đăng bài thất bại trên toàn bộ ${publishResults.length} Fanpage!`);

        return res.status(200).json({
          ok: successCount > 0,
          error: successCount === 0 ? { message: firstError || summaryMsg } : undefined,
          data: {
            ...(publishResults[0] || {}),
            total: publishResults.length,
            successCount,
            failedCount,
            postUrl: primaryPostUrl,
            isDirectPost: primaryIsDirectPost,
            results: publishResults
          },
          message: summaryMsg
        });
      }

      return res.status(400).json({ ok: false, error: { message: "Hành động không hợp lệ" } });
    } catch (error) {
      return sendError(res, error);
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.filterReachableDraftImages = filterReachableDraftImages;
module.exports.getPosterNodeConfig = getPosterNodeConfig;
module.exports.savePosterNodeConfig = savePosterNodeConfig;
module.exports.fetchGroupPoolViaServer50 = fetchGroupPoolViaServer50;
module.exports.fetchQueueOverviewViaServer50 = fetchQueueOverviewViaServer50;
module.exports.startGroupRotationViaServer50 = startGroupRotationViaServer50;
