const test = require("node:test");
const assert = require("node:assert/strict");
const { generateFacebookPost, buildKillerHeadline, formatSafeLocation, stripHouseNumber, publishToComposioFacebook } = require("../server/cms-facebook");
const { createHandler } = require("../api/_cms-facebook");

const fixtureProperty = {
  property_id: "BDS-TEST-001",
  address: "123/45 Lê Văn Sỹ, Phường 1, Quận Tân Bình",
  district: "Tân Bình",
  ward: "Phường 1",
  street: "Lê Văn Sỹ",
  property_type: "Nhà phố",
  price_text: "15 tỷ",
  area_text: "80m²",
  dimensions: "4x20m",
  structure: "1 trệt 3 lầu sân thượng",
  legal: "Sổ hồng riêng",
  phone: "0901234567",
  bedrooms: 4,
  bathrooms: 4
};

test("stripHouseNumber removes exact house number prefix", () => {
  assert.equal(stripHouseNumber("123/45 Lê Văn Sỹ, Phường 1, Quận Tân Bình"), "Lê Văn Sỹ");
  assert.equal(stripHouseNumber("Số 10 Nguyễn Huệ"), "Nguyễn Huệ");
  assert.equal(stripHouseNumber("Hẻm 456 Hai Bà Trưng"), "Hai Bà Trưng");
});

test("formatSafeLocation formats location without exact house number", () => {
  const loc = formatSafeLocation(fixtureProperty);
  assert.match(loc, /Đường Lê Văn Sỹ/);
  assert.match(loc, /Tân Bình/);
  assert.doesNotMatch(loc, /123\/45/);
});

