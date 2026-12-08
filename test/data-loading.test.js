const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { toCardRow, pickCoverImage } = require('../api/_cardRow');

test('toCardRow keeps card fields, slims data_json and keeps only the first valid image', () => {
  const row = {
    property_id: 'BDS-1',
    address: '12 Nguyễn Trãi',
    price_text: '15 triệu',
    price_number: 15000000,
    image_count: 3,
    is_featured: true,
    data_json: {
      raw_text: 'x'.repeat(5000),
      view_count: 12,
      property: { bedrooms: '3 PN', area: '60 m²', dimensions: '4x15', notes: 'dài', legal: 'Sổ hồng' }
    },
    property_images: [
      { position: 3, public_url: 'https://drive.google.com/thumbnail?id=c' },
      { position: 1, public_url: '' },
      { position: 2, public_url: 'https://drive.google.com/thumbnail?id=b' }
    ]
  };
  const card = toCardRow(row);
  assert.equal(card.property_id, 'BDS-1');
  assert.equal(card.price_number, 15000000);
  assert.equal(card.image_count, 3);
  assert.equal(card.is_featured, true);
  assert.deepEqual(card.data_json, { property: { bedrooms: '3 PN', area: '60 m²', dimensions: '4x15' } });
  assert.deepEqual(card.property_images, [{ position: 2, public_url: 'https://drive.google.com/thumbnail?id=b' }]);
  assert.ok(JSON.stringify(card).length < JSON.stringify(row).length / 3);
});

test('toCardRow handles missing data_json and images safely', () => {
  const card = toCardRow({ property_id: 'BDS-2', data_json: null });
  assert.equal(card.data_json, null);
  assert.deepEqual(card.property_images, []);
  assert.deepEqual(pickCoverImage([{ position: 1, public_url: 'hidden:abc' }]), []);
  assert.equal(toCardRow(null), null);
});

test('public listing no longer busts CDN cache and uses responsive card images', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /api\('\/api\/facets\?t='/);
  assert.match(app, /_t:state\.adminUnlocked\?Date\.now\(\):''/);
  assert.match(app, /function cardImageAttrs\(/);
  assert.match(app, /prefetch=1&id=/);
  assert.match(app, /new AbortController\(\)/);
  assert.match(app, /if\(index<2\)\{\s*return `src="\$\{escapeHtml\(src\)\}"\$\{srcset\} fetchpriority="high" decoding="async"`/);
  assert.match(app, /function invalidateClientDataCache\(/);
});

test('two-stage slim query reconstructs slim data_json booleans, views, and card specs without full data_json', () => {
  const {
    normalizeSlimPropertyRow,
    SLIM_PROPERTIES_SELECT
  } = require('../api/properties');

  assert.ok(!SLIM_PROPERTIES_SELECT.split(',').includes('data_json'), 'Stage-1 select must not pull full data_json blob');
  assert.ok(!SLIM_PROPERTIES_SELECT.includes('property_images('), 'Stage-1 select must not pull all nested property_images');

  const normalized = normalizeSlimPropertyRow({
    property_id: 'BDS-SLIM-1',
    address: '101 Thành Thái',
    dj_featured: 'true',
    dj_rented: 'false',
    dj_views: '42',
    dj_beds: '4 PN',
    dj_baths: '',
    dj_area: '52 m²',
    dj_dims: '4x13'
  });

  assert.equal(normalized.dj_featured, undefined);
  assert.equal(normalized.dj_rented, undefined);
  assert.deepEqual(normalized.data_json, {
    is_featured: true,
    view_count: 42,
    property: {
      bedrooms: '4 PN',
      area: '52 m²',
      dimensions: '4x13'
    }
  });

  const card = toCardRow(normalized);
  assert.deepEqual(card.data_json, {
    property: {
      bedrooms: '4 PN',
      area: '52 m²',
      dimensions: '4x13'
    }
  });

  const plain = normalizeSlimPropertyRow({
    property_id: 'BDS-SLIM-2',
    dj_featured: 'false',
    dj_rented: null,
    dj_views: '0',
    dj_beds: null,
    dj_baths: null,
    dj_area: null,
    dj_dims: null
  });
  assert.equal(plain.data_json, null);
});

test('vercel.json preserves Edge Cache-Control headers for /api/* routes', () => {
  const vercelConfig = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8')
  );
  const catchAllRule = (vercelConfig.headers || []).find(r => r.source === '/(.*)');
  assert.ok(catchAllRule, 'Expected global security header rule');
  const catchAllHasCacheControl = (catchAllRule.headers || []).some(
    h => String(h.key || '').toLowerCase() === 'cache-control'
  );
  assert.equal(
    catchAllHasCacheControl,
    false,
    'Global /(.*) rule must not overwrite s-maxage / private Cache-Control headers on /api/* endpoints'
  );
});

test('detail API skips view counting for prefetch requests', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'property.js'), 'utf8');
  assert.match(source, /req\.query\.prefetch === "1"/);
  assert.match(source, /Promise\.all\(\[viewTask, similarTask\]\)/);
});
