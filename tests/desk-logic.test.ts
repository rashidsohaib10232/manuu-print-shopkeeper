import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadHelpersFromIndexHtml() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const startMarker = 'PURE LOGIC HELPERS (Testable in isolation without DOM)';
  const endMarker = 'APPLICATION STATE';
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx > 0 && endIdx > startIdx, 'Could not locate pure helpers block in index.html');

  const pureBlock = html.slice(startIdx, endIdx);
  const fnStart = pureBlock.indexOf('function isSupabaseConfigured');
  const trailingBanner = pureBlock.lastIndexOf('/* ===');
  assert.ok(fnStart >= 0 && trailingBanner > fnStart, 'Could not locate helper boundaries');
  const cleaned = pureBlock.slice(fnStart, trailingBanner);
  const context = vm.createContext({ URL, Date, Math, Number, String, Array, RegExp });
  vm.runInContext(
    `${cleaned}
    globalThis.__helpers = {
      isSupabaseConfigured,
      safeHttpUrl,
      isValidPin,
      normalizeLocationStatus,
      isJobActive,
      sortJobs,
      formatCountdown,
      formatFileSize,
      formatCost,
      formatDistance,
      formatToken,
      extractSpecs,
      buildRecordJobPrintedPayload,
    };`,
    context
  );
  return context.__helpers as Record<string, (...args: unknown[]) => unknown>;
}

const h = loadHelpersFromIndexHtml();

test('isSupabaseConfigured rejects placeholders and non-http URLs', () => {
  assert.equal(h.isSupabaseConfigured('YOUR_SUPABASE_URL', 'YOUR_SUPABASE_ANON_KEY'), false);
  assert.equal(h.isSupabaseConfigured('javascript:alert(1)', 'anon-key'), false);
  assert.equal(h.isSupabaseConfigured('', 'anon-key'), false);
  assert.equal(h.isSupabaseConfigured('https://abc123.supabase.co', 'eyJhbGciOiJIUzI1NiJ9'), true);
});

test('safeHttpUrl strictly permits only http and https protocols', () => {
  assert.equal(h.safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(h.safeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(h.safeHttpUrl('not a url'), null);
  assert.equal(h.safeHttpUrl('https://abc.supabase.co/storage/v1/object/public/print-files/a.pdf'), 'https://abc.supabase.co/storage/v1/object/public/print-files/a.pdf');
});

test('isValidPin allows exactly 4 numeric digits', () => {
  assert.equal(h.isValidPin('2296'), true);
  assert.equal(h.isValidPin('0000'), true);
  assert.equal(h.isValidPin('123'), false);
  assert.equal(h.isValidPin('12345'), false);
  assert.equal(h.isValidPin('12ab'), false);
});

test('isJobActive hides invisible and expired jobs', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  assert.equal(h.isJobActive({ shop_visible: false, expires_at_shop: '2026-12-30T13:00:00Z' }, now), false);
  assert.equal(h.isJobActive({ shop_visible: true, expires_at_shop: '2026-12-30T11:59:59Z' }, now), false);
  assert.equal(h.isJobActive({ shop_visible: true, expires_at_shop: '2026-12-30T12:00:00Z' }, now), false);
  assert.equal(h.isJobActive({ shop_visible: true, expires_at_shop: '2026-12-30T12:30:00Z' }, now), true);
});

test('sortJobs supports FIFO and Location Priority (FIFO within each group)', () => {
  const jobs = [
    { id: 'r1', location_status: 'NOT_AT_LOCATION', created_at: '2026-12-30T10:00:00Z' },
    { id: 'a2', location_status: 'AT_LOCATION', created_at: '2026-12-30T10:15:00Z' },
    { id: 'u1', location_status: 'UNKNOWN', created_at: '2026-12-30T10:05:00Z' },
    { id: 'a1', location_status: 'AT_LOCATION', created_at: '2026-12-30T10:02:00Z' },
  ];

  const fifo = (h.sortJobs(jobs, 'fifo') as Array<{ id: string }>).map((j) => j.id);
  assert.deepEqual(fifo, ['r1', 'a1', 'u1', 'a2']);

  const loc = (h.sortJobs(jobs, 'location') as Array<{ id: string }>).map((j) => j.id);
  assert.deepEqual(loc, ['a1', 'a2', 'r1', 'u1']);
});

test('formatCountdown, formatFileSize, formatCost, formatDistance, and formatToken format correctly', () => {
  assert.equal(h.formatCountdown(0), '00:00');
  assert.equal(h.formatCountdown(-5000), '00:00');
  assert.equal(h.formatCountdown(65_000), '01:05');
  assert.equal(h.formatCountdown(3_599_100), '60:00');

  assert.equal(h.formatFileSize(512), '512 B');
  assert.equal(h.formatFileSize(2048), '2.0 KB');
  assert.equal(h.formatFileSize(2 * 1024 * 1024), '2.00 MB');

  assert.equal(h.formatCost(40), '₹40');
  assert.equal(h.formatCost(12.5), '₹12.50');

  assert.equal(h.formatDistance(14), '14m');
  assert.equal(h.formatDistance(1460), '1.5km');
  assert.equal(h.formatDistance(null), '');
  assert.equal(h.formatDistance(undefined), '');
  assert.equal(h.formatDistance(''), '');

  assert.equal(h.formatToken({ token_code: 'M-101' }), '#M-101');
  assert.equal(h.formatToken({ token: '#M-202' }), '#M-202');
});

test('extractSpecs handles canonical and alternate schema fields', () => {
  const s1 = h.extractSpecs({
    color_mode: 'COLOR',
    copies: 3,
    page_range: '1-5',
    sides: 'DOUBLE',
    file_type: 'PDF',
    file_name: 'notes.pdf',
  }) as Record<string, unknown>;
  assert.equal(s1.colorLabel, 'Color');
  assert.equal(s1.copiesLabel, '3 copies');
  assert.equal(s1.sidesLabel, 'Double-sided');
  assert.equal(s1.fileTypeLabel, 'PDF');

  const s2 = h.extractSpecs({
    is_color: false,
    copies: 1,
    duplex: false,
    file_name: 'id_card.jpg',
  }) as Record<string, unknown>;
  assert.equal(s2.colorLabel, 'B&W');
  assert.equal(s2.copiesLabel, '1 copy');
  assert.equal(s2.sidesLabel, 'Single-sided');
  assert.equal(s2.fileTypeLabel, 'PHOTO');
});

test('buildRecordJobPrintedPayload calculates page_count * copies and safe cost', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.buildRecordJobPrintedPayload({ id: 'job-1', page_count: 18, copies: 2, estimated_cost: 36 }))),
    { p_job_id: 'job-1', p_total_pages: 36, p_estimated_cost: 36 }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.buildRecordJobPrintedPayload({ id: 'job-2', page_count: 5, copies: 0, total_cost: 12.5 }))),
    { p_job_id: 'job-2', p_total_pages: 5, p_estimated_cost: 12.5 }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.buildRecordJobPrintedPayload({ id: 'job-3', page_count: null, copies: 3, estimated_cost: -10 }))),
    { p_job_id: 'job-3', p_total_pages: 0, p_estimated_cost: 0 }
  );
});