test("generateFacebookPost generates 3 distinct tones for Vietnamese real estate", () => {
  const hotPost = generateFacebookPost(fixtureProperty, { tone: "hot", pageName: "Ngọc Ngà Tốt" });
  assert.match(hotPost, /🔥 SIÊU PHẨM/);
  assert.match(hotPost, /15 tỷ/);
  assert.match(hotPost, /Ngọc Ngà Tốt/);
  assert.match(hotPost, /#NgocNgaTot/);

  const quickPost = generateFacebookPost(fixtureProperty, { tone: "quick", pageName: "Ngọc Ngà Tốt" });
  assert.match(quickPost, /⚡ CHÍNH CHỦ GỬI BÁN/);
  assert.match(quickPost, /Hotline\/Zalo/);

  const detailPost = generateFacebookPost(fixtureProperty, { tone: "detail", pageName: "Ngọc Ngà Tốt" });
  assert.match(detailPost, /🏡 \[BẤT ĐỘNG SẢN CHỌN LỌC\]/);
  assert.match(detailPost, /THÔNG TIN CHI TIẾT/);
});

test("buildKillerHeadline generates killer headline with exact real estate pattern", () => {
  const nguyenXiProperty = {
    address: "Mặt tiền Nguyễn Xí, Phường 26, Quận Bình Thạnh",
    district: "Bình Thạnh",
    ward: "Phường 26",
    street: "Nguyễn Xí",
    area_text: "50m²",
    structure: "3 tầng",
    bedrooms: 4,
    bathrooms: 3,
    price_text: "9.5 tỷ"
  };
  const headline = buildKillerHeadline(nguyenXiProperty, { tone: "hot" });
  assert.match(headline, /🔥 MẶT TIỀN KINH DOANH • NGUYỄN XÍ, P\. 26, BÌNH THẠNH - 50M² ❌ 3 TẦNG • 4PN 3WC • 9\.5 TỶ 🔥/);

  const post = generateFacebookPost(nguyenXiProperty, { tone: "hot", pageName: "Ngọc Nhà Tốt" });
  assert.match(post, /MẶT TIỀN KINH DOANH • NGUYỄN XÍ/);
  assert.match(post, /50M² ❌ 3 TẦNG • 4PN 3WC/);
  assert.match(post, /9\.5 TỶ/);
});

test("generateFacebookPost differentiates rent and deduplicates identical dimensions", () => {
  const rentalProperty = {
    address: "1199 Hoàng Sa, Phường 5, Quận Tân Bình",
    district: "Tân Bình",
    ward: "Phường 5",
    street: "Hoàng Sa",
    area_text: "10x10",
    dimensions: "10x10",
    structure: "trệt lửng LDR",
    price_text: "30 triệu",
    property_type: "Nhà thuê",
    notes: "Mặt tiền kinh doanh"
  };

  const post = generateFacebookPost(rentalProperty, { tone: "hot", pageName: "FourLand" });
  assert.match(post, /MẶT TIỀN KINH DOANH CHO THUÊ • HOÀNG SA, P\. 5, TÂN BÌNH - 10x10m ❌ TRỆT LỬNG • 30 TRIỆU\/THÁNG/);
  assert.doesNotMatch(post, /mua an cư hoặc đầu tư giữ tiền/);
  assert.doesNotMatch(post, /công chứng sang tên/);
  assert.match(post, /Giá thuê: 30 triệu\/tháng/);
  assert.match(post, /nhận diện thương hiệu/);
  assert.match(post, /#ChoThueNha/);
  const dimMatches = post.match(/10x10/g) || [];
  assert.equal(dimMatches.length, 2);
});

test("isRentalProperty correctly identifies raw Zalo rental post with broker signature", () => {
  const zaloRental = {
    property_id: "BDS-20260904-6E92FD54",
    property_type: "Nhà thuê",
    group_name: "THUÊ 4 LAND TB- GV-TP",
    address: "MB 1199 Hoàng Sa",
    street: "Hoàng Sa",
    district: "Tân Bình",
    ward: "Phường 5",
    price_text: "30 triệu",
    price_number: 30000000,
    area_text: "10x10",
    dimensions: "10x10",
    structure: "trệt lửng LDR",
    raw_text: "MB 1199 Hoàng Sa, P.5, Q.Tân Bình\n10x10 trệt lửng LDR \n30tr hhtt 0922570579\nNgọc Nhà Thuê Và Bán"
  };

  const post = generateFacebookPost(zaloRental, { tone: "hot", pageName: "Ngọc Nhà Tốt" });
  assert.match(post, /🔥 CHO THUÊ MẶT BẰNG KINH DOANH • HOÀNG SA, P\. 5, TÂN BÌNH - 10x10m ❌ TRỆT LỬNG • 30 TRIỆU\/THÁNG 🔥/);
  assert.match(post, /💥 Vị trí kinh doanh đắc địa - Mặt bằng đẹp thông thoáng/);
  assert.match(post, /Giá thuê: 30 triệu\/tháng \(thương lượng chính chủ\)/);
  assert.match(post, /Hợp đồng thuê: Ký lâu dài ổn định/);
  assert.match(post, /THƯƠNG LƯỢNG GIÁ THUÊ/);
  assert.doesNotMatch(post, /mua an cư/);
  assert.doesNotMatch(post, /đầu tư giữ tiền/);
  assert.doesNotMatch(post, /công chứng sang tên/);
});

test("publishToComposioFacebook provides clean simulation when API key is not configured", async () => {
  const result = await publishToComposioFacebook({
    content: "Test bài đăng Fourland",
    imageUrls: ["https://example.com/img1.jpg"],
    pageName: "Ngọc Ngà Tốt"
  });

  assert.equal(result.ok, true);
  assert.match(result.postUrl, /https:\/\/www\.facebook\.com\//);
  assert.equal(result.pageName, "Ngọc Ngà Tốt");
});

test("publishToComposioFacebook surfaces Graph API failures instead of simulating success", async () => {
  await assert.rejects(
    () => publishToComposioFacebook({
      content: "Bài kiểm tra lỗi Facebook",
      pageId: "104363431784609",
      pageToken: "expired-token",
      imageUrls: ["https://cdn.example.test/house.jpg"],
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "Invalid OAuth access token", code: 190 } })
      })
    }),
    /Facebook API: Invalid OAuth access token/
  );
});

test("Facebook Studio API handler creates draft with safe property facts", async () => {
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({
      data: [{ ...fixtureProperty, property_images: [{ public_url: "https://example.com/photo1.jpg" }] }]
    })
  });

  const req = {
    method: "POST",
    body: { action: "draft", propertyId: "BDS-TEST-001", tone: "hot" },
    headers: {}
  };

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.ok, true);
  assert.match(jsonBody.data.content, /📲 Ngọc: 0376789808/);
  assert.match(jsonBody.data.content, /15 tỷ/);
  assert.doesNotMatch(jsonBody.data.content, /123\/45/);
  assert.doesNotMatch(jsonBody.data.content, /0901234567/);
  assert.equal(jsonBody.data.generator, "rules");
  assert.equal(jsonBody.data.images.length, 1);
});

test("Facebook Studio API handler publishes post successfully", async () => {
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" })
  });

  const req = {
    method: "POST",
    body: {
      action: "publish",
      content: "Nhà đẹp Tân Bình cần bán gấp",
      images: ["https://example.com/img1.jpg"],
      pageName: "Ngọc Ngà Tốt"
    },
    headers: {}
  };

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.ok, true);
  assert.match(jsonBody.data.postUrl, /facebook\.com/);
});

