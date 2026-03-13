/**
 * ============================================================
 * 无人机空地交通一体化系统 - 后端 Mock Server
 * ============================================================
 *
 * 文件说明：
 * 本文件实现了一个模拟后端服务，提供 REST API 接口，
 * 供前端获取仪表盘数据和发送控制指令。
 *
 * 当前为静态模拟模式，所有数据由内存中的对象提供。
 * 未来可替换为真实的无人机通信模块（如 MAVLink / DJI SDK）。
 *
 * API 端点列表：
 *   GET  /api                          - API 根入口（友好提示）
 *   GET  /api/health                    - 健康检查
 *   GET  /health                        - 兼容旧健康检查路径
 *   GET  /api.meta                      - 兼容误写路径（建议改用 /api/meta）
 *   GET  /api/dashboard                 - 获取全部仪表盘数据
 *   GET  /api/modules                   - 获取模块接口总览
 *   GET  /api/weather                   - 天气模块总信息
 *   GET  /api/weather/current           - 天气子信息（当前天气）
 *   GET  /api/route-flight              - 航线飞行模块总信息
 *   GET  /api/route-flight/metrics      - 航线飞行子信息（飞行指标）
 *   GET  /api/route-flight/link         - 航线飞行子信息（链路指标）
 *   GET  /api/drone-status              - 无人机状态模块总信息
 *   GET  /api/drone-status/main         - 无人机状态子信息（主机态）
 *   PUT  /api/drone-status/main         - 更新无人机状态子信息（主机态）
 *   GET  /api/drone-status/sub-drone    - 无人机状态子信息（子机态）
 *   PUT  /api/drone-status/sub-drone    - 更新无人机状态子信息（子机态）
 *   GET  /api/drone-status/thresholds   - 无人机状态子信息（UI 阈值）
 *   PUT  /api/drone-status/thresholds   - 更新无人机状态子信息（UI 阈值）
 *   GET  /api/visual                    - 视觉区模块总信息
 *   GET  /api/visual/view               - 视觉区子信息（默认视图）
 *   PUT  /api/visual/view               - 更新视觉区子信息（默认视图）
 *   GET  /api/visual/position           - 视觉区子信息（坐标）
 *   PUT  /api/visual/position           - 更新视觉区子信息（坐标）
 *   GET  /api/visual/route              - 视觉区子信息（航线）
 *   PUT  /api/visual/route              - 更新视觉区子信息（航线）
 *   GET  /api/video/stream-config       - 视频流配置（实时 + 回退）
 *   PUT  /api/video/stream-config       - 更新视频流配置
 *   GET  /api/drone                     - 无人机模块总信息
 *   GET  /api/drone/flight              - 无人机子信息（飞行态）
 *   GET  /api/drone/storage             - 无人机子信息（机载存储）
 *   GET  /api/airport                   - 机场模块总信息
 *   GET  /api/airport/environment       - 机场子信息（环境态）
 *   PUT  /api/airport/environment       - 更新机场子信息（环境态）
 *   GET  /api/airport/storage           - 获取机场存储信息（已用/总量）
 *   PUT  /api/airport/storage           - 更新机场存储信息（预留可扩展）
 *   POST /api/control                   - 发送控制指令
 *   GET  /api/control/log               - 获取控制日志
 *   GET  /api/task                      - 任务模块总信息
 *   GET  /api/task/progress             - 任务子信息（进度态）
 *   PUT  /api/task/progress             - 更新任务子信息（进度态）
 *   GET  /api/sub-drone                 - 子机模块总信息
 *   GET  /api/sub-drone/link            - 子机子信息（链路态）
 *   GET  /api/meta                      - 接口元信息
 *   POST /api/reserved/dashboard/ingest - 外部系统推送数据（预留接入）
 *   POST /api/reserved/video/stream     - 外部系统推送实时视频流地址（预留接入）
 *
 * 启动方式：
 *   cd backend && npm install && npm start
 *
 * ============================================================
 */

const express = require('express');
const cors = require('cors');
const path = require('path');

// ==================== 应用配置 ====================

const app = express();
const PORT = Number(process.env.PORT) || 8790;   // 服务端口号（支持环境变量）
const MAX_CONTROL_LOG_LENGTH = 100;

const SUPPORTED_CONTROL_TYPES = [
  'camera.mode',
  'camera.record',
  'camera.photo',
  'gimbal.move',
  'gimbal.reset',
  'gimbal.lookdown',
  'flight.move',
  'flight.pause',
  'flight.resume',
  'flight.returnHome',
  'flight.mode',
  'light.toggle',
  'audio.play',
  'audio.command',
  'audio.tts',
  'sub-drone.release',
  'sub-drone.recall',
];

// 中间件：解析 JSON 请求体
app.use(express.json());

// 中间件：允许跨域访问（前后端分离必须）
app.use(cors({
  origin: '*',                       // 允许所有来源（生产环境应限制）
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'], // 允许的 HTTP 方法
  allowedHeaders: ['Content-Type'],  // 允许的请求头
}));

// 静态资源：视频文件（支持 Range 请求，供开发模式使用）
app.use('/videos', express.static(path.join(__dirname, '../frontend/videos'), {
  acceptRanges: true,
  setHeaders: function (res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
  },
}));

// 中间件：请求日志（开发调试用）
app.use((req, res, next) => {
  const timestamp = new Date().toLocaleTimeString('zh-CN');
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});


// ==================== 模拟数据存储 ====================

/**
 * 系统状态数据
 * 模拟真实无人机系统的各项参数
 * 在实际部署时，这些数据应来自无人机通信模块
 */
