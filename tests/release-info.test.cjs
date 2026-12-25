const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../release-info.js'),'utf8');
async function simulate(language,{failed=false,future=false,request='',page=false,latest=[]}={}){
 const version={textContent:''},links=[{href:'',textContent:''}],platforms=['windows','linux','macos'].map(p=>({dataset:{releasePlatform:p},href:'',label:{textContent:''},querySelector(){return this.label;}})),pending={dataset:{pendingRelease:'v0.0.1-alpha.8'},hidden:false};let redirect;
 const releases=[{tag_name:future?'v0.0.1-alpha.8':'v0.0.1-alpha.7',published_at:'2026-10-24T12:00:00Z',draft:false,assets:[{name:'ChroMinimum-setup-x64.exe',browser_download_url:'https://example.test/windows.exe'}]},{tag_name:'v0.0.1-alpha.2',published_at:'2026-10-19T12:00:00Z',draft:false,assets:[{name:'CM-linux-x64.tar.gz',browser_download_url:'https://example.test/linux.tar.gz'},{name:'CM-macos-arm64.tar.gz',browser_download_url:'https://example.test/macos.tar.gz'}]}];
 if (page) {
   const html=fs.readFileSync(path.join(__dirname,language==='en'?'../en/index.html':'../index.html'),'utf8');
   for (const link of platforms.slice(1)) {
     const match=html.match(new RegExp('data-release-platform="'+link.dataset.releasePlatform+'" data-release-date="([^"]+)" href="([^"]+)"><strong>[^<]+</strong><small>([^<]+)</small>'));
     assert.ok(match, 'missing static download for '+link.dataset.releasePlatform);
     [,link.dataset.releaseDate,link.href,link.label.textContent]=match;
   }
 }
 releases.push(...latest);
 const context={document:{documentElement:{lang:language},getElementById(id){return id === "release-version" ? version : null;},querySelectorAll(selector){return selector.includes('data-release-download')?links:selector==='[data-release-platform]'?platforms:[pending];}},window:{location:{search:request?'?download='+request:'',replace(url){redirect=url;}}},URLSearchParams,fetch:async()=>{if(failed)throw Error('offline');return {ok:true,json:async()=>releases};}};
 vm.runInNewContext(script,context);await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));return {version,links,platforms,pending,redirect};
}
for(const language of ['ru','en']){
 test(language+': correct platform versions and installer labels',async()=>{const r=await simulate(language);assert.equal(r.links[0].href,'https://example.test/windows.exe');assert.match(r.links[0].textContent,language==='en'?/Download installer/:/Скачать установщик/);assert.match(r.platforms[1].label.textContent,/alpha.2/);assert.equal(r.pending.hidden,false);});
 test(language+': future published candidate hides preparation section',async()=>{assert.equal((await simulate(language,{future:true})).pending.hidden,true);});
 test(language+': failure uses translated safe release-page fallback',async()=>{const r=await simulate(language,{failed:true,request:'windows'});assert.match(r.version.textContent,language==='en'?/Latest version/:/Актуальная версия/);assert.match(r.links[0].textContent,language==='en'?/View all releases/:/Открыть все релизы/);assert.equal(r.redirect,'https://github.com/SargeMadovsky/ChroMinimum/releases');});
 test(language+': download redirect selects requested platform',async()=>{assert.equal((await simulate(language,{request:'linux'})).redirect,'https://example.test/linux.tar.gz');});
}

for (const language of ['ru','en']) {
  for (const [platform, suffix, arch, index] of [
    ['linux','linux-x64','x64',1],
    ['macos','macos-arm64','Apple Silicon',2],
  ]) {
    const asset = n => {
      const v = '0.0.1-alpha.' + n;
      const name = 'ChroMinimum-' + v + '-' + suffix + '.tar.gz';
      return {name, browser_download_url:'https://github.com/SargeMadovsky/ChroMinimum/releases/download/v'+v+'/'+name};
    };
    const archive = asset(15);
    const expected = arch + ' · v0.0.1-alpha.15';
    test(language+' '+platform+': verified HTML archive survives API failure and stale data', async () => {
      for (const failed of [true,false]) {
        const r = await simulate(language, {page:true, request:platform, failed});
        assert.equal(r.platforms[index].href, archive.browser_download_url);
        assert.equal(r.platforms[index].label.textContent, expected);
        assert.equal(r.redirect, archive.browser_download_url);
      }
    });
    test(language+' '+platform+': a newer Windows-only release keeps alpha.15 and ignores checksums', async () => {
      const latest = [
        {tag_name:'v0.0.1-alpha.16',published_at:'2026-12-26T10:00:00Z',assets:[{name:'CM-setup-x64.exe',browser_download_url:'https://example.test/new.exe'}]},
        {tag_name:'v0.0.1-alpha.15',published_at:'2026-12-23T13:59:03Z',assets:[{name:archive.name+'.sha256',browser_download_url:'https://example.test/checksum'},archive]},
      ];
      const r = await simulate(language, {page:true, request:platform, latest});
      assert.equal(r.platforms[0].href, 'https://example.test/new.exe');
      assert.equal(r.platforms[index].label.textContent, expected);
      assert.equal(r.redirect, archive.browser_download_url);
    });
    test(language+' '+platform+': a newer platform archive updates both link and redirect', async () => {
      const latest = [{tag_name:'v0.0.1-alpha.17',published_at:'2026-12-27T10:00:00Z',assets:[asset(17)]}];
      const r = await simulate(language, {page:true, request:platform, latest});
      assert.equal(r.platforms[index].label.textContent, arch + ' · v0.0.1-alpha.17');
      assert.equal(r.platforms[index].href, asset(17).browser_download_url);
      assert.equal(r.redirect, asset(17).browser_download_url);
    });
  }
}