test("Facebook Studio API handler schedules 24/7 Fanpage post via Server 50 without immediate Composio publish", async () => {
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const capturedCalls = [];
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({ data: [] }),
    posterPublisher: async (payload) => {
      capturedCalls.push(payload);
      return {
        ok: true,
        engine: "server50-8889",
        scheduled: true,
        scheduledAt: payload.scheduledAt,
        postId: "post_sched_001",
        postUrl: `https://www.facebook.com/profile.php?id=${payload.pageId}`,
        pageName: payload.pageName,
        message: `⏰ Đã hẹn lịch đăng Fanpage ${payload.pageName} lúc 19:30`
      };
    }
  });

  const req = {
    method: "POST",
    body: {
      action: "publish",
      content: "Nhà đẹp Tân Bình hẹn giờ đăng 24/7",
      images: ["https://cdn.fourland.vn/house1.jpg"],
      pageIds: ["104363431784609", "106656702112510"],
      scheduledAt: futureIso
    },
    headers: {}
  };

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.ok, true);
  assert.equal(capturedCalls.length, 2);
  assert.equal(capturedCalls[0].scheduledAt, futureIso);
  assert.equal(jsonBody.data.scheduled, true);
  assert.equal(jsonBody.data.scheduledAt, futureIso);
  assert.equal(jsonBody.data.successCount, 2);
  assert.match(jsonBody.message, /Đã hẹn lịch đăng tự động 24\/7/);
});

test("Facebook Studio API handler sends full copy to Fanpage and <500-char optimized copy to Threads simultaneously", async () => {
  const capturedCalls = [];
  const longFacebookPost = [
    "🔥 CĂN 4.1x25 Ở ĐƯỜNG NGUYỄN TƯ GIẢN, GÒ VẤP – ĐẮT HAY ĐÁNG TIỀN?",
    "Nếu gia đình đang cần một căn nhà rộng rãi để mỗi người đều có không gian riêng tư thoải mái thì căn nhà phố này rất đáng để ghé xem trực tiếp ngay tuần này.",
    "Kích thước 4.1x25m, kết cấu 1 trệt 3 lầu sân thượng thoáng mát – bố trí 4 phòng ngủ lớn, 5 WC riêng biệt. Phòng khách rộng để vừa xe hơi và bộ sofa lớn.",
    "🌿 Hẻm xe hơi thông thoáng, khu dân cư đồng bộ an ninh, gần chợ và trường học các cấp, di chuyển ra sân bay chỉ khoảng 10 phút.",
    "✨ Nhà mới sạch sẽ, ánh sáng tự nhiên ngập tràn các tầng, có ban công trồng cây xanh thư giãn cuối ngày.",
    "📄 Pháp lý: Sổ hồng riêng hoàn công chuẩn.",
    "💰 Giá thuê: 15 triệu/tháng.",
    "🌐 Xem thêm nhà tại: https://www.fourland.vn",
    "📲 Ngọc: 0376789808",
    "✨ Hỗ trợ tìm nhà theo khu vực & ngân sách, làm việc chính chủ."
  ].join("\n\n");

  assert.ok(longFacebookPost.length > 650);

  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({ data: [] }),
    posterPublisher: async (payload) => {
      capturedCalls.push(payload);
      return {
        ok: true,
        engine: "server50-8889",
        postId: `post_${payload.pageId}`,
        postUrl: `https://www.threads.com/@peter.digital_art`,
        pageName: payload.pageName
      };
    }
  });

  const req = {
    method: "POST",
    body: {
      action: "publish",
      content: longFacebookPost,
      images: ["https://cdn.fourland.vn/house1.jpg"],
      pageIds: ["104363431784609", "threads:acc_f36e9f891e8afc27"]
    },
    headers: {}
  };

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };

  await handler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.ok, true);
  assert.equal(capturedCalls.length, 2);

  const fbCall = capturedCalls.find((c) => !String(c.pageId).startsWith("threads:"));
  const threadsCall = capturedCalls.find((c) => String(c.pageId).startsWith("threads:"));
  assert.ok(fbCall && threadsCall);
  assert.equal(fbCall.content, longFacebookPost);
  assert.ok(threadsCall.content.length <= 475, `Threads content must be <= 475 chars, got ${threadsCall.content.length}`);
  assert.match(threadsCall.content, /15 triệu\/tháng/);
  assert.match(threadsCall.content, /0376789808/);
  assert.match(threadsCall.content, /https:\/\/www\.fourland\.vn/);
});