const systemState = {

  // -- 天气数据（来自气象传感器） --
  weather: {
    condition: '晴天',        // 天气状况：晴天/多云/阴天/雨天
    windSpeed: 0,              // 地面风速 (m/s)
    temperature: 35.6,         // 环境温度 (°C)
  },

  // -- 无人机飞行状态数据 --
  drone: {
    roadSection: 'K2618+793',  // 当前巡检路段编号
    flightSpeed: 10.03,        // 水平飞行速度 (m/s)
    verticalSpeed: 0.00,       // 垂直升降速度 (m/s)，正值为上升
    linkMode: '4G融合',        // 通信链路模式：4G/5G/图传
    satelliteQuality: '33 RTK', // 卫星定位质量与类型
    windSpeed: 2.50,           // 飞行高度处风速 (m/s)
    altitude: 190.92,          // 相对地面高度 (m)
    uploadQuality: 100,        // 数据上传质量 (%)
    downloadQuality: 100,      // 数据下载质量 (%)
    airportDistance: 277.05,   // 距离起飞机场的距离 (m)
    totalDistance: 122.54,     // 本次任务累计飞行里程 (km)
    storageUsed: '20.78G',    // 机载存储已用容量
    storageTotal: '29G',      // 机载存储总容量
    gpsSatellites: 32,        // 可见 GPS 卫星数量
    battery: 71,              // 电池剩余电量 (%)
    flightMode: 'auto',       // 飞行模式：auto(自动)/manual(手动)
    isRecording: false,        // 是否正在录像
  },

  // -- 地面机场/起降站数据 --
  airport: {
    status: '工作中',          // 机场状态：工作中/待机/维护
    windSpeed: 0,              // 机场地面风速 (m/s)
    outdoorTemp: 35.6,         // 室外温度 (°C)
    indoorTemp: 41.1,          // 机库内温度 (°C)
    weather: '晴天',           // 机场天气
    humidity: 53,              // 环境湿度 (%)
    networkSpeed: 717.8,       // 网络传输速度 (kb/s)
    satellites: '6 rtk',       // 地面基站搜星信息
    storageUsed: '0.05G',      // 机场存储（已用）
    storageTotal: '78G',       // 机场总存储
    storage: '0.05G',          // 机场存储（兼容前端旧字段）
    totalStorage: '78G',       // 机场总存储（兼容前端旧字段）
    photos: 0,                 // 本次拍摄照片数
    tasks: 1554,               // 历史任务总数
  },

  // -- 当前执行任务信息 --
  task: {
    status: '执行中',              // 任务状态：执行中/已暂停/已完成/返航中
    estimatedSeconds: 379,      // 预计剩余时间（秒），总480s * (1-21%) ≈ 379
    progressPercent: 21,        // 任务完成进度 (%)
    taskName: '古水巡检03A',      // 任务名称
    queueCount: 3,              // 任务队列数量
    returnBattery: 30,          // 返航电量阈值（%）
    landBattery: 15,            // 降落电量阈值（%）
  },

  // -- 子机/侦察机数据（由主机携带的小型无人机） --
  subDrone: {
    state: '挂载中',           // 状态：挂载中/独立飞行/离线
    battery: 98,              // 电量 %
    mode: '待命',              // 工作模式：待命/巡检/跲踪
    endurance: 25,            // 续航时间 min
    signalDb: -66,            // 子机信号强度 dB
    signal: '强',              // 信号质量：强/中/弱
    linkStatus: '正常',        // 编队链路状态
  },

  // -- 视觉区数据（地图与航线） --
  visual: {
    activeView: 'airport',
    airportLongitude: 116.397389,
    airportLatitude: 39.908722,
    droneLongitude: 116.412322,
    droneLatitude: 39.916109,
    routePath: '116.397389,39.908722;116.401258,39.911034;116.405476,39.913265;116.409082,39.914913;116.412322,39.916109',
    routeAltitude: 220,
  },

  // -- 视频流配置（实时画面 + 多档回退） --
  video: {
    startupTimeoutMs: 9000,
    retryDelayMs: 500,
    loop: true,
    realtime: {
      enabled: false,
      label: '无人机实时画面',
      hlsUrl: process.env.DRONE_REALTIME_HLS_URL || '',
      mp4Url: process.env.DRONE_REALTIME_MP4_URL || '',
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
  },

  // -- UI 阈值配置（电量/信号） --
  ui: {
    batteryFullThreshold: 90,
    batteryHighThreshold: 70,
    batteryMediumThreshold: 40,
    batteryLowThreshold: 10,
    signalStrongThreshold: -65,
    signalMediumThreshold: -82,
    signalWeakThreshold: -95,
  },

  // -- 控制指令日志（记录最近的操作） --
  controlLog: [],
};

/**
 * 同步机场存储字段的“新旧命名”别名。
 * 新字段：storageUsed / storageTotal
 * 旧字段：storage / totalStorage（兼容历史前端）
 */
function syncAirportStorageAliases(airport) {
  if (!airport || typeof airport !== 'object') {
    return;
  }

  airport.storageUsed = airport.storageUsed ?? airport.storage ?? '0G';
  airport.storageTotal = airport.storageTotal ?? airport.totalStorage ?? '0G';
  airport.storage = airport.storageUsed;
  airport.totalStorage = airport.storageTotal;
}

/**
 * 统一构建仪表盘响应，保证接口输出结构稳定。
 */
function buildDashboardData() {
  syncAirportStorageAliases(systemState.airport);

  return {
    weather: { ...systemState.weather },
    drone: {
      ...systemState.drone,
      flightSpeed: +(systemState.drone.flightSpeed + (Math.random() - 0.5)).toFixed(2),
      altitude: +(systemState.drone.altitude + (Math.random() - 0.5) * 2).toFixed(2),
      windSpeed: +(systemState.drone.windSpeed + (Math.random() - 0.5) * 0.5).toFixed(2),
    },
    airport: { ...systemState.airport },
    task: { ...systemState.task },
    subDrone: { ...systemState.subDrone },
    visual: { ...systemState.visual },
    ui: { ...systemState.ui },
  };
}

/**
 * 构建模块级响应（统一响应格式）。
 */
function buildModuleResponse(module, data, submodule = null) {
  return {
    module,
    ...(submodule ? { submodule } : {}),
    data,
    timestamp: new Date().toISOString(),
  };
}

/**
 * 获取模块接口总览。
 */
function getManageModuleApiMap() {
  return {
    weather: {
      total: 'GET /api/weather',
      children: {
        current: 'GET /api/weather/current',
      },
    },
    routeFlight: {
      total: 'GET /api/route-flight',
      children: {
        metrics: 'GET /api/route-flight/metrics',
        link: 'GET /api/route-flight/link',
      },
    },
    droneStatus: {
      total: 'GET /api/drone-status',
      children: {
        main: 'GET /api/drone-status/main',
        mainPut: 'PUT /api/drone-status/main',
        subDrone: 'GET /api/drone-status/sub-drone',
        subDronePut: 'PUT /api/drone-status/sub-drone',
        thresholds: 'GET /api/drone-status/thresholds',
        thresholdsPut: 'PUT /api/drone-status/thresholds',
      },
    },
    task: {
      total: 'GET /api/task',
      children: {
        progress: 'GET /api/task/progress',
        progressPut: 'PUT /api/task/progress',
      },
    },
    visual: {
      total: 'GET /api/visual',
      children: {
        view: 'GET /api/visual/view',
        viewPut: 'PUT /api/visual/view',
        position: 'GET /api/visual/position',
        positionPut: 'PUT /api/visual/position',
        route: 'GET /api/visual/route',
        routePut: 'PUT /api/visual/route',
      },
    },
    video: {
      total: 'GET /api/video/stream-config',
      children: {
        streamConfigPut: 'PUT /api/video/stream-config',
      },
    },
    airport: {
      total: 'GET /api/airport',
      children: {
        environment: 'GET /api/airport/environment',
        environmentPut: 'PUT /api/airport/environment',
        storageGet: 'GET /api/airport/storage',
        storagePut: 'PUT /api/airport/storage',
      },
    },
  };
}

/**
 * 兼容旧模块接口（历史前端仍可继续使用）。
 */
function getLegacyModuleApiMap() {
  return {
    drone: {
      total: 'GET /api/drone',
      children: {
        flight: 'GET /api/drone/flight',
        storage: 'GET /api/drone/storage',
      },
    },
    task: {
      total: 'GET /api/task',
      children: {
        progress: 'GET /api/task/progress',
      },
    },
    subDrone: {
      total: 'GET /api/sub-drone',
      children: {
        link: 'GET /api/sub-drone/link',
      },
    },
  };
}

/**
 * 校验存储容量字符串，如：0.05G / 78G / 1024M。
 */
function isValidStorageValue(value) {
  return typeof value === 'string' && /^\d+(\.\d+)?\s*(K|M|G|T)B?$/i.test(value.trim());
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function toFiniteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pickString(value, fallback) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const text = value.trim();
  return text || fallback;
}

function parseRoutePathPoints(routePathText) {
  if (typeof routePathText !== 'string') {
    return [];
  }

  return routePathText
    .split(/[;\n]+/)
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const [rawLng = '', rawLat = ''] = segment.split(',');
      const lng = Number(rawLng.trim());
      const lat = Number(rawLat.trim());
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        return null;
      }
      if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
        return null;
      }
      return [lng, lat];
    })
    .filter(Boolean);
}

function isValidHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }

  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

function normalizeVideoProfile(profile, index) {
  if (!profile || typeof profile !== 'object') {
    return null;
  }

  const url = typeof profile.url === 'string' ? profile.url.trim() : '';
  if (!url) {
    return null;
  }

  const remoteUrl = typeof profile.remoteUrl === 'string' ? profile.remoteUrl.trim() : '';

  const typeText = typeof profile.type === 'string' ? profile.type.trim().toLowerCase() : '';
  const type = typeText === 'hls' ? 'hls' : 'mp4';
  const bandwidth = toFiniteNumber(profile.bandwidthKbps);

  const result = {
    id: pickString(profile.id, `profile-${index + 1}`),
    label: pickString(profile.label, `巡航源 ${index + 1}`),
    type,
    url,
    bandwidthKbps: bandwidth === null ? 1200 : clampNumber(Math.round(bandwidth), 200, 10000),
  };

  if (remoteUrl) {
    result.remoteUrl = remoteUrl;
  }

  return result;
}

