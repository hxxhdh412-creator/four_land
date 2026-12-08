const isLocalPreview = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
const cmsState = {
  user: null,
  accessToken: isLocalPreview ? 'fourland-preview-cms' : (localStorage.getItem('fourland_cms_access_token') || sessionStorage.getItem('fourland_cms_access_token') || ''),
  propertiesLoaded: false,
  propertyPage: 1,
  propertyMeta: null,
  currentProperty: null,
  currentPropertyItems: [],
  viewMode: window.matchMedia('(max-width: 600px)').matches
    ? 'grid'
    : (localStorage.getItem('fourland_cms_view_mode') || 'grid'),
  selectedPropertyIds: new Set(),
  lightbox: { images: [], currentIndex: 0, rotation: 0, caption: '' },
  reviewLoaded: false,
  healthLoaded: false,
  usersLoaded: false
};
const byId = id => document.getElementById(id);
const escapeHtml = value => String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function syncCmsUrlState(extra = {}) {
  try {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(extra)) {
      if (v === null || v === undefined || v === '') url.searchParams.delete(k);
      else url.searchParams.set(k, String(v));
    }
    const newUrl = url.pathname + (url.search ? url.search : '');
    if (window.location.pathname + window.location.search !== newUrl) {
      history.replaceState(null, '', newUrl);
    }
  } catch (_) {}
}

async function restoreCmsModalsFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const propId = params.get('id') || params.get('bds');
    const fbMode = params.get('fb');
    if (!propId) return;
    const detailDlg = byId('propertyDetail');
    if (detailDlg && !detailDlg.open) {
      await openPropertyDetail(propId, false);
    }
    if (fbMode) {
      fbState.mode = fbMode === 'group' ? 'group' : 'page';
      const fbDlg = byId('facebookPostDialog');
      if (fbDlg && !fbDlg.open) {
        await openFacebookStudio(propId, false);
      }
    }
  } catch (_) {}
}

function getPageFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab') || params.get('page');
    const validPages = ['dashboard', 'match', 'properties', 'owners', 'editor', 'web-pins', 'users', 'sync', 'facebook-pages'];
    if (tab && validPages.includes(tab.toLowerCase())) return tab.toLowerCase();

    const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
    if (validPages.includes(hash)) return hash;

    const pathParts = window.location.pathname.split('/').filter(Boolean);
    const lastPart = pathParts[pathParts.length - 1]?.toLowerCase();
    if (lastPart && validPages.includes(lastPart)) return lastPart;

    const savedTab = localStorage.getItem('fourland_cms_last_tab');
    if (savedTab && validPages.includes(savedTab)) return savedTab;
  } catch (_) {}

  return 'dashboard';
}

function setActivePage(page, updateUrl = true) {
  const validPages = ['dashboard', 'match', 'properties', 'owners', 'editor', 'web-pins', 'users', 'sync', 'facebook-pages'];
  const targetPage = validPages.includes(page) ? page : 'dashboard';

  document.querySelectorAll('[data-page-panel]').forEach(panel => panel.classList.toggle('active', panel.dataset.pagePanel === targetPage));
  document.querySelectorAll('[data-page]').forEach(item => item.classList.toggle('active', item.dataset.page === targetPage));

  const morePages = ['editor', 'web-pins', 'users', 'sync', 'facebook-pages'];
  const btnMore = byId('btnMobileMore');
  if (btnMore) {
    btnMore.classList.toggle('active', morePages.includes(targetPage));
  }

  try {
    localStorage.setItem('fourland_cms_last_tab', targetPage);
  } catch (_) {}

  if (updateUrl) {
    const url = new URL(window.location.href);
    if (targetPage === 'dashboard') {
      url.searchParams.delete('tab');
      url.searchParams.delete('page');
    } else {
      url.searchParams.set('tab', targetPage);
    }
    url.hash = '';
    const newUrl = url.pathname + (url.search ? url.search : '');
    if (window.location.pathname + window.location.search !== newUrl || window.location.hash) {
      history.replaceState(null, '', newUrl);
    }
  }

  if (targetPage === 'web-pins') loadAccessPins();
  if (targetPage === 'facebook-pages') loadFacebookPages();
  if (targetPage === 'properties' && cmsState.user && !cmsState.propertiesLoaded) loadProperties();
  if (targetPage === 'owners' && cmsState.user && !cmsState.ownersLoaded) loadOwners();
  if (targetPage === 'match' && cmsState.user && !cmsState.matchLoaded) {
    const queryInput = byId('smartMatchQuery');
    if (queryInput && !queryInput.value.trim()) {
      queryInput.value = 'Thuê mặt bằng Tân Bình 15-20 triệu 4x20';
    }
    loadSmartMatch();
  }
  if (targetPage === 'editor' && cmsState.user && !cmsState.reviewLoaded) loadReviewQueue();
  if (targetPage === 'users' && cmsState.user && !cmsState.usersLoaded) loadUsers();
  if (targetPage === 'sync' && cmsState.user && !cmsState.healthLoaded) loadSystemHealth();
}


async function cmsApi(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      ...(cmsState.accessToken ? { Authorization: `Bearer ${cmsState.accessToken}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    cache: 'no-store'
  });
  const body = await response.json().catch(() => ({ ok: false, error: { message: 'Phản hồi CMS không hợp lệ' } }));
  if (!response.ok || body.ok === false) {
    const error = new Error(body.error?.message || 'Không truy cập được CMS');
    error.code = body.error?.code || 'REQUEST_FAILED';
    error.payload = body;
    throw error;
  }
  return body;
}

function showAuthError(error) {
  byId('cmsApp').setAttribute('aria-busy', 'false');
  if (error.code === 'AUTH_REQUIRED') {
    byId('authMessage').textContent = 'Nhập thông tin tài khoản hoặc chọn nhanh vai trò để truy cập kho dữ liệu.';
    byId('authError').hidden = true;
  } else {
    byId('authMessage').textContent = 'Không thể xác minh quyền truy cập CMS.';
    byId('authError').hidden = false;
    byId('authError').textContent = `${error.code || 'AUTH_ERROR'} · ${error.message}`;
  }
  byId('retryAuth').hidden = true;
  byId('systemState').querySelector('span').textContent = 'Chưa đăng nhập';
}

function getUserInitials(name) {
  if (!name) return 'FL';
  const cleanName = String(name).replace(/\([^)]*\)/g, '').replace(/[^a-zA-ZÀ-ỹ0-9\s]/g, '').trim();
  const words = cleanName.split(/\s+/).filter(Boolean);
  if (!words.length) return 'FL';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  const first = words[0][0];
  const last = words[words.length - 1][0];
  return (first + last).toUpperCase();
}

function updateHeaderUser() {
  if (!cmsState.user) return;
  byId('welcomeTitle').textContent = `Chào mừng, ${cmsState.user.displayName}`;
  byId('profileButton').textContent = getUserInitials(cmsState.user.displayName);
  byId('profileButton').disabled = false;
  if (byId('btnLogoutTopbar')) byId('btnLogoutTopbar').hidden = false;
  byId('systemState').classList.add('ready');
  byId('systemState').querySelector('span').textContent = `Đã xác thực · ${cmsState.user.role}`;
  if (byId('btnQuickPushHeader')) {
    byId('btnQuickPushHeader').hidden = !['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user.role);
  }
}

async function handleLogin(credentials = {}) {
  const errorBox = byId('authError');
  const submitBtn = byId('btnLoginSubmit');
  errorBox.hidden = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Đang đăng nhập…';
  }

  try {
    const result = await cmsApi('/api/admin/v1/login', {
      method: 'POST',
      body: credentials
    });

    const { user, token } = result.data;
    cmsState.user = user;
    cmsState.accessToken = token;

    const remember = byId('loginRemember')?.checked ?? true;
    if (remember) {
      localStorage.setItem('fourland_cms_access_token', token);
      localStorage.setItem('fourland_cms_user', JSON.stringify(user));
    } else {
      sessionStorage.setItem('fourland_cms_access_token', token);
      sessionStorage.setItem('fourland_cms_user', JSON.stringify(user));
    }

    byId('authGate').hidden = true;
    byId('cmsContent').hidden = false;
    if (byId('cmsSidebar')) byId('cmsSidebar').hidden = false;
    document.body.classList.add('authenticated');
    updateHeaderUser();
    byId('cmsApp').setAttribute('aria-busy', 'false');
    showToast(`Chào mừng ${user.displayName} đã đăng nhập!`);
    const initialPage = getPageFromUrl();
    setActivePage(initialPage, false);
    loadDashboard().catch(() => {});
    restoreCmsModalsFromUrl();
  } catch (error) {
    errorBox.hidden = false;
    errorBox.textContent = error.message || 'Đăng nhập thất bại';
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = 'Đăng nhập hệ thống';
    }
  }
}

async function handleLogout() {
  if (!confirm('Bạn có chắc muốn đăng xuất khỏi hệ thống quản trị?')) return;
  try {
    await cmsApi('/api/admin/v1/logout', { method: 'POST' }).catch(() => {});
  } finally {
    cmsState.user = null;
    cmsState.accessToken = '';
    cmsState.propertiesLoaded = false;
    cmsState.usersLoaded = false;
    cmsState.matchLoaded = false;
    localStorage.removeItem('fourland_cms_access_token');
    localStorage.removeItem('fourland_cms_user');
    sessionStorage.removeItem('fourland_cms_access_token');
    sessionStorage.removeItem('fourland_cms_user');

    if (byId('profileDialog')) byId('profileDialog').close();
    byId('cmsContent').hidden = true;
    byId('authGate').hidden = false;
    if (byId('cmsSidebar')) byId('cmsSidebar').hidden = true;
    document.body.classList.remove('authenticated');
    if (byId('btnLogoutTopbar')) byId('btnLogoutTopbar').hidden = true;
    byId('systemState').classList.remove('ready');
    byId('systemState').querySelector('span').textContent = 'Chưa đăng nhập';
    showToast('Đã đăng xuất thành công!');
  }
}

async function bootstrapCms() {
  const savedToken = isLocalPreview ? 'fourland-preview-cms' : (localStorage.getItem('fourland_cms_access_token') || sessionStorage.getItem('fourland_cms_access_token') || '');
  if (savedToken) {
    cmsState.accessToken = savedToken;
  }

  if (!cmsState.accessToken) {
    byId('cmsApp').setAttribute('aria-busy', 'false');
    byId('authGate').hidden = false;
    byId('cmsContent').hidden = true;
    if (byId('cmsSidebar')) byId('cmsSidebar').hidden = true;
    document.body.classList.remove('authenticated');
    byId('authError').hidden = true;
    byId('retryAuth').hidden = true;
    byId('authMessage').textContent = 'Nhập thông tin tài khoản hoặc chọn nhanh vai trò để truy cập kho dữ liệu.';
    byId('systemState').querySelector('span').textContent = 'Chưa đăng nhập';
    return;
  }

  byId('authError').hidden = true;
  byId('retryAuth').hidden = true;
  byId('authMessage').textContent = 'Đang xác minh quyền truy cập…';
  try {
    const result = await cmsApi('/api/admin/v1/me');
    cmsState.user = result.data.user;
    byId('authGate').hidden = true;
    byId('cmsContent').hidden = false;
    if (byId('cmsSidebar')) byId('cmsSidebar').hidden = false;
    document.body.classList.add('authenticated');
    updateHeaderUser();
    byId('cmsApp').setAttribute('aria-busy', 'false');
    const initialPage = getPageFromUrl();
    setActivePage(initialPage, false);
    loadDashboard().catch(err => console.warn('Dashboard summary error:', err));
    restoreCmsModalsFromUrl();
  } catch (error) {
    cmsState.accessToken = '';
    localStorage.removeItem('fourland_cms_access_token');
    sessionStorage.removeItem('fourland_cms_access_token');
    if (byId('cmsSidebar')) byId('cmsSidebar').hidden = true;
    document.body.classList.remove('authenticated');
    showAuthError(error);
  }
}

async function loadDashboard() {
  try {
    const result = await cmsApi('/api/admin/v1/dashboard/summary');
    const summary = result.data.summary;
    byId('metricPublished').textContent = summary.published.toLocaleString('vi-VN');
    byId('metricReview').textContent = summary.pendingReview.toLocaleString('vi-VN');
    byId('metricMissing').textContent = summary.missingData.toLocaleString('vi-VN');
    byId('metricAvailable').textContent = summary.available.toLocaleString('vi-VN');
    byId('metricToday').textContent = summary.receivedToday.toLocaleString('vi-VN');
    byId('metricNoImages').textContent = summary.withoutImages.toLocaleString('vi-VN');
    byId('metricArchived').textContent = summary.archived.toLocaleString('vi-VN');
    byId('metricPublishedNote').textContent = summary.schemaMode === 'cms' ? 'CMS workflow' : 'Tương thích schema legacy';
    byId('dashboardUpdated').textContent = 'Dữ liệu trực tiếp';

    const badgeReview = byId('navBadgeReview');
    const mobileBadgeReview = byId('mobileBadgeReview');
    const mobileMoreDot = byId('mobileMoreDot');
    const pendingReviewCount = summary.pendingReview || 0;
    if (badgeReview) {
      badgeReview.textContent = pendingReviewCount;
      badgeReview.hidden = !pendingReviewCount;
    }
    if (mobileBadgeReview) {
      mobileBadgeReview.textContent = pendingReviewCount;
      mobileBadgeReview.hidden = !pendingReviewCount;
    }
    if (mobileMoreDot) {
      mobileMoreDot.hidden = !pendingReviewCount;
    }
    const badgeProps = byId('navBadgeProperties');
    if (badgeProps) {
      const totalCount = summary.available || summary.published || 0;
      badgeProps.textContent = totalCount > 999 ? '999+' : totalCount;
      badgeProps.hidden = !totalCount;
    }
  } catch (error) {
    byId('dashboardUpdated').textContent = `Không tải được · ${error.code}`;
  }
}

function formatDate(value) {
  if (!value) return 'Chưa rõ thời gian';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Chưa rõ thời gian' : date.toLocaleDateString('vi-VN');
}

function statusLabel(value) {
  return ({ partial: 'Đang xử lý', ready: 'Sẵn sàng', featured: 'Nổi bật', archived: 'Đã lưu trữ', rented: 'Đã giao dịch' })[value] || value || 'Chưa phân loại';
}

function roleLabel(role) {
  return ({
    super_admin: 'Super Admin',
    manager: 'Manager',
    editor: 'Editor',
    sales: 'Sales',
    viewer: 'Viewer'
  })[role] || role;
}

function driveImage(url) {
  if (!url) return '';
  const str = String(url).trim();
  if (!str) return '';
  const match = str.match(/\/d\/([\w-]+)/) || str.match(/[?&]id=([\w-]+)/) || str.match(/googleusercontent\.com\/d\/([\w-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w800`;
  }
  return str;
}

function formatPropertyPitch(item) {
  const parts = [];
  parts.push(`🏠 [BĐS FOURLAND] ${item.address || 'Nhà cho thuê'}`);
  if (item.district) parts.push(`📍 Khu vực: ${[item.ward, item.district].filter(Boolean).join(', ')}`);
  if (item.propertyType) parts.push(`🏢 Loại hình: ${item.propertyType}`);
  if (item.area || item.dimensions) parts.push(`📐 Diện tích: ${[item.dimensions, item.area].filter(Boolean).join(' - ')}`);
  if (item.structure) parts.push(`🧱 Kết cấu: ${item.structure}`);
  if (item.bedrooms) parts.push(`🛏️ Phòng ngủ: ${item.bedrooms} PN`);
  if (item.price) parts.push(`💰 Giá thuê: ${item.price}`);
  if (item.phone) parts.push(`📞 Liên hệ / Zalo: ${item.phone}`);
  parts.push(`✨ Hỗ trợ xem nhà 24/7 trực tiếp Fourland`);
  return parts.join('\n');
}

function openLightbox(images, startIndex = 0, caption = '') {
  if (!images || !images.length) return;
  cmsState.lightbox.images = images;
  cmsState.lightbox.currentIndex = Math.max(0, Math.min(startIndex, images.length - 1));
  cmsState.lightbox.rotation = 0;
  cmsState.lightbox.caption = caption;
  updateLightbox();
  const dlg = byId('imageLightbox');
  if (dlg && !dlg.open) dlg.showModal();
}

function closeLightbox() {
  const dlg = byId('imageLightbox');
  if (dlg && dlg.open) dlg.close();
}

function updateLightbox() {
  const { images, currentIndex, rotation, caption } = cmsState.lightbox;
  const imgElem = byId('lightboxImg');
  const captionElem = byId('lightboxCaption');
  const downloadLink = byId('lightboxDownload');
  const prevBtn = byId('lightboxPrev');
  const nextBtn = byId('lightboxNext');

  if (!imgElem || !images.length) return;
  const currentUrl = images[currentIndex];
  imgElem.src = currentUrl;
  imgElem.style.transform = `rotate(${rotation}deg)`;

  if (captionElem) {
    captionElem.textContent = `${caption ? caption + ' · ' : ''}Ảnh ${currentIndex + 1} / ${images.length}`;
  }
  if (downloadLink) {
    downloadLink.href = currentUrl;
  }
  if (prevBtn) prevBtn.style.visibility = images.length > 1 ? 'visible' : 'hidden';
  if (nextBtn) nextBtn.style.visibility = images.length > 1 ? 'visible' : 'hidden';
}

function createPropertyCard(item) {
  const article = document.createElement('article');
  article.className = 'cms-property-card';
  if (cmsState.selectedPropertyIds.has(item.id)) {
    article.classList.add('selected');
  }

  const cover = document.createElement('div');
  cover.className = 'cms-property-cover';
  const imgSrc = driveImage(item.coverImage);
  if (imgSrc) {
    const image = document.createElement('img');
    image.src = imgSrc;
    image.alt = item.address || 'Ảnh bất động sản';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.style.cursor = 'pointer';
    image.addEventListener('click', (e) => {
      e.stopPropagation();
      const allImgs = item.images && item.images.length ? item.images.map(x => driveImage(x.url)) : [imgSrc];
      openLightbox(allImgs, 0, item.address);
    });
    image.onerror = () => {
      cover.innerHTML = '<div class="cms-no-photo-placeholder"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Hình ảnh đang xử lý</span></div>';
    };
    cover.append(image);
  } else {
    cover.innerHTML = '<div class="cms-no-photo-placeholder"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Chưa có hình ảnh</span></div>';
  }

  const body = document.createElement('div');
  body.className = 'cms-property-body';
  const badges = document.createElement('div');
  badges.className = 'cms-property-badges';
  const typeBadge = document.createElement('span');
  const isSale = item.listingType === 'sale';
  typeBadge.className = isSale ? 'cms-badge cms-badge-sale' : 'cms-badge cms-badge-rent';
  typeBadge.textContent = isSale ? 'Cần bán' : 'Cho thuê';
  badges.append(typeBadge);
  const status = document.createElement('span');
  status.className = 'cms-badge';
  status.textContent = statusLabel(item.status);
  badges.append(status);
  if (item.missingData) {
    const warning = document.createElement('span');
    warning.className = 'cms-badge warn';
    warning.textContent = 'Thiếu dữ liệu';
    badges.append(warning);
  }
  const title = document.createElement('h2');
  title.textContent = item.address || 'Hồ sơ chưa có địa chỉ';
  const location = document.createElement('p');
  location.className = 'cms-property-location';
  location.innerHTML = `<svg class="cms-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${[item.ward, item.district].filter(Boolean).join(' · ') || item.propertyType || 'Chưa rõ khu vực'}</span>`;

  const facts = document.createElement('div');
  facts.className = 'cms-property-facts';

  if (item.area) {
    const fact = document.createElement('span');
    fact.innerHTML = `<svg class="cms-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg><span>${item.area}</span>`;
    facts.append(fact);
  }

  if (item.bedrooms !== null && item.bedrooms !== undefined && Number(item.bedrooms) > 0) {
    const fact = document.createElement('span');
    fact.innerHTML = `<svg class="cms-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 19h20M2 17v-6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v6M6 9V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3"/></svg><span>${item.bedrooms} PN</span>`;
    facts.append(fact);
  }

  const imgFact = document.createElement('span');
  imgFact.innerHTML = `<svg class="cms-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>${item.imageCount || 0} ảnh</span>`;
  facts.append(imgFact);

  const footer = document.createElement('div');
  footer.className = 'cms-property-footer';
  const price = document.createElement('strong');
  price.textContent = item.price || 'Liên hệ';

  const btnGroup = document.createElement('div');
  btnGroup.style.display = 'flex';
  btnGroup.style.gap = '6px';
  btnGroup.style.alignItems = 'center';

  const pitchBtn = document.createElement('button');
  pitchBtn.className = 'cms-pitch-btn';
  pitchBtn.type = 'button';
  pitchBtn.title = 'Sao chép tin Zalo gửi khách';
  pitchBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>Chép tin</span>';
  pitchBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handleCopyPitch(formatPropertyPitch(item));
  });

  const detailButton = document.createElement('button');
  detailButton.className = 'cms-card-action';
  detailButton.type = 'button';
  detailButton.textContent = 'Xem chi tiết';
  detailButton.addEventListener('click', () => openPropertyDetail(item.id));

  btnGroup.append(pitchBtn, detailButton);
  footer.append(price, btnGroup);
  body.append(badges, title, location, facts, footer);
  article.append(cover, body);
  return article;
}

function createPropertyTableRow(item) {
  const tr = document.createElement('tr');
  if (cmsState.selectedPropertyIds.has(item.id)) {
    tr.classList.add('selected');
  }

  // Checkbox
  const tdCb = document.createElement('td');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = cmsState.selectedPropertyIds.has(item.id);
  cb.addEventListener('change', () => {
    if (cb.checked) {
      cmsState.selectedPropertyIds.add(item.id);
      tr.classList.add('selected');
    } else {
      cmsState.selectedPropertyIds.delete(item.id);
      tr.classList.remove('selected');
    }
    updateBulkActionBar();
  });
  tdCb.append(cb);

  // Thumbnail
  const tdThumb = document.createElement('td');
  const thumbWrap = document.createElement('div');
  thumbWrap.className = 'cms-table-thumb-wrap';
  const img = document.createElement('img');
  img.className = 'cms-table-thumb';
  const imgSrc = driveImage(item.coverImage);
  img.src = imgSrc || 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="%23eef2ed"><rect width="48" height="48"/></svg>';
  img.alt = item.address || 'BĐS';
  img.loading = 'lazy';
  img.addEventListener('click', () => {
    const allImgs = item.images && item.images.length ? item.images.map(x => driveImage(x.url)) : (imgSrc ? [imgSrc] : []);
    if (allImgs.length) openLightbox(allImgs, 0, item.address);
  });
  thumbWrap.append(img);
  if (item.imageCount > 1) {
    const cnt = document.createElement('span');
    cnt.className = 'cms-table-thumb-count';
    cnt.textContent = item.imageCount;
    thumbWrap.append(cnt);
  }
  tdThumb.append(thumbWrap);

  // Address & District
  const tdAddr = document.createElement('td');
  tdAddr.innerHTML = `
    <div class="cms-table-addr-title">${item.address || 'Hồ sơ chưa có địa chỉ'}</div>
    <div class="cms-table-addr-sub">${[item.ward, item.district].filter(Boolean).join(', ') || 'Chưa rõ khu vực'}</div>
  `;

  // Type
  const tdType = document.createElement('td');
  const isSaleRow = item.listingType === 'sale';
  tdType.innerHTML = `
    <div>${escapeHtml(item.propertyType || 'Chưa rõ')}</div>
    <span class="cms-badge ${isSaleRow ? 'cms-badge-sale' : 'cms-badge-rent'}" style="font-size: 10.5px; padding: 2px 7px; margin-top: 4px; display: inline-block;">${isSaleRow ? 'Cần bán' : 'Cho thuê'}</span>
  `;

  // Specs
  const tdSpecs = document.createElement('td');
  tdSpecs.innerHTML = `<div>${item.dimensions || item.area || '—'}</div><small style="color:var(--muted);">${item.structure || (item.bedrooms ? item.bedrooms + ' PN' : '')}</small>`;

  // Price
  const tdPrice = document.createElement('td');
  tdPrice.className = 'cms-table-price';
  tdPrice.textContent = item.price || 'Liên hệ';

  // Status
  const tdStatus = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = 'cms-badge';
  badge.textContent = statusLabel(item.status);
  tdStatus.append(badge);

  // Actions
  const tdActions = document.createElement('td');
  tdActions.className = 'cms-table-actions';

  const pitchBtn = document.createElement('button');
  pitchBtn.className = 'cms-table-btn';
  pitchBtn.title = 'Sao chép tin gửi khách';
  pitchBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>Chép</span>';
  pitchBtn.addEventListener('click', () => handleCopyPitch(formatPropertyPitch(item)));

  const detailBtn = document.createElement('button');
  detailBtn.className = 'cms-table-btn primary';
  detailBtn.textContent = 'Chi tiết';
  detailBtn.addEventListener('click', () => openPropertyDetail(item.id));

  tdActions.append(pitchBtn, detailBtn);

  tr.append(tdCb, tdThumb, tdAddr, tdType, tdSpecs, tdPrice, tdStatus, tdActions);
  return tr;
}

function updateBulkActionBar() {
  const bar = byId('bulkActionBar');
  const countElem = byId('bulkSelectedCount');
  if (!bar || !countElem) return;
  const count = cmsState.selectedPropertyIds.size;
  countElem.textContent = count;
  bar.hidden = count === 0;
}

