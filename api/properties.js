const { isAdmin } = require("./_admin");
const { parseNaturalQuery, matchAndScoreProperty } = require("./_smartSearch");
const { sendError, supabaseRequest, text } = require("./_supabase");
const { toCardRow } = require("./_cardRow");

function hasConcreteHouseNumber(address = "") {
  const trimmed = String(address || "").trim();
  if (!trimmed) return false;
  if (/^(?:đường\s+)?(?:3[\/-]2|3\s+tháng\s+2)\b/iu.test(trimmed)) return false;
  return /^(?:(?:số|căn|nhà|hẻm|hxh|hbt)\s+)?\d+[a-z]?(?:[\/-]\d+[a-z]?)*\s+[\p{L}]/iu.test(trimmed);
}

function buildSafePropertyDedupeKey(row = {}) {
  const rawAddr = String(row.address || "").trim();
  if (!hasConcreteHouseNumber(rawAddr)) {
    return `id:${row.property_id || Math.random()}`;
  }
  const addrNorm = rawAddr
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
  const distNorm = String(row.district || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
  const priceTxt = String(row.price_text || "").toLowerCase();
  const isSale = /(?:^|[^\p{L}])t[ỷy](?![\p{L}])/iu.test(priceTxt) || (Number(row.price_number) >= 1_000_000_000 && !/tháng|\/th(?![\p{L}])/iu.test(priceTxt));
  return `addr:${addrNorm}|dist:${distNorm}|kind:${isSale ? "sale" : "rent"}`;
}
let memoryCachedActiveRows = null;
let memoryCachedActiveTime = 0;
let memoryCachedArchivedRows = null;
let memoryCachedArchivedTime = 0;
const CACHE_TTL_MS = 25000; // 25 giây cache RAM để phản hồi trong 1-5ms

function invalidatePropertiesCache() {
  memoryCachedActiveRows = null;
  memoryCachedActiveTime = 0;
  memoryCachedArchivedRows = null;
  memoryCachedArchivedTime = 0;
}

async function getPropertiesData(archivedOnly = false, bypassCache = false) {
  const now = Date.now();
  if (!archivedOnly && !bypassCache && memoryCachedActiveRows && (now - memoryCachedActiveTime < CACHE_TTL_MS)) {
    return memoryCachedActiveRows;
  }
  if (archivedOnly && !bypassCache && memoryCachedArchivedRows && (now - memoryCachedArchivedTime < CACHE_TTL_MS)) {
    return memoryCachedArchivedRows;
  }

  const params = new URLSearchParams({
    select: "property_id,status,phone,property_type,address,district,ward,street,area_text,area_number,dimensions,bedrooms,bathrooms,structure,price_text,price_number,legal,commission,image_count,received_at,updated_at,data_json,property_images(position,public_url)",
    order: "received_at.desc",
    limit: "10000"
  });
  params.set("status", archivedOnly ? "eq.archived" : "neq.archived");

  try {
    const result = await supabaseRequest(`properties?${params}`);
    const rawRows = (result.data || []).filter(
      (row) => !String(row?.property_id || "").startsWith("SYSTEM_")
    );
    let rows = rawRows;
    if (!archivedOnly) {
      const seenAddr = new Set();
      const uniqueRows = [];
      for (const row of rawRows) {
        const addrKey = buildSafePropertyDedupeKey(row);
        if (seenAddr.has(addrKey)) {
          continue;
        }
        seenAddr.add(addrKey);
        uniqueRows.push(row);
      }
      rows = uniqueRows;
    }
    if (archivedOnly) {
      memoryCachedArchivedRows = rows;
      memoryCachedArchivedTime = now;
    } else {
      memoryCachedActiveRows = rows;
      memoryCachedActiveTime = now;
    }
    return rows;
  } catch (error) {
    // Stale Fallback: Nếu Supabase bị lỗi mạng hoặc timeout tạm thời, trả về dữ liệu cache gần nhất nếu có
    if (!archivedOnly && memoryCachedActiveRows && memoryCachedActiveRows.length > 0) {
      return memoryCachedActiveRows;
    }
    if (archivedOnly && memoryCachedArchivedRows && memoryCachedArchivedRows.length > 0) {
      return memoryCachedArchivedRows;
    }
    throw error;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "Method Not Allowed" });
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(48, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 24));
    const archivedOnly = req.query.archived === "only";
    if (archivedOnly && !isAdmin(req)) return res.status(401).json({ ok: false, error: "Cần mở quyền quản trị" });

    // 1. Phân tích ngữ nghĩa tự nhiên tiếng Việt (AI NLP Parser)
    const rawQ = String(req.query.q || "").trim();
    const nlp = parseNaturalQuery(rawQ);
    const featuredOnly = req.query.featured === "1" || req.query.featured === "true";
    const idsParam = String(req.query.ids || "").trim();
    const idsFilter = idsParam ? new Set(idsParam.split(",").map(s => s.trim()).filter(Boolean)) : null;
    const sortBy = text(req.query.sortBy) || "newest";
    const bypassCache = Boolean(req.query.fresh === "1");

    const explicitFilters = {
      district: text(req.query.district),
      ward: text(req.query.ward),
      street: text(req.query.street),
      property_type: text(req.query.type),
      timeRange: text(req.query.timeRange),
      rentalStatus: text(req.query.rentalStatus || req.query.status),
      minPrice: text(req.query.minPrice) || null, // parsePriceInput: "15" = 15 triệu, "15tr", "1.5 tỷ", "15.000.000"
      maxPrice: text(req.query.maxPrice) || null,
      minArea: req.query.minArea ? Number(req.query.minArea) : null,
      maxArea: req.query.maxArea ? Number(req.query.maxArea) : null,
      bedrooms: req.query.bedrooms ? Number(req.query.bedrooms) : null
    };

    // Query properties from Supabase with High-Speed In-Memory Cache
    const allRows = await getPropertiesData(archivedOnly, bypassCache);

    // 2. Chấm điểm liên quan, lọc đa tầng và ghim nhà nổi bật lên đầu
    const scoredRows = allRows
      .map(row => {
        const isFeatured = row.status === "featured" || Boolean(row.data_json?.is_featured);
        const isRented = row.status === "rented" || Boolean(row.data_json?.is_rented);
        return {
          row: {
            ...row,
            is_featured: isFeatured,
            is_rented: isRented,
            view_count: Number(row.data_json?.view_count) || 0
          },
          score: matchAndScoreProperty(row, nlp, explicitFilters),
          isFeatured,
          isRented
        };
      })
      .filter(item => {
        if (idsFilter && !idsFilter.has(item.row.property_id)) return false;
        if (item.score <= 0) return false;
        if (featuredOnly && !item.isFeatured) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "price_asc") {
          const pa = a.row.price_number || 999999999999;
          const pb = b.row.price_number || 999999999999;
          return pa - pb;
        }
        if (sortBy === "price_desc") {
          const pa = a.row.price_number || 0;
          const pb = b.row.price_number || 0;
          return pb - pa;
        }
        if (sortBy === "area_desc") {
          const aa = a.row.area_number || 0;
          const ab = b.row.area_number || 0;
          return ab - aa;
        }
        if (sortBy === "oldest") {
          return new Date(a.row.received_at || 0) - new Date(b.row.received_at || 0);
        }
        // Mặc định khi không có từ khóa tìm kiếm: Luôn ưu tiên tin MỚI NHẤT lên đầu trang!
        if (!rawQ) {
          if (a.isFeatured !== b.isFeatured) return b.isFeatured ? 1 : -1;
          return new Date(b.row.received_at || 0) - new Date(a.row.received_at || 0);
        }
        if (b.score !== a.score) return b.score - a.score;
        if (a.isFeatured !== b.isFeatured) return b.isFeatured ? 1 : -1;
        return new Date(b.row.received_at || 0) - new Date(a.row.received_at || 0);
      });

    // Lọc trùng địa chỉ an toàn: chỉ gộp khi có số nhà cụ thể + cùng quận + cùng hình thức Thuê/Bán
    const seenAddresses = new Set();
    const uniqueScoredRows = [];
    for (const item of scoredRows) {
      const addrKey = buildSafePropertyDedupeKey(item.row);
      if (seenAddresses.has(addrKey)) continue;
      seenAddresses.add(addrKey);
      uniqueScoredRows.push(item);
    }

    const total = uniqueScoredRows.length;
    const paginatedRows = uniqueScoredRows
      .slice((page - 1) * pageSize, page * pageSize)
      .map(item => toCardRow(item.row)); // Chỉ gửi trường thẻ cần; chi tiết lấy qua /api/property

    if (isAdmin(req) || req.query._t || req.query.archived) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
    } else {
      // Edge cache kiểu SaaS: CDN giữ 30s, sau đó vẫn trả bản cũ ngay và làm mới ngầm trong 5 phút
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
    }
    res.status(200).json({ ok: true, rows: paginatedRows, total, page, pageSize, parsedNlp: nlp.filters });
  } catch (error) { sendError(res, error); }
};

module.exports.invalidatePropertiesCache = invalidatePropertiesCache;
module.exports.buildSafePropertyDedupeKey = buildSafePropertyDedupeKey;