function buildVideoStreamConfig() {
  const envHls = typeof process.env.DRONE_REALTIME_HLS_URL === 'string'
    ? process.env.DRONE_REALTIME_HLS_URL.trim()
    : '';
  const envMp4 = typeof process.env.DRONE_REALTIME_MP4_URL === 'string'
    ? process.env.DRONE_REALTIME_MP4_URL.trim()
    : '';

  const baseRealtime = systemState.video?.realtime || {};

  const realtime = {
    enabled: Boolean(baseRealtime.enabled || envHls || envMp4),
    label: pickString(baseRealtime.label, '无人机实时画面'),
    hlsUrl: envHls || pickString(baseRealtime.hlsUrl, ''),
    mp4Url: envMp4 || pickString(baseRealtime.mp4Url, ''),
  };

  const profiles = Array.isArray(systemState.video?.profiles)
    ? systemState.video.profiles.map(normalizeVideoProfile).filter(Boolean)
    : [];

  return {
    startupTimeoutMs: clampNumber(Math.round(toFiniteNumber(systemState.video?.startupTimeoutMs) || 9000), 3000, 20000),
    retryDelayMs: clampNumber(Math.round(toFiniteNumber(systemState.video?.retryDelayMs) || 500), 100, 5000),
    loop: systemState.video?.loop !== false,
    realtime,
    profiles,
  };
}

const TASK_STATUS_OPTIONS = ['执行中', '已暂停', '返航中', '已完成'];
const SUB_DRONE_STATE_OPTIONS = ['挂载中', '独立飞行', '离线'];
const SUB_DRONE_MODE_OPTIONS = ['待命', '巡检', '返航'];
const SUB_DRONE_LINK_OPTIONS = ['正常', '异常', '中断'];
const VISUAL_VIEW_OPTIONS = ['airport', 'map'];

/**
 * 预留：接入外部系统推送数据时，仅允许更新的顶层模块。
 */
const RESERVED_INGEST_KEYS = ['weather', 'drone', 'airport', 'task', 'subDrone', 'visual', 'ui'];

/**
 * 预留：合并外部推送的局部状态，忽略未知字段。
 */
function mergeReservedDashboardPayload(payload) {
  RESERVED_INGEST_KEYS.forEach((key) => {
    const incoming = payload?.[key];
    if (!incoming || typeof incoming !== 'object') {
      return;
    }
    Object.assign(systemState[key], incoming);
  });

  syncAirportStorageAliases(systemState.airport);
}


// ==================== API 路由定义 ====================

/**
 * 健康检查接口
 * 用于前端判断后端是否可用
 * GET /api/health
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: '无人机空地交通一体化系统',
    uptime: process.uptime(),       // 服务运行时长（秒）
    timestamp: new Date().toISOString(),
  });
});

/**
 * 兼容旧健康检查路径
 * GET /health
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: '无人机空地交通一体化系统',
    compatibility: true,
    redirectTo: '/api/health',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * 友好入口：API 根路径
 * GET /api
 */
app.get('/api', (req, res) => {
  res.json({
    success: true,
    message: '欢迎使用无人机 Mock API',
    docs: '/api/meta',
    modules: '/api/modules',
    videoStream: '/api/video/stream-config',
    health: '/api/health',
    timestamp: new Date().toISOString(),
  });
});

/**
 * 兼容误写路径：/api.meta
 * GET /api.meta
 */
app.get('/api.meta', (req, res) => {
  res.json({
    success: true,
    compatibility: true,
    message: '路径 /api.meta 已兼容，推荐使用 /api/meta',
    canonical: '/api/meta',
    timestamp: new Date().toISOString(),
  });
});

/**
 * 获取仪表盘全部数据
 * 前端定时调用此接口刷新页面数据
 * GET /api/dashboard
 *
 * 返回格式：
 * {
 *   weather: { ... },
 *   drone: { ... },
 *   airport: { ... },
 *   task: { ... },
 *   subDrone: { ... },
 *   visual: { ... },
 *   ui: { ... }
 * }
 */
app.get('/api/dashboard', (req, res) => {
  // 模拟数据的微小波动，让界面看起来是"实时"的
  res.json(buildDashboardData());
});

/**
 * 获取模块接口总览
 * GET /api/modules
 *
 * 用途：
 * - 向前端/第三方系统返回“模块总接口 + 子接口”结构。
 * - 便于自动化联调与接口发现。
 */
app.get('/api/modules', (req, res) => {
  res.json({
    standard: 'manage-modules-v1',
    modules: getManageModuleApiMap(),
    compatibility: {
      enabled: true,
      legacyModules: getLegacyModuleApiMap(),
    },
    timestamp: new Date().toISOString(),
  });
});

/**
 * 天气模块总信息
 * GET /api/weather
 */
app.get('/api/weather', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('weather', data.weather));
});

/**
 * 天气子信息（当前天气）
 * GET /api/weather/current
 */
app.get('/api/weather/current', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('weather', {
    condition: data.weather.condition,
    windSpeed: data.weather.windSpeed,
    temperature: data.weather.temperature,
  }, 'current'));
});

/**
 * 航线飞行模块总信息（对齐 manage.routeFlight）
 * GET /api/route-flight
 */
app.get('/api/route-flight', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('routeFlight', {
    flightSpeed: data.drone.flightSpeed,
    verticalSpeed: data.drone.verticalSpeed,
    linkMode: data.drone.linkMode,
    satelliteQuality: data.drone.satelliteQuality,
    windSpeed: data.drone.windSpeed,
    altitude: data.drone.altitude,
    uploadQuality: data.drone.uploadQuality,
    downloadQuality: data.drone.downloadQuality,
    airportDistance: data.drone.airportDistance,
    totalDistance: data.drone.totalDistance,
    storageUsed: data.drone.storageUsed,
    storageTotal: data.drone.storageTotal,
    gpsSatellites: data.drone.gpsSatellites,
    battery: data.drone.battery,
    returnBattery: data.task.returnBattery,
    landBattery: data.task.landBattery,
  }));
});

/**
 * 航线飞行子信息（飞行指标）
 * GET /api/route-flight/metrics
 */
app.get('/api/route-flight/metrics', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('routeFlight', {
    flightSpeed: data.drone.flightSpeed,
    verticalSpeed: data.drone.verticalSpeed,
    windSpeed: data.drone.windSpeed,
    altitude: data.drone.altitude,
    airportDistance: data.drone.airportDistance,
    totalDistance: data.drone.totalDistance,
    battery: data.drone.battery,
    gpsSatellites: data.drone.gpsSatellites,
  }, 'metrics'));
});

/**
 * 航线飞行子信息（链路指标）
 * GET /api/route-flight/link
 */
app.get('/api/route-flight/link', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('routeFlight', {
    linkMode: data.drone.linkMode,
    satelliteQuality: data.drone.satelliteQuality,
    uploadQuality: data.drone.uploadQuality,
    downloadQuality: data.drone.downloadQuality,
    storageUsed: data.drone.storageUsed,
    storageTotal: data.drone.storageTotal,
  }, 'link'));
});

/**
 * 无人机状态模块总信息（对齐 manage.droneStatus）
 * GET /api/drone-status
 */
app.get('/api/drone-status', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('droneStatus', {
    mainDrone: {
      battery: data.drone.battery,
      altitude: data.drone.altitude,
      flightSpeed: data.drone.flightSpeed,
      signalDb: data.drone.signalDb,
    },
    subDrone: {
      state: data.subDrone.state,
      battery: data.subDrone.battery,
      mode: data.subDrone.mode,
      endurance: data.subDrone.endurance,
      signalDb: data.subDrone.signalDb,
      linkStatus: data.subDrone.linkStatus,
    },
    uiThresholds: {
      batteryFullThreshold: data.ui.batteryFullThreshold,
      batteryHighThreshold: data.ui.batteryHighThreshold,
      batteryMediumThreshold: data.ui.batteryMediumThreshold,
      batteryLowThreshold: data.ui.batteryLowThreshold,
      signalStrongThreshold: data.ui.signalStrongThreshold,
      signalMediumThreshold: data.ui.signalMediumThreshold,
      signalWeakThreshold: data.ui.signalWeakThreshold,
    },
  }));
});