test("Facebook Studio API handler lists queue overview and prioritizes queued item", async () => {
  const actionsReceived = [];
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({ data: [] }),
    queueOverviewFetcher: async () => ({
      ok: true,
      summary: { activeTotal: 2, runningCount: 1, waitingCount: 1, doneCount: 5, failedCount: 0 },
      items: [
        { id: "rot_1", itemType: "rotation", status: "running", channelLabel: "Nhóm FB · Nguyễn Ngọc", canPrioritize: false },
        { id: "post_2", itemType: "post", status: "queued", channelLabel: "Threads · @peter.digital_art", canPrioritize: true }
      ]
    }),
    queueController: async ({ payload }) => {
      actionsReceived.push(payload);
      return {
        ok: true,
        message: "⚡ Đã đẩy bài đăng lên đầu hàng đợi ưu tiên!",
        summary: { activeTotal: 2, runningCount: 1, waitingCount: 1, doneCount: 5, failedCount: 0 },
        items: [
          { id: "post_2", itemType: "post", status: "queued", priorityAt: new Date().toISOString(), channelLabel: "Threads · @peter.digital_art", canPrioritize: true },
          { id: "rot_1", itemType: "rotation", status: "running", channelLabel: "Nhóm FB · Nguyễn Ngọc", canPrioritize: true }
        ]
      };
    }
  });

  const makeRes = () => {
    const out = { code: 0, body: null };
    return {
      out,
      res: {
        status(c) { out.code = c; return this; },
        json(b) { out.body = b; return this; }
      }
    };
  };

  const listCall = makeRes();
  await handler({ method: "POST", body: { action: "queue-list" }, headers: {} }, listCall.res);
  assert.equal(listCall.out.code, 200);
  assert.equal(listCall.out.body.ok, true);
  assert.equal(listCall.out.body.data.summary.activeTotal, 2);
  assert.equal(listCall.out.body.data.items.length, 2);

  const prioCall = makeRes();
  await handler({ method: "POST", body: { action: "queue-action", itemType: "post", id: "post_2", op: "prioritize" }, headers: {} }, prioCall.res);
  assert.equal(prioCall.out.code, 200);
  assert.equal(prioCall.out.body.ok, true);
  assert.equal(actionsReceived.length, 1);
  assert.deepEqual(actionsReceived[0], { itemType: "post", id: "post_2", op: "prioritize" });
  assert.match(prioCall.out.body.message, /ưu tiên/i);
});

test("Facebook Studio API handler waits 45s for single-channel publish and flags exact post permalinks", async () => {
  const captured = [];
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({ data: [] }),
    posterPublisher: async (payload) => {
      captured.push(payload);
      return {
        ok: true,
        engine: "server50-8889",
        queued: false,
        postId: "post_exact_001",
        postUrl: "https://www.facebook.com/permalink.php?story_fbid=pfbid02AbCdEf123456&id=100066639715025",
        pageName: payload.pageName
      };
    }
  });

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; }
  };

  await handler({
    method: "POST",
    body: {
      action: "publish",
      content: "Test exact pfbid permalink",
      images: ["https://cdn.fourland.vn/house1.jpg"],
      pageIds: ["104363431784609"]
    },
    headers: {}
  }, res);

  assert.equal(statusCode, 200);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].waitMs, 45000);
  assert.equal(jsonBody.data.isDirectPost, true);
  assert.match(jsonBody.data.postUrl, /story_fbid=pfbid02AbCdEf123456/);
});

