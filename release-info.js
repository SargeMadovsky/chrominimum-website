(() => {
  const english = document.documentElement.lang.toLowerCase().startsWith("en");
  const labels = english ? {
    versionFallback: "Latest version on GitHub", allReleases: "View all releases ↗",
    files: "Versions and files on GitHub ↗", prototype: "early prototype",
    installer: "Download installer", download: "Download", notPublished: "Files not published yet",
  } : {
    versionFallback: "Актуальная версия — на GitHub", allReleases: "Открыть все релизы ↗",
    files: "Версии и файлы на GitHub ↗", prototype: "ранний прототип",
    installer: "Скачать установщик", download: "Скачать", notPublished: "Файлы пока не опубликованы",
  };
  const repository = "SargeMadovsky/ChroMinimum";
  const releasesPage = `https://github.com/${repository}/releases`;
  const version = document.getElementById("release-version");
  const links = document.querySelectorAll("[data-release-download='windows']");
  const platformLinks = document.querySelectorAll("[data-release-platform]");
  const platformFiles = {
    windows: [/-setup-x64\.exe$/i, /-windows-x64\.zip$/i],
    linux: [/-linux-x64\.tar\.gz$/i],
    macos: [/-macos-arm64\.tar\.gz$/i],
  };
  const countPatterns = {
    windows: [/^ChroMinimum-.*-setup-(?:x64|x86|arm64)\.exe$/i, /^ChroMinimum-.*-windows-(?:x64|x86|arm64)\.zip$/i],
    linux: [/^ChroMinimum-.*-linux-(?:x64|x86|arm64)\.tar\.gz$/i],
    macos: [/^ChroMinimum-.*-macos-(?:x64|arm64|universal)\.tar\.gz$/i],
  };
  const statsStatus = document.getElementById("download-stats-status");
  const setCountsUnavailable = () => {
    if (statsStatus) statsStatus.textContent = english
      ? "Download statistics are temporarily unavailable. Please try again later."
      : "Статистика скачиваний временно недоступна. Попробуйте позже.";
  };
  const renderCounts = releases => {
    const totals = { windows: 0, linux: 0, macos: 0 };
    for (const release of releases) {
      if (release.draft || !release.published_at) continue;
      for (const asset of release.assets || []) {
        for (const [platform, patterns] of Object.entries(countPatterns)) {
          if (!patterns.some(pattern => pattern.test(asset.name))) continue;
          if (!Number.isSafeInteger(asset.download_count) || asset.download_count < 0) {
            setCountsUnavailable();
            return;
          }
          totals[platform] += asset.download_count;
        }
      }
    }
    totals.total = totals.windows + totals.linux + totals.macos;
    const format = new Intl.NumberFormat(english ? "en-US" : "ru-RU");
    for (const [platform, count] of Object.entries(totals)) {
      const target = document.getElementById(`download-count-${platform}`);
      if (target) target.textContent = format.format(count);
    }
    if (statsStatus) statsStatus.textContent = english
      ? "All published releases, including prereleases. Updated on page load."
      : "Все опубликованные релизы, включая предварительные. Обновляется при загрузке страницы.";
  };
  const fetchAllReleases = async () => {
    const releases = [];
    for (let page = 1; ; page++) {
      const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error("Invalid releases response");
      releases.push(...batch);
      const link = response.headers?.get("link");
      if (response.headers ? !/rel="next"/.test(link || "") : batch.length < 100) return releases;
    }
  };
  const requestedDownload = new URLSearchParams(window.location.search).get("download");
  const findAsset = (release, platform) => (platformFiles[platform] || [])
    .map(pattern => release.assets.find(asset => pattern.test(asset.name)))
    .find(Boolean);

  const redirectIfRequested = () => {
    if (!Object.hasOwn(platformFiles, requestedDownload)) return;
    const link = Array.from(platformLinks).find(item => item.dataset.releasePlatform === requestedDownload);
    window.location.replace(link?.href || releasesPage);
  };

  const fallbackToReleases = () => {
    version.textContent = labels.versionFallback;
    links.forEach(link => {
      link.href = releasesPage;
      link.textContent = labels.allReleases;
    });
    platformLinks.forEach(link => {
      if (link.dataset.releaseDate) return;
      link.href = releasesPage;
      const label = link.querySelector("small");
      if (label) label.textContent = labels.files;
    });
    redirectIfRequested();
  };

  fetchAllReleases()
    .then(releases => {
      renderCounts(releases);
      const published = releases
        .filter(release => !release.draft && /^v\d+\.\d+\.\d+(?:-|$)/.test(release.tag_name))
        .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
      const downloads = Object.fromEntries(Object.keys(platformFiles).map(platform => {
        const release = published.find(item => findAsset(item, platform));
        return [platform, release ? { release, asset: findAsset(release, platform) } : null];
      }));
      const windows = downloads.windows;
      if (!windows) throw new Error("No published Windows build found");
      const tag = windows.release.tag_name;
      version.textContent = `${tag} · ${labels.prototype}`;
      links.forEach(link => {
        link.href = windows.asset.browser_download_url;
        link.textContent = /-setup-x64\.exe$/i.test(windows.asset.name)
          ? `${labels.installer} ${tag} ↗` : `${labels.download} ${tag} ↗`;
      });
      platformLinks.forEach(link => {
        const download = downloads[link.dataset.releasePlatform];
        // Keep the verified HTML download if GitHub returns older or incomplete data.
        const baseline = link.dataset.releaseDate;
        if (baseline && !(Date.parse(download?.release.published_at) >= Date.parse(baseline))) return;
        link.href = download?.asset.browser_download_url || releasesPage;
        const label = link.querySelector("small");
        if (label) label.textContent = download
          ? `${link.dataset.releasePlatform === "macos" ? "Apple Silicon" : "x64"} · ${download.release.tag_name}`
          : labels.notPublished;
      });
      document.querySelectorAll("[data-pending-release]").forEach(section => {
        if (published.some(release => release.tag_name === section.dataset.pendingRelease)) section.hidden = true;
      });
      redirectIfRequested();
    })
    .catch(() => {
      setCountsUnavailable();
      fallbackToReleases();
    });
})();
