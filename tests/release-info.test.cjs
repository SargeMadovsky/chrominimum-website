const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../release-info.js'), 'utf8');
const root = 'https://github.com/SargeMadovsky/ChroMinimum/releases';
const baseline = 'v0.0.1-alpha.19';
const published = '2026-12-31T09:41:43Z';
const files = {
  windows: 'setup-x64.exe',
  linux: 'linux-x64.tar.gz',
  macos: 'macos-arm64.tar.gz',
};
const platforms = Object.keys(files);
const tag = n => 'v0.0.1-alpha.' + n;
function asset(platform, version = baseline) {
  const name = 'ChroMinimum-' + version.slice(1) + '-' + files[platform];
  return {name, browser_download_url: root + '/download/' + version + '/' + name, download_count: 1};
}
const label = (platform, version) => (platform === 'macos' ? 'Apple Silicon' : 'x64') + ' · ' + version;
const release = (n, date, list = platforms) => ({
  tag_name: tag(n), published_at: date, prerelease: true, draft: false,
  assets: list.map(p => asset(p, tag(n))),
});
const newer = '2027-01-01T12:00:00Z';

// Read the actual links before running any site script. Also exercise older pages
// that have no verified HTML fallback yet.
function markup(language, usePage) {
  const html = usePage ? fs.readFileSync(path.join(__dirname, '..', language === 'en' ? 'en/index.html' : 'index.html'), 'utf8') : '';
  const version = {textContent: html.match(/id="release-version"[^>]*>([^<]*)</)?.[1] || ''};
  const anchors = [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)];
  function linksFor(attr, platform) {
    return anchors.filter(([,attrs]) => attrs.includes(attr + '="' + platform + '"'))
      .map(([,attrs, text]) => ({
        href: attrs.match(/\bhref="([^"]+)"/)?.[1],
        textContent: text,
        dataset: {releaseDate: attrs.match(/data-release-date="([^"]+)"/)?.[1]},
      }));
  }
  const links = usePage ? linksFor('data-release-download', 'windows') : [{href: '', textContent: ''}];
  const cards = platforms.map(p => {
    const matches = linksFor('data-release-platform', p);
    if (usePage) assert.equal(matches.length, 1, p + ' download card');
    const a = matches[0] || {dataset: {}, href: '', textContent: ''};
    a.dataset.releasePlatform = p;
    a.label = {textContent: a.textContent.match(/<small>([^<]*)<\/small>/)?.[1] || ''};
    a.querySelector = () => a.label;
    return a;
  });
  return {version, links, cards, html};
}

async function simulate(language, {page = true, request = '', failed = false, releases = []} = {}) {
  const data = markup(language, page);
  const pending = {dataset: {pendingRelease: tag(8)}, hidden: false};
  const context = {
    document: {
      documentElement: {lang: language},
      getElementById: id => id === 'release-version' ? data.version : null,
      querySelectorAll: selector => ({
        "[data-release-download='windows']": data.links,
        '[data-release-platform]': data.cards,
        '[data-pending-release]': [pending],
      })[selector] || [],
    },
    window: {location: {search: '?download=' + request, replace(url) { data.redirect = url; }}},
    URLSearchParams,
    fetch: async () => {
      if (failed) throw Error('offline');
      return {ok: true, json: async () => releases};
    },
  };
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  return {...data, pending};
}

function verify(data, versions = {}) {
  const windows = versions.windows || baseline;
  assert.ok(data.version.textContent.includes(windows));
  assert.equal(data.links.length, 2);
  for (const link of data.links) {
    assert.equal(link.href, asset('windows', windows).browser_download_url);
    assert.ok(link.textContent.includes(windows));
  }
  for (const card of data.cards) {
    const p = card.dataset.releasePlatform;
    const v = versions[p] || baseline;
    assert.equal(card.href, asset(p, v).browser_download_url);
    assert.equal(card.label.textContent, label(p, v));
  }
}

for (const language of ['ru', 'en']) {
  const check = (name, fn) => test(language + ': ' + name, fn);
  check('all five HTML downloads work without JavaScript', () => {
    const data = markup(language, true);
    verify(data);
    for (const card of data.cards) assert.equal(card.dataset.releaseDate, published);
    assert.ok(data.html.includes('href="' + root + '/tag/' + baseline + '"'));
    assert.doesNotMatch(data.html, /href="[^"]*\?download=/);
  });
  check('legacy markup still links to the translated release list on failure', async () => {
    const data = await simulate(language, {page: false, failed: true, request: 'windows'});
    assert.match(data.version.textContent, language === 'en' ? /Latest version/ : /Актуальная версия/);
    assert.match(data.links[0].textContent, language === 'en' ? /View all releases/ : /Открыть все релизы/);
    assert.equal(data.redirect, root);
  });
  check('legacy markup selects the latest release for each platform', async () => {
    const releases = [release(7, '2026-10-24T12:00:00Z', ['windows']), release(2, '2026-10-19T12:00:00Z', ['linux', 'macos'])];
    const data = await simulate(language, {page: false, request: 'linux', releases});
    assert.equal(data.links[0].href, asset('windows', tag(7)).browser_download_url);
    assert.match(data.links[0].textContent, language === 'en' ? /Download installer/ : /Скачать установщик/);
    assert.equal(data.cards[1].label.textContent, label('linux', tag(2)));
    assert.equal(data.redirect, asset('linux', tag(2)).browser_download_url);
    assert.equal(data.pending.hidden, false);
    releases.push(release(8, '2026-10-25T12:00:00Z'));
    assert.equal((await simulate(language, {page: false, releases})).pending.hidden, true);
  });
  check('a draft or incomplete response cannot displace a working link', async () => {
    const draft = {...release(20, newer), draft: true};
    const missing = release(21, newer);
    for (const item of missing.assets) delete item.browser_download_url;
    verify(await simulate(language, {releases: [draft, missing, release(22, null)]}));
  });
  for (const request of platforms) {
    check(request + ' keeps its direct link and redirect if the API fails or is stale', async () => {
      for (const opts of [{failed: true}, {releases: []}, {releases: [release(18, '2026-12-30T12:00:00Z')]}]) {
        const data = await simulate(language, {request, ...opts});
        verify(data);
        assert.equal(data.redirect, asset(request).browser_download_url);
      }
    });
    check(request + ' can update independently without selecting a checksum', async () => {
      const next = release(20, newer, [request]);
      next.assets.unshift({name: next.assets[0].name + '.sha256', browser_download_url: 'https://example.test/checksum', download_count: 1});
      for (const releases of [[next], [release(19, published), next]]) {
        const data = await simulate(language, {request, releases});
        verify(data, {[request]: tag(20)});
        assert.equal(data.redirect, asset(request, tag(20)).browser_download_url);
      }
    });
  }
}