test("Facebook Studio API handler supports multi-channel group-pool and random multi-actor publish-group", async () => {
  let poolPayload = null;
  let rotPayload = null;
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({
      data: [{
        property_id: "BDS-RENT-99",
        address: "100 Lê Đại Hành, Quận 11",
        district: "Quận 11",
        street: "Lê Đại Hành",
        property_type: "Nhà thuê",
        price_text: "35 triệu/tháng",
        property_images: []
      }]
    }),
    groupPoolFetcher: async ({ payload }) => {
      poolPayload = payload;
      return {
        ok: true,
        actors: [
          { key: "acc_1::", name: "Nguyễn Ngọc", type: "profile", groupCount: 500 },
          { key: "acc_2::", name: "Nguyễn Bích Ngọc", type: "profile", groupCount: 320 },
          { key: "acc_1::100083339924743", name: "Ngọc Nhà Tốt", type: "page", groupCount: 318 }
        ],
        groups: [
          { id: "g1", name: "Cho Thuê Nhà Nguyên Căn TP.HCM", intent: "rent", memberCount: 2 },
          { id: "g2", name: "Mua Bán Nhà Phố Chính Chủ", intent: "sale", memberCount: 1 }
        ],
        counts: { all: 2, rent: 1, sale: 1 }
      };
    },
    groupRotationStarter: async ({ payload }) => {
      rotPayload = payload;
      return {
        ok: true,
        id: "rot_multi_1",
        rotationIds: ["rot_multi_1", "rot_multi_2", "rot_multi_3"],
        channelCount: 3,
        groupCount: 30,
        distribution: [
          { label: "Nguyễn Ngọc", count: 10 },
          { label: "Nguyễn Bích Ngọc", count: 10 },
          { label: "Ngọc Nhà Tốt", count: 10 }
        ],
        message: "Đã kích hoạt rải random 30 nhóm chia tải an toàn qua 3 kênh!"
      };
    }
  });

  const makeRes = () => {
    const out = { code: 0, body: null };
    return {
      out,
      res: {
        status(c) { out.code = c; return this; },
        json(b) { out.body = b; return this; }
      }
    };
  };

  const draftCall = makeRes();
  await handler({ method: "POST", body: { action: "draft", propertyId: "BDS-RENT-99" }, headers: {} }, draftCall.res);
  assert.equal(draftCall.out.code, 200);
  assert.equal(draftCall.out.body.data.listingType, "rent");

  const poolCall = makeRes();
  await handler({
    method: "POST",
    body: { action: "group-pool", actorKeys: ["acc_1::", "acc_2::", "acc_1::100083339924743"] },
    headers: {}
  }, poolCall.res);
  assert.equal(poolCall.out.code, 200);
  assert.deepEqual(poolPayload.actorKeys, ["acc_1::", "acc_2::", "acc_1::100083339924743"]);
  assert.equal(poolCall.out.body.data.actors.length, 3);

  const pubCall = makeRes();
  await handler({
    method: "POST",
    body: {
      action: "publish-group",
      actorKeys: ["acc_1::", "acc_2::", "acc_1::100083339924743"],
      groups: [{ id: "g1", name: "Nhóm 1" }, { id: "g2", name: "Nhóm 2" }],
      variants: ["Nội dung test"]
    },
    headers: {}
  }, pubCall.res);
  assert.equal(pubCall.out.code, 200);
  assert.equal(rotPayload.actorKeys.length, 3);
  assert.equal(pubCall.out.body.data.channelCount, 3);
});

test("Facebook Studio draft filters out expired 404 zdn.vn URLs while keeping valid Supabase and alive zdn.vn URLs", async () => {
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-admin-01", role: "super_admin" }),
    request: async () => ({
      data: [{
        property_id: "BDS-ZDN-MIX",
        address: "10 Phạm Văn Đồng, Bình Thạnh",
        district: "Bình Thạnh",
        street: "Phạm Văn Đồng",
        property_type: "Nhà thuê",
        price_text: "40 triệu/tháng",
        property_images: [
          { public_url: "https://ehxyooqncswklijutcgc.supabase.co/storage/v1/object/public/property-images/BDS-1/1.jpg" },
          { public_url: "https://photo-stal-22.zdn.vn/gr/jpg/dead/expired.jpg" },
          { public_url: "https://photo-stal-10.zdn.vn/gr/jpg/alive/ok.jpg" }
        ]
      }]
    }),
    imageFetchImpl: async (url) => ({
      ok: !url.includes("/dead/"),
      status: url.includes("/dead/") ? 404 : 200
    })
  });

  let statusCode = 0;
  let jsonBody = null;
  const res = {
    status(c) { statusCode = c; return this; },
    json(b) { jsonBody = b; return this; }
  };

  await handler({ method: "POST", body: { action: "draft", propertyId: "BDS-ZDN-MIX" }, headers: {} }, res);
  assert.equal(statusCode, 200);
  assert.deepEqual(jsonBody.data.images, [
    "https://ehxyooqncswklijutcgc.supabase.co/storage/v1/object/public/property-images/BDS-1/1.jpg",
    "https://photo-stal-10.zdn.vn/gr/jpg/alive/ok.jpg"
  ]);
});