function detailRow(label, value) {
  const wrapper = document.createElement('div');
  const term = document.createElement('dt');
  const description = document.createElement('dd');
  term.textContent = label;
  const textVal = value === null || value === undefined || value === '' ? 'Chưa cập nhật' : String(value);
  if (label === 'Điện thoại' && textVal !== 'Chưa cập nhật' && !textVal.includes('*')) {
    const cleanNum = textVal.replace(/[^0-9+]/g, '');
    const displayPhone = formatPhoneDisplay(cleanNum) || textVal;
    const callLink = document.createElement('a');
    callLink.href = `tel:${cleanNum}`;
    callLink.className = 'cms-phone-call-link';
    callLink.title = `Số điện thoại: ${displayPhone}`;
    callLink.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg> <strong style="letter-spacing: 0.3px;">${escapeHtml(displayPhone)}</strong> <span class="cms-phone-badge">Gọi ngay</span>`;
    description.appendChild(callLink);
  } else {
    description.textContent = textVal;
  }
  wrapper.append(term, description);
  return wrapper;
}

async function openPropertyDetail(id, updateUrl = true) {
  if (updateUrl) syncCmsUrlState({ id });
  const dialog = byId('propertyDetail');
  byId('detailTitle').textContent = 'Đang tải hồ sơ…';
  byId('detailLoading').hidden = false;
  byId('detailError').hidden = true;
  byId('detailContent').hidden = true;
  byId('detailEdit').hidden = true;
  byId('detailEditForm').hidden = true;
  if (byId('detailMobileHero')) byId('detailMobileHero').innerHTML = '';
  if (byId('detailMobileBottomBar')) byId('detailMobileBottomBar').hidden = true;
  if (byId('detailGalleryBadge')) byId('detailGalleryBadge').hidden = true;
  if (byId('detailMobileActionMenu')) byId('detailMobileActionMenu').hidden = true;
  setMobileDetailTab('customer');
  dialog.showModal();
  try {
    const result = await cmsApi(`/api/admin/v1/properties/${encodeURIComponent(id)}`);
    const item = result.data.property;
    cmsState.currentProperty = item;
    byId('detailTitle').textContent = item.address || 'Hồ sơ chưa có địa chỉ';
    const gallery = byId('detailGallery');
    const allUrls = (item.images && item.images.length) ? item.images.map(entry => driveImage(entry.url)) : [];
    const galleryBadge = byId('detailGalleryBadge');
    if (galleryBadge) {
      if (allUrls.length) {
        galleryBadge.hidden = false;
        galleryBadge.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>1 / ${allUrls.length} ảnh (vuốt ngang)</span>`;
      } else {
        galleryBadge.hidden = true;
      }
    }
    if (allUrls.length) {
      gallery.replaceChildren(...item.images.slice(0, 12).map((entry, index) => {
        const image = document.createElement('img');
        image.src = driveImage(entry.url);
        image.alt = `Ảnh bất động sản ${index + 1}`;
        image.loading = 'lazy';
        image.decoding = 'async';
        image.style.cursor = 'pointer';
        image.title = 'Nhấn để phóng to ảnh';
        image.addEventListener('click', () => openLightbox(allUrls, index, item.address));
        image.onerror = () => { image.style.opacity = '0.4'; };
        return image;
      }));
    } else {
      const empty = document.createElement('div');
      empty.className = 'cms-detail-no-image';
      empty.textContent = 'Hồ sơ chưa có hình ảnh';
      gallery.replaceChildren(empty);
    }

    const mobileHero = byId('detailMobileHero');
    if (mobileHero) {
      const isSale = item.listingType === 'sale';
      const listingBadgeClass = isSale ? 'cms-badge-sale' : 'cms-badge-rent';
      const listingLabel = isSale ? 'Cần bán' : 'Cho thuê';
      
      const factsChips = [];
      if (item.dimensions || item.area) {
        const areaStr = [item.dimensions, item.area].filter(Boolean).join(' · ');
        factsChips.push(`<span class="cms-hero-chip">📐 <strong>${escapeHtml(areaStr)}</strong></span>`);
      }
      if (item.bedrooms || item.bathrooms) {
        const rooms = [
          item.bedrooms ? `${item.bedrooms} PN` : null,
          item.bathrooms ? `${item.bathrooms} WC` : null
        ].filter(Boolean).join(' · ');
        factsChips.push(`<span class="cms-hero-chip">🛏️ <strong>${escapeHtml(rooms)}</strong></span>`);
      }
      if (item.structure) {
        factsChips.push(`<span class="cms-hero-chip">🏢 <strong>${escapeHtml(item.structure)}</strong></span>`);
      }
      if (item.ward || item.district) {
        const locStr = [item.ward, item.district].filter(Boolean).join(', ');
        factsChips.push(`<span class="cms-hero-chip">📍 <strong>${escapeHtml(locStr)}</strong></span>`);
      }

      mobileHero.innerHTML = `
        <div class="cms-hero-top">
          <div class="cms-hero-badges">
            <span class="cms-listing-tag ${listingBadgeClass}">${listingLabel}</span>
            <span class="cms-badge">${statusLabel(item.status)}</span>
            ${item.propertyType ? `<span class="cms-type-tag">${escapeHtml(item.propertyType)}</span>` : ''}
          </div>
          <div class="cms-hero-price">${escapeHtml(item.price || 'Liên hệ')}</div>
        </div>
        <div class="cms-hero-address">${escapeHtml(item.address || 'Hồ sơ chưa có địa chỉ')}</div>
        <div class="cms-hero-chips">
          ${factsChips.join('')}
        </div>
      `;
    }

    byId('detailFacts').replaceChildren(
      detailRow('Hình thức', item.listingType === 'sale' ? 'Cần bán' : 'Cho thuê'),
      detailRow('Loại bất động sản', item.propertyType), detailRow('Giá', item.price),
      detailRow('Diện tích', item.area), detailRow('Kích thước', item.dimensions),
      detailRow('Phòng ngủ', item.bedrooms), detailRow('Phòng tắm', item.bathrooms),
      detailRow('Kết cấu', item.structure), detailRow('Pháp lý', item.legal),
      detailRow('Phường / xã', item.ward), detailRow('Quận / huyện', item.district)
    );

    // RBAC: Sales, Editor, Manager, Super Admin see full phone. Viewer gets masked phone.
    const canSeeSensitive = ['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user?.role);
    const displayPhone = canSeeSensitive
      ? (item.phone || 'Chưa cập nhật')
      : (item.phone ? String(item.phone).slice(0, 3) + '******* (Ẩn)' : 'Chưa cập nhật');

    const displayOwnerName = canSeeSensitive ? (item.ownerName || 'Chưa cập nhật tên') : 'Chủ nhà';
    const displayOwnerRole = canSeeSensitive ? (item.ownerRole || 'Chủ nhà trực tiếp') : 'Bảo mật';

    byId('detailOperations').replaceChildren(
      detailRow('Tên chủ nhà', displayOwnerName),
      detailRow('Vai trò', displayOwnerRole),
      detailRow('Điện thoại', displayPhone),
      detailRow('Hoa hồng', item.commission),
      detailRow('Trạng thái', statusLabel(item.status)),
      detailRow('Số ảnh', item.imageCount),
      detailRow('Ngày tiếp nhận', formatDate(item.receivedAt)),
      detailRow('Cập nhật', formatDate(item.updatedAt)),
      detailRow('Ghi chú', item.notes)
    );

    // Cross-Property Linking: Giỏ hàng cùng chủ nhà
    const relatedBox = byId('detailOwnerRelated');
    if (relatedBox) {
      if (canSeeSensitive && item.phone && item.phone.length >= 8) {
        relatedBox.hidden = false;
        relatedBox.innerHTML = `
          <div style="margin-top: 14px; padding: 12px 14px; background: #f6f9f6; border: 1px solid #dce8dd; border-radius: var(--radius-sm); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
            <div style="font-size: 13px; color: var(--forest);">
              <strong style="display: flex; align-items: center; gap: 6px;">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
                <span>Giỏ hàng cùng chủ:</span>
              </strong>
              <span style="color: var(--muted); font-size: 12px;">Tra cứu các căn khác cùng SĐT này</span>
            </div>
            <button type="button" class="cms-page-btn" id="btnFindOwnerProperties" style="height: 32px; padding: 0 12px; font-size: 12px; font-weight: 600;">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <span>Xem các căn cùng SĐT</span>
            </button>
          </div>
        `;
        const btnFind = byId('btnFindOwnerProperties');
        if (btnFind) {
          btnFind.onclick = () => {
            byId('propertyDetail').close();
            const searchInput = byId('propertySearch');
            if (searchInput) {
              searchInput.value = item.phone;
              if (byId('propertySearchClear')) byId('propertySearchClear').hidden = false;
            }
            setActivePage('properties');
            loadProperties(1);
          };
        }
      } else {
        relatedBox.hidden = true;
      }
    }
    const hasSource = Boolean(item.rawText) && canSeeSensitive;
    byId('detailSourceSection').hidden = !hasSource;
    byId('detailSource').textContent = hasSource ? item.rawText : '';
    byId('detailLoading').hidden = true;
    byId('detailContent').hidden = false;
    byId('detailEdit').hidden = !['super_admin', 'manager', 'editor'].includes(cmsState.user?.role);
    if (byId('btnPostFacebook')) {
      byId('btnPostFacebook').hidden = !['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user?.role);
      byId('btnPostFacebook').onclick = () => openFacebookStudio(item.id);
    }
    if (byId('btnPushNotification')) {
      byId('btnPushNotification').hidden = !['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user?.role);
      byId('btnPushNotification').onclick = () => openPushStudio(item);
    }

    // Workflow actions
    const canManageWorkflow = ['super_admin', 'manager'].includes(cmsState.user?.role);
    if (byId('btnWorkflowPublish')) byId('btnWorkflowPublish').hidden = !canManageWorkflow || item.status === 'ready';
    if (byId('btnWorkflowArchive')) byId('btnWorkflowArchive').hidden = !canManageWorkflow || item.status === 'archived';
    if (byId('btnWorkflowRestore')) byId('btnWorkflowRestore').hidden = !canManageWorkflow || item.status !== 'archived';

    // Mobile Bottom Action Bar setup
    const bottomBar = byId('detailMobileBottomBar');
    if (bottomBar) bottomBar.hidden = false;

    const btnMobileCopy = byId('btnMobileDetailCopy');
    if (btnMobileCopy) {
      btnMobileCopy.onclick = () => {
        handleCopyPitch(formatPropertyPitch(item));
      };
    }

    const btnMobileCall = byId('btnMobileDetailCall');
    if (btnMobileCall) {
      if (canSeeSensitive && item.phone) {
        const cleanNum = String(item.phone).replace(/[^0-9+]/g, '');
        const displayNum = formatPhoneDisplay(cleanNum) || cleanNum;
        btnMobileCall.href = `tel:${cleanNum}`;
        btnMobileCall.hidden = false;
        btnMobileCall.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg><span>Gọi: ${escapeHtml(displayNum)}</span>`;
      } else {
        btnMobileCall.hidden = true;
      }
    }

    const canEdit = ['super_admin', 'manager', 'editor'].includes(cmsState.user?.role);
    const canShare = ['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user?.role);

    if (byId('menuBtnEdit')) byId('menuBtnEdit').hidden = !canEdit;
    if (byId('menuBtnPush')) byId('menuBtnPush').hidden = !canShare;
    if (byId('menuBtnFacebook')) byId('menuBtnFacebook').hidden = !canShare;
    if (byId('menuBtnPublish')) byId('menuBtnPublish').hidden = !canManageWorkflow || item.status === 'ready';
    if (byId('menuBtnArchive')) byId('menuBtnArchive').hidden = !canManageWorkflow || item.status === 'archived';
    if (byId('menuBtnRestore')) byId('menuBtnRestore').hidden = !canManageWorkflow || item.status !== 'archived';
  } catch (error) {
    byId('detailLoading').hidden = true;
    byId('detailError').hidden = false;
    byId('detailError').textContent = `${error.code || 'REQUEST_FAILED'} · ${error.message}`;
  }
}

function setEditFormVisible(visible) {
  const form = byId('detailEditForm');
  form.hidden = !visible;
  byId('editValidationResult').hidden = true;
  if (!visible || !cmsState.currentProperty) return;
  const item = cmsState.currentProperty;
  for (const [name, value] of Object.entries({
    address: item.address === 'Chưa có địa chỉ' ? '' : item.address,
    property_type: item.propertyType,
    listing_type: item.listingType || (String(item.price || '').includes('tỷ') ? 'sale' : 'rent'),
    owner_name: item.ownerName, owner_role: item.ownerRole,
    price_text: item.price, area_text: item.area, dimensions: item.dimensions, phone: item.phone,
    bedrooms: item.bedrooms, bathrooms: item.bathrooms, legal: item.legal, structure: item.structure, notes: item.notes
  })) {
    if (form.elements[name]) form.elements[name].value = value ?? '';
  }
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleSavePropertyEdit() {
  const item = cmsState.currentProperty;
  if (!item) return;
  const form = byId('detailEditForm');
  const resultBox = byId('editValidationResult');
  const submitBtn = byId('editSave');
  resultBox.hidden = false;
  resultBox.className = 'cms-validation-result';
  resultBox.textContent = 'Đang lưu thay đổi vào cơ sở dữ liệu…';
  submitBtn.disabled = true;

  const fields = Object.fromEntries(new FormData(form).entries());
  try {
    const result = await cmsApi(`/api/admin/v1/properties/${encodeURIComponent(item.id)}/update`, {
      method: 'PATCH',
      body: {
        expectedVersion: item.version || 1,
        fields
      }
    });
    resultBox.classList.add('ok');
    resultBox.textContent = result.message || 'Đã lưu thay đổi hồ sơ thành công!';
    submitBtn.disabled = false;
    
    // Reload detail and list
    await openPropertyDetail(item.id);
    cmsState.propertiesLoaded = false;
    loadProperties(cmsState.propertyPage);
    loadDashboard();
  } catch (error) {
    submitBtn.disabled = false;
    resultBox.classList.add('error');
    resultBox.textContent = error.message || 'Không thể lưu thay đổi';
  }
}

async function handlePropertyWorkflow(command) {
  const item = cmsState.currentProperty;
  if (!item) return;
  const commandLabels = { publish: 'Xuất bản', archive: 'Lưu trữ (Đã giao dịch)', restore: 'Mở lại giao dịch' };
  if (!confirm(`Bạn có chắc muốn ${commandLabels[command] || command} hồ sơ này?`)) return;
  try {
    await cmsApi(`/api/admin/v1/properties/${encodeURIComponent(item.id)}/workflow`, {
      method: 'POST',
      body: {
        command,
        expectedVersion: item.version || 1
      }
    });
    await openPropertyDetail(item.id);
    cmsState.propertiesLoaded = false;
    loadProperties(cmsState.propertyPage);
    loadDashboard();
  } catch (error) {
    alert(`Không thể chuyển trạng thái: ${error.message}`);
  }
}

async function validateEditPreview(event) {
  event.preventDefault();
  handleSavePropertyEdit();
}

async function loadProperties(page = cmsState.propertyPage) {
  cmsState.propertyPage = page;
  byId('propertyLoading').hidden = false;
  byId('propertyGrid').hidden = true;
  if (byId('propertyTableWrap')) byId('propertyTableWrap').hidden = true;
  byId('propertyEmpty').hidden = true;
  byId('propertyPagination').hidden = true;
  byId('propertyError').hidden = true;

  // Render skeleton cards while loading
  const loadingContainer = byId('propertyLoading');
  if (loadingContainer) {
    loadingContainer.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:20px;width:100%;">
        ${Array.from({ length: 6 }).map(() => `
          <div class="cms-skeleton-card">
            <div class="cms-skeleton-img"></div>
            <div class="cms-skeleton-body">
              <div class="cms-skeleton-line w-80"></div>
              <div class="cms-skeleton-line w-50"></div>
              <div class="cms-skeleton-line w-30"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  const districtFilter = byId('propertyDistrict')?.value || '';
  const propertyTypeFilter = byId('propertyTypeFilter')?.value || '';
  const priceRangeFilter = byId('propertyPriceRange')?.value || '';
  const listingTypeFilter = cmsState.currentListingType || 'all';
  const params = new URLSearchParams({
    q: (byId('propertySearch')?.value || '').trim(),
    district: districtFilter,
    propertyType: propertyTypeFilter,
    priceRange: priceRangeFilter,
    listingType: listingTypeFilter,
    status: byId('propertyStatus')?.value || 'active',
    quality: byId('propertyQuality')?.value || 'all',
    page: String(page),
    pageSize: '12'
  });

  try {
    const result = await cmsApi(`/api/admin/v1/properties?${params}`);
    cmsState.propertiesLoaded = true;
    cmsState.propertyMeta = result.meta;
    byId('propertyLoading').hidden = true;
    byId('propertyCount').textContent = `${result.meta.total.toLocaleString('vi-VN')} hồ sơ phù hợp`;

    const badgeProps = byId('navBadgeProperties');
    if (badgeProps) {
      badgeProps.textContent = result.meta.total > 999 ? '999+' : result.meta.total;
      badgeProps.hidden = result.meta.total === 0;
    }

    if (!result.data.items.length) {
      const grid = byId('propertyGrid');
      if (grid) {
        grid.replaceChildren();
        grid.hidden = true;
      }
      const tableBody = byId('propertyTableBody');
      if (tableBody) tableBody.replaceChildren();
      if (byId('propertyTableWrap')) byId('propertyTableWrap').hidden = true;
      byId('propertyPagination').hidden = true;
      byId('propertyEmpty').hidden = false;

      const emptyBox = byId('propertyEmpty');
      const searchVal = (byId('propertySearch')?.value || '').trim();
      const listingType = cmsState.currentListingType || 'all';

      if (emptyBox) {
        let title = 'Không tìm thấy hồ sơ phù hợp';
        let desc = 'Thử đổi từ khóa hoặc bộ lọc.';
        let showSwitchToAll = false;

        if (!searchVal && listingType === 'sale') {
          title = 'Kho hiện chưa có hồ sơ Cần bán';
          desc = 'Toàn bộ hồ sơ trong kho hiện tại là bất động sản Cho thuê.';
          showSwitchToAll = true;
        } else if (!searchVal && listingType === 'rent') {
          title = 'Không tìm thấy hồ sơ Cho thuê phù hợp';
          desc = 'Thử đổi hoặc nới lỏng các bộ lọc.';
        }

        emptyBox.innerHTML = `
          <div class="cms-empty">
            <b>${title}</b>
            <span>${desc}</span>
            ${showSwitchToAll ? `
              <button type="button" class="cms-btn-filter-action" id="btnSwitchToAll" style="margin-top: 14px; padding: 9px 20px; border-radius: 9px; background: var(--forest); color: #fff; border: none; font-size: 13.5px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 2px 8px rgba(40,61,52,0.18);">
                <span>Xem tất cả hồ sơ</span>
              </button>
            ` : ''}
          </div>
        `;

        const switchBtn = byId('btnSwitchToAll');
        if (switchBtn) {
          switchBtn.addEventListener('click', () => {
            cmsState.currentListingType = 'all';
            document.querySelectorAll('.cms-listing-seg-btn').forEach(b => {
              b.classList.toggle('active', (b.dataset.listingFilter || 'all') === 'all');
            });
            updateMobilePropertyFilters();
            loadProperties(1);
          });
        }
      }

      return;
    }

    byId('propertyEmpty').hidden = true;

    let items = [...result.data.items];
    cmsState.currentPropertyItems = items;

    const sortVal = byId('propertySort')?.value || 'newest';
    if (sortVal === 'price_asc') {
      items.sort((a, b) => (a.priceNumber || 0) - (b.priceNumber || 0));
    } else if (sortVal === 'price_desc') {
      items.sort((a, b) => (b.priceNumber || 0) - (a.priceNumber || 0));
    } else if (sortVal === 'images_desc') {
      items.sort((a, b) => (b.imageCount || 0) - (a.imageCount || 0));
    }

    const grid = byId('propertyGrid');
    grid.replaceChildren(...items.map(createPropertyCard));

    const tableBody = byId('propertyTableBody');
    if (tableBody) {
      tableBody.replaceChildren(...items.map(createPropertyTableRow));
    }

    const isGrid = cmsState.viewMode === 'grid';
    grid.hidden = !isGrid;
    if (byId('propertyTableWrap')) byId('propertyTableWrap').hidden = isGrid;

    byId('propertyPagination').hidden = false;
    byId('propertyPage').textContent = `Trang ${result.meta.page} / ${Math.max(1, Math.ceil(result.meta.total / result.meta.pageSize))}`;
    byId('propertyPrev').disabled = result.meta.page <= 1;
    byId('propertyNext').disabled = !result.meta.hasNext;

    const selectAllCb = byId('selectAllProperties');
    if (selectAllCb) selectAllCb.checked = false;
    updateBulkActionBar();
  } catch (error) {
    byId('propertyLoading').hidden = true;
    byId('propertyError').hidden = false;
    byId('propertyError').textContent = `${error.code || 'REQUEST_FAILED'} · ${error.message}`;
  }
}

function formatMatchCriteria(criteria = {}) {
  const parts = [];
  if (criteria.district) parts.push(criteria.district);
  if (criteria.propertyType) parts.push(criteria.propertyType);
  if (criteria.minPrice || criteria.maxPrice) {
    const formatMoney = value => value ? `${Number(value / 1000000).toLocaleString('vi-VN')} triệu` : '';
    const range = criteria.minPrice && criteria.maxPrice
      ? `${formatMoney(criteria.minPrice)} – ${formatMoney(criteria.maxPrice)}`
      : criteria.maxPrice ? `Tối đa ${formatMoney(criteria.maxPrice)}` : `Từ ${formatMoney(criteria.minPrice)}`;
    parts.push(range);
  }
  if (criteria.dimensions) parts.push(criteria.dimensions);
  if (criteria.bedrooms) parts.push(`${criteria.bedrooms} phòng ngủ`);
  return parts.length ? parts.join(' · ') : 'Đang xếp hạng theo độ đầy đủ của hồ sơ';
}

function createMatchItem(item) {
  const article = document.createElement('article');
  article.className = 'cms-match-item';

  const header = document.createElement('header');
  header.className = 'cms-match-header';
  const heading = document.createElement('div');
  const title = document.createElement('h2');
  title.textContent = item.address || 'Hồ sơ chưa có địa chỉ';
  const location = document.createElement('p');
  location.textContent = [item.propertyType, item.ward, item.district].filter(Boolean).join(' · ') || 'TP.HCM';
  heading.append(title, location);
  const score = document.createElement('span');
  score.className = `cms-score-badge ${item.matchScore >= 80 ? 'top' : item.matchScore >= 60 ? 'medium' : 'low'}`;
  score.textContent = `${item.matchScore || 0}% khớp`;
  header.append(heading, score);

  const body = document.createElement('div');
  body.className = 'cms-match-body';
  const facts = document.createElement('div');
  facts.className = 'cms-match-facts';
  [
    ['Giá', item.price || 'Liên hệ'],
    ['Diện tích', item.area || item.dimensions || 'Chưa rõ'],
    ['Hình ảnh', `${item.imageCount || 0} ảnh`]
  ].forEach(([label, value]) => {
    const fact = document.createElement('div');
    const factLabel = document.createElement('span');
    const factValue = document.createElement('strong');
    factLabel.textContent = label;
    factValue.textContent = value;
    fact.append(factLabel, factValue);
    facts.append(fact);
  });

  const reasons = document.createElement('div');
  reasons.className = 'cms-match-reasons';
  (item.reasons || []).slice(0, 5).forEach(reason => {
    const row = document.createElement('div');
    row.className = `cms-match-reason-item ${reason.pass ? 'pass' : 'fail'}`;
    const dot = document.createElement('i');
    dot.className = 'cms-match-reason-dot';
    const label = document.createElement('span');
    label.textContent = reason.label;
    row.append(dot, label);
    reasons.append(row);
  });
  body.append(facts, reasons);

  const footer = document.createElement('footer');
  footer.className = 'cms-match-footer';
  const price = document.createElement('strong');
  price.className = 'cms-match-price';
  price.textContent = item.price || 'Liên hệ';
  const actions = document.createElement('div');
  actions.className = 'cms-match-card-actions';
  const copyButton = document.createElement('button');
  copyButton.className = 'cms-copy-pitch-btn';
  copyButton.type = 'button';
  copyButton.textContent = 'Chép tin gửi khách';
  copyButton.addEventListener('click', () => handleCopyPitch(item.pitchText || formatPropertyPitch(item)));
  const detailButton = document.createElement('button');
  detailButton.className = 'cms-card-action';
  detailButton.type = 'button';
  detailButton.textContent = 'Xem hồ sơ';
  detailButton.addEventListener('click', () => openPropertyDetail(item.id));
  actions.append(copyButton, detailButton);
  footer.append(price, actions);
  article.append(header, body, footer);
  return article;
}

async function loadSmartMatch(queryOverride = '') {
  const queryInput = byId('smartMatchQuery');
  const query = String(queryOverride || queryInput?.value || '').trim();
  const submitButton = byId('smartMatchForm')?.querySelector('[type="submit"]');
  const errorBox = byId('matchError');

  if (!query) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = 'Nhập nhu cầu của khách trước khi tìm nhà phù hợp.';
    }
    showToast('Vui lòng nhập nhu cầu tìm nhà của khách', 'warning');
    queryInput?.focus();
    return;
  }

  if (errorBox) errorBox.hidden = true;
  if (byId('matchMeta')) byId('matchMeta').hidden = true;
  if (byId('matchGrid')) byId('matchGrid').hidden = true;
  if (byId('matchEmpty')) byId('matchEmpty').hidden = true;
  if (byId('matchLoading')) byId('matchLoading').hidden = false;
  if (submitButton) {
    submitButton.disabled = true;
    const span = submitButton.querySelector('span');
    if (span) span.textContent = 'Đang quét kho nhà…';
  }

  try {
    const result = await cmsApi('/api/admin/v1/smart-match', {
      method: 'POST',
      body: { query }
    });
    const data = result.data || {};
    const items = Array.isArray(data.items) ? data.items : [];
    cmsState.matchLoaded = true;
    if (byId('matchLoading')) byId('matchLoading').hidden = true;
    if (byId('matchCount')) byId('matchCount').textContent = `${items.length} gợi ý phù hợp nhất`;
    if (byId('matchCriteriaSummary')) byId('matchCriteriaSummary').textContent = formatMatchCriteria(data.criteriaUsed);
    if (byId('matchMeta')) byId('matchMeta').hidden = false;

    if (!items.length) {
      if (byId('matchEmpty')) byId('matchEmpty').hidden = false;
      return;
    }

    const grid = byId('matchGrid');
    if (grid) {
      grid.replaceChildren(...items.map(createMatchItem));
      grid.hidden = false;
    }
  } catch (error) {
    if (byId('matchLoading')) byId('matchLoading').hidden = true;
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = `${error.code || 'MATCH_FAILED'} · ${error.message}`;
    }
    showToast(`Không thể khớp nhu cầu: ${error.message}`, 'error');
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      const span = submitButton.querySelector('span');
      if (span) span.textContent = 'Quét & Chấm Điểm Kho Nhà';
    }
  }
}

function createReviewItem(item) {
  const article = document.createElement('article');
  article.className = 'cms-review-item';
  const main = document.createElement('div');
  const title = document.createElement('h2');
  title.textContent = item.address;
  const location = document.createElement('p');
  location.textContent = [item.propertyType, item.ward, item.district].filter(Boolean).join(' · ');
  const issues = document.createElement('div');
  issues.className = 'cms-review-issues';
  item.issues.forEach(issue => { const badge = document.createElement('span'); badge.textContent = issue.label; issues.append(badge); });
  main.append(title, location, issues);
  const side = document.createElement('div');
  side.className = 'cms-review-side';
  const price = document.createElement('strong');
  price.textContent = item.price;
  const date = document.createElement('small');
  date.textContent = formatDate(item.receivedAt);
  const button = document.createElement('button');
  button.className = 'cms-card-action';
  button.type = 'button';
  button.textContent = 'Kiểm tra hồ sơ';
  button.addEventListener('click', () => openPropertyDetail(item.id));
  side.append(price, date, button);
  article.append(main, side);
  return article;
}

async function loadReviewQueue() {
  byId('reviewLoading').hidden = false;
  byId('reviewQueue').hidden = true;
  byId('reviewEmpty').hidden = true;
  byId('reviewError').hidden = true;
  try {
    const result = await cmsApi('/api/admin/v1/review-queue');
    cmsState.reviewLoaded = true;
    const { items, summary } = result.data;
    byId('reviewTotal').textContent = summary.total.toLocaleString('vi-VN');
    byId('reviewAddress').textContent = summary.missingAddress.toLocaleString('vi-VN');
    byId('reviewPrice').textContent = summary.missingPrice.toLocaleString('vi-VN');
    byId('reviewImages').textContent = summary.imageIssues.toLocaleString('vi-VN');
    byId('reviewLoading').hidden = true;

    const badgeReview = byId('navBadgeReview');
    const mobileBadgeReview = byId('mobileBadgeReview');
    const mobileMoreDot = byId('mobileMoreDot');
    const totalReview = summary.total || 0;
    if (badgeReview) {
      badgeReview.textContent = totalReview;
      badgeReview.hidden = !totalReview;
    }
    if (mobileBadgeReview) {
      mobileBadgeReview.textContent = totalReview;
      mobileBadgeReview.hidden = !totalReview;
    }
    if (mobileMoreDot) {
      mobileMoreDot.hidden = !totalReview;
    }

    if (!items.length) { byId('reviewEmpty').hidden = false; return; }
    byId('reviewQueue').replaceChildren(...items.map(createReviewItem));
    byId('reviewQueue').hidden = false;
  } catch (error) {
    byId('reviewLoading').hidden = true;
    byId('reviewError').hidden = false;
    byId('reviewError').textContent = `${error.code || 'REQUEST_FAILED'} · ${error.message}`;
  }
}

function healthRow(label, value, tone = '') {
  const row = document.createElement('div');
  const name = document.createElement('span');
  const status = document.createElement('b');
  name.textContent = label;
  status.textContent = value;
  if (tone) status.className = tone;
  row.append(name, status);
  return row;
}