/**
 * 无人机状态子信息（主机态）
 * GET /api/drone-status/main
 */
app.get('/api/drone-status/main', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('droneStatus', {
    battery: data.drone.battery,
    altitude: data.drone.altitude,
    flightSpeed: data.drone.flightSpeed,
    signalDb: data.drone.signalDb,
  }, 'main'));
});

/**
 * 更新无人机状态子信息（主机态）
 * PUT /api/drone-status/main
 */
app.put('/api/drone-status/main', (req, res) => {
  const rawBattery = toFiniteNumber(req.body?.battery);
  const rawAltitude = toFiniteNumber(req.body?.altitude);
  const rawFlightSpeed = toFiniteNumber(req.body?.flightSpeed);
  const rawSignalDb = toFiniteNumber(req.body?.signalDb);

  const hasAnyValidField = [rawBattery, rawAltitude, rawFlightSpeed, rawSignalDb]
    .some((value) => value !== null);

  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：battery/altitude/flightSpeed/signalDb',
    });
  }

  if (rawBattery !== null) {
    systemState.drone.battery = clampNumber(Math.round(rawBattery), 0, 100);
  }
  if (rawAltitude !== null) {
    systemState.drone.altitude = +clampNumber(rawAltitude, 0, 10000).toFixed(2);
  }
  if (rawFlightSpeed !== null) {
    systemState.drone.flightSpeed = +clampNumber(rawFlightSpeed, 0, 50).toFixed(2);
  }
  if (rawSignalDb !== null) {
    systemState.drone.signalDb = clampNumber(Math.round(rawSignalDb), -120, 20);
  }

  return res.json(buildModuleResponse('droneStatus', {
    battery: systemState.drone.battery,
    altitude: systemState.drone.altitude,
    flightSpeed: systemState.drone.flightSpeed,
    signalDb: systemState.drone.signalDb,
  }, 'main'));
});

/**
 * 无人机状态子信息（子机态）
 * GET /api/drone-status/sub-drone
 */
app.get('/api/drone-status/sub-drone', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('droneStatus', {
    state: data.subDrone.state,
    battery: data.subDrone.battery,
    mode: data.subDrone.mode,
    endurance: data.subDrone.endurance,
    signalDb: data.subDrone.signalDb,
    linkStatus: data.subDrone.linkStatus,
  }, 'sub-drone'));
});

/**
 * 更新无人机状态子信息（子机态）
 * PUT /api/drone-status/sub-drone
 */
app.put('/api/drone-status/sub-drone', (req, res) => {
  const nextState = typeof req.body?.state === 'string' ? req.body.state.trim() : '';
  const nextMode = typeof req.body?.mode === 'string' ? req.body.mode.trim() : '';
  const nextLinkStatus = typeof req.body?.linkStatus === 'string' ? req.body.linkStatus.trim() : '';
  const rawBattery = toFiniteNumber(req.body?.battery);
  const rawEndurance = toFiniteNumber(req.body?.endurance);
  const rawSignalDb = toFiniteNumber(req.body?.signalDb);

  if (nextState && !SUB_DRONE_STATE_OPTIONS.includes(nextState)) {
    return res.status(400).json({
      success: false,
      message: `state 不合法，可选：${SUB_DRONE_STATE_OPTIONS.join(' / ')}`,
    });
  }

  if (nextMode && !SUB_DRONE_MODE_OPTIONS.includes(nextMode)) {
    return res.status(400).json({
      success: false,
      message: `mode 不合法，可选：${SUB_DRONE_MODE_OPTIONS.join(' / ')}`,
    });
  }

  if (nextLinkStatus && !SUB_DRONE_LINK_OPTIONS.includes(nextLinkStatus)) {
    return res.status(400).json({
      success: false,
      message: `linkStatus 不合法，可选：${SUB_DRONE_LINK_OPTIONS.join(' / ')}`,
    });
  }

  const hasAnyValidField = Boolean(nextState || nextMode || nextLinkStatus)
    || [rawBattery, rawEndurance, rawSignalDb].some((value) => value !== null);

  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：state/battery/mode/endurance/signalDb/linkStatus',
    });
  }

  if (nextState) {
    systemState.subDrone.state = nextState;
  }
  if (nextMode) {
    systemState.subDrone.mode = nextMode;
  }
  if (nextLinkStatus) {
    systemState.subDrone.linkStatus = nextLinkStatus;
  }
  if (rawBattery !== null) {
    systemState.subDrone.battery = clampNumber(Math.round(rawBattery), 0, 100);
  }
  if (rawEndurance !== null) {
    systemState.subDrone.endurance = clampNumber(Math.round(rawEndurance), 0, 600);
  }
  if (rawSignalDb !== null) {
    systemState.subDrone.signalDb = clampNumber(Math.round(rawSignalDb), -120, 20);
  }

  return res.json(buildModuleResponse('droneStatus', {
    state: systemState.subDrone.state,
    battery: systemState.subDrone.battery,
    mode: systemState.subDrone.mode,
    endurance: systemState.subDrone.endurance,
    signalDb: systemState.subDrone.signalDb,
    linkStatus: systemState.subDrone.linkStatus,
  }, 'sub-drone'));
});

/**
 * 无人机状态子信息（UI 阈值）
 * GET /api/drone-status/thresholds
 */
app.get('/api/drone-status/thresholds', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('droneStatus', {
    batteryFullThreshold: data.ui.batteryFullThreshold,
    batteryHighThreshold: data.ui.batteryHighThreshold,
    batteryMediumThreshold: data.ui.batteryMediumThreshold,
    batteryLowThreshold: data.ui.batteryLowThreshold,
    signalStrongThreshold: data.ui.signalStrongThreshold,
    signalMediumThreshold: data.ui.signalMediumThreshold,
    signalWeakThreshold: data.ui.signalWeakThreshold,
  }, 'thresholds'));
});

/**
 * 更新无人机状态子信息（UI 阈值）
 * PUT /api/drone-status/thresholds
 */