test("savePosterNodeConfig and getPosterNodeConfig persist tunnelUrl in SYSTEM_APP_SETTINGS when cms_settings is missing", async () => {
  const { savePosterNodeConfig, getPosterNodeConfig } = require("../api/_cms-facebook");
  let sysDataJson = {};
  const mockReq = async (path, opts = {}) => {
    if (path.startsWith("app_settings")) throw new Error("relation app_settings does not exist");
    if (path.startsWith("cms_settings")) throw new Error("relation cms_settings does not exist");
    if (path.startsWith("properties") && (!opts.method || opts.method === "GET")) {
      return { data: [{ property_id: "SYSTEM_APP_SETTINGS", data_json: sysDataJson }] };
    }
    if (path.startsWith("properties") && (opts.method === "POST" || opts.method === "PATCH")) {
      sysDataJson = opts.body.data_json;
      return { data: [opts.body] };
    }
    return { data: [] };
  };

  await savePosterNodeConfig({ tunnelUrl: "https://fresh-live-tunnel.trycloudflare.com/" }, mockReq);
  assert.equal(sysDataJson.facebook_poster_node.tunnelUrl, "https://fresh-live-tunnel.trycloudflare.com");

  const loaded = await getPosterNodeConfig(mockReq);
  assert.equal(loaded.tunnelUrl, "https://fresh-live-tunnel.trycloudflare.com");
});

test("fetchGroupPoolViaServer50 enriches Fanpage actors from pageGroupsCache and isolates Fanpage groups when selected", async () => {
  const { fetchGroupPoolViaServer50 } = require("../api/_cms-facebook");
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/api/fourland/group-pool")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          actors: [
            { key: "acc_ngoc::", type: "profile", name: "Nguyễn Ngọc", groupCount: 500 },
            { key: "acc_bich::100066639715025", type: "page", name: "FourLand", groupCount: 178 }
          ],
          selectedActorKeys: ["acc_ngoc::"],
          groups: [{ id: "g_prof_1", name: "Cho Thuê Nhà Quận 1", intent: "rent" }]
        })
      };
    }
    if (u.includes("/api/accounts?platform=facebook")) {
      return {
        ok: true,
        json: async () => [
          { id: "acc_ngoc", platform: "facebook", status: "ok", label: "Nguyễn Ngọc" },
          { id: "acc_bich", platform: "facebook", status: "ok", label: "Nguyễn Bích Ngọc" }
        ]
      };
    }
    if (u.includes("/api/accounts/acc_ngoc/groups") && u.includes("actAs=100083339924743")) {
      return {
        ok: true,
        json: async () => ({
          groups: [
            { id: "g_page_1", name: "Mua Bán Nhà Đất TP.HCM" },
            { id: "g_page_2", name: "Cho Thuê Mặt Bằng Sài Gòn" }
          ]
        })
      };
    }
    return { ok: true, json: async () => ({ groups: [] }) };
  };

  const res = await fetchGroupPoolViaServer50({
    payload: { actorKeys: ["acc_ngoc::100083339924743"], fresh: false },
    posterNode: { tunnelUrl: "https://mock-s50.trycloudflare.com", lanUrl: "" },
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  const ngocPage = res.actors.find((a) => a.key === "acc_ngoc::100083339924743");
  assert.ok(ngocPage, "Ngọc Nhà Tốt Fanpage actor should be enriched from pageGroupsCache");
  assert.equal(ngocPage.groupCount, 2);
  assert.deepEqual(res.selectedActorKeys, ["acc_ngoc::100083339924743"]);
  assert.deepEqual(
    res.groups.map((g) => g.id),
    ["g_page_1", "g_page_2"],
    "Fallback profile groups must not leak when only an enriched Fanpage is selected"
  );
  assert.equal(res.counts.all, 2);
  assert.equal(res.counts.sale, 1);
  assert.equal(res.counts.rent, 1);
});

test("fetchQueueOverviewViaServer50 resolves real Fanpage and profile names instead of generic Nick cá nhân", async () => {
  const { fetchQueueOverviewViaServer50 } = require("../api/_cms-facebook");
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/api/fourland/queue-overview")) {
      return {
        ok: true,
        json: async () => ({
          items: [
            { id: "rot_page_1", itemType: "rotation", channelType: "group", channelLabel: "Nhóm FB · Nick cá nhân" },
            { id: "rot_prof_1", itemType: "rotation", channelType: "group", channelLabel: "Nhóm FB · Nick cá nhân" }
          ]
        })
      };
    }
    if (u.endsWith("/api/mk/rotations")) {
      return {
        ok: true,
        json: async () => [
          { id: "rot_page_1", accountId: "acc_5f43157de5020f44", actAs: "100083339924743", name: "BĐS Fourland [Ngọc Nhà Tốt]" },
          { id: "rot_prof_1", accountId: "acc_5f43157de5020f44", actAs: "", name: "BĐS Fourland" }
        ]
      };
    }
    if (u.endsWith("/api/accounts")) {
      return {
        ok: true,
        json: async () => [
          { id: "acc_5f43157de5020f44", platform: "facebook", label: "Nguyễn Ngọc", profileName: "Nguyễn Ngọc" }
        ]
      };
    }
    return { ok: true, json: async () => [] };
  };

  const ov = await fetchQueueOverviewViaServer50({
    posterNode: { tunnelUrl: "https://mock-s50.trycloudflare.com", lanUrl: "" },
    fetchImpl: mockFetch
  });

  assert.equal(ov.items[0].actorType, "page");
  assert.equal(ov.items[0].actorName, "Ngọc Nhà Tốt");
  assert.equal(ov.items[0].channelLabel, "Nhóm · Page: Ngọc Nhà Tốt");
  assert.equal(ov.items[1].actorType, "profile");
  assert.equal(ov.items[1].actorName, "Nguyễn Ngọc");
  assert.equal(ov.items[1].channelLabel, "Nhóm FB · Nguyễn Ngọc");
});