async function loadSystemHealth() {
  byId('healthLoading').hidden = false;
  byId('healthContent').hidden = true;
  byId('healthError').hidden = true;
  try {
    const result = await cmsApi('/api/admin/v1/system/health');
    const health = result.data.health;
    cmsState.healthLoaded = true;
    byId('healthProperties').textContent = health.database.propertyCount.toLocaleString('vi-VN');
    byId('healthImages').textContent = health.database.imageCount.toLocaleString('vi-VN');
    byId('healthSchema').textContent = health.cms.schemaMode === 'cms' ? 'CMS' : 'Legacy';
    byId('healthWrites').textContent = health.cms.readyForWrite ? 'Sẵn sàng' : 'Đang khóa';
    byId('healthInspectedAt').textContent = new Date(health.inspectedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const statusNames = { partial: 'Đang xử lý', ready: 'Sẵn sàng', featured: 'Nổi bật', archived: 'Đã lưu trữ', rented: 'Đã giao dịch', raw: 'Dữ liệu thô', unknown: 'Chưa phân loại' };
    const statusRows = Object.entries(health.database.statusCounts).sort((a, b) => b[1] - a[1]).map(([status, count]) => healthRow(statusNames[status] || status, count.toLocaleString('vi-VN'), 'ok'));
    byId('healthStatuses').replaceChildren(...statusRows);
    const blockerRows = health.blockers.length
      ? health.blockers.map(blocker => healthRow(blocker, 'Chưa đạt', 'warn'))
      : [healthRow('Các điều kiện rollout', 'Đã đạt', 'ok')];
    byId('healthBlockers').replaceChildren(...blockerRows);
    byId('healthLoading').hidden = true;
    byId('healthContent').hidden = false;
  } catch (error) {
    byId('healthLoading').hidden = true;
    byId('healthError').hidden = false;
    byId('healthError').textContent = `${error.code || 'REQUEST_FAILED'} · ${error.message}`;
  }
}

async function loadOwners(force = false) {
  if (cmsState.ownersLoaded && !force) return;
  const loading = byId('ownersLoading');
  const errorBox = byId('ownersError');
  const emptyBox = byId('ownersEmpty');
  const container = byId('ownersContainer');
  if (!container) return;

  if (loading) loading.hidden = false;
  if (errorBox) errorBox.hidden = true;
  if (emptyBox) emptyBox.hidden = true;
  container.hidden = true;

  const search = (byId('ownersSearchInput')?.value || '').trim();
  const role = byId('ownersRoleFilter')?.value || 'all';
  const sort = byId('ownersSortSelect')?.value || 'properties_desc';

  const params = new URLSearchParams({
    q: search,
    role,
    sort
  });

  try {
    const res = await cmsApi(`/api/admin/v1/owners?${params}`);
    cmsState.ownersLoaded = true;
    cmsState.ownersData = res.data || { items: [], summary: {} };

    const summary = res.data?.summary || {};
    if (byId('ownersStatTotal')) byId('ownersStatTotal').textContent = summary.total ?? 0;
    if (byId('ownersStatDirect')) byId('ownersStatDirect').textContent = summary.directCount ?? 0;
    if (byId('ownersStatBroker')) byId('ownersStatBroker').textContent = summary.brokerCount ?? 0;
    if (byId('ownersStatMulti')) byId('ownersStatMulti').textContent = summary.multiCount ?? 0;

    const navBadge = byId('navBadgeOwners');
    if (navBadge) {
      navBadge.textContent = summary.total || 0;
      navBadge.hidden = false;
    }

    const items = res.data?.items || [];
    if (loading) loading.hidden = true;
    if (items.length === 0) {
      if (emptyBox) emptyBox.hidden = false;
      container.hidden = true;
      return;
    }

    if (emptyBox) emptyBox.hidden = true;
    container.hidden = false;
    container.replaceChildren(...items.map(createOwnerCard));
  } catch (err) {
    if (loading) loading.hidden = true;
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;flex-wrap:wrap;font-size:12.5px;">
          <span>Lỗi tải danh bạ chủ nhà: ${escapeHtml(err.message || 'Không thể kết nối')}</span>
          <button type="button" class="cms-page-btn" onclick="loadOwners(true)" style="height:28px;padding:0 8px;font-size:11.5px;">Thử lại</button>
        </div>
      `;
    }
  }
}

function formatPhoneDisplay(raw) {
  if (!raw) return '';
  const cleaned = String(raw).replace(/\D/g, '');
  if (cleaned.length === 10) {
    return `${cleaned.slice(0, 4)} ${cleaned.slice(4, 7)} ${cleaned.slice(7)}`;
  }
  if (cleaned.length === 11) {
    return `${cleaned.slice(0, 5)} ${cleaned.slice(5, 8)} ${cleaned.slice(8)}`;
  }
  return raw;
}

function createOwnerCard(owner) {
  const card = document.createElement('article');
  card.className = 'cms-owner-card';

  // Format phone
  const rawPhone = owner.rawPhone || owner.phone || '';
  const formattedPhone = formatPhoneDisplay(rawPhone);

  // Check if owner name is default fallback (e.g. "Chủ nhà (0797156570)" or starts with "Chủ nhà")
  const isDefaultOwnerName = !owner.name || owner.name.startsWith('Chủ nhà (') || owner.name.startsWith('Chủ nhà') || owner.name.startsWith('Chưa có');
  const displayName = isDefaultOwnerName
    ? (formattedPhone ? `Chủ sở hữu · ${formattedPhone}` : 'Chủ sở hữu BĐS')
    : owner.name;

  // Header: Avatar, Name, Role badge
  const header = document.createElement('div');
  header.className = 'cms-owner-header';

  const avatarGroup = document.createElement('div');
  avatarGroup.className = 'cms-owner-avatar-group';

  const avatar = document.createElement('div');
  avatar.className = 'cms-owner-avatar';

  if (!isDefaultOwnerName) {
    const cleanWords = String(owner.name)
      .replace(/[()0-9_.-]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (cleanWords.length >= 2) {
      const w1 = cleanWords[cleanWords.length - 2][0].toUpperCase();
      const w2 = cleanWords[cleanWords.length - 1][0].toUpperCase();
      avatar.textContent = `${w1}${w2}`;
    } else if (cleanWords.length === 1 && cleanWords[0].length > 0) {
      avatar.textContent = cleanWords[0].slice(0, 2).toUpperCase();
    } else {
      avatar.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
    }
  } else {
    avatar.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
  }

  const meta = document.createElement('div');
  meta.className = 'cms-owner-meta';

  const name = document.createElement('h3');
  name.className = 'cms-owner-name';
  name.textContent = displayName;

  const roleBadge = document.createElement('span');
  let roleClass = 'cms-owner-role-direct';
  if (owner.role.includes('Môi giới')) roleClass = 'cms-owner-role-broker';
  else if (owner.role.includes('Đầu chủ')) roleClass = 'cms-owner-role-internal';
  roleBadge.className = `cms-owner-role-badge ${roleClass}`;
  roleBadge.textContent = owner.role;

  meta.append(name, roleBadge);
  avatarGroup.append(avatar, meta);
  header.append(avatarGroup);

  // Contact box (Phone & Touch-friendly Action buttons)
  const contact = document.createElement('div');
  contact.className = 'cms-owner-contact-block';

  const phoneRow = document.createElement('div');
  phoneRow.className = 'cms-owner-phone-row';
  phoneRow.innerHTML = `
    <div class="cms-owner-phone-text">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="cms-phone-icon"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
      <span class="cms-owner-phone">${escapeHtml(formattedPhone || owner.phone || 'Chưa cập nhật')}</span>
    </div>
  `;

  const canSeeSensitive = ['super_admin', 'manager', 'editor', 'sales'].includes(cmsState.user?.role);
  if (canSeeSensitive && rawPhone) {
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'cms-owner-copy-btn';
    copyBtn.title = 'Sao chép số điện thoại';
    copyBtn.setAttribute('aria-label', 'Sao chép số điện thoại');
    copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>Chép</span>`;
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(rawPhone);
        copyBtn.classList.add('copied');
        copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg><span>Đã chép</span>`;
        setTimeout(() => {
          copyBtn.classList.remove('copied');
          copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>Chép</span>`;
        }, 1500);
      }
    };
    phoneRow.append(copyBtn);
  }
  contact.append(phoneRow);

  if (canSeeSensitive && rawPhone) {
    const actionRow = document.createElement('div');
    actionRow.className = 'cms-owner-action-row';

    const callBtn = document.createElement('a');
    callBtn.className = 'cms-owner-btn-call';
    callBtn.href = `tel:${rawPhone}`;
    callBtn.setAttribute('aria-label', `Gọi cho ${formattedPhone}`);
    callBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
      <span>Gọi ngay</span>
    `;

    const zaloBtn = document.createElement('a');
    zaloBtn.className = 'cms-owner-btn-zalo';
    zaloBtn.href = `https://zalo.me/${rawPhone}`;
    zaloBtn.target = '_blank';
    zaloBtn.rel = 'noopener';
    zaloBtn.setAttribute('aria-label', `Nhắn tin Zalo ${formattedPhone}`);
    zaloBtn.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 40 40" fill="none"><path d="M20 3C10.61 3 3 10.16 3 19c0 3.4 1.13 6.54 3.06 9.1L4.1 36.1c-.24.78.48 1.5 1.26 1.26L13.1 34.9A17.2 17.2 0 0 0 20 35c9.39 0 17-7.16 17-16S29.39 3 20 3z" fill="#ffffff"/></svg>
      <span>Chat Zalo</span>
    `;

    actionRow.append(callBtn, zaloBtn);
    contact.append(actionRow);
  }

  // Summary of properties
  const summary = document.createElement('div');
  summary.className = 'cms-owner-props-summary';
  summary.innerHTML = `
    <span>Khu vực: <strong>${escapeHtml(owner.districtLabel || 'Chưa rõ')}</strong></span>
    <span>Ký gửi: <strong class="cms-owner-count-highlight">${owner.propertyCount} căn</strong></span>
  `;

  // Mini Property List
  const propsList = document.createElement('div');
  propsList.className = 'cms-owner-props-list';

  owner.properties.slice(0, 3).forEach(p => {
    const chip = document.createElement('div');
    chip.className = 'cms-owner-prop-chip';
    const isSale = p.listingType === 'sale';
    const displayAddr = (!p.address || p.address === 'Chưa có địa chỉ')
      ? (p.district ? `BĐS tại ${p.ward ? p.ward + ', ' : ''}${p.district}` : 'Bất động sản')
      : p.address;

    chip.innerHTML = `
      <div class="cms-owner-prop-main">
        <span class="cms-owner-prop-addr">${escapeHtml(displayAddr)}</span>
      </div>
      <div class="cms-owner-prop-meta">
        <span class="cms-badge ${isSale ? 'cms-badge-sale' : 'cms-badge-rent'}">${isSale ? 'Bán' : 'Thuê'}</span>
        <span class="cms-owner-prop-price">${escapeHtml(p.price)}</span>
        <svg class="cms-owner-prop-arrow" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
      </div>
    `;
    chip.onclick = () => openPropertyDetail(p.id);
    propsList.append(chip);
  });

  if (owner.properties.length > 3) {
    const moreChip = document.createElement('div');
    moreChip.style.cssText = 'font-size: 11.5px; color: var(--muted); text-align: center; padding: 4px;';
    moreChip.textContent = `+ và ${owner.properties.length - 3} căn nhà khác`;
    propsList.append(moreChip);
  }

  // Footer Button: View all properties of this owner
  const footer = document.createElement('div');
  footer.className = 'cms-owner-card-footer';

  const viewAllBtn = document.createElement('button');
  viewAllBtn.type = 'button';
  viewAllBtn.className = 'cms-owner-view-btn';
  viewAllBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
    <span>Xem toàn bộ giỏ hàng (${owner.propertyCount} căn)</span>
  `;
  viewAllBtn.onclick = () => {
    const searchInput = byId('propertySearch');
    if (searchInput) {
      searchInput.value = owner.rawPhone || owner.phone || owner.name;
      if (byId('propertySearchClear')) byId('propertySearchClear').hidden = false;
    }
    setActivePage('properties');
    loadProperties(1);
  };
  footer.append(viewAllBtn);

  card.append(header, contact, summary, propsList, footer);
  return card;
}

function openCreatePropertyModal() {
  const dialog = byId('createPropertyDialog');
  if (!dialog) return;
  byId('createPropertyError').hidden = true;
  byId('createPropertySuccess').hidden = true;
  byId('createPropertyForm').reset();
  byId('createSubmitBtn').disabled = false;
  byId('createSubmitBtn').textContent = 'Lưu hồ sơ vào kho';
  dialog.showModal();
}

function closeCreatePropertyModal() {
  const dialog = byId('createPropertyDialog');
  if (dialog) dialog.close();
}

async function handleCreateProperty(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submitBtn = byId('createSubmitBtn');
  const errorBox = byId('createPropertyError');
  const successBox = byId('createPropertySuccess');
  errorBox.hidden = true;
  successBox.hidden = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Đang lưu vào kho…';

  const formData = new FormData(form);
  const fields = Object.fromEntries(formData.entries());

  try {
    const result = await cmsApi('/api/admin/v1/properties', {
      method: 'POST',
      body: fields
    });
    successBox.hidden = false;
    successBox.textContent = result.message || 'Đã thêm hồ sơ bất động sản vào kho thành công!';
    submitBtn.textContent = 'Đã lưu thành công ✓';
    
    // Refresh properties list and dashboard
    cmsState.propertiesLoaded = false;
    loadProperties(1);
    loadDashboard();
    
    setTimeout(() => {
      closeCreatePropertyModal();
    }, 1200);
  } catch (error) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Lưu hồ sơ vào kho';
    errorBox.hidden = false;
    errorBox.textContent = error.message || 'Không thể lưu hồ sơ';
  }
}

// ==========================================================================
// USER MANAGEMENT & RBAC FUNCTIONS
// ==========================================================================

async function loadUsers() {
  byId('userLoading').hidden = false;
  byId('userTableWrapper').hidden = true;
  byId('userError').hidden = true;
  loadAccessPins();
  try {
    const result = await cmsApi('/api/admin/v1/users');
    cmsState.usersLoaded = true;
    const { users, summary } = result.data;
    byId('userMetricTotal').textContent = summary.total.toLocaleString('vi-VN');
    byId('userMetricAdmins').textContent = (summary.superAdmin + summary.manager).toLocaleString('vi-VN');
    byId('userMetricSales').textContent = summary.sales.toLocaleString('vi-VN');
    byId('userMetricEditors').textContent = summary.editor.toLocaleString('vi-VN');

    const tbody = byId('userTableBody');
    tbody.replaceChildren(...users.map(createUserRow));
    byId('userLoading').hidden = true;
    byId('userTableWrapper').hidden = false;
  } catch (error) {
    byId('userLoading').hidden = true;
    byId('userError').hidden = false;
    byId('userError').textContent = `${error.code || 'REQUEST_FAILED'} · ${error.message}`;
  }
}

// ==========================================================================
// QUICK ACCESS PINS MANAGEMENT (ADMIN & CTV)
// ==========================================================================

async function loadAccessPins() {
  const alertBox = byId('pinSettingsAlert');
  const successBox = byId('pinSettingsSuccess');
  const lastUpdatedEl = byId('pinLastUpdated');
  const adminInput = byId('inputAdminPin');
  const ctvInput = byId('inputCtvPin');
  if (!adminInput || !ctvInput) return;

  if (alertBox) alertBox.hidden = true;
  if (successBox) successBox.hidden = true;
  if (lastUpdatedEl) lastUpdatedEl.textContent = 'Đang tải…';

  try {
    const result = await cmsApi('/api/admin/v1/access-pins');
    const { adminCode, ctvCode, updatedAt } = result.data || {};
    adminInput.value = adminCode || '246810';
    ctvInput.value = ctvCode || '135790';
    if (lastUpdatedEl) {
      if (updatedAt && updatedAt !== new Date(0).toISOString()) {
        const d = new Date(updatedAt);
        lastUpdatedEl.textContent = `Cập nhật: ${d.toLocaleTimeString('vi-VN')} ${d.toLocaleDateString('vi-VN')}`;
      } else {
        lastUpdatedEl.textContent = 'Mã mặc định';
      }
    }
  } catch (error) {
    if (lastUpdatedEl) lastUpdatedEl.textContent = 'Chưa tải được';
    if (alertBox) {
      alertBox.textContent = `Không thể tải mã PIN: ${error.message}`;
      alertBox.hidden = false;
    }
  }
}

async function handleSaveAccessPins(event) {
  if (event) event.preventDefault();
  const alertBox = byId('pinSettingsAlert');
  const successBox = byId('pinSettingsSuccess');
  const submitBtn = byId('btnSavePins');
  const lastUpdatedEl = byId('pinLastUpdated');
  const adminInput = byId('inputAdminPin');
  const ctvInput = byId('inputCtvPin');

  if (alertBox) alertBox.hidden = true;
  if (successBox) successBox.hidden = true;

  const adminCode = (adminInput?.value || '').trim();
  const ctvCode = (ctvInput?.value || '').trim();

  if (!adminCode || adminCode.length < 4) {
    if (alertBox) {
      alertBox.textContent = 'Mã PIN Quản trị viên phải từ 4 ký tự trở lên';
      alertBox.hidden = false;
    }
    adminInput?.focus();
    return;
  }
  if (!ctvCode || ctvCode.length < 4) {
    if (alertBox) {
      alertBox.textContent = 'Mã PIN Cộng tác viên phải từ 4 ký tự trở lên';
      alertBox.hidden = false;
    }
    ctvInput?.focus();
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Đang lưu…';
  }

  try {
    const result = await cmsApi('/api/admin/v1/access-pins', {
      method: 'PATCH',
      body: { adminCode, ctvCode }
    });

    if (successBox) {
      successBox.textContent = result.message || 'Đã cập nhật mã PIN Admin và CTV thành công!';
      successBox.hidden = false;
    }
    if (lastUpdatedEl) {
      const d = new Date();
      lastUpdatedEl.textContent = `Vừa xong (${d.toLocaleTimeString('vi-VN')})`;
    }
    showToast('Đã lưu thay đổi mã PIN Admin & CTV thành công!');
  } catch (error) {
    if (alertBox) {
      alertBox.textContent = `Lỗi: ${error.message}`;
      alertBox.hidden = false;
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = 'Lưu thay đổi mã PIN';
    }
  }
}

if (byId('pinSettingsForm')) {
  byId('pinSettingsForm').addEventListener('submit', handleSaveAccessPins);
}

document.querySelectorAll('.btn-toggle-pin').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetId = btn.dataset.target;
    const input = byId(targetId);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.innerHTML = isPass
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
  });
});

if (byId('btnRefreshPins')) {
  byId('btnRefreshPins').addEventListener('click', async () => {
    await loadAccessPins();
    showToast('Đã cập nhật mã PIN đang có hiệu lực!');
  });
}

if (byId('btnCopyCtvPin')) {
  byId('btnCopyCtvPin').addEventListener('click', async () => {
    const ctvInput = byId('inputCtvPin');
    const code = (ctvInput?.value || '').trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`Đã sao chép mã CTV: ${code}`);
    } catch {
      ctvInput.type = 'text';
      ctvInput.select();
      showToast(`Mã CTV hiện tại: ${code}`);
    }
  });
}

if (byId('btnRandomPins')) {
  byId('btnRandomPins').addEventListener('click', async () => {
    const ctvInput = byId('inputCtvPin');
    const successBox = byId('pinSettingsSuccess');
    const lastUpdatedEl = byId('pinLastUpdated');
    try {
      const result = await cmsApi('/api/admin/v1/access-pins', {
        method: 'PATCH',
        body: { rotateCtv: true }
      });
      const nextCode = result?.data?.ctvCode;
      if (ctvInput && nextCode) {
        ctvInput.value = nextCode;
        ctvInput.type = 'text';
      }
      if (successBox && nextCode) {
        successBox.textContent = `Đã đổi & lưu mã PIN CTV mới: ${nextCode}`;
        successBox.hidden = false;
      }
      if (lastUpdatedEl) {
        const d = new Date();
        lastUpdatedEl.textContent = `Vừa xong (${d.toLocaleTimeString('vi-VN')})`;
      }
      showToast(`Đã tạo & lưu mã CTV mới: ${nextCode || ctvInput?.value || ''}`);
    } catch {
      const generate6Digits = () => Math.floor(100000 + Math.random() * 900000).toString();
      if (ctvInput) {
        ctvInput.value = generate6Digits();
        ctvInput.type = 'text';
        showToast('Đã tạo ngẫu nhiên mã CTV mới!');
      }
    }
  });
}


function createUserRow(user) {
  const tr = document.createElement('tr');
  
  // User cell
  const userTd = document.createElement('td');
  const userCell = document.createElement('div');
  userCell.className = 'cms-user-cell';
  const avatar = document.createElement('div');
  avatar.className = 'cms-user-avatar';
  avatar.textContent = getUserInitials(user.displayName);
  const info = document.createElement('div');
  const name = document.createElement('div');
  name.className = 'cms-user-name';
  name.textContent = user.displayName;
  const id = document.createElement('div');
  id.className = 'cms-user-id';
  id.textContent = user.id;
  info.append(name, id);
  userCell.append(avatar, info);
  userTd.append(userCell);

  // Role cell
  const roleTd = document.createElement('td');
  const roleBadge = document.createElement('span');
  roleBadge.className = `cms-badge ${user.role}`;
  roleBadge.textContent = roleLabel(user.role);
  roleTd.append(roleBadge);

  // Status cell
  const statusTd = document.createElement('td');
  const statusBadge = document.createElement('span');
  statusBadge.className = `cms-badge ${user.isActive ? 'status-active' : 'status-disabled'}`;
  statusBadge.textContent = user.isActive ? 'Hoạt động' : 'Tạm khóa';
  statusTd.append(statusBadge);

  // Date cell
  const dateTd = document.createElement('td');
  dateTd.textContent = formatDate(user.createdAt);

  // Action cell
  const actionTd = document.createElement('td');
  actionTd.className = 'text-right';
  const editBtn = document.createElement('button');
  editBtn.className = 'cms-table-action-btn';
  editBtn.textContent = 'Sửa vai trò';
  editBtn.type = 'button';
  editBtn.addEventListener('click', () => openUserModal(user));

  const toggleBtn = document.createElement('button');
  toggleBtn.className = `cms-table-action-btn ${user.isActive ? 'danger' : ''}`;
  toggleBtn.textContent = user.isActive ? 'Khóa' : 'Mở khóa';
  toggleBtn.type = 'button';
  toggleBtn.addEventListener('click', () => toggleUserActive(user.id, user.isActive));

  actionTd.append(editBtn, toggleBtn);

  tr.append(userTd, roleTd, statusTd, dateTd, actionTd);
  return tr;
}

function openUserModal(user = null) {
  const dialog = byId('userDialog');
  byId('userFormError').hidden = true;
  byId('userForm').reset();
  if (user) {
    byId('userDialogTitle').textContent = 'Chỉnh sửa tài khoản & vai trò';
    byId('userIdInput').value = user.id;
    byId('userDisplayNameInput').value = user.displayName;
    byId('userRoleSelect').value = user.role;
    byId('userStatusSelect').value = String(user.isActive);
  } else {
    byId('userDialogTitle').textContent = 'Thêm thành viên mới';
    byId('userIdInput').value = '';
    byId('userDisplayNameInput').value = '';
    byId('userRoleSelect').value = 'sales';
    byId('userStatusSelect').value = 'true';
  }
  dialog.showModal();
}

function closeUserModal() {
  const dialog = byId('userDialog');
  if (dialog) dialog.close();
}

async function handleSaveUser(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const errorBox = byId('userFormError');
  const submitBtn = byId('userSubmitBtn');
  errorBox.hidden = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Đang lưu…';

  const formData = new FormData(form);
  const fields = Object.fromEntries(formData.entries());
  const isEditing = Boolean(fields.id);

  try {
    await cmsApi(isEditing ? `/api/admin/v1/users?id=${encodeURIComponent(fields.id)}` : '/api/admin/v1/users', {
      method: isEditing ? 'PATCH' : 'POST',
      body: {
        id: fields.id || undefined,
        displayName: fields.displayName,
        role: fields.role,
        isActive: fields.isActive === 'true'
      }
    });
    closeUserModal();
    loadUsers();
  } catch (error) {
    errorBox.hidden = false;
    errorBox.textContent = error.message || 'Không thể lưu tài khoản';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Lưu thông tin';
  }
}

