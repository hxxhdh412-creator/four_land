function configuration() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(process.env.SUPABASE_SECRET_KEY || "");
  if (!/^https:\/\/.+\.supabase\.co$/i.test(url) || key.length < 20) {
    const error = new Error("Kho dữ liệu chưa được cấu hình");
    error.statusCode = 503;
    throw error;
  }
  return { url, key };
}

const POSTGREST_MAX_ROWS = 1000;

async function supabaseSingleRequest(route, { count = false, method = "GET", body, prefer = "" } = {}) {
  const config = configuration();
  try {
    const response = await fetch(`${config.url}/rest/v1/${route}`, {
      method,
      headers: {
        apikey: config.key,
        ...(!/^sb_(?:secret|publishable)_/i.test(config.key) ? { Authorization: `Bearer ${config.key}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...((count || prefer) ? { Prefer: [count ? "count=exact" : "", prefer].filter(Boolean).join(",") } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000)
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text;
      try { const parsed = JSON.parse(text); message = parsed.message || parsed.error || text; } catch {}
      const error = new Error(`Không truy vấn được dữ liệu (${response.status}): ${String(message).slice(0, 240)}`);
      error.statusCode = 502;
      throw error;
    }
    return {
      data: text ? JSON.parse(text) : [],
      count: Number((response.headers.get("content-range") || "/0").split("/")[1]) || 0
    };
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError" || String(error.message || "").toLowerCase().includes("timeout") || String(error.message || "").toLowerCase().includes("aborted")) {
      const err = new Error("Máy chủ dữ liệu phản hồi chậm, đang tự động kết nối lại...");
      err.statusCode = 504;
      throw err;
    }
    throw error;
  }
}

async function supabaseRequest(route, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const qIndex = typeof route === "string" ? route.indexOf("?") : -1;

  if (method === "GET" && qIndex !== -1) {
    const tablePath = route.slice(0, qIndex);
    const searchParams = new URLSearchParams(route.slice(qIndex + 1));
    const requestedLimit = Number.parseInt(searchParams.get("limit") || "", 10);
    const hasExplicitOffset = searchParams.has("offset");

    if (Number.isFinite(requestedLimit) && requestedLimit > POSTGREST_MAX_ROWS && !hasExplicitOffset) {
      const firstResult = await supabaseSingleRequest(route, { ...options, count: true });
      const allRows = Array.isArray(firstResult.data) ? [...firstResult.data] : [];
      const totalCount = firstResult.count;

      if (allRows.length >= POSTGREST_MAX_ROWS && totalCount > allRows.length) {
        const targetTotal = Math.min(requestedLimit, totalCount);
        const offsets = [];
        for (let off = allRows.length; off < targetTotal; off += POSTGREST_MAX_ROWS) {
          offsets.push(off);
        }
        const CONCURRENCY = 6;
        for (let i = 0; i < offsets.length; i += CONCURRENCY) {
          const wave = offsets.slice(i, i + CONCURRENCY);
          const batchResults = await Promise.all(
            wave.map((off) => {
              const pageParams = new URLSearchParams(searchParams);
              pageParams.set("limit", String(Math.min(POSTGREST_MAX_ROWS, targetTotal - off)));
              pageParams.set("offset", String(off));
              return supabaseSingleRequest(`${tablePath}?${pageParams}`, options);
            })
          );
          for (const res of batchResults) {
            if (Array.isArray(res.data) && res.data.length > 0) {
              allRows.push(...res.data);
            }
          }
        }
      } else {
        while (
          allRows.length >= POSTGREST_MAX_ROWS &&
          allRows.length < requestedLimit &&
          allRows.length % POSTGREST_MAX_ROWS === 0
        ) {
          const pageParams = new URLSearchParams(searchParams);
          const remaining = requestedLimit - allRows.length;
          pageParams.set("limit", String(Math.min(POSTGREST_MAX_ROWS, remaining)));
          pageParams.set("offset", String(allRows.length));
          const nextResult = await supabaseSingleRequest(`${tablePath}?${pageParams}`, options);
          const nextBatch = Array.isArray(nextResult.data) ? nextResult.data : [];
          if (nextBatch.length === 0) break;
          allRows.push(...nextBatch);
          if (nextBatch.length < POSTGREST_MAX_ROWS) break;
        }
      }

      return {
        data: allRows.slice(0, requestedLimit),
        count: totalCount || allRows.length
      };
    }
  }

  return supabaseSingleRequest(route, options);
}


function text(value, max = 120) {
  return String(value || "").trim().slice(0, max);
}

function safeSearch(value) {
  return text(value).replace(/[,*()"']/g, " ").replace(/\s+/g, " ").trim();
}

function sendError(res, error) {
  res.status(error.statusCode || 500).json({ ok: false, error: error.message || "Lỗi máy chủ" });
}

module.exports = { configuration, safeSearch, sendError, supabaseRequest, text };