test("startGroupRotationViaServer50 strips expired bad accounts and throws when all selected channels are expired", async () => {
  const { startGroupRotationViaServer50 } = require("../api/_cms-facebook");
  let sentBody = null;
  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/api/accounts?platform=facebook")) {
      return {
        ok: true,
        json: async () => [
          { id: "acc_dead", status: "bad" },
          { id: "acc_live", status: "ok" }
        ]
      };
    }
    if (u.endsWith("/api/fourland/start-group-rotation")) {
      sentBody = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ ok: true, id: "rot_ok_1" }) };
    }
    return { ok: true, json: async () => ({}) };
  };

  const res = await startGroupRotationViaServer50({
    payload: {
      actorKeys: ["acc_dead::", "acc_live::"],
      accountId: "acc_dead",
      groups: [{ id: "g1", name: "Nhóm 1" }],
      variants: ["Nội dung"]
    },
    posterNode: { tunnelUrl: "https://mock-s50.trycloudflare.com", lanUrl: "" },
    fetchImpl: mockFetch
  });
  assert.equal(res.id, "rot_ok_1");
  assert.deepEqual(sentBody.actorKeys, ["acc_live::"]);
  assert.equal(sentBody.accountId, "acc_live");

  await assert.rejects(
    () =>
      startGroupRotationViaServer50({
        payload: { actorKeys: ["acc_dead::"], accountId: "acc_dead", groups: [{ id: "g1", name: "Nhóm 1" }], variants: ["Nội dung"] },
        posterNode: { tunnelUrl: "https://mock-s50.trycloudflare.com", lanUrl: "" },
        fetchImpl: mockFetch
      }),
    /hết phiên đăng nhập/i
  );
});

test("publish preserves raw_text/notes and keeps near-now scheduledAt as future schedule", async () => {
  let patchBody = null;
  let capturedScheduledAt = null;
  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "usr-1", role: "super_admin" }),
    request: async (path, opts = {}) => {
      if (path.includes("property_id=eq.BDS-KEEP-RAW") && opts.method === "PATCH") {
        patchBody = opts.body;
        return { data: [] };
      }
      if (path.includes("property_id=eq.BDS-KEEP-RAW")) {
        return { data: [{ property_id: "BDS-KEEP-RAW", data_json: { source_note: "keep_me" } }] };
      }
      return { data: [] };
    },
    posterPublisher: async ({ scheduledAt }) => {
      capturedScheduledAt = scheduledAt;
      return { ok: true, scheduled: Boolean(scheduledAt), scheduledAt, postId: "p1", postUrl: "https://www.facebook.com/profile.php?id=104363431784609" };
    }
  });

  let out = null;
  const res = { status() { return this; }, json(b) { out = b; return this; } };
  const slightPastIso = new Date(Date.now() - 5000).toISOString();
  await handler({
    method: "POST",
    body: { action: "publish", propertyId: "BDS-KEEP-RAW", content: "Bài quảng cáo FB", pageId: "104363431784609", scheduledAt: slightPastIso },
    headers: {}
  }, res);

  assert.equal(out.ok, true);
  assert.equal(Object.hasOwn(patchBody, "raw_text"), false);
  assert.equal(Object.hasOwn(patchBody, "notes"), false);
  assert.equal(patchBody.data_json.source_note, "keep_me");
  assert.equal(patchBody.data_json.last_facebook_post.content, "Bài quảng cáo FB");
  assert.ok(capturedScheduledAt && Date.parse(capturedScheduledAt) > Date.now(), "Near-now scheduledAt must stay scheduled in the future");
});