async function toggleUserActive(userId, currentStatus) {
  if (!confirm(`Bạn có chắc muốn ${currentStatus ? 'khóa' : 'mở khóa'} tài khoản này?`)) return;
  try {
    await cmsApi(`/api/admin/v1/users?id=${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: { isActive: !currentStatus }
    });
    loadUsers();
  } catch (error) {
    alert(`Không thể cập nhật trạng thái: ${error.message}`);
  }
}

// ==========================================================================
// ROLE SWITCHER & PROFILE POPUP
// ==========================================================================

function openProfileDialog() {
  const dialog = byId('profileDialog');
  if (!dialog || !cmsState.user) return;
  byId('profileModalName').textContent = cmsState.user.displayName;
  byId('profileModalRole').textContent = roleLabel(cmsState.user.role);
  byId('profileModalRole').className = `cms-badge ${cmsState.user.role}`;
  byId('profileModalAvatar').textContent = getUserInitials(cmsState.user.displayName);

  // Highlight current active role
  document.querySelectorAll('[data-switch-role]').forEach(card => {
    card.classList.toggle('active', card.dataset.switchRole === cmsState.user.role);
  });
  dialog.showModal();
}

function closeProfileDialog() {
  const dialog = byId('profileDialog');
  if (dialog) dialog.close();
}

async function handleSwitchRole(newRole) {
  try {
    const result = await cmsApi('/api/admin/v1/switch-role', {
      method: 'POST',
      body: { role: newRole }
    });
    cmsState.user = result.data.user;
    updateHeaderUser();
    closeProfileDialog();
    
    // Refresh current view with new permissions
    cmsState.propertiesLoaded = false;
    cmsState.usersLoaded = false;
    const activePanel = document.querySelector('[data-page-panel].active')?.dataset.pagePanel || 'dashboard';
    setActivePage(activePanel);
  } catch (error) {
    alert(`Không thể chuyển vai trò: ${error.message}`);
  }
}

byId('retryAuth').addEventListener('click', bootstrapCms);

// Property Filters & Live Reactive Search
let searchDebounceTimer = null;
const searchInput = byId('propertySearch');
const clearBtn = byId('propertySearchClear');

function updateMobilePropertyFilters() {
  const panel = byId('propertyAdvancedFilters');
  const toggle = byId('propertyMobileFilterToggle');
  const countBadge = byId('propertyActiveFilterCount');
  if (!panel || !toggle || !countBadge) return;

  const activeCount = [
    byId('propertyDistrict')?.value,
    byId('propertyTypeFilter')?.value,
    byId('propertyPriceRange')?.value,
    byId('propertyStatus')?.value !== 'active' ? byId('propertyStatus')?.value : '',
    byId('propertyQuality')?.value !== 'all' ? byId('propertyQuality')?.value : ''
  ].filter(Boolean).length;
  countBadge.textContent = String(activeCount);
  countBadge.hidden = activeCount === 0;
  toggle.classList.toggle('has-filters', activeCount > 0);
}

if (byId('propertyMobileFilterToggle')) {
  byId('propertyMobileFilterToggle').addEventListener('click', () => {
    const panel = byId('propertyAdvancedFilters');
    const isOpen = panel?.classList.toggle('mobile-open') || false;
    byId('propertyMobileFilterToggle').setAttribute('aria-expanded', String(isOpen));
  });
}

if (byId('btnMobileResetFilters')) {
  byId('btnMobileResetFilters').addEventListener('click', () => {
    byId('propertyResetFilters')?.click();
  });
}

if (byId('btnMobileApplyFilters')) {
  byId('btnMobileApplyFilters').addEventListener('click', () => {
    byId('propertyMobileFilterToggle')?.click();
  });
}

if (searchInput) {
  searchInput.addEventListener('input', () => {
    if (clearBtn) clearBtn.hidden = !searchInput.value;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => loadProperties(1), 320);
  });
}

if (clearBtn) {
  clearBtn.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    clearBtn.hidden = true;
    loadProperties(1);
  });
}

if (byId('propertyFilters')) {
  byId('propertyFilters').addEventListener('submit', event => {
    event.preventDefault();
    loadProperties(1);
  });
}

if (byId('propertyDistrict')) byId('propertyDistrict').addEventListener('change', () => { updateMobilePropertyFilters(); loadProperties(1); });
if (byId('propertyTypeFilter')) byId('propertyTypeFilter').addEventListener('change', () => { updateMobilePropertyFilters(); loadProperties(1); });
if (byId('propertyPriceRange')) byId('propertyPriceRange').addEventListener('change', () => { updateMobilePropertyFilters(); loadProperties(1); });
if (byId('propertyStatus')) byId('propertyStatus').addEventListener('change', () => { updateMobilePropertyFilters(); loadProperties(1); });
if (byId('propertyQuality')) byId('propertyQuality').addEventListener('change', () => { updateMobilePropertyFilters(); loadProperties(1); });
if (byId('propertySort')) byId('propertySort').addEventListener('change', () => loadProperties(1));

document.querySelectorAll('.cms-listing-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.listingFilter || 'all';
    cmsState.currentListingType = val;
    document.querySelectorAll('.cms-listing-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('[data-filter-chip]').forEach(c => {
      if (['rent', 'sale', 'all'].includes(c.dataset.filterChip)) {
        c.classList.toggle('active', c.dataset.filterChip === val);
      }
    });
    updateMobilePropertyFilters();
    loadProperties(1);
  });
});

if (byId('propertyResetFilters')) {
  byId('propertyResetFilters').addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    if (byId('propertyDistrict')) byId('propertyDistrict').value = '';
    if (byId('propertyTypeFilter')) byId('propertyTypeFilter').value = '';
    if (byId('propertyPriceRange')) byId('propertyPriceRange').value = '';
    if (byId('propertyStatus')) byId('propertyStatus').value = 'active';
    if (byId('propertyQuality')) byId('propertyQuality').value = 'all';
    if (byId('propertySort')) byId('propertySort').value = 'newest';
    cmsState.currentListingType = 'all';
    document.querySelectorAll('.cms-listing-seg-btn').forEach(b => b.classList.toggle('active', (b.dataset.listingFilter || 'all') === 'all'));
    updateMobilePropertyFilters();
    loadProperties(1);
  });
}

updateMobilePropertyFilters();

// Property Pagination Controls
if (byId('propertyPrev')) {
  byId('propertyPrev').addEventListener('click', () => {
    if (byId('propertyPrev').disabled) return;
    if (cmsState.propertyPage > 1) {
      loadProperties(cmsState.propertyPage - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

if (byId('propertyNext')) {
  byId('propertyNext').addEventListener('click', () => {
    if (byId('propertyNext').disabled) return;
    const totalPages = cmsState.propertyMeta?.total && cmsState.propertyMeta?.pageSize
      ? Math.ceil(cmsState.propertyMeta.total / cmsState.propertyMeta.pageSize)
      : (cmsState.propertyMeta?.hasNext ? cmsState.propertyPage + 1 : cmsState.propertyPage);
    if (cmsState.propertyMeta?.hasNext || cmsState.propertyPage < totalPages) {
      loadProperties(cmsState.propertyPage + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

// View Switcher (Grid / Table)
function setViewMode(mode) {
  cmsState.viewMode = mode;
  localStorage.setItem('fourland_cms_view_mode', mode);
  const isGrid = mode === 'grid';
  if (byId('btnViewGrid')) byId('btnViewGrid').classList.toggle('active', isGrid);
  if (byId('btnViewTable')) byId('btnViewTable').classList.toggle('active', !isGrid);
  if (byId('propertyGrid')) byId('propertyGrid').hidden = !isGrid;
  if (byId('propertyTableWrap')) byId('propertyTableWrap').hidden = isGrid;
}

if (byId('btnViewGrid')) byId('btnViewGrid').addEventListener('click', () => setViewMode('grid'));
if (byId('btnViewTable')) byId('btnViewTable').addEventListener('click', () => setViewMode('table'));

// Bulk Actions
if (byId('selectAllProperties')) {
  byId('selectAllProperties').addEventListener('change', (e) => {
    const isChecked = e.target.checked;
    cmsState.selectedPropertyIds.clear();
    if (isChecked && cmsState.currentPropertyItems) {
      cmsState.currentPropertyItems.forEach(item => cmsState.selectedPropertyIds.add(item.id));
    }
    document.querySelectorAll('.cms-card-checkbox, .cms-table-responsive tbody input[type="checkbox"]').forEach(cb => {
      cb.checked = isChecked;
    });
    document.querySelectorAll('.cms-property-card, .cms-data-table tbody tr').forEach(el => {
      el.classList.toggle('selected', isChecked);
    });
    updateBulkActionBar();
  });
}

if (byId('bulkDeselectBtn')) {
  byId('bulkDeselectBtn').addEventListener('click', () => {
    cmsState.selectedPropertyIds.clear();
    const selectAllCb = byId('selectAllProperties');
    if (selectAllCb) selectAllCb.checked = false;
    document.querySelectorAll('.cms-card-checkbox, .cms-table-responsive tbody input[type="checkbox"]').forEach(cb => {
      cb.checked = false;
    });
    document.querySelectorAll('.cms-property-card, .cms-data-table tbody tr').forEach(el => {
      el.classList.remove('selected');
    });
    updateBulkActionBar();
  });
}

if (byId('bulkPublishBtn')) {
  byId('bulkPublishBtn').addEventListener('click', async () => {
    const ids = Array.from(cmsState.selectedPropertyIds);
    if (!ids.length) return;
    if (!confirm(`Bạn có chắc muốn xuất bản ${ids.length} bất động sản đã chọn?`)) return;
    try {
      for (const id of ids) {
        await cmsApi(`/api/admin/v1/properties/${encodeURIComponent(id)}/workflow`, {
          method: 'POST',
          body: { command: 'publish' }
        });
      }
      showToast(`Đã xuất bản thành công ${ids.length} bất động sản!`, 'success');
      cmsState.selectedPropertyIds.clear();
      loadProperties(cmsState.propertyPage);
      loadDashboard();
    } catch (error) {
      showToast(`Lỗi xuất bản hàng loạt: ${error.message}`, 'error');
    }
  });
}

if (byId('bulkArchiveBtn')) {
  byId('bulkArchiveBtn').addEventListener('click', async () => {
    const ids = Array.from(cmsState.selectedPropertyIds);
    if (!ids.length) return;
    if (!confirm(`Bạn có chắc muốn lưu trữ ${ids.length} bất động sản đã chọn?`)) return;
    try {
      for (const id of ids) {
        await cmsApi(`/api/admin/v1/properties/${encodeURIComponent(id)}/workflow`, {
          method: 'POST',
          body: { command: 'archive' }
        });
      }
      showToast(`Đã lưu trữ ${ids.length} bất động sản!`, 'warning');
      cmsState.selectedPropertyIds.clear();
      loadProperties(cmsState.propertyPage);
      loadDashboard();
    } catch (error) {
      showToast(`Lỗi lưu trữ hàng loạt: ${error.message}`, 'error');
    }
  });
}

// Lightbox Navigation Events
if (byId('lightboxClose')) byId('lightboxClose').addEventListener('click', closeLightbox);
if (byId('lightboxPrev')) {
  byId('lightboxPrev').addEventListener('click', () => {
    if (!cmsState.lightbox.images.length) return;
    cmsState.lightbox.currentIndex = (cmsState.lightbox.currentIndex - 1 + cmsState.lightbox.images.length) % cmsState.lightbox.images.length;
    cmsState.lightbox.rotation = 0;
    updateLightbox();
  });
}
if (byId('lightboxNext')) {
  byId('lightboxNext').addEventListener('click', () => {
    if (!cmsState.lightbox.images.length) return;
    cmsState.lightbox.currentIndex = (cmsState.lightbox.currentIndex + 1) % cmsState.lightbox.images.length;
    cmsState.lightbox.rotation = 0;
    updateLightbox();
  });
}
if (byId('lightboxRotate')) {
  byId('lightboxRotate').addEventListener('click', () => {
    cmsState.lightbox.rotation = (cmsState.lightbox.rotation + 90) % 360;
    updateLightbox();
  });
}
if (byId('imageLightbox')) {
  byId('imageLightbox').addEventListener('click', (e) => {
    if (e.target === byId('imageLightbox')) closeLightbox();
  });
}

// Sidebar Toggle & Shortcuts Dialog
if (byId('btnToggleSidebar')) {
  byId('btnToggleSidebar').addEventListener('click', () => {
    const sidebar = byId('cmsSidebar');
    if (!sidebar) return;
    if (window.matchMedia('(max-width: 600px)').matches) {
      const isOpen = sidebar.classList.toggle('mobile-open');
      document.body.classList.toggle('cms-mobile-menu-open', isOpen);
      byId('btnToggleSidebar').setAttribute('aria-expanded', String(isOpen));
      return;
    }
    sidebar.classList.toggle('collapsed');
  });
}

document.querySelectorAll('#cmsSidebar [data-page]').forEach((item) => {
  item.addEventListener('click', () => {
    if (!window.matchMedia('(max-width: 600px)').matches) return;
    byId('cmsSidebar')?.classList.remove('mobile-open');
    document.body.classList.remove('cms-mobile-menu-open');
    byId('btnToggleSidebar')?.setAttribute('aria-expanded', 'false');
  });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  byId('cmsSidebar')?.classList.remove('mobile-open');
  document.body.classList.remove('cms-mobile-menu-open');
  byId('btnToggleSidebar')?.setAttribute('aria-expanded', 'false');
});

if (byId('btnShortcuts')) {
  byId('btnShortcuts').addEventListener('click', () => {
    const dlg = byId('shortcutDialog');
    if (dlg) dlg.showModal();
  });
}
if (byId('shortcutClose')) {
  byId('shortcutClose').addEventListener('click', () => {
    const dlg = byId('shortcutDialog');
    if (dlg) dlg.close();
  });
}
byId('shortcutDialog')?.addEventListener('click', (e) => {
  if (e.target === byId('shortcutDialog')) byId('shortcutDialog').close();
});

// Global Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  // Ignore inside inputs/textareas for normal characters
  const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
  const isInput = ['input', 'textarea', 'select'].includes(activeTag);

  // Esc closes open dialogs / lightbox
  if (e.key === 'Escape') {
    const openDialogs = document.querySelectorAll('dialog[open]');
    openDialogs.forEach(d => d.close());
    return;
  }

  // Lightbox Arrow Keys
  const lb = byId('imageLightbox');
  if (lb && lb.open) {
    if (e.key === 'ArrowLeft') {
      byId('lightboxPrev')?.click();
      e.preventDefault();
    } else if (e.key === 'ArrowRight') {
      byId('lightboxNext')?.click();
      e.preventDefault();
    }
    return;
  }

  // Ctrl+S / Cmd+S: Save edit form if open
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    const editForm = byId('detailEditForm');
    if (editForm && !editForm.hidden) {
      e.preventDefault();
      handleSavePropertyEdit();
    }
    return;
  }

  // Focus Search with / or Ctrl+K
  if ((e.key === '/' && !isInput) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault();
    const activePage = document.querySelector('[data-page-panel].active')?.dataset.pagePanel;
    if (activePage === 'match') {
      const q = byId('smartMatchQuery');
      if (q) { q.focus(); q.select(); }
    } else {
      const s = byId('propertySearch');
      if (s) { s.focus(); s.select(); }
    }
    return;
  }

  // Alt + 1..6: Switch Navigation Tabs
  if (e.altKey && ['1', '2', '3', '4', '5', '6'].includes(e.key)) {
    const pages = ['dashboard', 'match', 'properties', 'editor', 'users', 'sync'];
    const idx = Number(e.key) - 1;
    if (pages[idx]) {
      e.preventDefault();
      setActivePage(pages[idx]);
    }
  }
});

function showToast(message, type = 'success', duration = 3200) {
  let container = byId('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'cms-toast-container';
    document.body.append(container);
  }
  const toast = document.createElement('div');
  toast.className = `cms-toast-card ${type}`;

  let iconSvg = '<svg class="cms-toast-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
  if (type === 'error') {
    iconSvg = '<svg class="cms-toast-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
  } else if (type === 'warning') {
    iconSvg = '<svg class="cms-toast-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  } else if (type === 'info') {
    iconSvg = '<svg class="cms-toast-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
  }

  toast.innerHTML = `
    ${iconSvg}
    <div class="cms-toast-content">
      <span>${message}</span>
    </div>
    <button class="cms-toast-close" type="button" aria-label="Đóng">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  `;

  toast.querySelector('.cms-toast-close').addEventListener('click', () => {
    toast.remove();
  });

  container.append(toast);

  setTimeout(() => {
    toast.style.transition = 'all 0.25s ease';
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-10px)';
    setTimeout(() => toast.remove(), 250);
  }, duration);
}

function handleCopyPitch(pitchText) {
  if (!pitchText) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(pitchText).then(() => {
      showToast('Đã sao chép tin nhắn Zalo gửi khách thành công!');
    }).catch(() => fallbackCopy(pitchText));
  } else {
    fallbackCopy(pitchText);
  }
}

function fallbackCopy(text) {
  const input = document.createElement('textarea');
  input.value = text;
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
document.body.removeChild(input);
  showToast('Đã sao chép tin nhắn Zalo gửi khách thành công!');
}

document.querySelectorAll('[data-switch-role]').forEach(card => {
  card.addEventListener('click', () => handleSwitchRole(card.dataset.switchRole));
});

// Smart Match Events
if (byId('smartMatchForm')) {
  byId('smartMatchForm').addEventListener('submit', event => {
    event.preventDefault();
    loadSmartMatch();
  });
}

document.querySelectorAll('.cms-chip[data-query]').forEach(chip => {
  chip.addEventListener('click', () => {
    const query = chip.dataset.query;
    byId('smartMatchQuery').value = query;
    loadSmartMatch(query);
  });
});

// Login & Logout Events
if (byId('cmsLoginForm')) {
  byId('cmsLoginForm').addEventListener('submit', event => {
    event.preventDefault();
    const email = byId('loginEmail').value;
    const password = byId('loginPassword').value;
    handleLogin({ email, password });
  });
}

document.querySelectorAll('[data-demo-role]').forEach(btn => {
  btn.addEventListener('click', () => {
    handleLogin({ role: btn.dataset.demoRole });
  });
});

if (byId('btnLogoutTopbar')) byId('btnLogoutTopbar').addEventListener('click', handleLogout);
if (byId('btnLogoutModal')) byId('btnLogoutModal').addEventListener('click', handleLogout);

// ==========================================================================
// FACEBOOK POST STUDIO & COMPOSIO MCP CLIENT
// ==========================================================================

const DEFAULT_CMS_SERVER50_TUNNEL_URL = 'https://comparing-assisted-gathered-genre.trycloudflare.com';
const DEFAULT_CMS_SERVER50_LAN_URL = 'http://192.168.1.50:8889';
const DEFAULT_CMS_LOCAL_ENGINE_URL = 'http://127.0.0.1:8788';

const fbState = {
  propertyId: null,
  mode: 'page', // 'page' | 'group'
  tone: 'hot',
  content: '',
  variants: ['', '', '', ''],
  activeVariantIdx: 0,
  allImages: [],
  selectedImages: new Set(),
  selectedPageIds: new Set(['104363431784609']),
  selectedPageId: '104363431784609',
  pageName: 'FourLand',
  pages: [],
  nodeMode: 'auto',
  posterNode: {
    tunnelUrl: DEFAULT_CMS_SERVER50_TUNNEL_URL,
    lanUrl: DEFAULT_CMS_SERVER50_LAN_URL,
    localUrl: DEFAULT_CMS_LOCAL_ENGINE_URL
  },
  activeEngineUrl: DEFAULT_CMS_SERVER50_TUNNEL_URL,
  activeEngineLabel: 'Máy chủ 50 · Nhánh Fourland 24/7 (8889)',
  engineOnline: false,
  fbAccounts: [],
  selectedAccountId: '',
  selectedActAs: '',
  listingType: 'rent',
  groupActors: [],
  selectedActorKeys: new Set(),
  groupIntentFilter: 'all',
  intentSyncedPropId: '',
  userManuallyPickedGroups: false,
  poolCounts: { all: 0, rent: 0, sale: 0 },
  groups: [],
  allPoolGroups: [],
  groupPoolLoadedAt: 0,
  groupPoolInFlight: null,
  draftCache: new Map(),
  aiPolishSeq: 0,
  groupApprovals: {},
  selectedGroups: new Map()
};

async function cmsRevidApi(method, path, body, baseUrl = fbState.activeEngineUrl) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const txt = await res.text();
  let data = {};
  try { data = txt ? JSON.parse(txt) : {}; } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error(data.error || `Engine HTTP ${res.status}`);
  return data;
}

async function resolveCmsRevidCandidates() {
  try {
    const nodeRes = await fetch('/api/admin/v1/facebook/poster-node').then(r => r.json());
    if (nodeRes?.ok && nodeRes.data) {
      fbState.posterNode = { ...fbState.posterNode, ...nodeRes.data };
    }
  } catch (_) {}
  const { tunnelUrl, lanUrl, localUrl } = fbState.posterNode;
  const isHttpsPage = window.location.protocol === 'https:';
  const server50Candidates = [
    ...(tunnelUrl ? [{ url: tunnelUrl, label: 'Máy chủ 50 · Nhánh Fourland 24/7 (Cloud 8889)' }] : []),
    ...(!isHttpsPage && lanUrl ? [{ url: lanUrl, label: 'Máy chủ 50 · LAN (192.168.1.50:8889)' }] : [])
  ];
  const localCandidates = [
    { url: localUrl || DEFAULT_CMS_LOCAL_ENGINE_URL, label: 'Máy cá nhân (Local 8788)' }
  ];
  const mode = byId('cmsFbGroupNodeSelect')?.value || fbState.nodeMode || 'auto';
  fbState.nodeMode = mode;
  if (mode === 'server50') return server50Candidates;
  if (mode === 'local') return localCandidates;
  return [...server50Candidates, ...localCandidates];
}

function classifyCmsGroupIntent(name = '') {
  const s = String(name || '').toLowerCase();
  const isRent = /(cho thuê|thuê nhà|thue nha|nhà thuê|nha thue|mặt bằng|mat bang|sang nhượng|sang nhuong|phòng trọ|phong tro|chdv|căn hộ dịch vụ|nhà nguyên căn.*thuê|thuê.*nguyên căn)/i.test(s);
  const isSale = /(mua bán|mua ban|bán nhà|ban nha|nhà bán|nha ban|chính chủ bán|cần bán|đầu tư bất động sản|đầu tư bđs)/i.test(s);
  const isGeneralBds = /(bất động sản|bds|bđs|nhà đất|nha dat|nhà phố|nha pho|căn hộ|can ho|chung cư|chung cu|ký gửi|ky gui|môi giới|moi gioi|nhà đẹp|biệt thự|tòa nhà|building)/i.test(s);
  if (isRent && isSale) return 'both';
  if (isRent) return 'rent';
  if (isSale) return 'sale';
  if (isGeneralBds) return 'both';
  return 'other';
}

function matchesCmsGroupIntent(g, filter = 'all') {
  const intent = g.intent || classifyCmsGroupIntent(g.name);
  if (filter === 'rent') return intent === 'rent' || intent === 'both';
  if (filter === 'sale') return intent === 'sale' || intent === 'both';
  return true;
}

function getVisibleCmsGroups() {
  const q = (byId('cmsFbGroupSearchInput')?.value || '').trim().toLowerCase();
  const filter = fbState.groupIntentFilter || 'all';
  return (fbState.groups || [])
    .filter(g => matchesCmsGroupIntent(g, filter) && (!q || String(g.name || '').toLowerCase().includes(q)))
    .sort((a, b) => {
      if (filter === 'rent' || filter === 'sale') {
        const aExact = (a.intent || classifyCmsGroupIntent(a.name)) === filter ? 0 : 1;
        const bExact = (b.intent || classifyCmsGroupIntent(b.name)) === filter ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
      }
      return 0;
    });
}

function autoPickCmsGroupsByIntent() {
  const filter = fbState.groupIntentFilter || 'all';
  const pool = (fbState.groups || []).filter(g => matchesCmsGroupIntent(g, filter));
  const nonReq = pool.filter(g => (g.approval || fbState.groupApprovals?.[String(g.id)]?.approval) !== 'required');
  const strict = filter === 'rent' || filter === 'sale'
    ? nonReq.filter(g => (g.intent || classifyCmsGroupIntent(g.name)) === filter)
    : nonReq.filter(g => (g.intent || classifyCmsGroupIntent(g.name)) !== 'other');
  const targetCount = Math.min(30, Math.max(15, fbState.selectedActorKeys.size * 12));
  const chosen = (strict.length >= 5 ? [...strict, ...nonReq.filter(x => !strict.includes(x))] : nonReq).slice(0, targetCount);
  fbState.selectedGroups.clear();
  chosen.forEach(g => fbState.selectedGroups.set(String(g.id), { id: g.id, name: g.name }));
}

function updateCmsIntentTabsUI() {
  const allGroups = fbState.groups || [];
  const rentCnt = allGroups.filter(g => matchesCmsGroupIntent(g, 'rent')).length;
  const saleCnt = allGroups.filter(g => matchesCmsGroupIntent(g, 'sale')).length;
  document.querySelectorAll('[data-cms-fb-grp-intent]').forEach(btn => {
    const k = btn.dataset.cmsFbGrpIntent;
    btn.classList.toggle('active', k === fbState.groupIntentFilter);
    if (k === 'all') btn.textContent = allGroups.length ? `Tất cả · ${allGroups.length}` : 'Tất cả';
    if (k === 'rent') btn.textContent = rentCnt ? `Thuê · ${rentCnt}` : 'Thuê';
    if (k === 'sale') btn.textContent = saleCnt ? `Bán · ${saleCnt}` : 'Bán';
  });
}

function renderCmsGroupActors() {
  const grid = byId('cmsFbGroupActorGrid');
  const selAll = byId('btnCmsFbGroupActorSelectAll');
  const rawActors = fbState.groupActors || [];
  if (!grid) return;

  if (!rawActors.length) {
    grid.innerHTML = `<div style="grid-column:1/-1;padding:8px;text-align:center;font-size:12px;color:#64748b;">Đang tải danh sách kênh Facebook…</div>`;
    return;
  }

  const selectableActors = rawActors.filter(a => !a.sessionExpired && (a.groupCount || 0) > 0);
  const actors = rawActors;
  if (selAll) {
    const targetPool = selectableActors.length ? selectableActors : actors;
    const checkedInTarget = targetPool.filter(a => fbState.selectedActorKeys.has(a.key)).length;
    selAll.checked = checkedInTarget === targetPool.length && targetPool.length > 0;
    selAll.indeterminate = checkedInTarget > 0 && checkedInTarget < targetPool.length;
  }

  grid.innerHTML = actors.map(a => {
    const gCnt = Number(a.groupCount || 0);
    const isExpired = Boolean(a.sessionExpired);
    const isDisabled = isExpired || (selectableActors.length > 0 && gCnt === 0);
    const checked = !isDisabled && fbState.selectedActorKeys.has(a.key);
    const isPage = a.type === 'page';
    const tagTxt = isPage ? 'Page' : 'FB';
    const displayLabel = isPage ? `Page · ${a.name}` : `FB · ${a.name}`;
    const avatar = a.avatarUrl || '/assets/brand/fourland-icon-192.png';
    const titleHint = isExpired
      ? `${tagTxt}: ${a.name} (Phiên đăng nhập đã hết hạn — cần nạp lại cookie)`
      : (isDisabled
          ? `${tagTxt}: ${a.name} (Chưa tham gia nhóm Facebook nào)`
          : `${tagTxt}: ${a.name} (${gCnt} nhóm đã tham gia)`);
    const badgeCount = isExpired ? 'Hết phiên' : String(gCnt);
    return `
      <label class="social-actor-card ${isPage ? 'is-page' : 'is-profile'} ${checked ? 'checked' : ''} ${isDisabled ? 'is-disabled' : ''}" data-cms-actor-key="${escapeHtml(a.key)}" data-expired="${isExpired ? '1' : '0'}" title="${escapeHtml(titleHint)}">
        <input type="checkbox" name="cmsFbGroupActor" value="${escapeHtml(a.key)}" ${checked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''}>
        <img class="social-actor-avatar" src="${escapeHtml(avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.src='/assets/brand/fourland-icon-192.png'">
        <span class="social-actor-name">${escapeHtml(displayLabel)}</span>
        <span class="social-actor-count">${escapeHtml(badgeCount)}</span>
        <span class="social-actor-check">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </span>
      </label>
    `;
  }).join('');

  grid.querySelectorAll('.social-actor-card').forEach(card => {
    const cb = card.querySelector('input[type="checkbox"]');
    if (!cb) return;
    if (cb.disabled) {
      card.addEventListener('click', (e) => {
        e.preventDefault();
        const msg = card.dataset.expired === '1'
          ? 'Tài khoản này đã hết phiên đăng nhập Facebook — vui lòng nạp lại cookie'
          : 'Fanpage này chưa tham gia nhóm Facebook nào';
        showToast(msg);
      });
      return;
    }
    cb.addEventListener('change', () => {
      const key = card.dataset.cmsActorKey;
      if (!cb.checked) {
        if (fbState.selectedActorKeys.size <= 1) {
          cb.checked = true;
          showToast('Cần giữ ít nhất 1 kênh để đăng nhóm');
          return;
        }
        fbState.selectedActorKeys.delete(key);
      } else {
        fbState.selectedActorKeys.add(key);
      }
      const firstKey = Array.from(fbState.selectedActorKeys)[0] || '';
      const [accId, actAs = ''] = firstKey.split('::');
      fbState.selectedAccountId = accId || fbState.selectedAccountId;
      fbState.selectedActAs = actAs;
      renderCmsGroupActors();
      if (fbState.allPoolGroups.length > 0) {
        applyCmsLocalActorSelection();
      } else {
        loadCmsRevidGroups(fbState.selectedAccountId, false);
      }
    });
  });
}

function applyCmsLocalActorSelection() {
  const keySet = fbState.selectedActorKeys;
  const actorNameMap = new Map((fbState.groupActors || []).map(a => [String(a.key), a.name]));
  const nextGroups = [];
  for (const g of fbState.allPoolGroups || []) {
    const aKeys = Array.isArray(g.actorKeys) ? g.actorKeys.filter(k => keySet.has(String(k))) : [];
    if (!aKeys.length) continue;
    const aNames = aKeys.map(k => actorNameMap.get(String(k)) || '').filter(Boolean);
    nextGroups.push({
      ...g,
      actorKeys: aKeys,
      actorNames: aNames.length ? aNames : (g.actorNames || []),
      memberCount: aKeys.length
    });
  }
  fbState.groups = nextGroups;

  if (fbState.propertyId && fbState.intentSyncedPropId !== fbState.propertyId) {
    fbState.intentSyncedPropId = fbState.propertyId;
    fbState.groupIntentFilter = fbState.listingType === 'sale' ? 'sale' : 'rent';
    fbState.userManuallyPickedGroups = false;
  }

  const validIds = new Set(nextGroups.map(g => String(g.id)));
  for (const gid of Array.from(fbState.selectedGroups.keys())) {
    if (!validIds.has(gid)) fbState.selectedGroups.delete(gid);
  }
  if ((fbState.selectedGroups.size === 0 || !fbState.userManuallyPickedGroups) && nextGroups.length > 0) {
    autoPickCmsGroupsByIntent();
  }
  updateCmsIntentTabsUI();
  renderCmsRevidGroupsList();
  updatePreviewFromChannels();
}

function populateCmsActAsOptions(account) {
  const actSel = byId('cmsFbGroupActAsSelect');
  const allAccounts = Array.isArray(fbState.fbAccounts) && fbState.fbAccounts.length
    ? fbState.fbAccounts
    : (account ? [account] : []);
  if (!actSel) return;
  actSel.innerHTML = allAccounts.length
    ? allAccounts.map(acc => `<option value="${escapeHtml(acc.id)}::">${escapeHtml(acc.profileName || acc.label)}</option>`).join('')
    : '<option value="">Nick Facebook cá nhân</option>';
}

async function initCmsRevidGroupEngine(forceGroups = false) {
  const dot = byId('cmsFbGroupEngineDot');
  const statusBadge = byId('cmsFbGroupStatusBadge');
  const statusEl = byId('cmsFbGroupEngineStatus');
  const accSel = byId('cmsFbGroupAccountSelect');
  const dashLink = byId('cmsFbGroupDashboardLink');
  const mode = byId('cmsFbGroupNodeSelect')?.value || fbState.nodeMode || 'auto';
  fbState.nodeMode = mode;

  if (dashLink) dashLink.href = fbState.posterNode?.tunnelUrl || fbState.activeEngineUrl || DEFAULT_CMS_SERVER50_TUNNEL_URL;

  if (mode !== 'local') {
    if (!forceGroups && fbState.allPoolGroups.length > 0 && fbState.groupActors.length > 0 && (Date.now() - fbState.groupPoolLoadedAt < 90000)) {
      fbState.engineOnline = true;
      if (dot) dot.className = 'cms-fb-status-dot online';
      if (statusBadge) statusBadge.className = 'cms-fb-status-dot online';
      if (statusEl) statusEl.innerHTML = `<b>Máy chủ 50 · 24/7</b> · ${fbState.groupActors.filter(a => !a.sessionExpired && (a.groupCount || 0) > 0).length} kênh sẵn sàng`;
      renderCmsGroupActors();
      applyCmsLocalActorSelection();
      updatePublishButtonState();
      return;
    }
    try {
      await loadCmsRevidGroups('', forceGroups);
      if (fbState.groupActors.length > 0) {
        fbState.engineOnline = true;
        if (dot) dot.className = 'cms-fb-status-dot online';
        if (statusBadge) statusBadge.className = 'cms-fb-status-dot online';
        if (statusEl) statusEl.innerHTML = `<b>Máy chủ 50 · 24/7</b> · ${fbState.groupActors.filter(a => !a.sessionExpired && (a.groupCount || 0) > 0).length} kênh sẵn sàng`;
        updatePublishButtonState();
        return;
      }
    } catch (_) {}
  }

  const candidates = await resolveCmsRevidCandidates();
  let connectedSt = null;
  for (const cand of candidates) {
    try {
      const st = await cmsRevidApi('GET', '/api/state', undefined, cand.url);
      fbState.activeEngineUrl = cand.url;
      fbState.activeEngineLabel = cand.label;
      connectedSt = st;
      break;
    } catch (_) {}
  }

  if (connectedSt) {
    fbState.engineOnline = true;
    const fbs = (connectedSt.accounts || []).filter(a => a.platform === 'facebook');
    fbState.fbAccounts = fbs;
    if (dot) dot.className = fbs.length ? 'cms-fb-status-dot online' : 'cms-fb-status-dot warn';
    if (statusBadge) statusBadge.className = fbs.length ? 'cms-fb-status-dot online' : 'cms-fb-status-dot warn';
    if (statusEl) {
      statusEl.innerHTML = fbs.length
        ? `<b>${escapeHtml(fbState.activeEngineLabel)}</b> · ${fbs.length} tài khoản sẵn sàng`
        : `<b>${escapeHtml(fbState.activeEngineLabel)}</b> · Chưa có tài khoản Facebook`;
    }
    if (accSel && fbs.length) {
      if (!fbState.selectedAccountId || !fbs.some(a => a.id === fbState.selectedAccountId)) {
        fbState.selectedAccountId = fbs[0].id;
      }
      accSel.innerHTML = fbs.map(a => `<option value="${escapeHtml(a.id)}" ${a.id === fbState.selectedAccountId ? 'selected' : ''}>${escapeHtml(a.profileName || a.label)}</option>`).join('');
      populateCmsActAsOptions(fbs[0]);
    }
    await loadCmsRevidGroups(fbState.selectedAccountId, forceGroups);
  } else {
    fbState.engineOnline = false;
    if (dot) dot.className = 'cms-fb-status-dot offline';
    if (statusBadge) statusBadge.className = 'cms-fb-status-dot offline';
    if (statusEl) statusEl.innerHTML = `Chưa kết nối được Máy chủ 50 (8889) hoặc Local (8788)`;
  }
  updatePublishButtonState();
}

async function loadCmsRevidGroups(_accountId, fresh = false) {
  const box = byId('cmsFbGroupListBox');
  if (!fresh && fbState.allPoolGroups.length > 0 && fbState.groupActors.length > 0 && (Date.now() - fbState.groupPoolLoadedAt < 90000)) {
    renderCmsGroupActors();
    applyCmsLocalActorSelection();
    return;
  }
  if (!fresh && fbState.groupPoolInFlight) {
    return fbState.groupPoolInFlight;
  }
  if (box && !fbState.groups.length) {
    box.innerHTML = `<div style="grid-column:1/-1;padding:12px;text-align:center;font-size:12px;color:#64748b;">Đang tải nhanh kho nhóm đa kênh…</div>`;
  }
  const runner = (async () => {
    try {
      const reqKeys = Array.from(fbState.selectedActorKeys);
      const fetchCmsGroupPool = async (keys, isFresh) => {
        if (fbState.nodeMode === 'local') {
          return cmsRevidApi('POST', '/api/fourland/group-pool', { actorKeys: keys, fresh: isFresh });
        }
        try {
          const authTok = cmsState.accessToken || cmsState.token || '';
          const rawProxy = await fetch('/api/admin/v1/facebook/publish', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authTok ? { Authorization: `Bearer ${authTok}` } : {})
            },
            body: JSON.stringify({ action: 'group-pool', actorKeys: keys, fresh: isFresh })
          });
          const pJson = await rawProxy.json().catch(() => ({}));
          if (pJson?.data && Array.isArray(pJson.data.actors)) return pJson.data;
        } catch (_) {}
        return cmsRevidApi('POST', '/api/fourland/group-pool', { actorKeys: keys, fresh: isFresh });
      };
      let pool = await fetchCmsGroupPool(reqKeys, fresh);

      if (pool && Array.isArray(pool.actors)) {
        fbState.groupActors = pool.actors;
        fbState.engineOnline = true;
        const expiredKeySet = new Set(pool.actors.filter(a => a.sessionExpired || (a.groupCount || 0) <= 0).map(a => a.key));
        for (const k of Array.from(fbState.selectedActorKeys)) {
          if (expiredKeySet.has(k)) fbState.selectedActorKeys.delete(k);
        }
        if (fbState.selectedActorKeys.size === 0 && pool.actors.length > 0) {
          const profileActors = pool.actors.filter(a => a.type === 'profile' && !a.sessionExpired && (a.groupCount || 0) > 0);
          const anyActors = pool.actors.filter(a => !a.sessionExpired && (a.groupCount || 0) > 0);
          const initKeys = profileActors.length > 0
            ? profileActors.map(a => a.key)
            : (anyActors.length > 0 ? [anyActors[0].key] : [pool.actors[0].key]);
          initKeys.forEach(k => fbState.selectedActorKeys.add(k));
          if (!Array.isArray(pool.allGroups) || !pool.allGroups.length) {
            const curSel = Array.isArray(pool.selectedActorKeys) ? pool.selectedActorKeys : [];
            if (initKeys.length !== curSel.length || initKeys.some(k => !curSel.includes(k))) {
              pool = (await fetchCmsGroupPool(initKeys, false).catch(() => null)) || pool;
            }
          }
        }

        const firstKey = Array.from(fbState.selectedActorKeys)[0] || '';
        const [firstAccId, firstActAs = ''] = firstKey.split('::');
        if (firstAccId) fbState.selectedAccountId = firstAccId;
        fbState.selectedActAs = firstActAs;

        if (Array.isArray(pool.allGroups) && pool.allGroups.length > 0) {
          fbState.allPoolGroups = pool.allGroups;
          fbState.groupPoolLoadedAt = Date.now();
          renderCmsGroupActors();
          applyCmsLocalActorSelection();
          return;
        }

        renderCmsGroupActors();
        fbState.groups = Array.isArray(pool.groups) ? pool.groups : [];
        fbState.poolCounts = pool.counts || { all: fbState.groups.length, rent: 0, sale: 0 };

        if (fbState.propertyId && fbState.intentSyncedPropId !== fbState.propertyId) {
          fbState.intentSyncedPropId = fbState.propertyId;
          fbState.groupIntentFilter = fbState.listingType === 'sale' ? 'sale' : 'rent';
          fbState.userManuallyPickedGroups = false;
        }

        const validIds = new Set(fbState.groups.map(g => String(g.id)));
        for (const gid of Array.from(fbState.selectedGroups.keys())) {
          if (!validIds.has(gid)) fbState.selectedGroups.delete(gid);
        }

        if ((fbState.selectedGroups.size === 0 || !fbState.userManuallyPickedGroups) && fbState.groups.length > 0) {
          autoPickCmsGroupsByIntent();
        }

        updateCmsIntentTabsUI();
        renderCmsRevidGroupsList();
        updatePreviewFromChannels();
        return;
      }
      throw new Error('Không đọc được dữ liệu nhóm từ Máy 50');
    } catch (err) {
      if (box) box.innerHTML = `<div style="grid-column:1/-1;padding:12px;text-align:center;font-size:12px;color:#dc2626;">Lỗi: ${escapeHtml(err.message)}</div>`;
    } finally {
      fbState.groupPoolInFlight = null;
    }
  })();
  if (!fresh) fbState.groupPoolInFlight = runner;
  return runner;
}

function renderCmsRevidGroupsList() {
  const box = byId('cmsFbGroupListBox');
  const countEl = byId('cmsFbGroupPickedCount');
  const q = (byId('cmsFbGroupSearchInput')?.value || '').trim();
  if (!box) return;
  if (countEl) countEl.textContent = String(fbState.selectedGroups.size);
  updateCmsIntentTabsUI();

  const groups = getVisibleCmsGroups();
  if (!groups.length) {
    box.innerHTML = `<div class="social-group-empty">${q ? 'Không có nhóm khớp tên tìm kiếm.' : 'Chưa có nhóm phù hợp trong bộ lọc này (chọn Tất cả hoặc tick thêm kênh).'}</div>`;
    updateCmsGroupRotationEta();
    updatePublishButtonState();
    return;
  }

  const multiChannelActive = fbState.selectedActorKeys.size > 1;
  box.innerHTML = groups.map(g => {
    const gid = String(g.id);
    const isChecked = fbState.selectedGroups.has(gid);
    const approval = g.approval || fbState.groupApprovals?.[gid]?.approval;
    const memberCount = Number(g.memberCount || (g.actorKeys ? g.actorKeys.length : 1));
    const actorHint = Array.isArray(g.actorNames) && g.actorNames.length ? `Kênh thành viên: ${g.actorNames.join(', ')}` : '';
    const sharedBadge = multiChannelActive && memberCount > 1
      ? `<span class="social-group-tag shared" title="${escapeHtml(actorHint)}">${memberCount} kênh</span>`
      : '';
    const badge = approval === 'required'
      ? '<span class="social-group-tag warn">cần duyệt</span>'
      : approval === 'instant' ? '<span class="social-group-tag">đăng ngay</span>' : '';
    return `<label class="social-group-item ${isChecked ? 'checked' : ''}" data-gid="${escapeHtml(gid)}" title="${escapeHtml(actorHint ? `${g.name} · ${actorHint}` : g.name)}">
      <input type="checkbox" value="${escapeHtml(gid)}" ${isChecked ? 'checked' : ''}>
      ${g.picture ? `<img src="${escapeHtml(g.picture)}" alt="" width="20" height="20" loading="lazy" decoding="async" fetchpriority="low" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ''}
      <span class="social-group-name">${escapeHtml(g.name)}</span>${sharedBadge}${badge}
    </label>`;
  }).join('');
  box.onchange = (e) => {
    const cb = e.target;
    if (!cb || cb.type !== 'checkbox') return;
    const row = cb.closest('label[data-gid]');
    if (!row) return;
    fbState.userManuallyPickedGroups = true;
    const gid = row.dataset.gid;
    const gObj = (fbState.groups || []).find(x => String(x.id) === gid);
    if (cb.checked && gObj) fbState.selectedGroups.set(gid, { id: gObj.id, name: gObj.name });
    else fbState.selectedGroups.delete(gid);
    row.classList.toggle('checked', cb.checked);
    const liveCountEl = byId('cmsFbGroupPickedCount');
    if (liveCountEl) liveCountEl.textContent = String(fbState.selectedGroups.size);
    updateCmsGroupRotationEta();
    updatePublishButtonState();
    updatePreviewFromChannels();
  };
  updateCmsGroupRotationEta();
}

function resolveCmsSpintaxPreview(text) {
  let out = String(text || '');
  let guard = 0;
  while (/\{[^{}]+\}/.test(out) && guard++ < 8) {
    out = out.replace(/\{([^{}]+)\}/g, (_, choices) => {
      const parts = choices.split('|').map(s => s.trim()).filter(Boolean);
      return parts[0] || '';
    });
  }
  return out;
}

function countCmsThreadsChars(str) {
  const s = String(str || '');
  return Math.max([...s].length, s.length);
}

function condenseCmsThreadsText(rawText, maxChars = 465) {
  const expanded = resolveCmsSpintaxPreview(rawText).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!expanded) return '';
  if (countCmsThreadsChars(expanded) <= maxChars) return expanded;

  const rawLines = expanded.split('\n').map(l => l.trim()).filter(Boolean);
  if (!rawLines.length) return '';

  let linkLine = '';
  let phoneLine = '';
  let priceLine = '';
  const bodyCandidates = [];
  const headline = rawLines[0].replace(/\s+/g, ' ');
  const headlineHasPrice = /\d+(?:[.,]\d+)?\s*(?:tỷ|triệu)/i.test(headline);

  for (let i = 1; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (/^(?:✨|🌿|🤝)?\s*(?:Hỗ trợ tìm nhà|Đồng hành tìm nhà|Chào anh chị trong nhóm)/i.test(line)) continue;
    const urlMatch = line.match(/https?:\/\/[^\s)]+/i);
    if (urlMatch || /fourland\.vn/i.test(line)) {
      if (!linkLine) linkLine = `🌐 ${urlMatch ? urlMatch[0] : 'https://www.fourland.vn'}`;
      continue;
    }
    if (/(?:0|\+84)\d[\d.\s-]{7,11}/.test(line)) {
      if (!phoneLine) phoneLine = line.length <= 42 ? line : `📲 ${line.match(/(?:Ngọc[^:]*:\s*)?(?:0|\+84)\d[\d.\s-]{7,11}/i)?.[0] || line.slice(0, 36)}`;
      continue;
    }
    if (/^💰|^(?:▪️|•|🌿|👉)?\s*(?:Mức giá|Giá\s*(?:bán|thuê|chào|làm việc|mong muốn)?)\s*:/i.test(line)) {
      if (!priceLine) priceLine = line.replace(/\.$/, '');
      continue;
    }
    bodyCandidates.push({ index: i, text: line });
  }

  const tailParts = [(!headlineHasPrice && priceLine) ? priceLine : '', linkLine, phoneLine].filter(Boolean);
  const tailBlock = tailParts.length ? `\n\n${tailParts.join('\n')}` : '';
  const bodyBudget = Math.max(90, maxChars - countCmsThreadsChars(tailBlock));

  const scored = bodyCandidates.map(item => {
    let t = item.text;
    if (t.length > 95 && /\d/.test(t) && t.includes('. ')) {
      const firstSent = t.split('. ')[0].trim();
      if (firstSent.length >= 20) t = `${firstSent}.`;
    }
    let score = 1;
    if (/(?:diện tích|kích thước|khuôn đất|kết cấu|quy mô|phòng ngủ|\bpn\b|\bwc\b|\d+\s*[x×*]\s*\d+|\d+\s*m²|trệt|lầu|tầng)/i.test(t)) score = 4;
    else if (/(?:pháp lý|sổ hồng|hẻm xe hơi|mặt tiền|thang máy|nội thất|sân thượng|gara)/i.test(t)) score = 3;
    else if (/(?:đường|phường|quận|vị trí|đang bán|cho thuê)/i.test(t)) score = 2;
    return { ...item, text: t, score };
  });

  let headOut = headline;
  if (countCmsThreadsChars(headOut) > bodyBudget) {
    headOut = [...headOut].slice(0, Math.max(40, bodyBudget - 1)).join('').trim() + '…';
  }
  const picked = new Set();
  let curLen = countCmsThreadsChars(headOut);
  [...scored].sort((a, b) => b.score - a.score || a.index - b.index).forEach(cand => {
    const sepLen = picked.size === 0 ? 2 : 1;
    if (curLen + sepLen + countCmsThreadsChars(cand.text) <= bodyBudget) {
      picked.add(cand.index);
      curLen += sepLen + countCmsThreadsChars(cand.text);
    }
  });
  const orderedBody = scored.filter(c => picked.has(c.index)).sort((a, b) => a.index - b.index).map(c => c.text);
  const mainText = orderedBody.length ? `${headOut}\n\n${orderedBody.join('\n')}` : headOut;
  let result = `${mainText}${tailBlock}`.trim();
  if (countCmsThreadsChars(result) > maxChars) {
    const allowedMain = Math.max(60, maxChars - countCmsThreadsChars(tailBlock) - 1);
    result = `${[...mainText].slice(0, allowedMain).join('').replace(/\s+\S*$/, '').trim()}…${tailBlock}`.trim();
  }
  return result;
}

