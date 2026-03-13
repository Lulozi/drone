/* ================================================================
 *  DroneVideoStream — 无人机巡航视频自适应播放引擎
 *
 *  核心能力：
 *  1. ABR (Adaptive Bitrate) — 根据网速 / 缓冲健康度自动升降画质
 *  2. 双 <video> 交叉淡入淡出 — 画质切换零卡顿、用户无感
 *  3. Cache API — 已播放过的视频下次从浏览器缓存秒开
 *  4. 本地视频优先、CDN 远程回退
 *  5. HLS 实时流兼容（实时流不参与 ABR，由 hls.js 自管理）
 * ================================================================ */
(() => {
  /* ---------- 常量 ---------- */
  const CACHE_NAME = 'drone-video-cache-v1';

  /** ABR 调参（仅对 MP4 profile 生效） */
  const ABR = Object.freeze({
    CHECK_MS: 2000,              // 检测间隔
    UPGRADE_BUFFER_S: 6,         // 缓冲 > 此值才考虑升级
    UPGRADE_HOLD_MS: 16000,      // 缓冲需持续健康此时长才真正升级
    DOWNGRADE_BUFFER_S: 2,       // 缓冲 < 此值立即降级
    DOWNGRADE_CONFIRM_TICKS: 2,  // 连续低缓冲判定次数（避免瞬时波动误降级）
    PROTECTED_DOWNGRADE_BUFFER_S: 0.9, // 高清/标清保护阈值（流畅时不轻易降级）
    PROTECTED_KEEP_BUFFER_S: 1.4, // 高清/标清稳定播放保护缓冲
    STALL_WINDOW_MS: 30000,      // 统计卡顿的滑动窗口
    STALL_DOWNGRADE_N: 2,        // 窗口内卡顿 >= 此数即降级
    DOWNGRADE_SWITCH_GAP_MS: 1500, // 降级最小切换间隔（更快止损）
    STALL_EMERGENCY_COOLDOWN_MS: 1200, // waiting 触发紧急降级冷却
    STALL_EMERGENCY_BUFFER_S: 0.45, // waiting 紧急降级仅在极低缓冲触发
    UPGRADE_PROTECT_MS: 9000,    // 升级后保护期：尽量避免马上回退
    COOLDOWN_MS: 12000,          // 两次切换最小间隔
    STARTUP_BW_FACTOR: 1.45,     // 启动阶段带宽安全系数
    UPGRADE_BW_FACTOR: 1.35,     // 升级阶段带宽安全系数
    PROBE_BYTES: 384 * 1024,     // 服务端速率探测读取字节数
    SERVER_REPROBE_MS: 30000,    // 服务端速率重探测间隔
    CROSSFADE_MS: 600,           // 交叉淡入淡出持续时间
    STANDBY_TIMEOUT_MS: 8000,    // 备用视频加载超时
  });

  /* ---------- 默认配置 ---------- */
  const DEFAULT_CONFIG = {
    startupTimeoutMs: 9000,
    retryDelayMs: 500,
    loop: true,
    realtime: {
      enabled: false,
      label: '实时画面',
      hlsUrl: '',
      mp4Url: '',
    },
    profiles: [
      {
        id: 'high',
        label: '高清巡航',
        type: 'mp4',
        url: 'videos/drone-patrol-1080p.mp4',
        remoteUrl: 'https://videos.pexels.com/video-files/3683883/3683883-hd_1920_1080_30fps.mp4',
        bandwidthKbps: 2600,
      },
      {
        id: 'medium',
        label: '标清巡航',
        type: 'mp4',
        url: 'videos/drone-patrol-720p.mp4',
        remoteUrl: 'https://videos.pexels.com/video-files/3683883/3683883-hd_1280_720_30fps.mp4',
        bandwidthKbps: 1400,
      },
      {
        id: 'low',
        label: '流畅巡航',
        type: 'mp4',
        url: 'videos/drone-patrol-360p.mp4',
        remoteUrl: 'https://videos.pexels.com/video-files/3683883/3683883-sd_640_360_30fps.mp4',
        bandwidthKbps: 700,
      },
    ],
  };

  /* ---------- 内部状态 ---------- */
  const state = {
    /* 双 video 元素 */
    activeEl: null,          // 当前正在播放的 <video>
    standbyEl: null,         // 预备切换用的 <video>
    containerEl: null,       // .video-feed 容器

    /* UI 元素 */
    loadingEl: null,
    loadingTextEl: null,
    qualityBadgeEl: null,

    /* 回调 */
    toast: null,
    apiBaseUrlGetter: null,

    /* HLS */
    hlsInstance: null,

    /* 生命周期 */
    initialized: false,
    paused: false,
    isRealtime: false,

    /* ABR */
    currentConfig: null,
    profiles: [],            // 按带宽从高到低排列
    currentProfileIdx: -1,
    stallTimestamps: [],
    lastSwitchTime: 0,
    abrTimer: null,
    abrTickRunning: false,
    upgradeHoldStart: 0,
    switching: false,
    estimatedServerKbps: Infinity,
    lastServerProbeAt: 0,
    cacheTasks: {},
    lastEmergencyDowngradeAt: 0,
    cacheUpgradeRunning: false,
    cacheUpgradeAborted: false,
    scheduledUpgradeTimer: null,
    lastSwitchDirection: '',
    upgradeProtectUntil: 0,
    lowBufferTicks: 0,

    /* 网络监听 */
    onNetworkChange: null,
    boundStallHandler: null,
  };

  /* ================================================================
   *  工具函数
   * ================================================================ */

  function toStr(v, fb) {
    if (typeof v !== 'string') return fb || '';
    const t = v.trim();
    return t || (fb || '');
  }

  function toPosNum(v, fb) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fb;
  }

  function normalizeProfile(p, i) {
    if (!p || typeof p !== 'object') return null;
    const url = toStr(p.url);
    if (!url) return null;
    return {
      id: toStr(p.id, 'profile-' + (i + 1)),
      label: toStr(p.label, '巡航源 ' + (i + 1)),
      type: toStr(p.type, 'mp4').toLowerCase() === 'hls' ? 'hls' : 'mp4',
      url: url,
      remoteUrl: toStr(p.remoteUrl),
      bandwidthKbps: toPosNum(p.bandwidthKbps, 1200),
    };
  }

  function normalizeConfig(raw) {
    var s = raw && typeof raw === 'object' ? raw : {};
    var rt = s.realtime && typeof s.realtime === 'object' ? s.realtime : {};
    var profs = Array.isArray(s.profiles)
      ? s.profiles.map(normalizeProfile).filter(Boolean)
      : [];
    return {
      startupTimeoutMs: toPosNum(s.startupTimeoutMs, DEFAULT_CONFIG.startupTimeoutMs),
      retryDelayMs: toPosNum(s.retryDelayMs, DEFAULT_CONFIG.retryDelayMs),
      loop: s.loop !== false,
      realtime: {
        enabled: Boolean(rt.enabled),
        label: toStr(rt.label, DEFAULT_CONFIG.realtime.label),
        hlsUrl: toStr(rt.hlsUrl),
        mp4Url: toStr(rt.mp4Url),
      },
      profiles: profs.length
        ? profs
        : DEFAULT_CONFIG.profiles.map(function (item, idx) { return normalizeProfile(item, idx); }).filter(Boolean),
    };
  }

  /* ================================================================
   *  网络感知
   * ================================================================ */

  function getConnectionInfo() {
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
    var effectiveType = c ? (c.effectiveType || '') : '';
    var saveData = Boolean(c && c.saveData);
    var downlink = Number(c && c.downlink);
    var lowBandwidth = saveData
      || ['slow-2g', '2g', '3g'].indexOf(effectiveType) !== -1
      || (Number.isFinite(downlink) && downlink > 0 && downlink < 1.4);
    return { lowBandwidth: lowBandwidth, effectiveType: effectiveType, saveData: saveData, downlink: downlink };
  }

  /** 返回估计下行带宽(kbps)，未知时返回 Infinity */
  function getEstimatedBwKbps() {
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (c && typeof c.downlink === 'number' && c.downlink > 0) {
      return c.downlink * 1000;
    }
    return Infinity;
  }

  /**
   * 开发模式下将本地相对视频路径重写为 Express 后端绝对 URL。
   * Express 原生支持 Range 请求，Python http.server 不支持。
   * 生产（nginx :80/:443）使用相对路径，不做重写。
   */
  var _devVideoOrigin = (function () {
    var p = location.port;
    if (!p || p === '80' || p === '443') return null; // 生产，无需重写
    return 'http://' + location.hostname + ':8790';
  }());

  function resolveVideoUrl(url) {
    if (!url) return url;
    if (!_devVideoOrigin) return url;               // 生产模式，原样返回
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('//')) return url; // 已是绝对 URL
    // 相对路径（如 videos/drone-patrol-1080p.mp4）→ 指向 Express 后端
    return _devVideoOrigin + '/' + url.replace(/^\/+/, '');
  }

  function getProfileUrls(profile) {
    var urls = [];
    if (profile && profile.url) urls.push(resolveVideoUrl(profile.url));
    if (profile && profile.remoteUrl && profile.remoteUrl !== profile.url) urls.push(profile.remoteUrl);
    return urls;
  }

  /**
   * 判断是否为本地 / 同源 URL。
   * 相对路径、同协议+主机的绝对 URL 视为本地，不需要探测带宽。
   */
  function isLocalUrl(url) {
    if (!url) return true;
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('//')) {
      return true;
    }
    try {
      var parsed = new URL(url, location.href);
      // 同主机名（无论端口）均视为本地——包括 :8790 Express 后端
      return parsed.hostname === location.hostname;
    } catch (_e) {
      return false;
    }
  }

  /**
   * 对远程 URL 做流量探测，返回估算吞吐 kbps。
   * 本地 / 同源 URL 返回 null（调用方当作无限带宽处理）。
   * 使用 AbortController 干净中止，避免服务器端 ConnectionReset。
   */
  async function probeUrlThroughputKbps(url) {
    if (isLocalUrl(url)) return null;

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var signal = controller ? controller.signal : undefined;
    var startedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    var received = 0;

    try {
      var res = await fetch(url, {
        method: 'GET',
        signal: signal,
        headers: {
          Range: 'bytes=0-' + (ABR.PROBE_BYTES - 1),
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      });

      if (!res.ok && res.status !== 206) {
        return null;
      }

      if (!res.body || typeof res.body.getReader !== 'function') {
        var blob = await res.blob();
        var elapsed1 = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt) / 1000;
        var bytes1 = Math.min(blob.size || 0, ABR.PROBE_BYTES);
        if (elapsed1 <= 0 || bytes1 <= 0) return null;
        return (bytes1 * 8 / 1000) / elapsed1;
      }

      var reader = res.body.getReader();
      try {
        while (received < ABR.PROBE_BYTES) {
          var chunk = await reader.read();
          if (!chunk || chunk.done) break;
          received += (chunk.value ? chunk.value.byteLength : 0);
        }
      } finally {
        /* AbortController 中止连接比 reader.cancel() 更干净：
           服务器收到 RST/FIN 而非半开连接 */
        if (controller) controller.abort();
      }
    } catch (e) {
      /* AbortError 是预期行为，其余静默忽略 */
      if (!e || e.name !== 'AbortError') return null;
    }

    var elapsed = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt) / 1000;
    if (elapsed <= 0 || received <= 0) return null;
    return (received * 8 / 1000) / elapsed;
  }

  /**
   * 遍历 profiles 的 remoteUrl（本地 URL 跳过），找到第一个能探测的远程 URL。
   * 全部为本地时直接返回 Infinity（不阻塞启动）。
   */
  async function estimateServerThroughputKbps(sortedProfiles, hintIndex) {
    if (!Array.isArray(sortedProfiles) || !sortedProfiles.length) return Infinity;

    /* 只对远程 CDN URL 探测；本地 / 同源 URL 无需探测 */
    var remoteUrls = [];
    var order = [];
    if (Number.isInteger(hintIndex) && hintIndex >= 0 && hintIndex < sortedProfiles.length) {
      order.push(hintIndex);
      if (hintIndex + 1 < sortedProfiles.length) order.push(hintIndex + 1);
      if (hintIndex - 1 >= 0) order.push(hintIndex - 1);
    }
    for (var i = 0; i < sortedProfiles.length; i++) {
      if (order.indexOf(i) === -1) order.push(i);
    }

    for (var oi = 0; oi < order.length; oi++) {
      var p = sortedProfiles[order[oi]];
      /* 优先用 remoteUrl 探测，避免与本地播放请求冲突 */
      var candidateUrls = [];
      if (p.remoteUrl && !isLocalUrl(p.remoteUrl)) candidateUrls.push(p.remoteUrl);
      if (!isLocalUrl(p.url)) candidateUrls.push(p.url);

      for (var ui = 0; ui < candidateUrls.length; ui++) {
        var kbps = await probeUrlThroughputKbps(candidateUrls[ui]);
        if (Number.isFinite(kbps) && kbps > 0) {
          return kbps;
        }
      }
    }

    /* 所有可用 URL 均为本地 → 假设带宽充足 */
    return Infinity;
  }

  function chooseInitialProfileIndex(sortedProfiles, networkInfo, serverKbps) {
    if (!Array.isArray(sortedProfiles) || !sortedProfiles.length) return -1;

    // 画质优先策略：默认先尝试最高画质，只有明确省流模式才从最低档起步。
    if (networkInfo && networkInfo.saveData) {
      return sortedProfiles.length - 1;
    }
    return 0;
  }

  /** 测算 <video> 的 "缓冲领先秒数" */
  function measureBufferAhead(el) {
    if (!el || el.readyState < 1) return 0;
    var buf = el.buffered;
    var cur = el.currentTime;
    for (var i = 0; i < buf.length; i++) {
      if (buf.start(i) <= cur + 0.5 && cur <= buf.end(i)) {
        return buf.end(i) - cur;
      }
    }
    return 0;
  }

  function isProtectedQualityIndex(index) {
    // 0=高清, 1=标清
    return index === 0 || index === 1;
  }

  function getDowngradeBufferThreshold(index) {
    return isProtectedQualityIndex(index)
      ? ABR.PROTECTED_DOWNGRADE_BUFFER_S
      : ABR.DOWNGRADE_BUFFER_S;
  }

  function getDowngradeConfirmTicks(index) {
    // 高清/标清需要更严格确认次数，避免“可流畅播放却降级”
    return isProtectedQualityIndex(index)
      ? ABR.DOWNGRADE_CONFIRM_TICKS + 1
      : ABR.DOWNGRADE_CONFIRM_TICKS;
  }

  /* ================================================================
   *  UI 更新
   * ================================================================ */

  function setLoadingState(text, opts) {
    if (!state.loadingEl || !state.loadingTextEl) return;
    var o = opts || {};
    var visible = o.visible !== false;
    state.loadingTextEl.textContent = text;
    state.loadingEl.classList.toggle('video-loading-state--hidden', !visible);
    state.loadingEl.classList.toggle('video-loading-state--error', Boolean(o.error));
  }

  function setQualityBadge(text) {
    if (state.qualityBadgeEl) state.qualityBadgeEl.textContent = text;
  }

  /** 取消尚未启动的定时升级 */
  function cancelScheduledUpgrade() {
    if (state.scheduledUpgradeTimer) {
      clearTimeout(state.scheduledUpgradeTimer);
      state.scheduledUpgradeTimer = null;
    }
  }

  /** 中断正在运行的缓存升级流程 */
  function abortCacheUpgrade() {
    state.cacheUpgradeAborted = true;
    cancelScheduledUpgrade();
  }

  /**
   * 计划一次逐级画质升级。
   * @param {number} [delayMs=0] - 延迟毫秒数（降级后适当延迟再重试升级）
   */
  function scheduleProgressiveUpgrade(delayMs) {
    if (!state.initialized || state.paused || state.isRealtime) return;
    if (!Array.isArray(state.profiles) || state.currentProfileIdx <= 0) return;
    cancelScheduledUpgrade();
    var delay = typeof delayMs === 'number' && delayMs > 0 ? delayMs : 0;
    state.scheduledUpgradeTimer = setTimeout(function () {
      state.scheduledUpgradeTimer = null;
      runProgressiveCacheUpgrade();
    }, delay);
  }

  /* ================================================================
   *  Cache API
   * ================================================================ */

  function isCacheAvailable() {
    return typeof caches !== 'undefined' && typeof caches.open === 'function'
      && location.protocol !== 'file:';
  }

  async function getCachedVideoUrl(url) {
    if (!isCacheAvailable()) return null;
    try {
      var cache = await caches.open(CACHE_NAME);
      var match = await cache.match(url);
      if (match && match.ok) {
        return URL.createObjectURL(await match.blob());
      }
    } catch (e) {
      console.warn('[视频缓存] 读取失败:', e.message);
    }
    return null;
  }

  async function isVideoCached(url) {
    if (!isCacheAvailable()) return false;
    try {
      var cache = await caches.open(CACHE_NAME);
      var hit = await cache.match(url);
      return Boolean(hit && hit.ok);
    } catch (_e) {
      return false;
    }
  }

  async function prioritizeCachedUrls(urls) {
    if (!Array.isArray(urls) || !urls.length) return [];

    var uniqueUrls = [];
    for (var i = 0; i < urls.length; i++) {
      if (urls[i] && uniqueUrls.indexOf(urls[i]) === -1) {
        uniqueUrls.push(urls[i]);
      }
    }

    if (uniqueUrls.length <= 1 || !isCacheAvailable()) {
      return uniqueUrls;
    }

    try {
      var cache = await caches.open(CACHE_NAME);
      var cachedFirst = [];
      var notCached = [];

      for (var j = 0; j < uniqueUrls.length; j++) {
        var url = uniqueUrls[j];
        var hit = await cache.match(url);
        if (hit && hit.ok) {
          cachedFirst.push(url);
        } else {
          notCached.push(url);
        }
      }

      return cachedFirst.concat(notCached);
    } catch (_e) {
      return uniqueUrls;
    }
  }

  async function cacheVideoInBackground(url) {
    if (!isCacheAvailable() || !url) return false;
    if (state.cacheTasks[url]) {
      return state.cacheTasks[url];
    }

    state.cacheTasks[url] = (async function () {
      try {
        var cache = await caches.open(CACHE_NAME);
        if (await cache.match(url)) {
          if (!state.cacheUpgradeRunning) scheduleProgressiveUpgrade();
          return true;
        }

        var res = await fetch(url, {
          mode: 'cors',
          credentials: 'same-origin',
          cache: 'no-store',
        });

        if (res.ok && (res.headers.get('content-type') || '').indexOf('video') !== -1) {
          await cache.put(url, res);
          console.info('[视频缓存] 已缓存:', url);
          if (!state.cacheUpgradeRunning) scheduleProgressiveUpgrade();
          return true;
        }
      } catch (e) {
        console.warn('[视频缓存] 后台缓存失败:', e.message);
      } finally {
        delete state.cacheTasks[url];
      }
      return false;
    })();

    return state.cacheTasks[url];
  }

  async function ensureProfileCached(profileIndex) {
    if (!isCacheAvailable()) {
      return true;
    }

    if (!Array.isArray(state.profiles) || profileIndex < 0 || profileIndex >= state.profiles.length) {
      return false;
    }

    var profile = state.profiles[profileIndex];
    var urls = await prioritizeCachedUrls(getProfileUrls(profile));
    if (!urls.length) return false;

    for (var i = 0; i < urls.length; i++) {
      if (await isVideoCached(urls[i])) {
        return true;
      }
    }

    for (var j = 0; j < urls.length; j++) {
      var ok = await cacheVideoInBackground(urls[j]);
      if (ok || await isVideoCached(urls[j])) {
        return true;
      }
    }

    return false;
  }

  function prewarmLowerProfile() {
    var idx = state.currentProfileIdx;
    var downIdx = idx + 1;
    if (downIdx >= 0 && downIdx < state.profiles.length) {
      ensureProfileCached(downIdx);
    }
  }

  async function syncStandbyTime(standbyEl, activeEl) {
    if (!standbyEl || !activeEl) return;

    var activeTime = Number(activeEl.currentTime);
    if (!Number.isFinite(activeTime) || activeTime <= 0) return;

    var dur = Number(standbyEl.duration);
    var targetTime = activeTime;
    if (Number.isFinite(dur) && dur > 0.2) {
      targetTime = Math.min(activeTime, Math.max(dur - 0.1, 0));
    }

    try {
      if (typeof standbyEl.fastSeek === 'function') {
        standbyEl.fastSeek(targetTime);
      } else {
        standbyEl.currentTime = targetTime;
      }
    } catch (_e) {
      return;
    }

    await new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(cleanup, 700);

      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        standbyEl.removeEventListener('seeked', onSeeked);
        standbyEl.removeEventListener('error', onError);
        resolve();
      }

      function onSeeked() { cleanup(); }
      function onError() { cleanup(); }

      standbyEl.addEventListener('seeked', onSeeked, { once: true });
      standbyEl.addEventListener('error', onError, { once: true });

      if (Math.abs((Number(standbyEl.currentTime) || 0) - targetTime) < 0.05) {
        cleanup();
      }
    });
  }

  async function runProgressiveCacheUpgrade() {
    if (state.cacheUpgradeRunning || state.isRealtime || state.paused) return;
    if (!Array.isArray(state.profiles) || !state.profiles.length) return;
    if (state.currentProfileIdx <= 0) return;

    state.cacheUpgradeRunning = true;
    state.cacheUpgradeAborted = false;
    try {
      var attemptsPerTarget = {};

      /* 静默缓存当前画质，不修改 badge */
      var currentIdx = state.currentProfileIdx;
      if (currentIdx >= 0 && currentIdx < state.profiles.length) {
        await ensureProfileCached(currentIdx);
      }
      if (state.cacheUpgradeAborted) return;

      while (!state.paused && !state.isRealtime && !state.cacheUpgradeAborted && state.currentProfileIdx > 0) {
        var targetIdx = state.currentProfileIdx - 1;
        var targetProfile = state.profiles[targetIdx];

        /* 后台缓存——不改 badge，避免"正在加载高清巡航..."卡死 */
        var ready = await ensureProfileCached(targetIdx);
        if (state.cacheUpgradeAborted) return;
        if (!ready) break;

        /* 真正切换瞬间才短暂提示 */
        setQualityBadge('正在升级至' + targetProfile.label + '...');
        await seamlessSwitchTo(targetIdx, { silentToast: true, reason: 'cache-upgrade' });
        if (state.cacheUpgradeAborted) return;

        if (state.currentProfileIdx !== targetIdx) {
          var attemptKey = String(targetIdx);
          attemptsPerTarget[attemptKey] = (attemptsPerTarget[attemptKey] || 0) + 1;
          if (attemptsPerTarget[attemptKey] >= 3) {
            break;
          }
          await new Promise(function (r) { setTimeout(r, ABR.CHECK_MS); });
          continue;
        }
      }

      /* 循环结束后始终恢复为当前画质名称 */
      var finalProfile = state.profiles[state.currentProfileIdx];
      if (finalProfile) setQualityBadge(finalProfile.label);
    } finally {
      state.cacheUpgradeRunning = false;
      state.cacheUpgradeAborted = false;
    }
  }

  /* ================================================================
   *  HLS
   * ================================================================ */

  function destroyHls() {
    if (state.hlsInstance) {
      state.hlsInstance.destroy();
      state.hlsInstance = null;
    }
  }

  /* ================================================================
   *  视频元素操作
   * ================================================================ */

  function resetVideoEl(el) {
    if (!el) return;
    el.pause();
    el.removeAttribute('src');
    el.load();
  }

  function tryAutoPlay(el) {
    if (!el) return Promise.resolve();
    var p = el.play();
    return (p && typeof p.then === 'function') ? p.catch(function () {}) : Promise.resolve();
  }

  /** 动态创建备用 <video> 元素 */
  function createStandbyEl() {
    var el = document.createElement('video');
    el.className = 'video-feed__img video-feed__img--standby';
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }

  /* ================================================================
   *  初始视频加载（首次启动 + 回退链）
   * ================================================================ */

  /**
   * 将 MP4 源加载到指定 <video>，返回 Promise。
   * 自动尝试 Cache API 缓存。
   */
  function loadMp4Source(el, url, config) {
    return new Promise(function (resolve, reject) {
      if (!el) { reject(new Error('no element')); return; }
      destroyHls();
      resetVideoEl(el);
      el.loop = config.loop;
      el.muted = true;
      el.autoplay = true;
      el.playsInline = true;

      var done = false;
      var timer = setTimeout(function () { cleanup(); reject(new Error('timeout')); }, config.startupTimeoutMs);
      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener('playing', onPlay);
        el.removeEventListener('error', onErr);
      }
      function onPlay() { cleanup(); resolve(); }
      function onErr() { cleanup(); reject(new Error('media error')); }
      el.addEventListener('playing', onPlay, { once: true });
      el.addEventListener('error', onErr, { once: true });

      (async function () {
        var cached = await getCachedVideoUrl(url);
        if (cached) {
          console.info('[视频缓存] 命中缓存:', url);
          el.src = cached;
        } else {
          el.src = url;
        }
        el.load();
        tryAutoPlay(el);
      })();
    });
  }

  /** 加载 HLS 源到指定 <video> */
  function loadHlsSource(el, hlsUrl, config) {
    return new Promise(function (resolve, reject) {
      if (!el) { reject(new Error('no element')); return; }
      destroyHls();
      resetVideoEl(el);
      el.loop = config.loop;
      el.muted = true;
      el.autoplay = true;
      el.playsInline = true;

      var done = false;
      var timer = setTimeout(function () { cleanup(); reject(new Error('hls timeout')); }, config.startupTimeoutMs);
      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        el.removeEventListener('playing', onPlay);
        el.removeEventListener('error', onErr);
      }
      function onPlay() { cleanup(); resolve(); }
      function onErr() { cleanup(); reject(new Error('hls error')); }
      el.addEventListener('playing', onPlay, { once: true });
      el.addEventListener('error', onErr, { once: true });

      if (window.Hls && typeof window.Hls.isSupported === 'function' && window.Hls.isSupported()) {
        var hls = new window.Hls({
          maxBufferLength: 10,
          maxMaxBufferLength: 20,
          backBufferLength: 10,
          lowLatencyMode: true,
        });
        state.hlsInstance = hls;
        hls.loadSource(hlsUrl);
        hls.attachMedia(el);
        hls.on(window.Hls.Events.MANIFEST_PARSED, function () { tryAutoPlay(el); });
        hls.on(window.Hls.Events.ERROR, function (_e, d) {
          if (d && d.fatal) { cleanup(); reject(new Error('hls fatal: ' + (d.type || 'unknown'))); }
        });
        return;
      }

      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = hlsUrl;
        el.load();
        tryAutoPlay(el);
        return;
      }

      cleanup();
      reject(new Error('hls unsupported'));
    });
  }

  async function loadStandbyFromProfile(standbyEl, profile, config) {
    var urls = await prioritizeCachedUrls(getProfileUrls(profile));
    if (!urls.length) {
      throw new Error('no source url');
    }

    for (var i = 0; i < urls.length; i++) {
      var sourceUrl = urls[i];
      var cached = await getCachedVideoUrl(sourceUrl);
      standbyEl.src = cached || sourceUrl;
      standbyEl.loop = config ? config.loop !== false : true;
      standbyEl.muted = true;
      standbyEl.preload = 'auto';

      try {
        await new Promise(function (resolve, reject) {
          var t = setTimeout(function () { off(); reject(new Error('standby timeout')); }, ABR.STANDBY_TIMEOUT_MS);
          function off() {
            clearTimeout(t);
            standbyEl.removeEventListener('canplay', ok);
            standbyEl.removeEventListener('error', fail);
          }
          function ok() { off(); resolve(); }
          function fail() { off(); reject(new Error('standby error')); }
          standbyEl.addEventListener('canplay', ok, { once: true });
          standbyEl.addEventListener('error', fail, { once: true });
          standbyEl.load();
        });

        return { selectedUrl: sourceUrl, fromCache: Boolean(cached) };
      } catch (_err) {
        standbyEl.pause();
        standbyEl.removeAttribute('src');
        standbyEl.load();
      }
    }

    throw new Error('all standby sources failed');
  }

  /* ================================================================
   *  无缝画质切换（双 video 交叉淡入淡出）
   * ================================================================ */

  async function seamlessSwitchTo(targetIdx, options) {
    var opts = options || {};
    if (state.switching || targetIdx === state.currentProfileIdx) return;
    if (targetIdx < 0 || targetIdx >= state.profiles.length) return;

    var activeEl = state.activeEl;
    var standbyEl = state.standbyEl;
    if (!activeEl || !standbyEl || !state.containerEl) return;

    state.switching = true;
    var target = state.profiles[targetIdx];
    var direction = targetIdx < state.currentProfileIdx ? '升级' : '降级';
    var selectedUrl = resolveVideoUrl(target.url);

    try {
      /* 1. 将目标画质载入备用 <video> */
      var standbyLoaded = await loadStandbyFromProfile(standbyEl, target, state.currentConfig);
      selectedUrl = standbyLoaded.selectedUrl;

      /* 2. 精确同步播放时间 */
      await syncStandbyTime(standbyEl, activeEl);
      await standbyEl.play().catch(function () {});

      /* 3. CSS 交叉淡入淡出：备用 → 可见，活跃 → 隐藏 */
      standbyEl.classList.remove('video-feed__img--standby');
      standbyEl.classList.add('video-feed__img--active');
      activeEl.classList.remove('video-feed__img--active');
      activeEl.classList.add('video-feed__img--standby');

      /* 等待 CSS transition 结束 */
      await new Promise(function (r) { setTimeout(r, ABR.CROSSFADE_MS + 80); });

      /* 4. 回收旧活跃视频 */
      activeEl.pause();
      activeEl.removeAttribute('src');
      activeEl.load();

      /* 5. 更新状态 & 重绑事件 */
      var isUpgrade = targetIdx < state.currentProfileIdx;

      unbindStallListener(activeEl);
      state.activeEl = standbyEl;
      state.standbyEl = activeEl;
      state.currentProfileIdx = targetIdx;
      state.lastSwitchTime = Date.now();
      state.lastSwitchDirection = isUpgrade ? 'upgrade' : 'downgrade';
      state.upgradeProtectUntil = isUpgrade ? (state.lastSwitchTime + ABR.UPGRADE_PROTECT_MS) : 0;
      state.lowBufferTicks = 0;
      state.upgradeHoldStart = 0;
      state.stallTimestamps = [];
      bindStallListener(state.activeEl);
      prewarmLowerProfile();

      /* 升级后：升级循环自己继续（不重复 schedule）
         降级后：中断正在跑的升级，延迟冷却后再重新尝试 */
      if (!isUpgrade) {
        abortCacheUpgrade();
        scheduleProgressiveUpgrade(ABR.COOLDOWN_MS);
      }

      setQualityBadge(target.label);

      if (!opts.silentToast && typeof state.toast === 'function') {
        state.toast(
          '画质已' + direction + '至 ' + target.label,
          direction === '升级' ? 'success' : 'info'
        );
      }

      /* 6. 后台缓存新画质 */
      if (target.type === 'mp4') cacheVideoInBackground(selectedUrl);

    } catch (err) {
      console.warn('[视频ABR] 无缝切换失败:', target.label, err.message);
      /* 还原 CSS 类 */
      standbyEl.pause();
      standbyEl.removeAttribute('src');
      standbyEl.load();
      standbyEl.classList.add('video-feed__img--standby');
      standbyEl.classList.remove('video-feed__img--active');
      activeEl.classList.add('video-feed__img--active');
      activeEl.classList.remove('video-feed__img--standby');
    } finally {
      state.switching = false;
    }
  }

  /* ================================================================
   *  ABR 引擎 — 周期性评估是否该升降画质
   * ================================================================ */

  function onStall() {
    var now = Date.now();
    if (state.switching || state.paused || state.isRealtime) return;

    var inUpgradeProtect = state.lastSwitchDirection === 'upgrade' && now < state.upgradeProtectUntil;
    if (inUpgradeProtect) {
      return;
    }

    state.stallTimestamps.push(now);
    if (now - state.lastEmergencyDowngradeAt < ABR.STALL_EMERGENCY_COOLDOWN_MS) return;

    var idx = state.currentProfileIdx;
    var canDown = idx >= 0 && idx < state.profiles.length - 1;
    var buf = measureBufferAhead(state.activeEl);
    if (canDown && buf < ABR.STALL_EMERGENCY_BUFFER_S) {
      if (state.cacheUpgradeRunning) abortCacheUpgrade();
      state.lastEmergencyDowngradeAt = now;
      seamlessSwitchTo(idx + 1, { silentToast: true, reason: 'waiting-emergency' });
    }
  }

  function bindStallListener(el) {
    if (!el) return;
    state.boundStallHandler = onStall;
    el.addEventListener('waiting', state.boundStallHandler);
  }

  function unbindStallListener(el) {
    if (!el || !state.boundStallHandler) return;
    el.removeEventListener('waiting', state.boundStallHandler);
  }

  async function abrTick() {
    if (state.abrTickRunning) return;
    state.abrTickRunning = true;

    try {
      if (state.switching || state.paused || state.isRealtime) return;
      if (!state.activeEl || !state.profiles.length) return;

      var now = Date.now();

      /* 清理过期卡顿记录 */
      state.stallTimestamps = state.stallTimestamps.filter(function (t) { return now - t < ABR.STALL_WINDOW_MS; });

      var buf = measureBufferAhead(state.activeEl);
      var idx = state.currentProfileIdx;
      var canUp = idx > 0;
      var canDown = idx < state.profiles.length - 1;
      var sinceLastSwitch = now - state.lastSwitchTime;
      var inUpgradeProtect = state.lastSwitchDirection === 'upgrade' && now < state.upgradeProtectUntil;
      var protectedQualityStable = isProtectedQualityIndex(idx)
        && buf >= ABR.PROTECTED_KEEP_BUFFER_S
        && state.stallTimestamps.length === 0;

      /* ---- 快速降级：不受升级冷却影响 ---- */
      if (canDown && sinceLastSwitch >= ABR.DOWNGRADE_SWITCH_GAP_MS && !inUpgradeProtect) {
        if (protectedQualityStable) {
          state.lowBufferTicks = 0;
        } else if (buf < getDowngradeBufferThreshold(idx)) {
          state.lowBufferTicks += 1;
        } else {
          state.lowBufferTicks = 0;
        }

        var shouldDown = state.lowBufferTicks >= getDowngradeConfirmTicks(idx)
          || (state.stallTimestamps.length >= ABR.STALL_DOWNGRADE_N
            && buf < ABR.PROTECTED_KEEP_BUFFER_S);
        if (shouldDown) {
          console.info('[视频ABR] 降级触发 buffer=' + buf.toFixed(1) + 's stalls=' + state.stallTimestamps.length);
          state.lowBufferTicks = 0;
          if (state.cacheUpgradeRunning) abortCacheUpgrade();
          seamlessSwitchTo(idx + 1, { silentToast: true, reason: 'abr-downgrade' });
          return;
        }
      } else if (inUpgradeProtect || !canDown) {
        state.lowBufferTicks = 0;
      }

      /* Cache upgrade 正在运行时跳过 ABR 自身的升级逻辑，避免冲突 */
      if (state.cacheUpgradeRunning) return;

      /* 升级仍受冷却保护，避免来回跳动 */
      if (sinceLastSwitch < ABR.COOLDOWN_MS) {
        return;
      }

      /* ---- 稳定后升级：先确保“上一档已缓存”再切换，逐级过渡 ---- */
      if (canUp) {
        var nextUpIdx = idx - 1;
        var nextUpProfile = state.profiles[nextUpIdx];

        if (!state.lastServerProbeAt || (now - state.lastServerProbeAt >= ABR.SERVER_REPROBE_MS)) {
          var reprobe = await estimateServerThroughputKbps(state.profiles, nextUpIdx);
          if (Number.isFinite(reprobe) && reprobe > 0) {
            state.estimatedServerKbps = reprobe;
            state.lastServerProbeAt = now;
            console.info('[视频ABR] 服务端速率重探测 ' + Math.round(reprobe) + ' kbps');
          }
        }

        var bwBrowser = getEstimatedBwKbps();
        var bwServer = state.estimatedServerKbps;
        var bwMerged = Math.min(bwBrowser, bwServer);
        if (!Number.isFinite(bwMerged) || bwMerged <= 0) {
          bwMerged = Number.isFinite(bwServer) && bwServer > 0 ? bwServer : bwBrowser;
        }

        var bwOk = !Number.isFinite(bwMerged)
          || bwMerged <= 0
          || nextUpProfile.bandwidthKbps * ABR.UPGRADE_BW_FACTOR <= bwMerged;

        if (buf >= ABR.UPGRADE_BUFFER_S && state.stallTimestamps.length === 0 && bwOk) {
          if (!state.upgradeHoldStart) state.upgradeHoldStart = now;

          var warmReady = await ensureProfileCached(nextUpIdx);
          if (!warmReady) {
            setQualityBadge('网络稳定，正在升级画质...');
            return;
          }

          if (now - state.upgradeHoldStart >= ABR.UPGRADE_HOLD_MS) {
            console.info('[视频ABR] 升级触发 buffer=' + buf.toFixed(1) + 's targetBw=' + nextUpProfile.bandwidthKbps + 'kbps');
            seamlessSwitchTo(nextUpIdx, { reason: 'abr-upgrade' });
          }
        } else {
          state.upgradeHoldStart = 0;
        }
      }
    } finally {
      state.abrTickRunning = false;
    }
  }

  function startAbr() {
    stopAbr();
    state.abrTimer = setInterval(abrTick, ABR.CHECK_MS);
  }

  function stopAbr() {
    if (state.abrTimer) {
      clearInterval(state.abrTimer);
      state.abrTimer = null;
    }
  }

  /* ================================================================
   *  网络变化监听
   * ================================================================ */

  function bindNetworkChange() {
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c || typeof c.addEventListener !== 'function') return;
    if (state.onNetworkChange) c.removeEventListener('change', state.onNetworkChange);

    state.onNetworkChange = function () {
      var info = getConnectionInfo();
      if (info.lowBandwidth && !state.switching && !state.isRealtime) {
        var idx = state.currentProfileIdx;
        var buf = measureBufferAhead(state.activeEl);
        var smoothProtectedQuality = isProtectedQualityIndex(idx)
          && buf >= ABR.PROTECTED_KEEP_BUFFER_S
          && state.stallTimestamps.length === 0;

        if (idx >= 0 && idx < state.profiles.length - 1 && !smoothProtectedQuality) {
          if (state.cacheUpgradeRunning) abortCacheUpgrade();
          console.info('[视频ABR] 网络降级信号触发');
          seamlessSwitchTo(idx + 1, { silentToast: true, reason: 'network-change' });
        }
      }
    };

    c.addEventListener('change', state.onNetworkChange);
  }

  /* ================================================================
   *  获取后端配置
   * ================================================================ */

  async function fetchStreamConfig(apiBaseUrl) {
    try {
      var res = await fetch((apiBaseUrl || '') + '/api/video/stream-config', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return normalizeConfig(await res.json());
    } catch (e) {
      console.warn('[视频] 获取流配置失败，使用默认配置:', e.message);
      return normalizeConfig(DEFAULT_CONFIG);
    }
  }

  /* ================================================================
   *  启动播放
   * ================================================================ */

  async function startPlayback() {
    state.paused = false;
    state.isRealtime = false;
    stopAbr();

    var apiBaseUrl = typeof state.apiBaseUrlGetter === 'function' ? state.apiBaseUrlGetter() : '';
    var config = await fetchStreamConfig(apiBaseUrl);
    state.currentConfig = config;

    /* 确保备用 <video> 已在 DOM 中 */
    if (!state.standbyEl) {
      state.standbyEl = createStandbyEl();
      state.containerEl.insertBefore(state.standbyEl, state.activeEl);
    }

    /* ---- 实时流优先 ---- */
    if (config.realtime.enabled) {
      var rtSources = [];
      if (config.realtime.hlsUrl) {
        rtSources.push({ type: 'hls', url: config.realtime.hlsUrl, label: config.realtime.label + '(HLS)' });
      }
      if (config.realtime.mp4Url) {
        rtSources.push({ type: 'mp4', url: config.realtime.mp4Url, label: config.realtime.label + '(MP4)' });
      }

      for (var ri = 0; ri < rtSources.length; ri++) {
        var rts = rtSources[ri];
        try {
          setLoadingState('正在连接' + rts.label + '...', { visible: true });
          if (rts.type === 'hls') {
            await loadHlsSource(state.activeEl, rts.url, config);
          } else {
            await loadMp4Source(state.activeEl, rts.url, config);
          }
          state.isRealtime = true;
          setLoadingState('', { visible: false });
          setQualityBadge(rts.label);
          if (typeof state.toast === 'function') state.toast('已接入无人机实时画面', 'success');
          return;
        } catch (e) {
          console.warn('[视频] 实时源 ' + rts.label + ' 失败:', e.message);
        }
      }
    }

    /* ---- 构建画质档位（按带宽从高到低） ---- */
    var sorted = config.profiles.slice().sort(function (a, b) { return b.bandwidthKbps - a.bandwidthKbps; });
    state.profiles = sorted;

    if (!sorted.length) {
      setLoadingState('暂无可用视频源', { visible: true, error: true });
      setQualityBadge('视频源缺失');
      return;
    }

    /* ---- 根据网速 + 服务端传输速率选择初始画质 ---- */
    var networkInfo = getConnectionInfo();
    setQualityBadge('正在选择最佳画质');

    var hintIdx = networkInfo.lowBandwidth ? (sorted.length - 1) : Math.floor((sorted.length - 1) / 2);
    var serverKbps = await estimateServerThroughputKbps(sorted, hintIdx);
    state.estimatedServerKbps = serverKbps;
    state.lastServerProbeAt = Date.now();

    var initialIdx = chooseInitialProfileIndex(sorted, networkInfo, serverKbps);
    if (initialIdx < 0) initialIdx = sorted.length - 1;

    if (Number.isFinite(serverKbps) && serverKbps > 0) {
      console.info('[视频ABR] 服务端实测吞吐约 ' + Math.round(serverKbps) + ' kbps');
    }

    if (networkInfo.lowBandwidth && typeof state.toast === 'function') {
      state.toast('检测到低带宽网络，已优先加载流畅画质', 'info');
    }

    /* ---- 从选定画质开始逐级回退 ---- */
    for (var pi = initialIdx; pi < sorted.length; pi++) {
      var profile = sorted[pi];
      setLoadingState('正在加载' + profile.label + '...', { visible: true });
      setQualityBadge(networkInfo.lowBandwidth ? '低带宽优化中' : '正在选择最佳画质');

      /* 本地 → 远程 CDN 回退 */
      var urls = [resolveVideoUrl(profile.url)];
      if (profile.remoteUrl && profile.remoteUrl !== profile.url) urls.push(profile.remoteUrl);
      urls = await prioritizeCachedUrls(urls);

      var loaded = false;
      for (var ui = 0; ui < urls.length; ui++) {
        try {
          await loadMp4Source(state.activeEl, urls[ui], config);
          state.currentProfileIdx = pi;
          loaded = true;
          setLoadingState('', { visible: false });
          setQualityBadge(profile.label);

          if (pi > initialIdx && typeof state.toast === 'function') {
            state.toast('已自动切换到 ' + profile.label + '，保障弱网播放', 'warning');
          }

          /* 缓存 + ABR 启动 */
          cacheVideoInBackground(urls[ui]);
          bindStallListener(state.activeEl);
          prewarmLowerProfile();
          startAbr();
          runProgressiveCacheUpgrade();
          return;
        } catch (e) {
          console.warn('[视频] ' + profile.label + ' (' + urls[ui] + ') 加载失败:', e.message);
        }
      }

      if (!loaded) {
        await new Promise(function (r) { setTimeout(r, config.retryDelayMs); });
      }
    }

    setLoadingState('视频源加载失败，请检查网络或实时流配置', { visible: true, error: true });
    setQualityBadge('视频不可用');
  }

  /* ================================================================
   *  公共 API
   * ================================================================ */

  async function init(options) {
    var opts = options || {};
    var el = document.getElementById('drone-video-player');
    state.loadingEl = document.getElementById('video-loading-state');
    state.loadingTextEl = document.getElementById('video-loading-text');
    state.qualityBadgeEl = document.getElementById('video-quality-badge');
    state.toast = typeof opts.toast === 'function' ? opts.toast : null;
    state.apiBaseUrlGetter = typeof opts.apiBaseUrlGetter === 'function' ? opts.apiBaseUrlGetter : function () { return ''; };

    if (!el || !state.loadingEl || !state.loadingTextEl) return;

    state.activeEl = el;
    state.containerEl = el.parentElement;

    /* 标记 HTML 中的 <video> 为活跃 */
    el.classList.add('video-feed__img--active');

    setLoadingState('正在初始化无人机巡航画面...', { visible: true });

    await startPlayback();
    bindNetworkChange();
    state.initialized = true;
  }

  function pause() {
    state.paused = true;
    stopAbr();
    if (state.activeEl) state.activeEl.pause();
    setQualityBadge('摄像头已关闭');
  }

  function resume() {
    state.paused = false;
    if (!state.initialized) {
      init({ toast: state.toast, apiBaseUrlGetter: state.apiBaseUrlGetter });
      return;
    }
    if (state.activeEl) {
      tryAutoPlay(state.activeEl);
      if (!state.isRealtime) startAbr();
      var profile = state.profiles[state.currentProfileIdx];
      if (profile) setQualityBadge(profile.label);
    }
  }

  window.DroneVideoStream = {
    init: init,
    pause: pause,
    resume: resume,
    reload: startPlayback,
  };
})();
