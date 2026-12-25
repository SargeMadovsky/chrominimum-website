const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../release-info.js'), 'utf8');
const asset = (name, download_count) => ({name, download_count, browser_download_url: 'https://example.test/' + name});
const release = (assets, extra = {}) => ({tag_name: 'v0.0.1-alpha.15', published_at: '2026-12-23T13:59:03Z', draft: false, assets, ...extra});
const windows = asset('ChroMinimum-0.0.1-alpha.15-setup-x64.exe', 4);
async function simulate(pages, {language = 'en', failPage = 0} = {}) {
  const nodes = Object.fromEntries(['release-version', 'download-stats-status', 'download-count-total', 'download-count-windows', 'download-count-linux', 'download-count-macos'].map(id => [id, {textContent: '—'}]));
  const requests = [];
  const context = {
    document: {documentElement: {lang: language}, getElementById: id => nodes[id] || null, querySelectorAll: () => []},
    window: {location: {search: '', replace() {}}}, URLSearchParams,
    fetch: async url => {
      requests.push(url);
      const page = Number(new URL(url).searchParams.get('page'));
      if (page === failPage) return {ok: false, status: 403};
      return {ok: true, json: async () => pages[page - 1], headers: {get: () => page < pages.length ? '<https://api.github.com/next>; rel="next"' : null}};
    },
  };
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  return {nodes, requests};
}
for (const language of ['ru', 'en']) {
  test(language + ': sums every browser asset, prereleases and old releases, excluding ancillary files', async () => {
    const data = [release([windows,
      asset('ChroMinimum-0.0.1-alpha.15-linux-x64.tar.gz', 2),
      asset('ChroMinimum-0.0.1-alpha.15-macos-arm64.tar.gz', 3),
      asset('ChroMinimum-0.0.1-alpha.15-linux-x64.tar.gz.sha256', 900),
      asset('cef-engine.zip', 900), asset('core-1-windows-x64.tar.gz', 900),
      asset('chrominimum-source.zip', 900), asset('LICENSE', 900)], {prerelease: true}),
      release([asset('ChroMinimum-0.0.1-alpha.1-windows-x64.zip', 5), asset('ChroMinimum-0.0.1-alpha.1-linux-x64.tar.gz', 6)], {tag_name: 'v0.0.1-alpha.1'}),
      release([asset('ChroMinimum-draft-setup-x64.exe', 999)], {draft: true}),
      release([asset('ChroMinimum-unpublished-setup-x64.exe', 999)], {published_at: null})];
    const {nodes, requests} = await simulate([data], {language});
    assert.equal(nodes['download-count-windows'].textContent, '9');
    assert.equal(nodes['download-count-linux'].textContent, '8');
    assert.equal(nodes['download-count-macos'].textContent, '3');
    assert.equal(nodes['download-count-total'].textContent, '20');
    assert.equal(requests.length, 1);
    assert.match(nodes['download-stats-status'].textContent, language === 'ru' ? /Все опубликованные/ : /All published/);
  });
  test(language + ': failure never displays a partial or invented total', async () => {
    const {nodes} = await simulate([[release([windows])], []], {language, failPage: 2});
    assert.equal(nodes['download-count-total'].textContent, '—');
    assert.equal(nodes['download-count-windows'].textContent, '—');
    assert.match(nodes['download-stats-status'].textContent, language === 'ru' ? /временно недоступна/ : /temporarily unavailable/);
  });
}
test('follows pagination beyond 100 releases and includes the last page', async () => {
  const first = [release([windows]), ...Array.from({length: 99}, (_, i) => release([], {tag_name: 'v0.0.0-alpha.' + i}))];
  const {nodes, requests} = await simulate([first, [release([asset('ChroMinimum-old-macos-arm64.tar.gz', 7)])]]);
  assert.equal(requests.length, 2);
  assert.match(requests[1], /page=2/);
  assert.equal(nodes['download-count-total'].textContent, '11');
});
test('zero downloads is valid; missing and negative counts are not zero', async () => {
  const zero = await simulate([[release([{...windows, download_count: 0}])]]);
  assert.equal(zero.nodes['download-count-total'].textContent, '0');
  for (const download_count of [undefined, -1]) {
    const invalid = await simulate([[release([{...windows, download_count}])]]);
    assert.equal(invalid.nodes['download-count-total'].textContent, '—');
    assert.match(invalid.nodes['download-stats-status'].textContent, /unavailable/);
  }
});