function syncCmsThreadsEditorState() {
  const badge = byId('cmsFbThreadsCharBadge');
  const contentInput = byId('fbPostContent');
  const previewText = byId('fbPreviewText');
  if (fbState.mode === 'group') {
    if (badge) badge.hidden = true;
    return;
  }
  const ids = Array.from(fbState.selectedPageIds || []);
  const hasThreads = ids.some(id => String(id).startsWith('threads:'));
  const isThreadsOnly = ids.length === 1 && hasThreads;

  if (isThreadsOnly && !fbState.isThreadsEditorActive) {
    if (fbState.content) fbState.fullContent = fbState.content;
    const nextThreads = fbState.threadsContent || condenseCmsThreadsText(fbState.fullContent || fbState.content, 465);
    fbState.threadsContent = nextThreads;
    fbState.content = nextThreads;
    fbState.isThreadsEditorActive = true;
    if (contentInput) contentInput.value = nextThreads;
    if (previewText) previewText.textContent = nextThreads;
  } else if (!isThreadsOnly && fbState.isThreadsEditorActive) {
    if (fbState.fullContent) fbState.content = fbState.fullContent;
    fbState.isThreadsEditorActive = false;
    if (contentInput) contentInput.value = fbState.content || '';
    if (previewText) previewText.textContent = fbState.content || '';
  }

  if (badge) {
    if (isThreadsOnly) {
      const len = countCmsThreadsChars(fbState.content || '');
      badge.hidden = false;
      badge.textContent = `Threads · ${len}/500`;
      badge.classList.toggle('is-over', len > 500);
    } else if (hasThreads) {
      badge.hidden = false;
      badge.textContent = 'Threads tự tối ưu <500 ký tự';
      badge.classList.remove('is-over');
    } else {
      badge.hidden = true;
    }
  }
}

if (typeof window !== 'undefined' && typeof globalThis.Temporal === 'undefined') {
  import('https://esm.sh/temporal-polyfill').then(mod => {
    if (mod?.Temporal && typeof globalThis.Temporal === 'undefined') {
      globalThis.Temporal = mod.Temporal;
    }
  }).catch(() => {});
}

function resolveCmsScheduleTimeInput(rawVal) {
  const val = String(rawVal || '').trim();
  if (!val) return { iso: '', label: 'Chạy ngay' };
  const timeMatch = val.match(/^(\d{1,2}):(\d{2})$/);
  if (timeMatch) {
    const hh = String(Number(timeMatch[1])).padStart(2, '0');
    const mi = timeMatch[2];
    const tz = 'Asia/Ho_Chi_Minh';
    const nowMs = Date.now();
    let targetMs;
    let dayLabel = 'Hôm nay';
    let dd = '';
    let mm = '';

    if (typeof globalThis.Temporal !== 'undefined' && globalThis.Temporal?.ZonedDateTime) {
      let zdt = globalThis.Temporal.Now.zonedDateTimeISO(tz).with({
        hour: Number(hh),
        minute: Number(mi),
        second: 0,
        millisecond: 0,
        microsecond: 0,
        nanosecond: 0
      }, { disambiguation: 'compatible' });
      targetMs = zdt.epochMilliseconds;
      if (targetMs <= nowMs - 120000) {
        zdt = zdt.add({ days: 1 });
        targetMs = zdt.epochMilliseconds;
        dayLabel = 'Ngày mai';
      } else if (targetMs < nowMs + 30000) {
        targetMs = nowMs + 60000;
      }
      dd = String(zdt.day).padStart(2, '0');
      mm = String(zdt.month).padStart(2, '0');
    } else {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
          .formatToParts(new Date(nowMs))
          .map(p => [p.type, p.value])
      );
      targetMs = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${hh}:${mi}:00+07:00`);
      if (targetMs <= nowMs - 120000) {
        targetMs += 86400000;
        dayLabel = 'Ngày mai';
      } else if (targetMs < nowMs + 30000) {
        targetMs = nowMs + 60000;
      }
      const vnParts = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: '2-digit', day: '2-digit' })
          .formatToParts(new Date(targetMs))
          .map(p => [p.type, p.value])
      );
      dd = vnParts.day;
      mm = vnParts.month;
    }

    const dispClock = new Date(targetMs).toLocaleString('vi-VN', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
    return {
      iso: new Date(targetMs).toISOString(),
      label: `⏰ ${dispClock} · ${dayLabel} (${dd}/${mm})`
    };
  }
  const parsed = Date.parse(val);
  if (!Number.isNaN(parsed)) {
    const safeMs = Math.max(parsed, Date.now() + 30000);
    const d = new Date(safeMs);
    return {
      iso: d.toISOString(),
      label: `⏰ ${d.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })} · ${d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
    };
  }
  return { iso: '', label: 'Chạy ngay' };
}

function updateCmsGroupRotationEta() {
  const etaEl = byId('cmsFbGroupEtaText');
  const sched = resolveCmsScheduleTimeInput(byId('cmsFbGroupStartAt')?.value);
  const schedBtn = byId('btnCmsFbGroupSchedToggle');
  const advDetails = byId('cmsFbGroupAdvDetails');
  if (schedBtn) {
    schedBtn.classList.toggle('has-schedule', Boolean(sched.iso));
    schedBtn.classList.toggle('active', Boolean(advDetails?.open));
  }

  const gapMinEl = byId('cmsFbGroupGapMin');
  const gapMaxEl = byId('cmsFbGroupGapMax');
  if (gapMinEl && gapMaxEl && gapMinEl.dataset.userEdited !== '1' && gapMaxEl.dataset.userEdited !== '1') {
    gapMinEl.value = sched.iso ? '75' : '15';
    gapMaxEl.value = sched.iso ? '150' : '25';
  }

  updatePublishButtonState();
  if (!etaEl) return;
  const n = fbState.selectedGroups.size;
  const a = Number(gapMinEl?.value) || (sched.iso ? 75 : 15);
  const b = Math.max(a, Number(gapMaxEl?.value) || (sched.iso ? 150 : 25));
  const chCount = Math.max(1, fbState.selectedActorKeys.size);
  const uniqueAccCount = Math.max(1, new Set(Array.from(fbState.selectedActorKeys).map(k => k.split('::')[0]).filter(Boolean)).size);
  if (!n) {
    etaEl.textContent = 'Chọn ít nhất 1 nhóm để rải xoay vòng';
    return;
  }
  const perGroupExec = sched.iso ? 40 : 22;
  const rawTotalSec = n * perGroupExec + Math.max(0, n - chCount) * (a + b) / 2;
  const mins = Math.max(1, Math.round((rawTotalSec / uniqueAccCount) / 60));
  const intentLabel = fbState.groupIntentFilter === 'rent' ? ' · Nhóm thuê' : (fbState.groupIntentFilter === 'sale' ? ' · Nhóm bán' : '');
  const perChAvg = Math.ceil(n / chCount);
  etaEl.textContent = chCount > 1
    ? `Chia tải ${chCount} kênh (~${perChAvg}/kênh) · ${n} nhóm${intentLabel} · ${sched.iso ? `${sched.label}` : `~${mins}p`}`
    : `Đã chọn ${n} nhóm${intentLabel} · ${sched.iso ? `${sched.label}` : `Tăng tốc ~${mins}p`}`;
}

function setCmsFacebookMode(mode) {
  fbState.mode = mode === 'group' ? 'group' : 'page';
  if (byId('facebookPostDialog')?.open && fbState.propertyId) {
    syncCmsUrlState({ id: fbState.propertyId, fb: fbState.mode });
  }
  const groupPicker = byId('fbGroupPicker');
  if (fbState.mode === 'group' && groupPicker && !groupPicker.hasAttribute('data-ready')) {
    groupPicker.open = !window.matchMedia('(max-width: 760px)').matches;
    groupPicker.setAttribute('data-ready', '');
  }
  const isGroup = fbState.mode === 'group';
  document.querySelectorAll('[data-cms-fb-mode]').forEach(btn => {
    const active = btn.dataset.cmsFbMode === fbState.mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  if (byId('cmsFbPageSection')) byId('cmsFbPageSection').hidden = isGroup;
  if (byId('cmsFbGroupSection')) byId('cmsFbGroupSection').hidden = !isGroup;
  if (byId('cmsFbVariantTabs')) byId('cmsFbVariantTabs').hidden = !isGroup;
  if (byId('cmsFbToneChipsRow')) byId('cmsFbToneChipsRow').hidden = isGroup;
  const toneLabel = byId('cmsFbToneSectionLabel');
  if (toneLabel) {
    const labelSpan = toneLabel.querySelector('span');
    if (labelSpan) labelSpan.textContent = 'Nội dung';
  }
  const contentInput = byId('fbPostContent');
  const previewText = byId('fbPreviewText');
  if (isGroup) {
    if (byId('cmsFbThreadsCharBadge')) byId('cmsFbThreadsCharBadge').hidden = true;
    const activeText = fbState.variants[fbState.activeVariantIdx] || fbState.fullContent || fbState.content || '';
    if (contentInput) contentInput.value = activeText;
    if (previewText) previewText.textContent = resolveCmsSpintaxPreview(activeText);
    initCmsRevidGroupEngine(false);
  } else {
    if (contentInput) contentInput.value = fbState.content || '';
    if (previewText) previewText.textContent = fbState.content || '';
    syncCmsThreadsEditorState();
  }
  updatePreviewFromChannels();
  updatePublishButtonState();
}

function dedupeCmsPages(rawPages = []) {
  const seenNames = new Set();
  const seenIds = new Set();
  const out = [];
  for (const p of rawPages) {
    if (!p) continue;
    const pid = String(p.pageId || p.id || '').trim();
    const s50 = String(p.server50PageId || '').trim();
    const nameKey = String(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!pid || !nameKey) continue;
    if (seenIds.has(pid) || (s50 && seenIds.has(s50)) || seenNames.has(nameKey)) continue;
    seenIds.add(pid);
    if (s50) seenIds.add(s50);
    seenNames.add(nameKey);
    out.push(p);
  }
  return out;
}

function renderFacebookChannels() {
  const container = byId('fbChannelList');
  if (!container) return;
  const rawPages = Array.isArray(fbState.pages) && fbState.pages.length > 0
    ? fbState.pages
    : (Array.isArray(fbPagesCache) && fbPagesCache.length > 0 ? fbPagesCache : [
        { pageId: '104363431784609', name: 'FourLand', isDefault: true },
        { pageId: '106656702112510', name: 'Ngọc Nhà Tốt', isDefault: false },
        { pageId: 'profile:acc_5f43157de5020f44', name: 'FB · Nguyễn Ngọc', avatarUrl: 'https://graph.facebook.com/100023413875667/picture?type=large', isDefault: false },
        { pageId: 'profile:acc_4285d32cedffb51f', name: 'FB · Nguyễn Bích Ngọc', avatarUrl: 'https://graph.facebook.com/100004410069738/picture?type=large', isDefault: false },
        { pageId: 'profile:acc_b9004ab45df614b1', name: 'FB · Trâm Nhà Tốt SG', avatarUrl: 'https://graph.facebook.com/61583090257924/picture?type=large', isDefault: false },
        { pageId: '61583865746141', name: 'TRAM NHA TOT SG', avatarUrl: 'https://graph.facebook.com/61583865746141/picture?type=large', isDefault: false },
        { pageId: '100063820399874', name: 'Vinhomes Green Paradise', isDefault: false },
        { pageId: '61560150341552', name: 'Alpha - Giải Pháp Không Gian Sáng Tạo', isDefault: false },
        { pageId: '61566534021649', name: 'AI Business Hub', isDefault: false },
        { pageId: 'threads:acc_f36e9f891e8afc27', name: 'Threads · @peter.digital_art', avatarUrl: '/assets/brand/threads-icon.svg', isDefault: false }
      ]);
  const pages = dedupeCmsPages(rawPages);
  fbState.pages = pages;

  if (fbState.selectedPageIds.size === 0 && pages.length > 0) {
    const defaultPage = pages.find(p => p.isDefault) || pages[0];
    fbState.selectedPageIds.add(String(defaultPage.pageId));
  }

  container.innerHTML = pages.map(p => {
    const pid = String(p.pageId);
    const isChecked = fbState.selectedPageIds.has(pid);
    const avatarSrc = p.avatarUrl || `https://graph.facebook.com/${pid}/picture?type=large`;
    return `
      <label class="cms-fb-channel-card ${isChecked ? 'checked' : ''}" data-fb-channel-id="${escapeHtml(pid)}" title="${escapeHtml(p.name)}">
        <input type="checkbox" name="fbChannel" value="${escapeHtml(pid)}" ${isChecked ? 'checked' : ''}>
        <img class="cms-fb-card-avatar" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" onerror="this.src='/assets/brand/fourland-icon-192.png'">
        <div class="cms-fb-card-info">
          <div class="cms-fb-card-name">
            <strong>${escapeHtml(p.name)}</strong>
          </div>
        </div>
        <span class="cms-fb-check-indicator">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </span>
      </label>
    `;
  }).join('');

  container.querySelectorAll('.cms-fb-channel-card').forEach(card => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      const pid = card.dataset.fbChannelId;
      if (fbState.selectedPageIds.has(pid)) {
        fbState.selectedPageIds.delete(pid);
      } else {
        fbState.selectedPageIds.add(pid);
      }
      card.classList.toggle('checked', fbState.selectedPageIds.has(pid));
      const checkbox = card.querySelector('input[type="checkbox"]');
      if (checkbox) checkbox.checked = fbState.selectedPageIds.has(pid);
      syncCmsThreadsEditorState();
      updatePublishButtonState();
      updatePreviewFromChannels();
    });
  });

  const btnSelectAll = byId('btnFbSelectAllPages');
  if (btnSelectAll) {
    const toggleAllPages = () => {
      const shouldSelectAll = btnSelectAll.type === 'checkbox'
        ? btnSelectAll.checked
        : fbState.selectedPageIds.size < pages.length;
      if (shouldSelectAll) {
        pages.forEach(p => fbState.selectedPageIds.add(String(p.pageId)));
      } else {
        fbState.selectedPageIds.clear();
      }
      renderFacebookChannels();
    };
    if (btnSelectAll.type === 'checkbox') {
      btnSelectAll.onchange = toggleAllPages;
      btnSelectAll.onclick = null;
    } else {
      btnSelectAll.onclick = toggleAllPages;
    }
  }

  syncCmsThreadsEditorState();
  updatePublishButtonState();
  updatePreviewFromChannels();
}