app.put('/api/drone-status/thresholds', (req, res) => {
  const incoming = {
    batteryFullThreshold: toFiniteNumber(req.body?.batteryFullThreshold),
    batteryHighThreshold: toFiniteNumber(req.body?.batteryHighThreshold),
    batteryMediumThreshold: toFiniteNumber(req.body?.batteryMediumThreshold),
    batteryLowThreshold: toFiniteNumber(req.body?.batteryLowThreshold),
    signalStrongThreshold: toFiniteNumber(req.body?.signalStrongThreshold),
    signalMediumThreshold: toFiniteNumber(req.body?.signalMediumThreshold),
    signalWeakThreshold: toFiniteNumber(req.body?.signalWeakThreshold),
  };

  const hasAnyValidField = Object.values(incoming).some((value) => value !== null);
  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新阈值字段',
    });
  }

  let batteryFullThreshold = incoming.batteryFullThreshold !== null
    ? clampNumber(Math.round(incoming.batteryFullThreshold), 0, 100)
    : systemState.ui.batteryFullThreshold;

  let batteryHighThreshold = incoming.batteryHighThreshold !== null
    ? clampNumber(Math.round(incoming.batteryHighThreshold), 0, batteryFullThreshold)
    : clampNumber(systemState.ui.batteryHighThreshold, 0, batteryFullThreshold);

  let batteryMediumThreshold = incoming.batteryMediumThreshold !== null
    ? clampNumber(Math.round(incoming.batteryMediumThreshold), 0, batteryHighThreshold)
    : clampNumber(systemState.ui.batteryMediumThreshold, 0, batteryHighThreshold);

  let batteryLowThreshold = incoming.batteryLowThreshold !== null
    ? clampNumber(Math.round(incoming.batteryLowThreshold), 0, batteryMediumThreshold)
    : clampNumber(systemState.ui.batteryLowThreshold, 0, batteryMediumThreshold);

  let signalStrongThreshold = incoming.signalStrongThreshold !== null
    ? clampNumber(Math.round(incoming.signalStrongThreshold), -120, 20)
    : clampNumber(systemState.ui.signalStrongThreshold, -120, 20);

  let signalMediumThreshold = incoming.signalMediumThreshold !== null
    ? clampNumber(Math.round(incoming.signalMediumThreshold), -120, signalStrongThreshold)
    : clampNumber(systemState.ui.signalMediumThreshold, -120, signalStrongThreshold);

  let signalWeakThreshold = incoming.signalWeakThreshold !== null
    ? clampNumber(Math.round(incoming.signalWeakThreshold), -120, signalMediumThreshold)
    : clampNumber(systemState.ui.signalWeakThreshold, -120, signalMediumThreshold);

  systemState.ui.batteryFullThreshold = batteryFullThreshold;
  systemState.ui.batteryHighThreshold = batteryHighThreshold;
  systemState.ui.batteryMediumThreshold = batteryMediumThreshold;
  systemState.ui.batteryLowThreshold = batteryLowThreshold;
  systemState.ui.signalStrongThreshold = signalStrongThreshold;
  systemState.ui.signalMediumThreshold = signalMediumThreshold;
  systemState.ui.signalWeakThreshold = signalWeakThreshold;

  return res.json(buildModuleResponse('droneStatus', {
    batteryFullThreshold,
    batteryHighThreshold,
    batteryMediumThreshold,
    batteryLowThreshold,
    signalStrongThreshold,
    signalMediumThreshold,
    signalWeakThreshold,
  }, 'thresholds'));
});

/**
 * 视觉区模块总信息（对齐 manage.visual）
 * GET /api/visual
 */
app.get('/api/visual', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('visual', data.visual));
});

/**
 * 视觉区子信息（默认视图）
 * GET /api/visual/view
 */
app.get('/api/visual/view', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('visual', {
    activeView: data.visual.activeView,
  }, 'view'));
});

/**
 * 更新视觉区子信息（默认视图）
 * PUT /api/visual/view
 */
app.put('/api/visual/view', (req, res) => {
  const activeView = typeof req.body?.activeView === 'string' ? req.body.activeView.trim() : '';

  if (!VISUAL_VIEW_OPTIONS.includes(activeView)) {
    return res.status(400).json({
      success: false,
      message: `activeView 不合法，可选：${VISUAL_VIEW_OPTIONS.join(' / ')}`,
    });
  }

  systemState.visual.activeView = activeView;

  return res.json(buildModuleResponse('visual', {
    activeView: systemState.visual.activeView,
  }, 'view'));
});

/**
 * 视觉区子信息（坐标）
 * GET /api/visual/position
 */
app.get('/api/visual/position', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('visual', {
    airportLongitude: data.visual.airportLongitude,
    airportLatitude: data.visual.airportLatitude,
    droneLongitude: data.visual.droneLongitude,
    droneLatitude: data.visual.droneLatitude,
  }, 'position'));
});

/**
 * 更新视觉区子信息（坐标）
 * PUT /api/visual/position
 */
app.put('/api/visual/position', (req, res) => {
  const rawAirportLongitude = toFiniteNumber(req.body?.airportLongitude);
  const rawAirportLatitude = toFiniteNumber(req.body?.airportLatitude);
  const rawDroneLongitude = toFiniteNumber(req.body?.droneLongitude);
  const rawDroneLatitude = toFiniteNumber(req.body?.droneLatitude);

  const hasAnyValidField = [rawAirportLongitude, rawAirportLatitude, rawDroneLongitude, rawDroneLatitude]
    .some((value) => value !== null);

  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：airportLongitude/airportLatitude/droneLongitude/droneLatitude',
    });
  }

  if (rawAirportLongitude !== null) {
    systemState.visual.airportLongitude = +clampNumber(rawAirportLongitude, -180, 180).toFixed(6);
  }
  if (rawAirportLatitude !== null) {
    systemState.visual.airportLatitude = +clampNumber(rawAirportLatitude, -90, 90).toFixed(6);
  }
  if (rawDroneLongitude !== null) {
    systemState.visual.droneLongitude = +clampNumber(rawDroneLongitude, -180, 180).toFixed(6);
  }
  if (rawDroneLatitude !== null) {
    systemState.visual.droneLatitude = +clampNumber(rawDroneLatitude, -90, 90).toFixed(6);
  }

  return res.json(buildModuleResponse('visual', {
    airportLongitude: systemState.visual.airportLongitude,
    airportLatitude: systemState.visual.airportLatitude,
    droneLongitude: systemState.visual.droneLongitude,
    droneLatitude: systemState.visual.droneLatitude,
  }, 'position'));
});

/**
 * 视觉区子信息（航线）
 * GET /api/visual/route
 */
app.get('/api/visual/route', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('visual', {
    routePath: data.visual.routePath,
    routeAltitude: data.visual.routeAltitude,
  }, 'route'));
});

/**
 * 更新视觉区子信息（航线）
 * PUT /api/visual/route
 */
app.put('/api/visual/route', (req, res) => {
  const routePath = typeof req.body?.routePath === 'string' ? req.body.routePath.trim() : '';
  const routeAltitude = toFiniteNumber(req.body?.routeAltitude);

  if (!routePath && routeAltitude === null) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：routePath/routeAltitude',
    });
  }

  if (routePath) {
    const routePoints = parseRoutePathPoints(routePath);
    if (routePoints.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'routePath 格式错误，至少提供两个合法经纬度点，例如：116.39,39.90;116.41,39.91',
      });
    }
    systemState.visual.routePath = routePoints
      .map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
      .join(';');
  }

  if (routeAltitude !== null) {
    systemState.visual.routeAltitude = clampNumber(Math.round(routeAltitude), 0, 5000);
  }

  return res.json(buildModuleResponse('visual', {
    routePath: systemState.visual.routePath,
    routeAltitude: systemState.visual.routeAltitude,
  }, 'route'));
});

/**
 * 视频流配置
 * GET /api/video/stream-config
 */
app.get('/api/video/stream-config', (req, res) => {
  res.json(buildVideoStreamConfig());
});

/**
 * 更新视频流配置
 * PUT /api/video/stream-config
 */