test("buildSafePropertyDedupeKey never merges street-only addresses or rent vs sale listings", () => {
  const { buildSafePropertyDedupeKey } = require("../api/properties");
  const kStreet1 = buildSafePropertyDedupeKey({ property_id: "BDS-1", address: "Mặt tiền Lê Văn Sỹ", district: "Phú Nhuận", price_text: "35 triệu/tháng" });
  const kStreet2 = buildSafePropertyDedupeKey({ property_id: "BDS-2", address: "Mặt tiền Lê Văn Sỹ", district: "Phú Nhuận", price_text: "40 triệu/tháng" });
  assert.notEqual(kStreet1, kStreet2);

  const kRent = buildSafePropertyDedupeKey({ property_id: "BDS-3", address: "123 Lê Văn Sỹ", district: "Phú Nhuận", price_text: "35 triệu/tháng" });
  const kSale = buildSafePropertyDedupeKey({ property_id: "BDS-4", address: "123 Lê Văn Sỹ", district: "Phú Nhuận", price_text: "25 tỷ" });
  assert.notEqual(kRent, kSale);

  const kDup1 = buildSafePropertyDedupeKey({ property_id: "BDS-5", address: "123/4 Lê Văn Sỹ", district: "Phú Nhuận", price_text: "35 triệu/tháng" });
  const kDup2 = buildSafePropertyDedupeKey({ property_id: "BDS-6", address: "123/4 Lê Văn Sỹ", district: "Phú Nhuận", price_text: "35 triệu/tháng" });
  assert.equal(kDup1, kDup2);
});

test("Facebook Studio draft supports instant fast:true phase without blocking on remote AI and aiOnly:true background polish", async () => {
  const { createHandler } = require("../api/_cms-facebook");
  const { writeFacebookCopy } = require("../server/ai-copywriter");
  let llmCalls = 0;
  const propRow = {
    property_id: "BDS-FAST-1",
    address: "45 Lê Văn Sỹ, Phường 13, Phú Nhuận",
    district: "Phú Nhuận",
    dimensions: "4x16",
    structure: "1 trệt 2 lầu",
    price_text: "28 triệu/tháng",
    property_images: [{ public_url: "https://ehxyooqncswklijutcgc.supabase.co/storage/v1/object/public/property-images/BDS-FAST-1/1.jpg" }]
  };

  const handler = createHandler({
    requireCmsImpl: async () => ({ id: "u1", role: "super_admin" }),
    request: async (path) => {
      if (path.includes("BDS-FAST-1")) return { data: [propRow] };
      return { data: [] };
    },
    writer: (prop, opts) =>
      writeFacebookCopy(prop, {
        ...opts,
        aiConfig: { provider: "openai", model: "gpt-4o-mini", key: "test-key" },
        fetchImpl: async () => {
          llmCalls += 1;
          return {
            ok: true,
            json: async () => ({
              choices: [{ message: { content: "🏡 NHÀ THUÊ ĐƯỜNG LÊ VĂN SỸ PHÚ NHUẬN\n\nGửi anh chị căn nhà cho thuê đường Lê Văn Sỹ, Phường 13, Phú Nhuận với diện tích 4x16, kết cấu 1 trệt 2 lầu thoáng đãng, dễ bố trí văn phòng hoặc gia đình ở lâu dài, khu vực trung tâm đi lại thuận tiện mỗi ngày.\n\n💰 Giá thuê: 28 triệu/tháng." } }]
            })
          };
        }
      })
  });

  let fastOut = null;
  await handler(
    { method: "POST", url: "/api/admin/v1/facebook/draft", headers: {}, body: { action: "draft", propertyId: "BDS-FAST-1", tone: "hot", fast: true } },
    { status() { return this; }, json(b) { fastOut = b; return this; } }
  );
  assert.equal(fastOut.ok, true);
  assert.equal(llmCalls, 0, "fast:true must not wait on remote LLM");
  assert.equal(fastOut.data.aiPending, true);
  assert.equal(fastOut.data.variants.length, 4);
  assert.equal(fastOut.data.images.length, 1);

  let aiOut = null;
  await handler(
    { method: "POST", url: "/api/admin/v1/facebook/draft", headers: {}, body: { action: "draft", propertyId: "BDS-FAST-1", tone: "hot", aiOnly: true } },
    { status() { return this; }, json(b) { aiOut = b; return this; } }
  );
  assert.equal(aiOut.ok, true);
  assert.equal(llmCalls, 1);
  assert.equal(aiOut.data.generator, "ai");
  assert.equal(aiOut.data.aiPending, false);
});