function updatePublishButtonState() {
  const submitBtn = byId('fbSubmitBtn');
  if (!submitBtn) return;
  const span = submitBtn.querySelector('span');
  const pageId = fbState.selectedPageIds.values().next().value;
  const groupId = fbState.selectedGroups.keys().next().value;
  const groups = fbState.groups || [];
  const group = groupId ? groups.find(item => String(item.id) === groupId) : groups.find(item => item.picture);
  const firstPageObj = pageId ? (fbState.pages || []).find(p => String(p.pageId) === String(pageId)) : null;
  for (const [id, url] of [
    ['fbPageDestinationPhoto', firstPageObj?.avatarUrl || (/^\d+$/.test(pageId) ? `/api/admin/v1/facebook/poster-node?avatar=${pageId}` : '')],
    ['fbGroupDestinationPhoto', group?.picture || '']
  ]) {
    const photo = byId(id);
    if (!photo || photo.getAttribute('src') === (url || null)) continue;
    photo.hidden = true;
    if (/^(?:https?:\/\/|\/)/i.test(url)) photo.src = url;
    else photo.removeAttribute('src');
  }
  if (fbState.mode === 'group') {
    const gCount = fbState.selectedGroups.size;
    const grpSched = resolveCmsScheduleTimeInput(byId('cmsFbGroupStartAt')?.value);
    if (!fbState.engineOnline) {
      submitBtn.disabled = true;
      if (span) span.textContent = 'Chưa kết nối dịch vụ đăng bài';
    } else if (gCount === 0) {
      submitBtn.disabled = true;
      if (span) span.textContent = 'Chọn nhóm để đăng';
    } else {
      submitBtn.disabled = false;
      const chCount = fbState.selectedActorKeys.size;
      if (span) {
        span.textContent = chCount > 1
          ? (grpSched.iso ? `Hẹn lịch ${chCount} kênh · ${gCount} nhóm` : `Random ${chCount} kênh · Đăng ${gCount} nhóm`)
          : (grpSched.iso ? `Hẹn lịch đăng vào ${gCount} nhóm` : `Đăng ngay vào ${gCount} nhóm`);
      }
    }
    return;
  }
  const count = fbState.selectedPageIds.size;
  const pageTimeVal = (byId('cmsFbPageStartAt')?.value || '').trim();
  const pageSched = resolveCmsScheduleTimeInput(pageTimeVal);
  const shortTime = pageTimeVal ? ` · ${pageTimeVal}` : '';

  if (count === 0) {
    submitBtn.disabled = true;
    if (span) span.textContent = 'Vui lòng chọn ít nhất 1 Fanpage';
  } else if (count === 1) {
    submitBtn.disabled = false;
    const selectedPid = Array.from(fbState.selectedPageIds)[0];
    const pageObj = (fbState.pages || []).find(p => String(p.pageId) === selectedPid);
    const pName = pageObj?.name || fbState.pageName || 'Fanpage';
    const isNonPage = String(selectedPid).startsWith('threads:') || String(selectedPid).startsWith('profile:') || /^(threads|fb\s*·)/i.test(pName);
    if (span) span.textContent = pageSched.iso ? `Hẹn lịch ${pName}${shortTime}` : (isNonPage ? `Đăng lên ${pName}` : `Đăng lên Fanpage ${pName}`);
  } else {
    submitBtn.disabled = false;
    if (span) span.textContent = pageSched.iso ? `Hẹn lịch ${count} kênh${shortTime}` : `Đăng đồng thời lên ${count} kênh`;
  }

  const btnSelectAll = byId('btnFbSelectAllPages');
  if (btnSelectAll) {
    const total = (fbState.pages || []).length || 1;
    const isAll = count === total && total > 0;
    if (btnSelectAll.type === 'checkbox') {
      btnSelectAll.checked = isAll;
      btnSelectAll.indeterminate = count > 0 && count < total;
    } else {
      btnSelectAll.textContent = isAll ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
    }
  }
}

function updatePreviewFromChannels() {
  const avatarImg = document.querySelector('#facebookPostDialog .fb-mock-avatar img');
  const nameEl = document.querySelector('#facebookPostDialog .fb-mock-name strong');
  const titleEl = byId('fbDialogTitle');

  if (fbState.mode === 'group') {
    const pickedActors = (fbState.groupActors || []).filter(a => fbState.selectedActorKeys.has(a.key));
    const firstActor = pickedActors[0];
    const actorName = pickedActors.length > 1
      ? `Random ${pickedActors.length} kênh (${pickedActors.map(a => a.name).slice(0, 2).join(', ')}${pickedActors.length > 2 ? '…' : ''})`
      : (firstActor ? firstActor.name : 'Tài khoản Facebook');
    const actorPic = firstActor?.avatarUrl || '';
    const firstGrp = Array.from(fbState.selectedGroups.values())[0];
    if (nameEl) nameEl.textContent = firstGrp ? `${actorName} ▸ ${firstGrp.name}` : actorName;
    if (avatarImg && actorPic) {
      avatarImg.src = actorPic;
      avatarImg.style.display = 'block';
    }
    if (titleEl) {
      const gCount = fbState.selectedGroups.size;
      titleEl.textContent = gCount > 0
        ? (pickedActors.length > 1 ? `Random ${pickedActors.length} kênh · ${gCount} nhóm` : `Đăng vào ${gCount} nhóm Facebook`)
        : 'Đăng nhóm Facebook';
    }
    return;
  }

  const selectedPid = Array.from(fbState.selectedPageIds)[0];
  if (!selectedPid) return;
  const pageObj = (fbState.pages || []).find(p => String(p.pageId) === selectedPid);
  const pName = pageObj?.name || 'FourLand';

  if (avatarImg) {
    avatarImg.src = pageObj?.avatarUrl || `https://graph.facebook.com/${selectedPid}/picture?type=large`;
    avatarImg.alt = `Avatar ${pName}`;
    avatarImg.style.display = 'block';
  }
  if (nameEl) nameEl.textContent = pName;

  if (titleEl) {
    const count = fbState.selectedPageIds.size;
    titleEl.textContent = count > 1 
      ? `Đăng bài đồng thời lên ${count} Fanpage Facebook`
      : `Đăng bài lên Fanpage ${pName}`;
  }
}

function extractInstantCmsImages(propertyId) {
  const candidates = [
    cmsState.currentProperty,
    ...(Array.isArray(cmsState.currentPropertyItems) ? cmsState.currentPropertyItems : [])
  ].filter(Boolean);
  const found = candidates.find(p => String(p?.id || p?.property_id) === String(propertyId));
  if (!found) return [];
  if (Array.isArray(found.images) && found.images.length) return found.images.filter(Boolean);
  if (Array.isArray(found.property_images) && found.property_images.length) {
    return found.property_images.map(i => i?.public_url || i?.url || i).filter(Boolean);
  }
  return found.cover_image ? [found.cover_image] : [];
}

async function openFacebookStudio(propertyId, updateUrl = true) {
  const prevPropId = fbState.propertyId;
  fbState.propertyId = propertyId;
  const dialog = byId('facebookPostDialog');
  if (!dialog) return;
  if (updateUrl) syncCmsUrlState({ id: propertyId, fb: fbState.mode || 'page' });

  if (prevPropId !== propertyId || !fbState.allImages.length) {
    const instantImgs = extractInstantCmsImages(propertyId);
    if (instantImgs.length) {
      fbState.allImages = instantImgs;
      fbState.selectedImages = new Set(instantImgs);
    }
  }
  if (byId('cmsFbGroupRotName')) byId('cmsFbGroupRotName').value = `BĐS Fourland · ${propertyId}`;

  renderFacebookChannels();
  if (fbState.allImages.length) {
    renderFacebookPhotoGrid();
    renderFacebookPreviewGallery();
  }
  byId('fbPublishStatus').textContent = 'Đang chuẩn bị nhanh bài viết…';
  if (!dialog.open) dialog.showModal();
  setCmsFacebookMode(fbState.mode);
  if (fbState.mode !== 'group') {
    loadCmsRevidGroups('', false).catch(() => {});
  }
  refreshCmsQueueBadge();
  await loadFacebookDraft(propertyId, fbState.tone);
}

function closeFacebookStudio() {
  const dialog = byId('facebookPostDialog');
  if (dialog && dialog.open) dialog.close();
  syncCmsUrlState({ fb: null });
}

function applyCmsDraftPayload(propertyId, tone, data) {
  if (data.posterNode && typeof data.posterNode === 'object') {
    fbState.posterNode = { ...fbState.posterNode, ...data.posterNode };
  }
  fbState.content = data.content || '';
  fbState.fullContent = data.content || '';
  fbState.listingType = data.listingType || (/thuê|triệu\/tháng/i.test(data.content || '') ? 'rent' : 'sale');
  if (fbState.groups.length > 0 && fbState.intentSyncedPropId !== propertyId) {
    fbState.intentSyncedPropId = propertyId;
    fbState.groupIntentFilter = fbState.listingType === 'sale' ? 'sale' : 'rent';
    fbState.userManuallyPickedGroups = false;
    autoPickCmsGroupsByIntent();
    if (fbState.mode === 'group') renderCmsRevidGroupsList();
  }
  fbState.threadsContent = data.threadsContent || condenseCmsThreadsText(data.content || '', 465);
  fbState.isThreadsEditorActive = false;
  fbState.variants = Array.isArray(data.variants) && data.variants.length >= 4
    ? data.variants.slice(0, 4)
    : [data.content || '', data.content || '', data.content || '', data.content || ''];
  fbState.activeVariantIdx = 0;
  if (Array.isArray(data.images)) {
    fbState.allImages = data.images;
    fbState.selectedImages = new Set(fbState.allImages);
  }
  fbState.pageName = data.pageName || 'FourLand';
  fbState.pages = data.pages || fbState.pages;
  if (byId('cmsFbGroupRotName') && !byId('cmsFbGroupRotName').value.trim()) {
    byId('cmsFbGroupRotName').value = `BĐS Fourland · ${propertyId}`;
  }

  renderFacebookChannels();

  const contentInput = byId('fbPostContent');
  const previewText = byId('fbPreviewText');
  const activeText = fbState.mode === 'group'
    ? (fbState.variants[fbState.activeVariantIdx] || data.content)
    : fbState.content;
  contentInput.value = activeText;
  previewText.textContent = fbState.mode === 'group'
    ? resolveCmsSpintaxPreview(activeText)
    : activeText;
  syncCmsThreadsEditorState();
  document.querySelectorAll('[data-cms-fb-var]').forEach(tab => {
    tab.classList.toggle('active', Number(tab.dataset.cmsFbVar) === fbState.activeVariantIdx);
  });

  renderFacebookPhotoGrid();
  renderFacebookPreviewGallery();

  byId('fbPublishStatus').textContent = data.aiPending && fbState.mode === 'page'
    ? '✨ Sẵn sàng đăng ngay · AI đang trau chuốt câu chữ…'
    : '';
}

async function loadFacebookDraft(propertyId, tone = 'hot', _pageId = null, regenerate = false) {
  fbState.tone = tone;
  const polishToken = ++fbState.aiPolishSeq;
  const includeLink = byId('fbIncludeLink')?.checked !== false;
  const cacheKey = `${propertyId}|${tone}|${includeLink ? '1' : '0'}`;

  const contentInput = byId('fbPostContent');
  const previewText = byId('fbPreviewText');

  document.querySelectorAll('[data-fb-tone]').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.fbTone === tone);
  });

  if (!regenerate && fbState.draftCache.has(cacheKey)) {
    const cachedData = fbState.draftCache.get(cacheKey);
    applyCmsDraftPayload(propertyId, tone, cachedData);
    if (!cachedData.aiPending) return;
  } else {
    const waitText = regenerate ? 'AI đang viết phiên bản mới…' : 'Đang tải nhanh nội dung bài viết…';
    contentInput.value = waitText;
    previewText.textContent = waitText;
  }

  try {
    const selectedPid = Array.from(fbState.selectedPageIds)[0] || '106656702112510';
    const result = await cmsApi('/api/admin/v1/facebook/draft', {
      method: 'POST',
      body: {
        propertyId,
        tone,
        pageId: selectedPid,
        includeLink,
        regenerate,
        fast: !regenerate
      }
    });

    const data = result.data || {};
    fbState.draftCache.set(cacheKey, data);
    if (fbState.propertyId !== propertyId || fbState.tone !== tone) return;
    applyCmsDraftPayload(propertyId, tone, data);

    if (!regenerate && data.aiPending) {
      const fastSnapshot = data.content || '';
      cmsApi('/api/admin/v1/facebook/draft', {
        method: 'POST',
        body: {
          propertyId,
          tone,
          pageId: selectedPid,
          includeLink,
          aiOnly: true
        }
      }).then(aiRes => {
        const aiData = aiRes?.data;
        if (!aiData?.content) return;
        const upgraded = { ...data, content: aiData.content, threadsContent: aiData.threadsContent || data.threadsContent, generator: aiData.generator, aiPending: false };
        fbState.draftCache.set(cacheKey, upgraded);
        if (polishToken !== fbState.aiPolishSeq || fbState.propertyId !== propertyId || fbState.tone !== tone) return;
        fbState.fullContent = aiData.content;
        if (aiData.threadsContent) fbState.threadsContent = aiData.threadsContent;
        const inp = byId('fbPostContent');
        const prev = byId('fbPreviewText');
        if (fbState.mode === 'page' && !fbState.isThreadsEditorActive && inp && inp.value === fastSnapshot) {
          fbState.content = aiData.content;
          inp.value = aiData.content;
          if (prev) prev.textContent = aiData.content;
        }
        if (byId('fbPublishStatus')) byId('fbPublishStatus').textContent = '';
      }).catch(() => {});
    }
  } catch (error) {
    contentInput.value = '';
    previewText.textContent = `Lỗi: ${error.message}`;
    byId('fbPublishStatus').textContent = error.message;
  }
}

function renderFacebookPhotoGrid() {
  const grid = byId('fbPhotoGrid');
  const countEl = byId('fbPhotoCount');
  if (!grid) return;

  grid.innerHTML = '';
  countEl.textContent = `Đã chọn ${fbState.selectedImages.size}/${fbState.allImages.length} ảnh`;

  if (fbState.allImages.length === 0) {
    grid.innerHTML = '<p class="cms-meta-empty">Hồ sơ này chưa có hình ảnh đính kèm</p>';
    return;
  }

  fbState.allImages.forEach((url, index) => {
    const box = document.createElement('div');
    const isSelected = fbState.selectedImages.has(url);
    box.className = `cms-fb-photo-item ${isSelected ? 'selected' : ''}`;
    box.innerHTML = `
      <img src="${escapeHtml(driveImage(url))}" alt="Ảnh ${index + 1}" decoding="async" ${index >= 4 ? 'loading="lazy" fetchpriority="low"' : ''} onerror="this.src='/assets/brand/fourland-logo.png'">
      <span class="cms-fb-photo-check">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
      </span>
      ${index === 0 ? '<span class="cms-fb-photo-badge">Bìa</span>' : ''}
    `;
    box.addEventListener('click', () => {
      if (fbState.selectedImages.has(url)) {
        if (fbState.selectedImages.size === 1) {
          alert('Bài viết phải có ít nhất 1 hình ảnh');
          return;
        }
        fbState.selectedImages.delete(url);
      } else {
        fbState.selectedImages.add(url);
      }
      renderFacebookPhotoGrid();
      renderFacebookPreviewGallery();
    });
    grid.appendChild(box);
  });
}

function renderFacebookPreviewGallery() {
  const gallery = byId('fbPreviewGallery');
  if (!gallery) return;

  gallery.innerHTML = '';
  const selectedArr = fbState.allImages.filter(url => fbState.selectedImages.has(url));

  if (selectedArr.length === 0) {
    gallery.style.display = 'none';
    return;
  }

  gallery.style.display = 'grid';
  gallery.className = `fb-mock-gallery count-${Math.min(selectedArr.length, 5)}`;

  selectedArr.slice(0, 4).forEach((url, i) => {
    const box = document.createElement('div');
    box.className = 'fb-mock-photo';
    const remaining = selectedArr.length - 4;
    box.innerHTML = `
      <img src="${escapeHtml(driveImage(url))}" alt="Xem trước ${i + 1}" onerror="this.src='/assets/brand/fourland-logo.png'">
      ${i === 3 && remaining > 0 ? `<div class="fb-mock-more">+${remaining}</div>` : ''}
    `;
    gallery.appendChild(box);
  });
}