app.put('/api/video/stream-config', (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : null;

  if (!payload) {
    return res.status(400).json({
      success: false,
      message: '请求体必须为对象',
    });
  }

  let updated = false;

  const startupTimeoutMs = toFiniteNumber(payload.startupTimeoutMs);
  if (startupTimeoutMs !== null) {
    systemState.video.startupTimeoutMs = clampNumber(Math.round(startupTimeoutMs), 3000, 20000);
    updated = true;
  }

  const retryDelayMs = toFiniteNumber(payload.retryDelayMs);
  if (retryDelayMs !== null) {
    systemState.video.retryDelayMs = clampNumber(Math.round(retryDelayMs), 100, 5000);
    updated = true;
  }

  if (typeof payload.loop === 'boolean') {
    systemState.video.loop = payload.loop;
    updated = true;
  }

  if (payload.realtime && typeof payload.realtime === 'object') {
    const realtime = payload.realtime;

    if (typeof realtime.enabled === 'boolean') {
      systemState.video.realtime.enabled = realtime.enabled;
      updated = true;
    }

    if (typeof realtime.label === 'string') {
      systemState.video.realtime.label = pickString(realtime.label, systemState.video.realtime.label);
      updated = true;
    }

    if (typeof realtime.hlsUrl === 'string') {
      const hlsUrl = realtime.hlsUrl.trim();
      if (hlsUrl && !isValidHttpUrl(hlsUrl)) {
        return res.status(400).json({
          success: false,
          message: 'realtime.hlsUrl 必须为合法的 http/https 地址',
        });
      }
      systemState.video.realtime.hlsUrl = hlsUrl;
      updated = true;
    }

    if (typeof realtime.mp4Url === 'string') {
      const mp4Url = realtime.mp4Url.trim();
      if (mp4Url && !isValidHttpUrl(mp4Url)) {
        return res.status(400).json({
          success: false,
          message: 'realtime.mp4Url 必须为合法的 http/https 地址',
        });
      }
      systemState.video.realtime.mp4Url = mp4Url;
      updated = true;
    }
  }

  if (Array.isArray(payload.profiles)) {
    const profiles = payload.profiles.map(normalizeVideoProfile).filter(Boolean);

    if (!profiles.length) {
      return res.status(400).json({
        success: false,
        message: 'profiles 至少包含一个合法视频源，且 url 必须为 http/https',
      });
    }

    systemState.video.profiles = profiles;
    updated = true;
  }

  if (!updated) {
    return res.status(400).json({
      success: false,
      message: '未检测到可更新字段，可用字段：startupTimeoutMs/retryDelayMs/loop/realtime/profiles',
    });
  }

  return res.json({
    success: true,
    message: '视频流配置已更新',
    config: buildVideoStreamConfig(),
  });
});

/**
 * 无人机模块总信息
 * GET /api/drone
 */
app.get('/api/drone', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('drone', data.drone));
});

/**
 * 无人机子信息（飞行态）
 * GET /api/drone/flight
 */
app.get('/api/drone/flight', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('drone', {
    roadSection: data.drone.roadSection,
    flightSpeed: data.drone.flightSpeed,
    verticalSpeed: data.drone.verticalSpeed,
    altitude: data.drone.altitude,
    windSpeed: data.drone.windSpeed,
    airportDistance: data.drone.airportDistance,
    totalDistance: data.drone.totalDistance,
    battery: data.drone.battery,
    flightMode: data.drone.flightMode,
  }, 'flight'));
});

/**
 * 无人机子信息（机载存储）
 * GET /api/drone/storage
 */
app.get('/api/drone/storage', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('drone', {
    storageUsed: data.drone.storageUsed,
    storageTotal: data.drone.storageTotal,
  }, 'storage'));
});

/**
 * 机场模块总信息
 * GET /api/airport
 */
app.get('/api/airport', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('airport', data.airport));
});

/**
 * 机场子信息（环境态）
 * GET /api/airport/environment
 */
app.get('/api/airport/environment', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('airport', {
    status: data.airport.status,
    weather: data.airport.weather,
    windSpeed: data.airport.windSpeed,
    humidity: data.airport.humidity,
    outdoorTemp: data.airport.outdoorTemp,
    indoorTemp: data.airport.indoorTemp,
    networkSpeed: data.airport.networkSpeed,
    satellites: data.airport.satellites,
  }, 'environment'));
});

/**
 * 更新机场子信息（环境态）
 * PUT /api/airport/environment
 */
app.put('/api/airport/environment', (req, res) => {
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  const weather = typeof req.body?.weather === 'string' ? req.body.weather.trim() : '';
  const satellites = typeof req.body?.satellites === 'string' ? req.body.satellites.trim() : '';

  const rawWindSpeed = toFiniteNumber(req.body?.windSpeed);
  const rawHumidity = toFiniteNumber(req.body?.humidity);
  const rawOutdoorTemp = toFiniteNumber(req.body?.outdoorTemp);
  const rawIndoorTemp = toFiniteNumber(req.body?.indoorTemp);
  const rawNetworkSpeed = toFiniteNumber(req.body?.networkSpeed);

  const hasAnyValidField = Boolean(status || weather || satellites)
    || [rawWindSpeed, rawHumidity, rawOutdoorTemp, rawIndoorTemp, rawNetworkSpeed]
      .some((value) => value !== null);

  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：status/weather/windSpeed/humidity/outdoorTemp/indoorTemp/networkSpeed/satellites',
    });
  }

  if (status) {
    systemState.airport.status = status;
  }
  if (weather) {
    systemState.airport.weather = weather;
  }
  if (satellites) {
    systemState.airport.satellites = satellites;
  }
  if (rawWindSpeed !== null) {
    systemState.airport.windSpeed = +clampNumber(rawWindSpeed, 0, 60).toFixed(1);
  }
  if (rawHumidity !== null) {
    systemState.airport.humidity = clampNumber(Math.round(rawHumidity), 0, 100);
  }
  if (rawOutdoorTemp !== null) {
    systemState.airport.outdoorTemp = +clampNumber(rawOutdoorTemp, -40, 80).toFixed(1);
  }
  if (rawIndoorTemp !== null) {
    systemState.airport.indoorTemp = +clampNumber(rawIndoorTemp, -20, 80).toFixed(1);
  }
  if (rawNetworkSpeed !== null) {
    systemState.airport.networkSpeed = +clampNumber(rawNetworkSpeed, 0, 100000).toFixed(1);
  }

  return res.json(buildModuleResponse('airport', {
    status: systemState.airport.status,
    weather: systemState.airport.weather,
    windSpeed: systemState.airport.windSpeed,
    humidity: systemState.airport.humidity,
    outdoorTemp: systemState.airport.outdoorTemp,
    indoorTemp: systemState.airport.indoorTemp,
    networkSpeed: systemState.airport.networkSpeed,
    satellites: systemState.airport.satellites,
  }, 'environment'));
});

/**
 * 接收控制指令
 * 前端通过此接口发送各类控制命令
 * POST /api/control
 *
 * 请求体格式：
 * {
 *   "type": "camera.mode",          // 指令类型
 *   "payload": { "mode": "infrared" } // 指令参数
 * }
 *
 * 支持的指令类型：
 *   camera.mode     - 切换镜头模式 (wide/zoom/infrared/ai)
 *   camera.record   - 录像控制 (start/stop)
 *   camera.photo    - 拍照
 *   gimbal.move     - 云台移动 (up/down/left/right)
 *   gimbal.reset    - 云台回正
 *   gimbal.lookdown - 云台向下90度
 *   flight.move     - 飞行控制 (ascend/descend/forward/backward等)
 *   flight.pause    - 暂停飞行
 *   flight.resume   - 继续飞行
 *   flight.returnHome - 一键返航
 *   flight.mode     - 切换飞行模式 (auto/manual)
 *   light.toggle    - 灯光开关
 *   audio.play      - 播放音频
 *   audio.command   - 发送命令
 *   audio.tts       - 文字转语音
 */
app.post('/api/control', (req, res) => {
  const { type, payload } = req.body;

  // 参数校验
  if (!type) {
    return res.status(400).json({
      success: false,
      message: '缺少 type 参数',
    });
  }

  // 记录指令到日志
  const logEntry = {
    type,
    payload,
    timestamp: new Date().toISOString(),
  };
  systemState.controlLog.push(logEntry);

  // 只保留最近 100 条日志
  if (systemState.controlLog.length > MAX_CONTROL_LOG_LENGTH) {
    systemState.controlLog.shift();
  }

  // 根据指令类型处理相应逻辑
  let message = '';

  switch (type) {
    // ---- 镜头模式切换 ----
    case 'camera.mode':
      message = `镜头模式已切换为: ${payload?.mode || 'unknown'}`;
      break;

    // ---- 录像控制 ----
    case 'camera.record':
      systemState.drone.isRecording = payload?.action === 'start';
      message = payload?.action === 'start' ? '开始录像' : '停止录像';
      break;

    // ---- 拍照 ----
    case 'camera.photo':
      systemState.airport.photos += 1; // 照片计数 +1
      message = `拍照成功，当前照片总数: ${systemState.airport.photos}`;
      break;

    // ---- 云台控制 ----
    case 'gimbal.move':
      message = `云台移动: ${payload?.direction || 'unknown'}`;
      break;

    case 'gimbal.reset':
      message = '云台已回正';
      break;

    case 'gimbal.lookdown':
      message = '云台已向下';
      break;

    // ---- 飞行控制 ----
    case 'flight.move':
      message = `飞行控制: ${payload?.action || 'unknown'}`;
      break;

    case 'flight.pause':
      systemState.task.status = '已暂停';
      message = '飞行已暂停';
      break;

    case 'flight.resume':
      systemState.task.status = '执行中';
      message = '飞行已恢复';
      break;

    case 'flight.returnHome':
      systemState.task.status = '返航中';
      message = '无人机开始返航';
      break;

    // ---- 飞行模式切换 ----
    case 'flight.mode':
      systemState.drone.flightMode = payload?.mode || 'auto';
      message = `飞行模式切换为: ${payload?.mode || 'auto'}`;
      break;

    // ---- 灯光控制 ----
    case 'light.toggle':
      message = `${payload?.type} 灯光 ${payload?.state ? '开启' : '关闭'}`;
      break;

    // ---- 音频播放 ----
    case 'audio.play':
      message = `播放音频: ${payload?.file}${payload?.loop ? ' (循环)' : ''}`;
      break;

    // ---- 命令发送 ----
    case 'audio.command':
      message = `命令已发送: ${payload?.command || ''}`;
      break;

    // ---- 文字转语音 ----
    case 'audio.tts':
      message = `文字转语音请求: ${payload?.text || ''}`;
      break;

    // ---- 子机释放 ----
    case 'sub-drone.release':
      systemState.subDrone.state = '独立飞行';
      systemState.subDrone.mode = '巡检';
      message = '子机已释放，进入独立飞行模式';
      break;

    // ---- 子机召回 ----
    case 'sub-drone.recall':
      systemState.subDrone.state = '挂载中';
      systemState.subDrone.mode = '待命';
      message = '子机正在返回挂载';
      break;

    // ---- 未知指令 ----
    default:
      message = `未识别的指令类型: ${type}`;
  }

  console.log(`  → [控制] ${message}`);

  res.json({
    success: true,
    message,
    type,
    timestamp: new Date().toISOString(),
  });
});

/**
 * 获取机场存储信息
 * GET /api/airport/storage
 *
 * 说明：
 * - 该接口用于前端管理页面单独读取机场存储相关字段。
 * - 已兼容旧字段命名（storage / totalStorage）。
 */
app.get('/api/airport/storage', (req, res) => {
  syncAirportStorageAliases(systemState.airport);

  res.json({
    storageUsed: systemState.airport.storageUsed,
    storageTotal: systemState.airport.storageTotal,
    storage: systemState.airport.storage,
    totalStorage: systemState.airport.totalStorage,
  });
});

/**
 * 更新机场存储信息（预留接口）
 * PUT /api/airport/storage
 *
 * 请求体支持：
 * {
 *   "storageUsed": "0.10G",      // 必填（或传 storage）
 *   "storageTotal": "80G"        // 必填（或传 totalStorage）
 * }
 */
app.put('/api/airport/storage', (req, res) => {
  const storageUsed = req.body?.storageUsed ?? req.body?.storage;
  const storageTotal = req.body?.storageTotal ?? req.body?.totalStorage;

  if (!isValidStorageValue(storageUsed) || !isValidStorageValue(storageTotal)) {
    return res.status(400).json({
      success: false,
      message: 'storageUsed/storageTotal 格式错误，示例：0.05G、78G、1024M',
    });
  }

  systemState.airport.storageUsed = storageUsed.trim();
  systemState.airport.storageTotal = storageTotal.trim();
  syncAirportStorageAliases(systemState.airport);

  return res.json({
    success: true,
    message: '机场存储信息更新成功',
    data: {
      storageUsed: systemState.airport.storageUsed,
      storageTotal: systemState.airport.storageTotal,
      storage: systemState.airport.storage,
      totalStorage: systemState.airport.totalStorage,
    },
  });
});

/**
 * 任务模块总信息
 * GET /api/task
 */
app.get('/api/task', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('task', data.task));
});

/**
 * 任务子信息（进度态）
 * GET /api/task/progress
 */
app.get('/api/task/progress', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('task', {
    status: data.task.status,
    estimatedSeconds: data.task.estimatedSeconds,
    progressPercent: data.task.progressPercent,
    taskName: data.task.taskName,
    queueCount: data.task.queueCount,
  }, 'progress'));
});

/**
 * 更新任务子信息（进度态）
 * PUT /api/task/progress
 */
app.put('/api/task/progress', (req, res) => {
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  const taskName = typeof req.body?.taskName === 'string' ? req.body.taskName.trim() : '';
  const rawEstimatedSeconds = toFiniteNumber(req.body?.estimatedSeconds);
  const rawProgressPercent = toFiniteNumber(req.body?.progressPercent);
  const rawQueueCount = toFiniteNumber(req.body?.queueCount);

  if (status && !TASK_STATUS_OPTIONS.includes(status)) {
    return res.status(400).json({
      success: false,
      message: `status 不合法，可选：${TASK_STATUS_OPTIONS.join(' / ')}`,
    });
  }

  const hasAnyValidField = Boolean(status || taskName)
    || [rawEstimatedSeconds, rawProgressPercent, rawQueueCount]
      .some((value) => value !== null);

  if (!hasAnyValidField) {
    return res.status(400).json({
      success: false,
      message: '至少提供一个可更新字段：status/estimatedSeconds/progressPercent/taskName/queueCount',
    });
  }

  if (status) {
    systemState.task.status = status;
  }
  if (taskName) {
    systemState.task.taskName = taskName;
  }
  if (rawQueueCount !== null) {
    systemState.task.queueCount = clampNumber(Math.round(rawQueueCount), 1, 999);
  }

  const nextEstimatedSeconds = rawEstimatedSeconds !== null
    ? clampNumber(Math.round(rawEstimatedSeconds), 0, 480)
    : null;
  const nextProgressPercent = rawProgressPercent !== null
    ? clampNumber(Math.round(rawProgressPercent), 0, 100)
    : null;

  if (nextEstimatedSeconds !== null && nextProgressPercent !== null) {
    systemState.task.estimatedSeconds = nextEstimatedSeconds;
    systemState.task.progressPercent = nextProgressPercent;
  } else if (nextEstimatedSeconds !== null) {
    systemState.task.estimatedSeconds = nextEstimatedSeconds;
    systemState.task.progressPercent = clampNumber(Math.round((1 - (nextEstimatedSeconds / 480)) * 100), 0, 100);
  } else if (nextProgressPercent !== null) {
    systemState.task.progressPercent = nextProgressPercent;
    systemState.task.estimatedSeconds = clampNumber(Math.round((1 - (nextProgressPercent / 100)) * 480), 0, 480);
  }

  return res.json(buildModuleResponse('task', {
    status: systemState.task.status,
    estimatedSeconds: systemState.task.estimatedSeconds,
    progressPercent: systemState.task.progressPercent,
    taskName: systemState.task.taskName,
    queueCount: systemState.task.queueCount,
  }, 'progress'));
});

/**
 * 子机模块总信息
 * GET /api/sub-drone
 */
app.get('/api/sub-drone', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('subDrone', data.subDrone));
});

/**
 * 子机子信息（链路态）
 * GET /api/sub-drone/link
 */
app.get('/api/sub-drone/link', (req, res) => {
  const data = buildDashboardData();
  res.json(buildModuleResponse('subDrone', {
    state: data.subDrone.state,
    mode: data.subDrone.mode,
    signal: data.subDrone.signal,
    linkStatus: data.subDrone.linkStatus,
    battery: data.subDrone.battery,
    endurance: data.subDrone.endurance,
  }, 'link'));
});

/**
 * 获取接口元信息
 * GET /api/meta
 *
 * 说明：
 * - 便于前端或第三方系统动态感知后端能力。
 * - 包含预留接口标识，便于后续平滑升级。
 */