async function handlePublishFacebook() {
  const submitBtn = byId('fbSubmitBtn');
  const statusNote = byId('fbPublishStatus');
  const content = byId('fbPostContent')?.value.trim();

  if (!content) {
    alert('Nội dung bài viết không được để trống');
    return;
  }

  if (fbState.mode === 'group') {
    const groups = Array.from(fbState.selectedGroups.values());
    if (!groups.length) {
      alert('Vui lòng chọn ít nhất 1 Nhóm Facebook!');
      return;
    }
    const actorKeys = Array.from(fbState.selectedActorKeys);
    const accountId = byId('cmsFbGroupAccountSelect')?.value || fbState.selectedAccountId || (actorKeys[0] || '').split('::')[0];
    const startAtIso = resolveCmsScheduleTimeInput(byId('cmsFbGroupStartAt')?.value).iso;
    submitBtn.disabled = true;
    statusNote.textContent = startAtIso
      ? `Đang đặt lịch hẹn ${groups.length} nhóm trên Máy 50…`
      : `Đang kích hoạt đăng tăng tốc ${groups.length} nhóm…`;
    try {
      const selectedImgs = Array.from(fbState.selectedImages).slice(0, 10);
      const variants = (fbState.variants || []).map(v => String(v || '').trim()).filter(Boolean);
      variants[0] = content;
      const defaultMin = startAtIso ? 75 : 15;
      const defaultMax = startAtIso ? 150 : 25;
      const gapMin = Math.max(10, Number(byId('cmsFbGroupGapMin')?.value) || defaultMin);
      const gapMax = Math.max(gapMin, Number(byId('cmsFbGroupGapMax')?.value) || defaultMax);
      const rotPayload = {
        action: 'publish-group',
        name: (byId('cmsFbGroupRotName')?.value || '').trim() || `BĐS Fourland · ${fbState.propertyId || Date.now()}`,
        accountId,
        actAs: fbState.selectedActAs || '',
        actorKeys,
        groups,
        variants,
        imageUrls: selectedImgs,
        link: (byId('fbIncludeLink')?.checked !== false) ? 'https://www.fourland.vn' : '',
        gapMin,
        gapMax,
        skipApproval: byId('cmsFbGroupSkipApproval')?.checked !== false,
        autoLike: byId('cmsFbGroupAutoLike')?.checked !== false,
        firstComment: (byId('cmsFbGroupFirstComment')?.value || '').trim(),
        startAt: startAtIso
      };
      const rawRes = await fetch('/api/admin/v1/facebook/publish', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          ...(cmsState.token ? { Authorization: `Bearer ${cmsState.token}` } : {})
        },
        body: JSON.stringify(rotPayload)
      });
      const jsonRes = await rawRes.json().catch(() => ({}));
      if (!rawRes.ok || jsonRes.ok === false) {
        throw new Error(jsonRes?.error?.message || jsonRes?.message || 'Không thể kích hoạt đăng nhóm');
      }
      const saved = jsonRes.data || {};

      if (!startAtIso && groups.length <= 2 && saved.id) {
        statusNote.textContent = `⏳ Đang đăng tăng tốc vào ${groups.length} nhóm (vẫn chạy ngầm nếu thoát trang)…`;
        submitBtn.innerHTML = `<span>⏳ Đang đăng vào ${groups.length} nhóm…</span>`;
        const deadline = Date.now() + 45000;
        let finalRot = null;
        while (Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 2000));
          const qRaw = await fetch('/api/admin/v1/facebook/publish', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(cmsState.token ? { Authorization: `Bearer ${cmsState.token}` } : {})
            },
            body: JSON.stringify({ action: 'queue-list' })
          }).then(r => r.json()).catch(() => null);
          const qItem = (qRaw?.data?.items || []).find(x => x.id === saved.id);
          if (qItem && ['done', 'failed', 'partial'].includes(qItem.status)) {
            finalRot = {
              id: qItem.id,
              status: qItem.status,
              results: Object.fromEntries(
                Array.from({ length: groups.length }, (_, idx) => [
                  `g_${idx}`,
                  { status: idx < (qItem.progress?.ok || 0) + (qItem.progress?.pending || 0) ? 'ok' : (qItem.status === 'failed' ? 'failed' : 'skipped'), error: qItem.error }
                ])
              )
            };
            break;
          }
          const rots = await cmsRevidApi('GET', '/api/mk/rotations').catch(() => []);
          const cur = (Array.isArray(rots) ? rots : []).find(x => x.id === saved.id);
          if (cur && (!cur.running || cur.status === 'done')) {
            finalRot = cur;
            break;
          }
        }
        if (finalRot) {
          const resValues = Object.values(finalRot.results || {});
          const okItems = resValues.filter(r => r.status === 'ok' || r.status === 'pending');
          const failItems = resValues.filter(r => r.status === 'failed');
          if (failItems.length && !okItems.length) {
            throw new Error(failItems.map(f => f.error || 'Đăng nhóm thất bại').join(' | '));
          }
          const msg = `✅ Đã đăng thành công vào ${okItems.length}/${groups.length} nhóm Facebook!`;
          statusNote.textContent = msg;
          submitBtn.innerHTML = `<svg class="cms-btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg><span>${msg}</span>`;
          showToast(msg);
          alert(`${msg}\n\nNhóm đã đăng:\n${groups.map(g => `• ${g.name}`).join('\n')}`);
          setTimeout(closeFacebookStudio, 800);
          return;
        }
      }

      const doneMsg = saved.message || (startAtIso
        ? `⏰ Đã hẹn lịch đăng tự động 24/7 vào ${groups.length} nhóm Facebook trên Máy 50!`
        : `🚀 Đã kích hoạt đăng tăng tốc vào ${groups.length} nhóm Facebook trên Máy 50!`);
      statusNote.textContent = doneMsg;
      showToast(doneMsg);
      alert(doneMsg);
      setTimeout(closeFacebookStudio, 1000);
    } catch (err) {
      submitBtn.disabled = false;
      updatePublishButtonState();
      statusNote.textContent = `Lỗi: ${err.message}`;
      alert(`Không thể kích hoạt đăng nhóm: ${err.message}`);
    }
    return;
  }

  const pageIds = Array.from(fbState.selectedPageIds);
  if (pageIds.length === 0) {
    alert('Vui lòng chọn ít nhất một Fanpage để đăng bài!');
    return;
  }

  const pageSched = resolveCmsScheduleTimeInput(byId('cmsFbPageStartAt')?.value);
  submitBtn.disabled = true;
  submitBtn.innerHTML = `<svg class="cms-btn-icon spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg><span>${pageSched.iso ? `Đang hẹn lịch ${pageIds.length} Fanpage trên Máy 50…` : `Đang xuất bản lên ${pageIds.length} Fanpage…`}</span>`;
  statusNote.textContent = pageSched.iso ? `Đang lưu lịch hẹn tự động 24/7…` : `Đang xuất bản bài viết lên ${pageIds.length} Fanpage…`;

  try {
    const rawPubRes = await fetch('/api/admin/v1/facebook/publish', {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(cmsState.token ? { Authorization: `Bearer ${cmsState.token}` } : {})
      },
      body: JSON.stringify({
        propertyId: fbState.propertyId,
        content: fbState.isThreadsEditorActive ? (fbState.fullContent || content) : content,
        threadsContent: fbState.isThreadsEditorActive ? content : (fbState.threadsContent || condenseCmsThreadsText(content, 465)),
        images: Array.from(fbState.selectedImages),
        pageIds: pageIds,
        scheduledAt: pageSched.iso || undefined
      })
    });
    const result = await rawPubRes.json().catch(() => ({}));
    if (!rawPubRes.ok || result.ok === false) {
      throw new Error(result?.error?.message || result?.message || 'Đăng bài thất bại');
    }

    statusNote.textContent = result.message || 'Đã xử lý thành công!';
    submitBtn.innerHTML = `<svg class="cms-btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg><span>${result.data?.scheduled ? 'Đã đặt lịch hẹn 24/7 thành công' : 'Đã xuất bản & Lưu thành công'}</span>`;

    if (fbState.propertyId) {
      cmsState.propertiesLoaded = false;
      openPropertyDetail(fbState.propertyId);
    }

    const results = result.data?.results || [];
    const successfulPages = results.filter(r => r.success);
    if (result.data?.scheduled) {
      showToast(result.message || '⏰ Đã đặt lịch hẹn đăng Fanpage 24/7!');
      alert(result.message || '⏰ Đã đặt lịch hẹn đăng Fanpage tự động 24/7 trên Máy 50!');
    } else if (successfulPages.length > 0) {
      let reportMsg = result.message || `Đã xuất bản thành công lên ${successfulPages.length} kênh!\n`;
      if (successfulPages.length === 1 && successfulPages[0].postUrl && !successfulPages[0].queued && isDirectCmsPermalink(successfulPages[0].postUrl)) {
        if (confirm(`${reportMsg}\n\nBạn có muốn mở xem trực tiếp bài viết vừa đăng không?`)) {
          window.open(successfulPages[0].postUrl, '_blank');
        }
      } else if (successfulPages.length === 1 && successfulPages[0].queued) {
        showToast(reportMsg);
        alert(`${reportMsg}\n\nBài đang được xuất bản ngầm trên Máy 50 — mở Hàng đợi để xem tiến trình và bấm Mở bài ngay khi xong.`);
      } else {
        const links = successfulPages.map(p => `• ${p.pageName}: ${p.postUrl || 'Thành công'}`).join('\n');
        alert(`${reportMsg}\n\nChi tiết bài đăng:\n${links}`);
      }
    } else {
      alert(result.message || 'Đã xuất bản bài viết!');
    }

    setTimeout(closeFacebookStudio, 1500);
  } catch (error) {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<span>Thử lại</span>`;
    statusNote.textContent = `Lỗi: ${error.message}`;
    alert(`Không thể đăng bài: ${error.message}`);
  }
}

// Facebook Studio Event Listeners
if (byId('fbDialogClose')) byId('fbDialogClose').addEventListener('click', closeFacebookStudio);
if (byId('fbCancelBtn')) byId('fbCancelBtn').addEventListener('click', closeFacebookStudio);
if (byId('fbSubmitBtn')) byId('fbSubmitBtn').addEventListener('click', handlePublishFacebook);

document.querySelectorAll('[data-cms-fb-mode]').forEach(tab => {
  tab.addEventListener('click', () => setCmsFacebookMode(tab.dataset.cmsFbMode));
});
if (byId('cmsFbGroupNodeSelect')) {
  byId('cmsFbGroupNodeSelect').addEventListener('change', () => {
    fbState.nodeMode = byId('cmsFbGroupNodeSelect').value;
    fbState.selectedGroups.clear();
    initCmsRevidGroupEngine(false);
  });
}
if (byId('cmsFbGroupAccountSelect')) {
  byId('cmsFbGroupAccountSelect').addEventListener('change', (e) => {
    fbState.selectedAccountId = e.target.value;
    fbState.selectedGroups.clear();
    const acc = (fbState.fbAccounts || []).find(a => a.id === fbState.selectedAccountId);
    populateCmsActAsOptions(acc || null);
    loadCmsRevidGroups(fbState.selectedAccountId, false);
  });
}
if (byId('cmsFbGroupActAsSelect')) {
  byId('cmsFbGroupActAsSelect').addEventListener('change', (e) => {
    const sel = e.target;
    const opt = sel.selectedOptions?.[0];
    const rawVal = sel.value || '';
    const [parsedAccId, parsedActAs] = rawVal.includes('::') ? rawVal.split('::') : [fbState.selectedAccountId, rawVal];
    const nextAccId = opt?.dataset?.accountId || parsedAccId || fbState.selectedAccountId;
    const nextActAs = opt?.dataset?.actAs !== undefined ? opt.dataset.actAs : (parsedActAs || '');
    fbState.selectedAccountId = nextAccId;
    fbState.selectedActAs = nextActAs;
    if (byId('cmsFbGroupAccountSelect') && nextAccId) byId('cmsFbGroupAccountSelect').value = nextAccId;
    fbState.selectedGroups.clear();
    if (fbState.selectedAccountId) {
      loadCmsRevidGroups(fbState.selectedAccountId, false);
    }
    updatePreviewFromChannels();
  });
}
document.querySelectorAll('[data-cms-fb-var]').forEach(tab => {
  tab.addEventListener('click', () => {
    const idx = Number(tab.dataset.cmsFbVar) || 0;
    fbState.activeVariantIdx = idx;
    document.querySelectorAll('[data-cms-fb-var]').forEach(t => {
      t.classList.toggle('active', Number(t.dataset.cmsFbVar) === idx);
    });
    const txt = fbState.variants[idx] || fbState.content || '';
    if (byId('fbPostContent')) byId('fbPostContent').value = txt;
    if (byId('fbPreviewText')) byId('fbPreviewText').textContent = resolveCmsSpintaxPreview(txt);
  });
});
if (byId('cmsFbPageStartAt')) {
  byId('cmsFbPageStartAt').addEventListener('input', () => {
    const curVal = (byId('cmsFbPageStartAt')?.value || '').trim();
    let matchedPreset = false;
    document.querySelectorAll('[data-cms-fb-page-time]').forEach(btn => {
      const isMatch = btn.dataset.cmsFbPageTime === curVal;
      btn.classList.toggle('active', isMatch);
      if (isMatch) matchedPreset = true;
    });
    if (byId('cmsFbPageCustomTimeChip')) byId('cmsFbPageCustomTimeChip').classList.toggle('active', Boolean(curVal && !matchedPreset));
    if (byId('cmsFbPageCustomTimeLabel')) byId('cmsFbPageCustomTimeLabel').textContent = (curVal && !matchedPreset) ? curVal : 'Khác';
    updatePublishButtonState();
  });
}
document.querySelectorAll('[data-cms-fb-page-time]').forEach(btn => {
  btn.addEventListener('click', () => {
    const raw = btn.dataset.cmsFbPageTime || '';
    const input = byId('cmsFbPageStartAt');
    if (!input) return;
    if (!raw) {
      input.value = '';
    } else if (raw.startsWith('+')) {
      const addMins = Number(raw.slice(1)) || 30;
      const d = new Date(Date.now() + addMins * 60000);
      input.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } else {
      input.value = raw;
    }
    document.querySelectorAll('[data-cms-fb-page-time]').forEach(b => b.classList.toggle('active', b === btn));
    if (byId('cmsFbPageCustomTimeChip')) byId('cmsFbPageCustomTimeChip').classList.remove('active');
    if (byId('cmsFbPageCustomTimeLabel')) byId('cmsFbPageCustomTimeLabel').textContent = 'Khác';
    updatePublishButtonState();
  });
});
if (byId('cmsFbGroupGapMin')) {
  byId('cmsFbGroupGapMin').addEventListener('input', () => {
    byId('cmsFbGroupGapMin').dataset.userEdited = '1';
    updateCmsGroupRotationEta();
  });
}
if (byId('cmsFbGroupGapMax')) {
  byId('cmsFbGroupGapMax').addEventListener('input', () => {
    byId('cmsFbGroupGapMax').dataset.userEdited = '1';
    updateCmsGroupRotationEta();
  });
}
if (byId('cmsFbGroupStartAt')) {
  byId('cmsFbGroupStartAt').addEventListener('input', () => {
    const curVal = (byId('cmsFbGroupStartAt')?.value || '').trim();
    let matchedPreset = false;
    document.querySelectorAll('[data-cms-fb-time]').forEach(btn => {
      const isMatch = btn.dataset.cmsFbTime === curVal;
      btn.classList.toggle('active', isMatch);
      if (isMatch) matchedPreset = true;
    });
    if (byId('cmsFbGroupCustomTimeChip')) byId('cmsFbGroupCustomTimeChip').classList.toggle('active', Boolean(curVal && !matchedPreset));
    if (byId('cmsFbGroupCustomTimeLabel')) byId('cmsFbGroupCustomTimeLabel').textContent = (curVal && !matchedPreset) ? curVal : 'Khác';
    updateCmsGroupRotationEta();
  });
}
document.querySelectorAll('[data-cms-fb-time]').forEach(btn => {
  btn.addEventListener('click', () => {
    const raw = btn.dataset.cmsFbTime || '';
    const input = byId('cmsFbGroupStartAt');
    if (!input) return;
    if (!raw) {
      input.value = '';
    } else if (raw.startsWith('+')) {
      const addMins = Number(raw.slice(1)) || 30;
      const d = new Date(Date.now() + addMins * 60000);
      input.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } else {
      input.value = raw;
    }
    document.querySelectorAll('[data-cms-fb-time]').forEach(b => b.classList.toggle('active', b === btn));
    if (byId('cmsFbGroupCustomTimeChip')) byId('cmsFbGroupCustomTimeChip').classList.remove('active');
    if (byId('cmsFbGroupCustomTimeLabel')) byId('cmsFbGroupCustomTimeLabel').textContent = 'Khác';
    updateCmsGroupRotationEta();
  });
});
if (byId('btnCmsFbGroupActorSelectAll')) {
  byId('btnCmsFbGroupActorSelectAll').addEventListener('change', (e) => {
    const actors = fbState.groupActors || [];
    const withGroups = actors.filter(a => !a.sessionExpired && (a.groupCount || 0) > 0);
    const pool = withGroups.length ? withGroups : actors;
    if (!pool.length) return;
    if (e.target.checked) {
      pool.forEach(a => fbState.selectedActorKeys.add(a.key));
    } else {
      fbState.selectedActorKeys.clear();
      fbState.selectedActorKeys.add(pool[0].key);
    }
    renderCmsGroupActors();
    if (fbState.allPoolGroups.length > 0) {
      applyCmsLocalActorSelection();
    } else {
      loadCmsRevidGroups(fbState.selectedAccountId, false);
    }
  });
}
document.querySelectorAll('[data-cms-fb-grp-intent]').forEach(btn => {
  btn.addEventListener('click', () => {
    fbState.groupIntentFilter = btn.dataset.cmsFbGrpIntent || 'all';
    if (!fbState.userManuallyPickedGroups) {
      autoPickCmsGroupsByIntent();
    }
    renderCmsRevidGroupsList();
    updatePublishButtonState();
    updatePreviewFromChannels();
  });
});
if (byId('cmsFbGroupSearchInput')) {
  let cmsGrpSearchTimer = null;
  byId('cmsFbGroupSearchInput').addEventListener('input', () => {
    clearTimeout(cmsGrpSearchTimer);
    cmsGrpSearchTimer = setTimeout(renderCmsRevidGroupsList, 100);
  });
}
if (byId('btnCmsFbGroupPickAll')) {
  byId('btnCmsFbGroupPickAll').addEventListener('click', () => {
    fbState.userManuallyPickedGroups = true;
    const visible = getVisibleCmsGroups();
    visible.forEach(g => {
      fbState.selectedGroups.set(String(g.id), { id: g.id, name: g.name });
    });
    renderCmsRevidGroupsList();
    updatePublishButtonState();
    updatePreviewFromChannels();
  });
}
if (byId('btnCmsFbGroupPickInstant')) {
  byId('btnCmsFbGroupPickInstant').addEventListener('click', () => {
    fbState.userManuallyPickedGroups = true;
    const visible = getVisibleCmsGroups();
    visible.forEach(g => {
      const gid = String(g.id);
      if ((g.approval || fbState.groupApprovals?.[gid]?.approval) !== 'required') {
        fbState.selectedGroups.set(gid, { id: g.id, name: g.name });
      }
    });
    renderCmsRevidGroupsList();
    updatePublishButtonState();
    updatePreviewFromChannels();
  });
}
if (byId('btnCmsFbGroupPickNone')) {
  byId('btnCmsFbGroupPickNone').addEventListener('click', () => {
    fbState.userManuallyPickedGroups = true;
    fbState.selectedGroups.clear();
    renderCmsRevidGroupsList();
    updatePublishButtonState();
    updateCmsGroupRotationEta();
  });
}

if (byId('fbPageSelect')) {
  byId('fbPageSelect').addEventListener('change', function() {
    const newPageId = this.value;
    if (fbState.propertyId && newPageId) {
      loadFacebookDraft(fbState.propertyId, fbState.tone, newPageId);
    }
  });
}

if (byId('linkManageFbPages')) {
  byId('linkManageFbPages').addEventListener('click', (e) => {
    e.preventDefault();
    closeFacebookStudio();
    setActivePage('facebook-pages');
  });
}

document.querySelectorAll('[data-fb-tone]').forEach(chip => {
  chip.title = 'Bấm lại vào phong cách đang chọn để AI viết phiên bản mới';
  chip.addEventListener('click', () => {
    const tone = chip.dataset.fbTone;
    if (fbState.propertyId) {
      const regenerate = chip.classList.contains('active') && tone === fbState.tone;
      loadFacebookDraft(fbState.propertyId, tone, fbState.selectedPageId, regenerate);
    }
  });
});

if (byId('fbPostContent')) {
  byId('fbPostContent').addEventListener('input', function() {
    if (fbState.mode === 'group') {
      fbState.variants[fbState.activeVariantIdx] = this.value;
      if (byId('fbPreviewText')) byId('fbPreviewText').textContent = resolveCmsSpintaxPreview(this.value);
      updateCmsGroupRotationEta();
    } else {
      fbState.content = this.value;
      if (fbState.isThreadsEditorActive) {
        fbState.threadsContent = this.value;
      } else {
        fbState.fullContent = this.value;
        fbState.threadsContent = condenseCmsThreadsText(this.value, 465);
      }
      if (byId('fbPreviewText')) byId('fbPreviewText').textContent = this.value;
      syncCmsThreadsEditorState();
    }
  });
}

if (byId('btnCmsFbGroupSchedToggle')) {
  byId('btnCmsFbGroupSchedToggle').addEventListener('click', () => {
    const adv = byId('cmsFbGroupAdvDetails');
    const btn = byId('btnCmsFbGroupSchedToggle');
    if (!adv) return;
    adv.open = !adv.open;
    if (btn) {
      btn.classList.toggle('active', adv.open);
      btn.setAttribute('aria-expanded', String(adv.open));
    }
  });
}

// ============================================================================
// POPUP FULL MÀN HÌNH QUẢN LÝ LUỒNG ĐĂNG BÀI & ƯU TIÊN LÊN TRƯỚC (CMS)
// ============================================================================
const cmsQueueState = {
  filter: 'active',
  items: [],
  summary: null,
  timer: null,
  tickTimer: null,
  expandedIds: new Set()
};

const CMS_Q_ICONS = {
  spin: '<svg class="social-q-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  ext: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>'
};

function isDirectCmsPermalink(url = '') {
  return /(?:facebook\.com\/(?:groups\/[^/?#]+\/(?:posts|permalink)\/[\w-]+|(?!groups\/|profile\.php)[^/?#]+\/posts\/[\w-]+|(?:permalink|story)\.php\?story_fbid=[\w-]+|(?!groups\/)[^/?#]+\/videos\/\d+|photo(?:\.php)?\/?\?fbid=[\w-]+))|(?:threads\.(?:com|net)\/(?:@[\w.]+\/post\/|t\/)[A-Za-z0-9_-]+)/i.test(String(url || ''));
}

function cleanCmsQueueTitle(str = '') {
  return String(str || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .replace(/^[\s•▪️\-]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatCmsQueueTime(iso, withDateIfTomorrow = false) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hhmm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (!withDateIfTomorrow) return hhmm;
  const now = new Date();
  const sameDay = d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  return sameDay ? hhmm : `${hhmm} (${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })})`;
}

function formatCmsRemaining(targetMs) {
  const diffSec = Math.max(0, Math.round((targetMs - Date.now()) / 1000));
  if (diffSec <= 0) return 'Đến lượt chạy…';
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) return `${mins}p ${String(secs).padStart(2, '0')}s`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `${hrs}h ${String(remM).padStart(2, '0')}p`;
}

function computeCmsScheduleCaption(it = {}) {
  if (it.isRunningNow || it.status === 'running') {
    const cleanTarget = cleanCmsQueueTitle(it.currentTarget);
    return { text: cleanTarget ? `Đang đăng: ${cleanTarget}` : 'Đang xuất bản…', cls: 'is-live', icon: CMS_Q_ICONS.spin };
  }
  const nextMs = it.nextRunAt ? Date.parse(it.nextRunAt) : NaN;
  const setupTime = it.setupStartAt ? formatCmsQueueTime(it.setupStartAt, true) : '';
  if (it.status === 'scheduled' && Number.isFinite(nextMs)) {
    const schedClock = formatCmsQueueTime(it.nextRunAt, true);
    return {
      text: `Lịch ${schedClock} · Còn ${formatCmsRemaining(nextMs)}`,
      cls: 'is-future',
      icon: CMS_Q_ICONS.clock
    };
  }
  if ((it.status === 'pacing' || it.status === 'queued') && Number.isFinite(nextMs)) {
    const diffSec = Math.round((nextMs - Date.now()) / 1000);
    const prefix = setupTime ? `Lịch ${setupTime} · ` : '';
    if (diffSec > 0) {
      return { text: `${prefix}Kế tiếp sau ${formatCmsRemaining(nextMs)}`, cls: 'is-live', icon: CMS_Q_ICONS.clock };
    }
    return { text: `${prefix}Đang chuẩn bị mở trình duyệt…`, cls: 'is-live', icon: CMS_Q_ICONS.spin };
  }
  if (it.status === 'paused' || it.status === 'draft') {
    return { text: setupTime ? `Tạm dừng (Lịch ${setupTime})` : 'Đang tạm dừng', cls: '', icon: '' };
  }
  const doneClock = formatCmsQueueTime(it.scheduledAt, true);
  return { text: doneClock ? `Lúc ${doneClock}` : '', cls: '', icon: '' };
}

function tickCmsQueueCountdowns() {
  const dlg = byId('fbQueueManagerDialog');
  if (!dlg || !dlg.open) return;
  const mapById = new Map((cmsQueueState.items || []).map(x => [String(x.id), x]));
  dlg.querySelectorAll('[data-q-live-id]').forEach(el => {
    const it = mapById.get(el.dataset.qLiveId);
    if (!it) return;
    const cap = computeCmsScheduleCaption(it);
    el.className = `social-q-sched-meta ${cap.cls}`;
    el.innerHTML = `${cap.icon}<span>${escapeHtml(cap.text)}</span>`;
  });
}

function parseCmsChanMeta(it = {}) {
  const raw = String(it.channelLabel || 'Kênh xuất bản')
    .replace(/\bFourland BDS 2\b/gi, 'Nguyễn Bích Ngọc')
    .replace(/\bFourland BDS\b/gi, 'Nguyễn Ngọc');
  const cType = String(it.channelType || '').toLowerCase();
  if (cType === 'threads' || /^threads/i.test(raw)) {
    const name = raw.replace(/^threads\s*·\s*/i, '').trim() || '@threads';
    return { cls: 'ch-threads', tag: 'Threads', name };
  }
  if (cType === 'group' || /^nhóm/i.test(raw)) {
    const isGroupAsPage = it.actorType === 'page' || /^nhóm(?:\s*fb)?\s*·\s*page\s*[:·]/i.test(raw);
    const cleaned = raw
      .replace(/^nhóm(?:\s*fb)?\s*·\s*(?:page\s*[:·]\s*|fb\s*·\s*)?/i, '')
      .trim();
    const finalName = it.actorName || ((cleaned && !/^nick cá nhân$/i.test(cleaned)) ? cleaned : 'Facebook');
    return isGroupAsPage
      ? { cls: 'ch-group-page', tag: 'Nhóm·Page', name: finalName }
      : { cls: 'ch-group', tag: 'Nhóm', name: finalName };
  }
  if (cType === 'profile' || /^fb(?:\s*cá nhân)?\s*·/i.test(raw)) {
    const name = raw.replace(/^fb(?:\s*cá nhân)?\s*·\s*/i, '').trim();
    return { cls: 'ch-profile', tag: 'Cá nhân', name };
  }
  const name = raw.replace(/^fanpage\s*·\s*|^page\s*·\s*/i, '').trim();
  return { cls: 'ch-page', tag: 'Page', name };
}

function updateCmsQueueBadges(summary) {
  const activeCount = Number(summary?.activeTotal || 0);
  document.querySelectorAll('[data-fb-queue-badge]').forEach(el => {
    el.textContent = String(activeCount);
    el.hidden = activeCount <= 0;
  });
}

async function refreshCmsQueueBadge() {
  try {
    const rawRes = await fetch('/api/admin/v1/facebook/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cmsState.token ? { Authorization: `Bearer ${cmsState.token}` } : {})
      },
      body: JSON.stringify({ action: 'queue-list' })
    });
    const res = await rawRes.json().catch(() => ({}));
    const ov = res?.data || {};
    if (Array.isArray(ov.items)) cmsQueueState.items = ov.items;
    if (ov.summary) cmsQueueState.summary = ov.summary;
    updateCmsQueueBadges(cmsQueueState.summary);
    if (byId('fbQueueManagerDialog')?.open) renderCmsQueueTable();
  } catch (_) {}
}

function renderCmsQueueTable() {
  const tbody = byId('fbQueueTableBody');
  const sub = byId('fbQueueSummarySub');
  if (!tbody) return;

  const s = cmsQueueState.summary || { runningCount: 0, waitingCount: 0, doneCount: 0, failedCount: 0 };
  if (sub) {
    const activeSum = (s.runningCount || 0) + (s.waitingCount || 0);
    sub.textContent = activeSum > 0 ? `${activeSum} luồng` : `${s.doneCount || 0} xong`;
  }

  const f = cmsQueueState.filter;
  const filtered = (cmsQueueState.items || []).filter(it => {
    if (f === 'active') return ['running', 'pacing', 'queued', 'scheduled', 'paused', 'draft'].includes(it.status);
    if (f === 'done') return ['done', 'failed', 'partial'].includes(it.status);
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="social-queue-empty">${f === 'active' ? 'Chưa có bài đăng hoặc lịch hẹn nào đang chờ trong luồng.' : 'Chưa có dữ liệu lịch sử.'}</td></tr>`;
    return;
  }

  const statusMeta = {
    running: { label: 'Đang đăng', cls: 'st-running', spin: true },
    pacing: { label: 'Đang rải', cls: 'st-pacing', spin: false },
    queued: { label: 'Chờ lượt', cls: 'st-queued', spin: false },
    scheduled: { label: 'Hẹn lịch', cls: 'st-scheduled', clock: true },
    paused: { label: 'Tạm dừng', cls: 'st-paused', spin: false },
    draft: { label: 'Tạm hoãn', cls: 'st-draft', spin: false },
    done: { label: 'Hoàn tất', cls: 'st-done', spin: false },
    partial: { label: 'Một phần', cls: 'st-partial', spin: false },
    failed: { label: 'Lỗi', cls: 'st-failed', spin: false }
  };

  tbody.innerHTML = filtered.map((it, idx) => {
    const st = statusMeta[it.status] || { label: it.status, cls: 'st-queued' };
    const prog = it.progress || { done: 0, total: 1 };
    const total = Math.max(1, prog.total || 1);
    const done = prog.done || 0;
    const pct = it.status === 'done' ? 100 : Math.min(100, Math.round((done / total) * 100));
    const isPrio = Boolean(it.priorityAt && ['running', 'pacing', 'queued', 'scheduled'].includes(it.status));
    const rowCls = (it.isRunningNow || it.status === 'running') ? 'is-running-row' : (isPrio ? 'is-priority-row' : '');
    const chan = parseCmsChanMeta(it);
    const chanBadgeHtml = `<span class="social-q-chan-pill ${chan.cls}" title="${escapeHtml(`${chan.tag}: ${chan.name}`)}"><b class="social-q-chan-tag">${escapeHtml(chan.tag)}</b><span class="social-q-chan-name">${escapeHtml(chan.name)}</span></span>`;
    const rawTitle = cleanCmsQueueTitle(it.title) || '(Bài đăng)';
    const titleLine = it.error ? `Lỗi: ${it.error}` : rawTitle;
    const stIcon = st.spin ? CMS_Q_ICONS.spin : (st.clock ? CMS_Q_ICONS.clock : '<i class="social-q-dot"></i>');
    const stText = `${st.label}${it.queuePosition ? ` #${it.queuePosition}` : ''}`;
    const cap = computeCmsScheduleCaption(it);
    const isActiveTrack = it.isRunningNow || it.status === 'running' || it.status === 'pacing';
    const isIndeterminate = (it.isRunningNow || it.status === 'running') && total <= 1 && pct === 0;
    const trackCls = `social-q-rt-track${isActiveTrack ? ' is-active' : ''}${isIndeterminate ? ' is-indeterminate' : ''}`;
    const fillWidth = isActiveTrack && pct < 6 ? 6 : pct;

    const actionsHtml = `
      <div class="social-q-actions">
        ${(it.canPrioritize && (idx > 0 || it.status === 'scheduled')) ? `<button type="button" class="social-q-btn btn-prioritize" data-q-op="prioritize" data-q-type="${escapeHtml(it.itemType)}" data-q-id="${escapeHtml(it.id)}" title="Đẩy lên chạy đầu tiên">${CMS_Q_ICONS.up}<span>Ưu tiên</span></button>` : ''}
        ${it.canPause ? `<button type="button" class="social-q-btn" data-q-op="pause" data-q-type="${escapeHtml(it.itemType)}" data-q-id="${escapeHtml(it.id)}" title="Tạm dừng">${CMS_Q_ICONS.pause}</button>` : ''}
        ${it.canResume ? `<button type="button" class="social-q-btn" data-q-op="resume" data-q-type="${escapeHtml(it.itemType)}" data-q-id="${escapeHtml(it.id)}" title="Chạy tiếp">${CMS_Q_ICONS.play}</button>` : ''}
        ${it.canRetry ? `<button type="button" class="social-q-btn" data-q-op="retry" data-q-type="${escapeHtml(it.itemType)}" data-q-id="${escapeHtml(it.id)}" title="Thử lại">${CMS_Q_ICONS.retry}</button>` : ''}
        <button type="button" class="social-q-btn btn-danger" data-q-op="delete" data-q-type="${escapeHtml(it.itemType)}" data-q-id="${escapeHtml(it.id)}" title="Xoá">${CMS_Q_ICONS.close}</button>
      </div>
    `;

    const recentLinks = Array.isArray(it.recentLinks) ? it.recentLinks : [];
    const isExpanded = cmsQueueState.expandedIds.has(String(it.id));
    const hasSingleLink = Boolean(it.postUrl && !['scheduled', 'queued', 'running'].includes(it.status));
    const singleIsDirect = Boolean(it.isDirectPost || isDirectCmsPermalink(it.postUrl));
    const linkBtnHtml = recentLinks.length > 1
      ? `<button type="button" class="social-q-ext" data-q-toggle-links="${escapeHtml(it.id)}" title="Xem danh sách link từng bài đã đăng trong các nhóm"><span>${recentLinks.length} bài</span>${CMS_Q_ICONS.ext}</button>`
      : (hasSingleLink ? `<a class="social-q-ext" href="${escapeHtml(it.postUrl)}" target="_blank" rel="noopener noreferrer" title="${singleIsDirect ? 'Mở trực tiếp bài viết đã đăng' : 'Mở trang kênh xuất bản'}"><span>${singleIsDirect ? 'Mở bài' : 'Mở kênh'}</span>${CMS_Q_ICONS.ext}</a>` : '');
    const linksDrawerHtml = recentLinks.length > 1
      ? `<div class="social-q-links-drawer" data-q-drawer="${escapeHtml(it.id)}" ${isExpanded ? '' : 'hidden'}>${recentLinks.map(lk => {
          const lkDirect = Boolean(lk.isDirectPost || isDirectCmsPermalink(lk.url));
          const grpLbl = cleanCmsQueueTitle(lk.groupName) || 'Nhóm Facebook';
          return `<a class="social-q-link-item" href="${escapeHtml(lk.url)}" target="_blank" rel="noopener noreferrer" title="${lkDirect ? 'Mở trực tiếp bài đã đăng trong nhóm' : 'Bài cũ trước cập nhật — mở nhóm theo thứ tự bài mới nhất'}"><span>${escapeHtml(grpLbl)}${lkDirect ? '' : ' (Nhóm)'}</span>${CMS_Q_ICONS.ext}</a>`;
        }).join('')}</div>`
      : '';

    return `
      <tr class="${rowCls}">
        <td class="social-q-desk-only"><span class="social-q-status ${st.cls}">${stIcon}<span>${escapeHtml(stText)}</span></span></td>
        <td class="social-q-desk-only">${chanBadgeHtml}</td>
        <td class="social-q-desk-only">
          <div class="social-q-post-line">
            <span class="social-q-post-title ${it.error ? 'is-err' : ''}" title="${escapeHtml(titleLine)}">${escapeHtml(titleLine)}</span>
            ${linkBtnHtml}
          </div>
          ${linksDrawerHtml}
        </td>
        <td class="social-q-desk-only">
          <div class="social-q-prog-stack">
            <div class="social-q-prog-top">
              <span>${done}/${total} (${pct}%)</span>
              <span class="social-q-sched-meta ${cap.cls}" data-q-live-id="${escapeHtml(it.id)}">${cap.icon}<span>${escapeHtml(cap.text)}</span></span>
            </div>
            <div class="${trackCls}"><span class="social-q-rt-fill" style="width:${fillWidth}%"></span></div>
          </div>
        </td>
        <td class="social-q-desk-only">${actionsHtml}</td>
        <td class="social-q-mobile-only" colspan="5">
          <div class="social-q-m-top">
            <div class="social-q-m-meta">
              <span class="social-q-status ${st.cls}">${stIcon}<span>${escapeHtml(stText)}</span></span>
              ${chanBadgeHtml}
            </div>
            ${actionsHtml}
          </div>
          <div class="social-q-m-prog-row">
            <span class="social-q-m-stat">${done}/${total} (${pct}%)</span>
            <div class="${trackCls}"><span class="social-q-rt-fill" style="width:${fillWidth}%"></span></div>
            <span class="social-q-sched-meta ${cap.cls}" data-q-live-id="${escapeHtml(it.id)}">${cap.icon}<span>${escapeHtml(cap.text)}</span></span>
          </div>
          <div class="social-q-m-bot">
            <span class="social-q-m-title ${it.error ? 'is-err' : ''}">${escapeHtml(titleLine)}</span>
            ${linkBtnHtml}
          </div>
          ${linksDrawerHtml}
        </td>
      </tr>
    `;
  }).join('');
}

async function handleCmsQueueAction(itemType, id, op, btnEl) {
  if (op === 'delete' && !confirm('Bạn chắc chắn muốn xoá bài/chiến dịch này khỏi luồng đăng?')) return;
  if (btnEl) btnEl.disabled = true;
  try {
    const rawRes = await fetch('/api/admin/v1/facebook/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cmsState.token ? { Authorization: `Bearer ${cmsState.token}` } : {})
      },
      body: JSON.stringify({ action: 'queue-action', itemType, id, op })
    });
    const res = await rawRes.json().catch(() => ({}));
    if (!rawRes.ok || res.ok === false) throw new Error(res?.error?.message || 'Lỗi cập nhật hàng đợi');
    const ov = res?.data || {};
    if (Array.isArray(ov.items)) cmsQueueState.items = ov.items;
    if (ov.summary) cmsQueueState.summary = ov.summary;
    updateCmsQueueBadges(cmsQueueState.summary);
    renderCmsQueueTable();
    if (res?.message) showToast(res.message);
  } catch (err) {
    alert(`Không thực hiện được thao tác: ${err.message}`);
  } finally {
    if (btnEl) btnEl.disabled = false;
  }
}

function openCmsQueueDialog() {
  const dlg = byId('fbQueueManagerDialog');
  if (!dlg) return;
  if (!dlg.open) dlg.showModal();
  renderCmsQueueTable();
  refreshCmsQueueBadge();
  clearInterval(cmsQueueState.timer);
  clearInterval(cmsQueueState.tickTimer);
  cmsQueueState.timer = setInterval(() => {
    if (!dlg.open) {
      clearInterval(cmsQueueState.timer);
      return;
    }
    refreshCmsQueueBadge();
  }, 3500);
  cmsQueueState.tickTimer = setInterval(() => {
    if (!dlg.open) {
      clearInterval(cmsQueueState.tickTimer);
      return;
    }
    tickCmsQueueCountdowns();
  }, 1000);
}

function closeCmsQueueDialog() {
  const dlg = byId('fbQueueManagerDialog');
  clearInterval(cmsQueueState.timer);
  clearInterval(cmsQueueState.tickTimer);
  if (dlg && dlg.open) dlg.close();
}

document.querySelectorAll('[data-open-fb-queue]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openCmsQueueDialog();
  });
});
if (byId('btnFbQueueClose')) byId('btnFbQueueClose').addEventListener('click', closeCmsQueueDialog);
if (byId('btnFbQueueRefresh')) byId('btnFbQueueRefresh').addEventListener('click', () => refreshCmsQueueBadge());
document.querySelectorAll('[data-fb-q-filter]').forEach(tab => {
  tab.addEventListener('click', () => {
    cmsQueueState.filter = tab.dataset.fbQFilter || 'active';
    document.querySelectorAll('[data-fb-q-filter]').forEach(t => t.classList.toggle('active', t === tab));
    renderCmsQueueTable();
  });
});
if (byId('fbQueueTableBody')) {
  byId('fbQueueTableBody').addEventListener('click', (e) => {
    const chanPill = e.target.closest('.social-q-chan-pill');
    if (chanPill && chanPill.title) {
      showToast(`Kênh xuất bản · ${chanPill.title}`);
      return;
    }
    const toggleBtn = e.target.closest('[data-q-toggle-links]');
    if (toggleBtn) {
      const id = String(toggleBtn.dataset.qToggleLinks || '');
      if (cmsQueueState.expandedIds.has(id)) cmsQueueState.expandedIds.delete(id);
      else cmsQueueState.expandedIds.add(id);
      renderCmsQueueTable();
      return;
    }
    const btn = e.target.closest('[data-q-op]');
    if (!btn) return;
    handleCmsQueueAction(btn.dataset.qType, btn.dataset.qId, btn.dataset.qOp, btn);
  });
}
if (byId('fbQueueManagerDialog')) {
  byId('fbQueueManagerDialog').addEventListener('click', (e) => {
    if (e.target === byId('fbQueueManagerDialog')) closeCmsQueueDialog();
  });
}

if (byId('fbIncludeLink')) {
  byId('fbIncludeLink').addEventListener('change', () => {
    if (fbState.propertyId) {
      loadFacebookDraft(fbState.propertyId, fbState.tone);
    }
  });
}

if (byId('facebookPostDialog')) {
  byId('facebookPostDialog').addEventListener('click', event => {
    if (event.target === byId('facebookPostDialog')) closeFacebookStudio();
  });
}

// ============================================================================
// WEB PUSH STUDIO (ONESIGNAL BROADCAST)
// ============================================================================

const pushState = {
  property: null,
  isSending: false
};

function updatePushPhoneTime() {
  const timeEl = byId('pushPhoneTime');
  const timeMini = byId('phoneTimeMini');
  const dateEl = byId('pushPhoneDate');
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const timeStr = `${hh}:${mm}`;

  if (timeEl) timeEl.textContent = timeStr;
  if (timeMini) timeMini.textContent = timeStr;
  if (dateEl) {
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    dateEl.textContent = `${days[now.getDay()]}, ${now.getDate()} tháng ${now.getMonth() + 1}`;
  }
}