app.get('/api/meta', (req, res) => {
  res.json({
    service: '无人机空地交通一体化系统 - Mock Backend',
    version: '1.5.0',
    port: PORT,
    endpoints: {
      health: 'GET /api/health',
      dashboard: 'GET /api/dashboard',
      modules: 'GET /api/modules',
      videoStreamConfig: 'GET /api/video/stream-config',
      videoStreamConfigPut: 'PUT /api/video/stream-config',
      weather: 'GET /api/weather',
      weatherCurrent: 'GET /api/weather/current',
      routeFlight: 'GET /api/route-flight',
      routeFlightMetrics: 'GET /api/route-flight/metrics',
      routeFlightLink: 'GET /api/route-flight/link',
      droneStatus: 'GET /api/drone-status',
      droneStatusMain: 'GET /api/drone-status/main',
      droneStatusMainPut: 'PUT /api/drone-status/main',
      droneStatusSubDrone: 'GET /api/drone-status/sub-drone',
      droneStatusSubDronePut: 'PUT /api/drone-status/sub-drone',
      droneStatusThresholds: 'GET /api/drone-status/thresholds',
      droneStatusThresholdsPut: 'PUT /api/drone-status/thresholds',
      visual: 'GET /api/visual',
      visualView: 'GET /api/visual/view',
      visualViewPut: 'PUT /api/visual/view',
      visualPosition: 'GET /api/visual/position',
      visualPositionPut: 'PUT /api/visual/position',
      visualRoute: 'GET /api/visual/route',
      visualRoutePut: 'PUT /api/visual/route',
      drone: 'GET /api/drone',
      droneFlight: 'GET /api/drone/flight',
      droneStorage: 'GET /api/drone/storage',
      airport: 'GET /api/airport',
      airportEnvironment: 'GET /api/airport/environment',
      airportEnvironmentPut: 'PUT /api/airport/environment',
      task: 'GET /api/task',
      taskProgress: 'GET /api/task/progress',
      taskProgressPut: 'PUT /api/task/progress',
      subDrone: 'GET /api/sub-drone',
      subDroneLink: 'GET /api/sub-drone/link',
      control: 'POST /api/control',
      controlLog: 'GET /api/control/log',
      airportStorageGet: 'GET /api/airport/storage',
      airportStoragePut: 'PUT /api/airport/storage',
      reservedIngest: 'POST /api/reserved/dashboard/ingest',
      reservedVideoStream: 'POST /api/reserved/video/stream',
    },
    moduleApis: {
      standard: getManageModuleApiMap(),
      compatibility: getLegacyModuleApiMap(),
    },
    supportedControlTypes: SUPPORTED_CONTROL_TYPES,
    reserved: {
      ingestEnabled: true,
      note: '当前为Mock预留入口，支持接入真实无人机状态与实时视频流中间件。',
    },
  });
});

/**
 * 预留接口：外部系统推送仪表盘数据
 * POST /api/reserved/dashboard/ingest
 *
 * 用途：
 * - 未来接入真实设备/消息总线时，可由适配器将实时状态推入此接口。
 * - 当前仅做字段级合并示例，未知字段会被忽略。
 */
app.post('/api/reserved/dashboard/ingest', (req, res) => {
  const payload = req.body;

  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({
      success: false,
      message: '请求体必须为对象',
    });
  }

  mergeReservedDashboardPayload(payload);

  return res.json({
    success: true,
    message: '预留数据接收成功',
    acceptedKeys: RESERVED_INGEST_KEYS.filter((key) => payload[key] && typeof payload[key] === 'object'),
    dashboard: buildDashboardData(),
  });
});

/**
 * 预留接口：外部系统推送实时视频流地址
 * POST /api/reserved/video/stream
 */
app.post('/api/reserved/video/stream', (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : null;

  if (!payload) {
    return res.status(400).json({
      success: false,
      message: '请求体必须为对象',
    });
  }

  const hlsUrl = typeof payload.hlsUrl === 'string' ? payload.hlsUrl.trim() : null;
  const mp4Url = typeof payload.mp4Url === 'string' ? payload.mp4Url.trim() : null;

  if (hlsUrl !== null && hlsUrl && !isValidHttpUrl(hlsUrl)) {
    return res.status(400).json({
      success: false,
      message: 'hlsUrl 必须为合法的 http/https 地址',
    });
  }

  if (mp4Url !== null && mp4Url && !isValidHttpUrl(mp4Url)) {
    return res.status(400).json({
      success: false,
      message: 'mp4Url 必须为合法的 http/https 地址',
    });
  }

  if (typeof payload.enabled === 'boolean') {
    systemState.video.realtime.enabled = payload.enabled;
  }

  if (typeof payload.label === 'string') {
    systemState.video.realtime.label = pickString(payload.label, systemState.video.realtime.label);
  }

  if (hlsUrl !== null) {
    systemState.video.realtime.hlsUrl = hlsUrl;
  }

  if (mp4Url !== null) {
    systemState.video.realtime.mp4Url = mp4Url;
  }

  if (hlsUrl || mp4Url) {
    systemState.video.realtime.enabled = true;
  }

  return res.json({
    success: true,
    message: '实时视频流配置已接收',
    config: buildVideoStreamConfig(),
  });
});

/**
 * 获取控制指令日志
 * GET /api/control/log
 * 可用于调试和审计
 */
app.get('/api/control/log', (req, res) => {
  res.json({
    total: systemState.controlLog.length,
    logs: systemState.controlLog.slice(-20), // 返回最近 20 条
  });
});

// 未匹配路由统一返回，便于联调定位接口拼写问题
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `接口不存在: ${req.method} ${req.path}`,
    hint: '可通过 GET /api/meta 查看当前可用接口列表',
  });
});


// ==================== 启动服务器 ====================

const server = app.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║  无人机空地交通一体化系统 - 后端服务     ║');
  console.log('  ╠══════════════════════════════════════════╣');
  console.log(`  ║  服务地址: http://localhost:${PORT}         ║`);
  console.log('  ║  API 文档:                               ║');
  console.log(`  ║    GET  /api/health      健康检查        ║`);
  console.log(`  ║    GET  /api/dashboard   仪表盘数据      ║`);
  console.log(`  ║    GET  /api/modules     模块总览        ║`);
  console.log(`  ║    GET  /api/weather     天气模块        ║`);
  console.log(`  ║    GET  /api/route-flight 航线飞行模块   ║`);
  console.log(`  ║    GET  /api/drone-status 无人机状态模块 ║`);
  console.log(`  ║    GET  /api/visual      视觉区模块      ║`);
  console.log(`  ║    GET  /api/drone       无人机模块      ║`);
  console.log(`  ║    GET  /api/airport     机场模块        ║`);
  console.log(`  ║    GET  /api/task        任务模块        ║`);
  console.log(`  ║    GET  /api/sub-drone   子机模块        ║`);
  console.log(`  ║    POST /api/control     控制指令        ║`);
  console.log(`  ║    GET  /api/control/log 指令日志        ║`);
  console.log(`  ║    GET  /api/airport/storage  存储查询   ║`);
  console.log(`  ║    PUT  /api/airport/storage  存储更新   ║`);
  console.log(`  ║    GET  /api/video/stream-config 视频流  ║`);
  console.log(`  ║    PUT  /api/video/stream-config 更新流  ║`);
  console.log(`  ║    GET  /api/meta        接口元信息      ║`);
  console.log(`  ║    POST /api/reserved/dashboard/ingest   ║`);
  console.log(`  ║    POST /api/reserved/video/stream       ║`);
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用，请先释放端口或修改 PORT 环境变量。`);
    process.exit(1);
  }

  if (error.code === 'EACCES') {
    console.error(`没有权限监听端口 ${PORT}，请使用有权限的端口或管理员权限运行。`);
    process.exit(1);
  }

  console.error('后端启动失败：', error);
  process.exit(1);
});