function updatePushPreview() {
  const title = byId('pushTitleInput')?.value?.trim() || '';
  const message = byId('pushMessageInput')?.value?.trim() || '';
  const image = byId('pushImageInput')?.value?.trim() || '';

  const previewTitle = byId('pushPreviewTitle');
  const previewDesc = byId('pushPreviewDesc');
  const previewImg = byId('pushPreviewBigImg');
  const imgWrap = byId('pushPreviewImgWrap');
  const thumbWrap = byId('pushImgThumbWrap');
  const thumbImg = byId('pushImgThumb');

  // Character counters
  const titleCounter = byId('pushTitleCounter');
  if (titleCounter) {
    titleCounter.textContent = `${title.length}/100`;
    titleCounter.classList.toggle('is-limit', title.length >= 95);
  }
  const msgCounter = byId('pushMessageCounter');
  if (msgCounter) {
    msgCounter.textContent = `${message.length}/250`;
    msgCounter.classList.toggle('is-limit', message.length >= 240);
  }

  // Live card text
  if (previewTitle) {
    previewTitle.textContent = title || 'Tiêu đề thông báo mẫu';
  }
  if (previewDesc) {
    previewDesc.textContent = message || 'Nội dung thông báo sẽ hiển thị ở đây trên màn hình khóa của khách hàng.';
  }

  // Image banner preview & miniature thumbnail
  const hasValidImg = image && (image.startsWith('http://') || image.startsWith('https://'));
  if (previewImg && imgWrap) {
    if (hasValidImg) {
      previewImg.src = image;
      imgWrap.style.display = 'block';
    } else {
      imgWrap.style.display = 'none';
      previewImg.src = '';
    }
  }

  if (thumbWrap && thumbImg) {
    if (hasValidImg) {
      thumbImg.src = image;
      thumbWrap.hidden = false;
    } else {
      thumbWrap.hidden = true;
      thumbImg.src = '';
    }
  }

  updatePushPhoneTime();
}

async function checkPushStatus() {
  const statusBar = byId('pushStatusBar');
  const statusText = byId('pushStatusText');
  if (!statusBar || !statusText) return;

  statusBar.className = 'cms-push-status-bar';
  statusText.textContent = 'Đang kiểm tra kết nối OneSignal...';

  try {
    const res = await cmsApi('/api/admin/v1/push/status');
    if (res.ok && res.enabled) {
      statusBar.classList.add('is-connected');
      const count = res.messageableSubscribers ?? res.subscribers ?? 0;
      statusText.textContent = `OneSignal kết nối tốt · ${res.appName || 'Fourland'} (${count} thiết bị đã nhận tin)`;
    } else {
      statusBar.classList.add('is-warning');
      statusText.textContent = res.error || 'Chưa thể kết nối OneSignal REST API';
    }
  } catch (err) {
    statusBar.classList.add('is-warning');
    statusText.textContent = `Chưa kết nối OneSignal: ${err.message}`;
  }
}

function openPushStudio(property = null) {
  pushState.property = property;
  const dialog = byId('pushNotificationDialog');
  if (!dialog) return;

  const titleInput = byId('pushTitleInput');
  const messageInput = byId('pushMessageInput');
  const urlInput = byId('pushUrlInput');
  const imageInput = byId('pushImageInput');

  if (property) {
    const isRent = property.listingType === 'rent' || String(property.price || '').toLowerCase().includes('tháng');
    const tag = isRent ? 'CHO THUÊ' : 'CẦN BÁN';
    const addr = property.addressClean || property.address || 'Bất động sản mới';
    const price = property.price ? ` - ${property.price}` : '';
    const autoTitle = `🔥 [${tag}] ${addr}${price}`.slice(0, 100);

    const specs = [property.structure, property.area, property.legal].filter(Boolean).join(' · ');
    const autoMsg = specs 
      ? `${specs}. Vị trí cực đẹp, giá tốt. Chạm để xem chi tiết ngay!`
      : `Bất động sản mới vừa lên sàn Fourland với mức giá hấp dẫn. Chạm để xem ngay!`;

    const propId = property.id || property.property_id || '';
    let autoUrl = 'https://www.fourland.vn';
    if (propId) {
      let slug = 'bds';
      const rawAddr = property.address || property.street || '';
      if (rawAddr) {
        const s = String(rawAddr).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
          .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
        if (s) slug = s;
      }
      autoUrl = `https://www.fourland.vn/bat-dong-san/${slug}--${encodeURIComponent(propId)}`;
    }

    let firstImg = '';
    if (Array.isArray(property.images) && property.images.length > 0) {
      firstImg = typeof property.images[0] === 'string' ? property.images[0] : (property.images[0]?.url || '');
    } else if (property.imageUrl) {
      firstImg = property.imageUrl;
    }

    if (titleInput) titleInput.value = autoTitle;
    if (messageInput) messageInput.value = autoMsg;
    if (urlInput) urlInput.value = autoUrl;
    if (imageInput) imageInput.value = firstImg;
  } else {
    // General broadcast
    if (titleInput) titleInput.value = '🔥 Bất động sản mới cập nhật - Fourland';
    if (messageInput) messageInput.value = 'Hàng loạt bất động sản chính chủ mới vừa cập nhật với mức giá tốt nhất tuần. Chạm để khám phá ngay!';
    if (urlInput) urlInput.value = 'https://www.fourland.vn';
    if (imageInput) imageInput.value = '';
  }

  updatePushPreview();
  checkPushStatus();
  dialog.showModal();
}

function closePushStudio() {
  const dialog = byId('pushNotificationDialog');
  if (dialog && dialog.open) dialog.close();
}

async function handleSendPushSubmit(e) {
  e.preventDefault();
  if (pushState.isSending) return;

  const title = byId('pushTitleInput')?.value?.trim();
  const message = byId('pushMessageInput')?.value?.trim();
  const url = byId('pushUrlInput')?.value?.trim() || 'https://www.fourland.vn';
  const imageUrl = byId('pushImageInput')?.value?.trim() || '';

  if (!title || !message) {
    alert('Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.');
    return;
  }

  const confirmMsg = `Bạn có chắc muốn bắn thông báo đẩy này đến tất cả khách hàng trên website Fourland?\n\n• Tiêu đề: ${title}\n• Link đích: ${url}`;
  if (!confirm(confirmMsg)) return;

  const submitBtn = byId('pushSubmitBtn');
  const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
  pushState.isSending = true;

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span>Đang gửi thông báo...</span>`;
  }

  try {
    const res = await cmsApi('/api/admin/v1/push/send', {
      method: 'POST',
      body: {
        title,
        message,
        url,
        imageUrl,
        propertyId: pushState.property?.id || null
      }
    });

    if (res.ok) {
      if (res.warning) {
        alert(`Ghi nhận lệnh gửi Push thành công!\n\nLưu ý: ${res.warning}`);
      } else {
        alert(res.message || `Đã bắn thông báo đẩy thành công đến ${res.recipients || 0} thiết bị!`);
      }
      closePushStudio();
    } else {
      alert(`Không thể gửi thông báo: ${res.error?.message || 'Lỗi không xác định'}`);
    }
  } catch (err) {
    alert(`Lỗi khi bắn Push: ${err.message}`);
  } finally {
    pushState.isSending = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = origBtnHtml;
    }
  }
}

// Push Studio Event Listeners
if (byId('btnQuickPushHeader')) byId('btnQuickPushHeader').addEventListener('click', () => openPushStudio(null));
if (byId('pushDialogClose')) byId('pushDialogClose').addEventListener('click', closePushStudio);
if (byId('pushCancelBtn')) byId('pushCancelBtn').addEventListener('click', closePushStudio);
if (byId('pushNotificationDialog')) {
  byId('pushNotificationDialog').addEventListener('click', event => {
    if (event.target === byId('pushNotificationDialog')) closePushStudio();
  });
}
if (byId('pushTitleInput')) byId('pushTitleInput').addEventListener('input', updatePushPreview);
if (byId('pushMessageInput')) byId('pushMessageInput').addEventListener('input', updatePushPreview);
if (byId('pushImageInput')) byId('pushImageInput').addEventListener('input', updatePushPreview);
if (byId('pushNotificationForm')) byId('pushNotificationForm').addEventListener('submit', handleSendPushSubmit);

// Quick Tag Chip Inserters
document.querySelectorAll('[data-push-tag]').forEach(chip => {
  chip.addEventListener('click', () => {
    const tag = chip.dataset.pushTag;
    const titleInput = byId('pushTitleInput');
    if (!titleInput || !tag) return;
    let current = titleInput.value.trim();
    if (/^[\p{Emoji}\s]*\[.*?\]\s*/u.test(current)) {
      current = current.replace(/^[\p{Emoji}\s]*\[.*?\]\s*/u, '');
    }
    titleInput.value = `${tag} ${current}`.trim().slice(0, 100);
    updatePushPreview();
    titleInput.focus();
  });
});

// Clear Image Button
if (byId('btnClearPushImg')) {
  byId('btnClearPushImg').addEventListener('click', () => {
    const imgInput = byId('pushImageInput');
    if (imgInput) imgInput.value = '';
    updatePushPreview();
  });
}

// Refresh Push Status Button
if (byId('btnRefreshPushStatus')) {
  byId('btnRefreshPushStatus').addEventListener('click', () => {
    checkPushStatus();
  });
}

// Mobile Tab Switcher (Form vs Preview)
document.querySelectorAll('[data-push-tab]').forEach(tabBtn => {
  tabBtn.addEventListener('click', () => {
    const tab = tabBtn.dataset.pushTab;
    document.querySelectorAll('[data-push-tab]').forEach(b => b.classList.toggle('active', b === tabBtn));
    const grid = byId('pushGrid');
    if (grid) grid.dataset.activeTab = tab;
  });
});

// ==========================================================================
// FACEBOOK PAGES MANAGEMENT
// ==========================================================================

const DEFAULT_FALLBACK_PAGES = [
  {
    id: "104363431784609",
    pageId: "104363431784609",
    name: "FourLand",
    isDefault: true,
    source: "custom",
    category: "Công ty phát triển bất động sản",
    avatarUrl: "https://graph.facebook.com/104363431784609/picture?type=large"
  }
];

let fbPagesCache = [];

async function loadFacebookPages(force = false) {
  const grid = byId('fbPagesGrid');
  const alertEl = byId('fbPagesAlert');
  if (!grid) return;

  if (alertEl) alertEl.hidden = true;
  grid.innerHTML = '<div class="cms-empty" style="grid-column:1/-1;"><b>Đang tải danh sách Fanpage từ Composio…</b></div>';

  try {
    const url = force ? '/api/admin/v1/facebook/pages?sync=true' : '/api/admin/v1/facebook/pages';
    const res = await cmsApi(url);
    fbPagesCache = (res && Array.isArray(res.data) && res.data.length > 0) ? res.data : DEFAULT_FALLBACK_PAGES;

    const totalEl = byId('fbTotalPages');
    if (totalEl) totalEl.textContent = fbPagesCache.length;
    const defaultPage = fbPagesCache.find(p => p.isDefault) || fbPagesCache[0];
    const defaultEl = byId('fbDefaultPageName');
    if (defaultEl && defaultPage) defaultEl.textContent = defaultPage.name;

    renderFacebookPagesGrid(fbPagesCache);
  } catch (err) {
    console.warn("loadFacebookPages notice:", err.message);
    fbPagesCache = DEFAULT_FALLBACK_PAGES;
    const totalEl = byId('fbTotalPages');
    if (totalEl) totalEl.textContent = fbPagesCache.length;
    const defaultEl = byId('fbDefaultPageName');
    if (defaultEl) defaultEl.textContent = "FourLand";

    renderFacebookPagesGrid(fbPagesCache);

    if (alertEl) {
      alertEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;flex-wrap:wrap;font-size:12.5px;">
          <span>Kết nối API Fanpage: Đang hiển thị danh sách đệm.</span>
          <button type="button" class="cms-page-btn" onclick="loadFacebookPages(true)" style="height:28px;padding:0 8px;font-size:11.5px;">Thử lại</button>
        </div>
      `;
      alertEl.hidden = false;
    }
  }
}

function renderFacebookPagesGrid(pages) {
  const grid = byId('fbPagesGrid');
  if (!grid) return;

  if (!pages || pages.length === 0) {
    grid.innerHTML = `
      <div class="cms-empty" style="grid-column:1/-1; padding:30px 20px;">
        <b>Chưa có Fanpage nào được kết nối</b>
        <span>Bấm nút "Đồng bộ từ Composio" để tải về các Fanpage quản trị.</span>
      </div>
    `;
    return;
  }

  grid.innerHTML = pages.map(p => `
    <div class="cms-fb-page-card ${p.isDefault ? 'is-default' : ''}">
      <div class="cms-fb-page-header">
        <img class="cms-fb-page-avatar" src="https://graph.facebook.com/${p.pageId}/picture?type=large" alt="${escapeHtml(p.name)}" onerror="this.src='https://graph.facebook.com/106656702112510/picture?type=large'">
        <div class="cms-fb-page-meta">
          <div class="cms-fb-page-title-row">
            <strong>${escapeHtml(p.name)}</strong>
            <svg class="cms-fb-verified-icon" viewBox="0 0 24 24" width="15" height="15" fill="#1877f2" title="Đã xác thực Facebook"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
          </div>
          <span class="cms-fb-id-pill" title="Bấm để sao chép Page ID" data-copy-id="${p.pageId}">
            <span>ID: ${escapeHtml(p.pageId)}</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
          </span>
        </div>
      </div>
      <div class="cms-fb-page-badges">
        ${p.isDefault ? '<span class="cms-fb-badge default"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>Trang mặc định</span>' : ''}
        <span class="cms-fb-badge composio"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>Composio MCP</span>
        <span class="cms-fb-badge category">${escapeHtml(p.category || 'Trang Facebook')}</span>
      </div>
      <div class="cms-fb-page-actions">
        <div class="cms-fb-action-left">
          <a href="https://facebook.com/${p.pageId}" target="_blank" rel="noopener noreferrer" class="cms-fb-link-btn" title="Mở trang trên Facebook">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
            <span>Xem trang</span>
          </a>
        </div>
        <div class="cms-fb-action-right">
          ${!p.isDefault ? `
            <button type="button" class="cms-fb-btn-default btn-set-default" data-page-id="${p.pageId}" title="Đặt làm Fanpage mặc định khi xuất bản">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
              <span>Đặt mặc định</span>
            </button>
          ` : ''}
          <button type="button" class="cms-fb-btn-icon btn-edit-page" data-page-id="${p.pageId}" title="Chỉnh sửa thông tin">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
          </button>
          ${pages.length > 1 && !p.isDefault ? `
            <button type="button" class="cms-fb-btn-icon danger btn-delete-page" data-page-id="${p.pageId}" title="Xóa Fanpage">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          ` : ''}
        </div>
      </div>
    </div>
  `).join('');

  // Copy ID handlers
  grid.querySelectorAll('[data-copy-id]').forEach(pill => {
    pill.addEventListener('click', () => {
      const id = pill.dataset.copyId;
      navigator.clipboard?.writeText(id);
      showToast(`Đã sao chép Page ID: ${id}`);
    });
  });

  // Attach action handlers
  grid.querySelectorAll('.btn-set-default').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pageId = btn.dataset.pageId;
      try {
        btn.disabled = true;
        btn.innerHTML = '<svg class="cms-btn-icon spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg><span>Đang lưu…</span>';
        await cmsApi('/api/admin/v1/facebook/pages', {
          method: 'PATCH',
          body: { pageId, isDefault: true }
        });
        showToast('Đã đặt Fanpage làm mặc định thành công!');
        await loadFacebookPages(false);
      } catch (err) {
        alert('Lỗi: ' + err.message);
        btn.disabled = false;
        btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg><span>Đặt mặc định</span>';
      }
    });
  });

  grid.querySelectorAll('.btn-edit-page').forEach(btn => {
    btn.addEventListener('click', () => {
      const pageId = btn.dataset.pageId;
      const page = fbPagesCache.find(p => p.pageId === pageId);
      if (page) openFbPageModal(page);
    });
  });

  grid.querySelectorAll('.btn-delete-page').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pageId = btn.dataset.pageId;
      const page = fbPagesCache.find(p => p.pageId === pageId);
      const name = page ? page.name : pageId;
      if (!confirm(`Bạn có chắc chắn muốn xóa Fanpage "${name}" không?`)) return;

      try {
        await cmsApi(`/api/admin/v1/facebook/pages?id=${encodeURIComponent(pageId)}`, {
          method: 'DELETE'
        });
        showToast('Đã xóa Fanpage thành công!');
        await loadFacebookPages(false);
      } catch (err) {
        alert('Lỗi: ' + err.message);
      }
    });
  });
}

function openFbPageModal(editingPage = null) {
  const dialog = byId('fbPageDialog');
  const alertEl = byId('fbPageAlert');
  if (!dialog) return;

  if (alertEl) alertEl.hidden = true;
  byId('fbPageDialogTitle').textContent = editingPage ? 'Chỉnh sửa Fanpage Facebook' : 'Thêm Fanpage Facebook';
  byId('inputFbPageName').value = editingPage ? editingPage.name : '';
  byId('inputFbPageId').value = editingPage ? editingPage.pageId : '';
  byId('inputFbPageId').readOnly = Boolean(editingPage);
  byId('inputFbPageToken').value = '';
  byId('inputFbPageDefault').checked = editingPage ? Boolean(editingPage.isDefault) : false;

  dialog.dataset.mode = editingPage ? 'edit' : 'create';
  dialog.dataset.targetId = editingPage ? editingPage.pageId : '';
  dialog.showModal();
}

function closeFbPageModal() {
  const dialog = byId('fbPageDialog');
  if (dialog) dialog.close();
}

// Modal and Page Event Listeners
if (byId('btnCreateFbPage')) byId('btnCreateFbPage').addEventListener('click', () => openFbPageModal(null));
if (byId('btnRefreshFbPages')) byId('btnRefreshFbPages').addEventListener('click', () => loadFacebookPages(true));
if (byId('fbPageDialogClose')) byId('fbPageDialogClose').addEventListener('click', closeFbPageModal);
if (byId('fbPageCancel')) byId('fbPageCancel').addEventListener('click', closeFbPageModal);

if (byId('btnSyncComposio')) {
  byId('btnSyncComposio').addEventListener('click', async () => {
    const btn = byId('btnSyncComposio');
    const origHtml = btn.innerHTML;
    try {
      btn.disabled = true;
      btn.innerHTML = `<svg class="cms-btn-icon spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg><span>Đang đồng bộ Composio…</span>`;
      const res = await cmsApi('/api/admin/v1/facebook/pages?sync=true');
      fbPagesCache = res.data || [];
      showToast(`Đã đồng bộ thành công ${fbPagesCache.length} Fanpage từ Composio!`);
      await loadFacebookPages(false);
    } catch (err) {
      alert('Lỗi đồng bộ: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  });
}

if (byId('fbPageForm')) {
  byId('fbPageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const dialog = byId('fbPageDialog');
    const alertEl = byId('fbPageAlert');
    const saveBtn = byId('fbPageSave');
    const mode = dialog?.dataset.mode || 'create';
    const targetId = dialog?.dataset.targetId || '';

    const name = byId('inputFbPageName')?.value.trim();
    const pageId = byId('inputFbPageId')?.value.trim();
    const token = byId('inputFbPageToken')?.value.trim();
    const isDefault = byId('inputFbPageDefault')?.checked;

    if (!name || !pageId) {
      if (alertEl) {
        alertEl.textContent = 'Vui lòng nhập đầy đủ Tên Fanpage và Page ID';
        alertEl.hidden = false;
      }
      return;
    }

    try {
      saveBtn.disabled = true;
      saveBtn.querySelector('span').textContent = 'Đang lưu…';

      if (mode === 'create') {
        await cmsApi('/api/admin/v1/facebook/pages', {
          method: 'POST',
          body: { name, pageId, token, isDefault }
        });
        showToast('Đã thêm Fanpage mới thành công!');
      } else {
        await cmsApi('/api/admin/v1/facebook/pages', {
          method: 'PATCH',
          body: { pageId: targetId, name, token: token || undefined, isDefault }
        });
        showToast('Đã cập nhật Fanpage thành công!');
      }

      closeFbPageModal();
      await loadFacebookPages(false);
    } catch (err) {
      if (alertEl) {
        alertEl.textContent = err.message || 'Lỗi khi lưu Fanpage';
        alertEl.hidden = false;
      }
    } finally {
      saveBtn.disabled = false;
      saveBtn.querySelector('span').textContent = 'Lưu Fanpage';
    }
  });
}

// Create Property Modal Events
if (byId('btnCreatePropertyDashboard')) byId('btnCreatePropertyDashboard').addEventListener('click', openCreatePropertyModal);
if (byId('btnCreatePropertyPage')) byId('btnCreatePropertyPage').addEventListener('click', openCreatePropertyModal);
if (byId('createDialogClose')) byId('createDialogClose').addEventListener('click', closeCreatePropertyModal);
if (byId('createCancelBtn')) byId('createCancelBtn').addEventListener('click', closeCreatePropertyModal);
if (byId('createPropertyForm')) byId('createPropertyForm').addEventListener('submit', handleCreateProperty);
if (byId('createPropertyDialog')) {
  byId('createPropertyDialog').addEventListener('click', event => {
    if (event.target === byId('createPropertyDialog')) closeCreatePropertyModal();
  });
}

// Property Detail Modal Events
function closePropertyDetail() {
  const dialog = byId('propertyDetail');
  if (dialog && dialog.open) dialog.close();
  if (byId('detailMobileActionMenu')) byId('detailMobileActionMenu').hidden = true;
  if (byId('detailMobileBottomBar')) byId('detailMobileBottomBar').hidden = true;
  syncCmsUrlState({ id: null, bds: null, fb: null });
}

function setMobileDetailTab(tab) {
  const shell = document.querySelector('.cms-detail-shell');
  if (shell) shell.setAttribute('data-mobile-tab', tab);
  document.querySelectorAll('.cms-detail-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.detailTab === tab);
  });
}

document.querySelectorAll('.cms-detail-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    setMobileDetailTab(btn.dataset.detailTab || 'customer');
  });
});

function closeMobileActionMenu() {
  const menu = byId('detailMobileActionMenu');
  if (menu) menu.hidden = true;
}

if (byId('btnMobileDetailMore')) {
  byId('btnMobileDetailMore').addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = byId('detailMobileActionMenu');
    if (menu) menu.hidden = !menu.hidden;
  });
}

if (byId('closeMobileActionMenu')) byId('closeMobileActionMenu').addEventListener('click', closeMobileActionMenu);
if (byId('backdropMobileActionMenu')) byId('backdropMobileActionMenu').addEventListener('click', closeMobileActionMenu);

if (byId('menuBtnEdit')) {
  byId('menuBtnEdit').addEventListener('click', () => {
    closeMobileActionMenu();
    setEditFormVisible(true);
  });
}

if (byId('menuBtnPush')) {
  byId('menuBtnPush').addEventListener('click', () => {
    closeMobileActionMenu();
    if (cmsState.currentProperty) openPushStudio(cmsState.currentProperty);
  });
}

if (byId('menuBtnFacebook')) {
  byId('menuBtnFacebook').addEventListener('click', () => {
    closeMobileActionMenu();
    if (cmsState.currentProperty) openFacebookStudio(cmsState.currentProperty.id);
  });
}

if (byId('menuBtnPublish')) {
  byId('menuBtnPublish').addEventListener('click', () => {
    closeMobileActionMenu();
    handlePropertyWorkflow('publish');
  });
}

if (byId('menuBtnArchive')) {
  byId('menuBtnArchive').addEventListener('click', () => {
    closeMobileActionMenu();
    handlePropertyWorkflow('archive');
  });
}

if (byId('menuBtnRestore')) {
  byId('menuBtnRestore').addEventListener('click', () => {
    closeMobileActionMenu();
    handlePropertyWorkflow('restore');
  });
}

const detailGalleryEl = byId('detailGallery');
if (detailGalleryEl) {
  detailGalleryEl.addEventListener('scroll', () => {
    const badge = byId('detailGalleryBadge');
    if (!badge || badge.hidden) return;
    const img = detailGalleryEl.querySelector('img');
    const imgWidth = img ? (img.offsetWidth + 10) : 1;
    const scrollLeft = detailGalleryEl.scrollLeft;
    const total = cmsState.currentProperty?.images?.length || 1;
    const currentIndex = Math.min(total, Math.max(1, Math.round(scrollLeft / imgWidth) + 1));
    badge.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>${currentIndex} / ${total} ảnh (vuốt ngang)</span>`;
  }, { passive: true });
}

if (byId('detailClose')) byId('detailClose').addEventListener('click', closePropertyDetail);
if (byId('detailEdit')) byId('detailEdit').addEventListener('click', () => setEditFormVisible(true));
if (byId('editCancel')) byId('editCancel').addEventListener('click', () => setEditFormVisible(false));
if (byId('editSave')) byId('editSave').addEventListener('click', handleSavePropertyEdit);
if (byId('detailEditForm')) byId('detailEditForm').addEventListener('submit', validateEditPreview);
if (byId('btnWorkflowPublish')) byId('btnWorkflowPublish').addEventListener('click', () => handlePropertyWorkflow('publish'));
if (byId('btnWorkflowArchive')) byId('btnWorkflowArchive').addEventListener('click', () => handlePropertyWorkflow('archive'));
if (byId('btnWorkflowRestore')) byId('btnWorkflowRestore').addEventListener('click', () => handlePropertyWorkflow('restore'));
if (byId('propertyDetail')) {
  byId('propertyDetail').addEventListener('click', event => {
    if (event.target === byId('propertyDetail')) closePropertyDetail();
  });
}

// Profile Modal Events
if (byId('profileButton')) byId('profileButton').addEventListener('click', openProfileDialog);
if (byId('profileDialogClose')) byId('profileDialogClose').addEventListener('click', closeProfileDialog);
if (byId('profileDialog')) {
  byId('profileDialog').addEventListener('click', event => {
    if (event.target === byId('profileDialog')) closeProfileDialog();
  });
}

// User Modal Events
if (byId('btnCreateUser')) byId('btnCreateUser').addEventListener('click', () => openUserModal());
if (byId('userDialogClose')) byId('userDialogClose').addEventListener('click', closeUserModal);
if (byId('userCancelBtn')) byId('userCancelBtn').addEventListener('click', closeUserModal);
if (byId('userForm')) byId('userForm').addEventListener('submit', handleSaveUser);
if (byId('userDialog')) {
  byId('userDialog').addEventListener('click', event => {
    if (event.target === byId('userDialog')) closeUserModal();
  });
}


// Sidebar Navigation Events & Deep-Linking Routing
document.querySelectorAll('[data-page]').forEach(btn => {
  btn.addEventListener('click', () => {
    const page = btn.dataset.page;
    if (page) setActivePage(page, true);
  });
});

window.addEventListener('hashchange', () => {
  const page = getPageFromUrl();
  setActivePage(page, false);
});

window.addEventListener('popstate', () => {
  const page = getPageFromUrl();
  setActivePage(page, false);
});

// Owners Directory CRM Events
if (byId('ownersRefresh')) byId('ownersRefresh').addEventListener('click', () => loadOwners(true));
if (byId('ownersSearchInput')) {
  let timer;
  const searchInput = byId('ownersSearchInput');
  const clearBtn = byId('ownersSearchClear');
  const updateClearState = () => {
    if (clearBtn) clearBtn.hidden = !searchInput.value.trim();
  };
  searchInput.addEventListener('input', () => {
    updateClearState();
    clearTimeout(timer);
    timer = setTimeout(() => loadOwners(true), 300);
  });
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      updateClearState();
      searchInput.focus();
      loadOwners(true);
    });
  }
}
if (byId('ownersRoleFilter')) byId('ownersRoleFilter').addEventListener('change', () => loadOwners(true));
if (byId('ownersSortSelect')) byId('ownersSortSelect').addEventListener('change', () => loadOwners(true));

function initMobileMoreSheet() {
  const btnMore = byId('btnMobileMore');
  const sheet = byId('cmsMobileMoreSheet');
  const backdrop = byId('cmsMobileMoreBackdrop');
  const btnClose = byId('cmsMobileMoreClose');
  const logoutBtn = byId('cmsMobileMoreLogout');

  function openSheet() {
    if (!sheet) return;
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
    if (btnMore) btnMore.setAttribute('aria-expanded', 'true');
  }

  function closeSheet() {
    if (!sheet) return;
    sheet.hidden = true;
    document.body.style.overflow = '';
    if (btnMore) btnMore.setAttribute('aria-expanded', 'false');
  }

  if (btnMore) {
    btnMore.addEventListener('click', () => {
      if (sheet && !sheet.hidden) closeSheet();
      else openSheet();
    });
  }

  if (backdrop) backdrop.addEventListener('click', closeSheet);
  if (btnClose) btnClose.addEventListener('click', closeSheet);

  if (sheet) {
    sheet.querySelectorAll('[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        closeSheet();
      });
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      closeSheet();
      handleLogout();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sheet && !sheet.hidden) {
      closeSheet();
    }
  });
}

initMobileMoreSheet();
bootstrapCms();

