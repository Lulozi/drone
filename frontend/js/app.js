/**
 * ============================================================
 * 无人机空地交通一体化系统 - 前端交互脚本
 * ============================================================
 *
 * 文件说明：
 * 本文件负责管理前端所有的用户交互逻辑，包括：
 *   - 后端 API 通信（带降级到静态数据的能力）
 *   - 按钮点击事件处理
 *   - 实时数据刷新与 UI 更新
 *   - 键盘快捷键支持
 *   - 通知弹窗系统
 *
 * 架构说明：
 *   前端通过 API 模块与后端通信，当后端不可用时，
 *   自动降级为使用内置的静态模拟数据，保证页面始终可用。
 *
 * ============================================================
 */

// ==================== 配置常量 ====================

/** 后端 API 基础地址
 *  - 生产环境（nginx 80）：同源代理，使用空字符串
 *  - 本地开发（Python http.server 8080 等非 80/443 端口）：直连后端 8790
 */
const DEFAULT_API_BASE_URL = (function () {
  var p = location.port;
  // 80 / 443 / '' → 生产 nginx，依赖反向代理，不加前缀
  if (!p || p === '80' || p === '443') return '';
  // 其他端口（8080 开发服务器）→ 直连 Node 后端
  return 'http://' + location.hostname + ':8790';
}());

/** 管理面板配置存储键 */
const DASHBOARD_CONFIG_KEY = 'droneDashboardManageConfig';

/** 数据来源模式 */
const DATA_SOURCE_MODES = ['backend', 'manual', 'random'];

/** 数据自动刷新间隔（毫秒） */
const REFRESH_INTERVAL = 3000;

/** 通知弹窗自动消失时间（毫秒） */
const TOAST_DURATION = 3000;

/** 右下角最多展示弹窗条数 */
const MAX_TOAST_COUNT = 4;

/** 任务总时长（秒），默认 8 分钟 */
const TASK_TOTAL_SECONDS = 480;

/** 任务仪表盘配置 */
const TASK_GAUGE_MAX_ARC = 400;
const TASK_GAUGE_CIRCLE_LENGTH = 534;
const TASK_GAUGE_LABEL_START_ANGLE = 45;
const TASK_GAUGE_LABEL_SWEEP_ANGLE = 270;
const TASK_GAUGE_LABEL_RADIUS = 96;

let airportLiveMap = null;
let route3DMap = null;
let airportMapAirportMarker = null;
let airportMapDroneMarker = null;
let routeMapAirportMarker = null;
let routeMapDroneMarker = null;
let visualViewOverride = null;
let latestVisualData = null;
const mapInteractionState = {
  airport: { userAdjusted: false, autoFitted: false },
  route: { userAdjusted: false, autoFitted: false },
};


// ==================== API 通信模块 ====================

/**
 * API 通信模块
 * 负责与后端服务器的所有通信，包含请求封装和错误处理
 */
const ApiService = {

  /**
   * 发起 GET 请求
   * @param {string} endpoint - API 端点路径，例如 '/api/dashboard'
   * @returns {Promise<Object|null>} 返回 JSON 数据，失败时返回 null
   */
  async get(endpoint) {
    try {
      const response = await fetch(`${getActiveApiBaseUrl()}${endpoint}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      // 后端不可用时静默失败，使用静态数据
      console.warn(`[API] GET ${endpoint} 失败，使用静态数据:`, error.message);
      return null;
    }
  },

  /**
   * 发起 POST 请求（用于发送控制指令）
   * @param {string} endpoint - API 端点路径
   * @param {Object} data - 请求体数据
   * @returns {Promise<Object|null>} 返回响应数据
   */
  async post(endpoint, data) {
    try {
      const response = await fetch(`${getActiveApiBaseUrl()}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      console.warn(`[API] POST ${endpoint} 失败:`, error.message);
      return null;
    }
  },

  /**
   * 获取仪表盘全部数据
   * @returns {Promise<Object|null>} 仪表盘数据对象
   */
  async getDashboard() {
    return this.get('/api/dashboard');
  },

  /**
   * 发送控制指令到后端
   * @param {string} type - 指令类型，例如 'gimbal.up', 'camera.mode'
   * @param {Object} payload - 指令参数
   * @returns {Promise<Object|null>} 响应结果
   */
  async sendControl(type, payload = {}) {
    return this.post('/api/control', { type, payload });
  },
};


// ==================== 静态模拟数据 ====================

/**
 * 默认模拟数据
 * 当后端不可用时，页面使用这些数据进行展示
 * 数据结构与后端 API 返回格式保持一致
 */
const MockData = {
  // -- 天气数据 --
  weather: {
    condition: '晴天',        // 天气状况
    windSpeed: 0,              // 风速 m/s
    temperature: 35.6,         // 温度 °C
  },

  // -- 无人机飞行数据（主机/载机） --
  drone: {
    roadSection: 'K2618+793',  // 当前路段号
    flightSpeed: 10.03,        // 飞行速度 m/s
    verticalSpeed: 0.00,       // 垂直速度 m/s
    linkMode: '4G融合',        // 链路模式
    satelliteQuality: '33 RTK', // 搜星质量
    windSpeed: 2.50,           // 当前风速 m/s
    altitude: 190.92,          // 地面高度 m
    uploadQuality: 100,        // 上传质量 %
    downloadQuality: 100,      // 下载质量 %
    airportDistance: 277.05,   // 机场距离 m
    totalDistance: 122.54,     // 累计里程 km
    storageUsed: '20.78G',    // 已用存储
    storageTotal: '29G',      // 总存储
    gpsSatellites: 32,        // GPS 卫星数
    battery: 71,              // 电量百分比
    signalDb: -62,            // 信号强度 dB
    signal: '强',              // 信号质量
  },

  // -- 子机/侦察机数据 --
  subDrone: {
    state: '挂载中',           // 状态：挂载中/独立飞行/离线
    battery: 98,              // 电量 %
    mode: '待命',              // 工作模式
    endurance: 25,            // 续航时间 min
    signalDb: -66,            // 信号强度 dB
    signal: '强',              // 信号质量
    linkStatus: '正常',        // 编队链路状态
  },

  // -- 机场数据 --
  airport: {
    status: '工作中',
    windSpeed: 0,
    outdoorTemp: 35.6,
    indoorTemp: 41.1,
    weather: '晴天',
    humidity: 53,
    networkSpeed: 717.8,
    satellites: '6 rtk',
    storage: '0.05G/78G',
    storageTotal: '78G',
    storageUsed: '0.05G',
    photos: 0,
    tasks: 1554,
  },

  // -- 任务数据（进度与剩余时间联动，总时长 8 分钟） --
  task: {
    status: '执行中',
    estimatedSeconds: Math.round((1 - 0.21) * 480),  // 由进度计算剩余时间 = 379秒
    progressPercent: 21,     // 任务完成进度（%）
    taskName: '古水巡检03A', // 任务名称
    queueCount: 3,           // 任务队列数量，>1时显示叠加效果
    returnBattery: 30,       // 返航电量阈值（%）
    landBattery: 15,         // 降落电量阈值（%）
  },
  visual: {
    activeView: 'airport',
    airportLongitude: 116.397389,
    airportLatitude: 39.908722,
    droneLongitude: 116.412322,
    droneLatitude: 39.916109,
    routePath: '116.397389,39.908722;116.401258,39.911034;116.405476,39.913265;116.409082,39.914913;116.412322,39.916109',
    routeAltitude: 220,
  },
  ui: {
    batteryFullThreshold: 90,
    batteryHighThreshold: 70,
    batteryMediumThreshold: 40,
    batteryLowThreshold: 10,
    signalStrongThreshold: -65,
    signalMediumThreshold: -82,
    signalWeakThreshold: -95,
  },
};


// ==================== 管理面板配置 ====================

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepMerge(target, source) {
  if (!source || typeof source !== 'object') return target;

  Object.keys(source).forEach((key) => {
    const sourceValue = source[key];
    const targetValue = target[key];

    if (
      sourceValue &&
      typeof sourceValue === 'object' &&
      !Array.isArray(sourceValue) &&
      targetValue &&
      typeof targetValue === 'object' &&
      !Array.isArray(targetValue)
    ) {
      deepMerge(targetValue, sourceValue);
    } else {
      target[key] = sourceValue;
    }
  });

  return target;
}

function getDefaultManageConfig() {
  return {
    sourceMode: 'backend',
    apiBaseUrl: DEFAULT_API_BASE_URL,
    dashboardData: deepClone(MockData),
  };
}

function getManageConfig() {
  const defaults = getDefaultManageConfig();

  try {
    const raw = localStorage.getItem(DASHBOARD_CONFIG_KEY);
    if (!raw) return defaults;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    const sourceMode = DATA_SOURCE_MODES.includes(parsed.sourceMode)
      ? parsed.sourceMode
      : defaults.sourceMode;

    const apiBaseUrl = typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl.trim()
      ? parsed.apiBaseUrl.trim()
      : defaults.apiBaseUrl;

    const dashboardData = deepMerge(
      deepClone(MockData),
      parsed.dashboardData && typeof parsed.dashboardData === 'object' ? parsed.dashboardData : {},
    );

    return { sourceMode, apiBaseUrl, dashboardData };
  } catch (error) {
    console.warn('[配置] 读取管理面板配置失败，使用默认配置:', error.message);
    return defaults;
  }
}

function getActiveApiBaseUrl() {
  return getManageConfig().apiBaseUrl || DEFAULT_API_BASE_URL;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getBatteryThresholds(taskData, fallbackTaskData = null) {
  const rawReturn = Number(taskData?.returnBattery);
  const rawLand = Number(taskData?.landBattery);
  const fallbackReturn = Number(fallbackTaskData?.returnBattery);
  const fallbackLand = Number(fallbackTaskData?.landBattery);

  const returnCandidate = Number.isFinite(rawReturn)
    ? rawReturn
    : Number.isFinite(fallbackReturn)
      ? fallbackReturn
      : MockData.task.returnBattery;

  const returnThreshold = clamp(Math.round(returnCandidate), 0, 100);

  const landCandidate = Number.isFinite(rawLand)
    ? rawLand
    : Number.isFinite(fallbackLand)
      ? fallbackLand
      : MockData.task.landBattery;

  const landThreshold = clamp(Math.round(landCandidate), 0, returnThreshold);

  return { returnThreshold, landThreshold };
}

function getUiThresholds(uiData, fallbackUiData = null) {
  const fullValue = Number(uiData?.batteryFullThreshold);
  const highValue = Number(uiData?.batteryHighThreshold);
  const mediumValue = Number(uiData?.batteryMediumThreshold);
  const lowValue = Number(uiData?.batteryLowThreshold);

  const fallbackFullValue = Number(fallbackUiData?.batteryFullThreshold);
  const fallbackHighValue = Number(fallbackUiData?.batteryHighThreshold);
  const fallbackMediumValue = Number(fallbackUiData?.batteryMediumThreshold);
  const fallbackLowValue = Number(fallbackUiData?.batteryLowThreshold);

  const batteryFullThreshold = clamp(
    Math.round(
      Number.isFinite(fullValue)
        ? fullValue
        : Number.isFinite(fallbackFullValue)
          ? fallbackFullValue
          : MockData.ui.batteryFullThreshold,
    ),
    0,
    100,
  );

  const batteryHighThreshold = clamp(
    Math.round(
      Number.isFinite(highValue)
        ? highValue
        : Number.isFinite(fallbackHighValue)
          ? fallbackHighValue
          : MockData.ui.batteryHighThreshold,
    ),
    0,
    batteryFullThreshold,
  );

  const batteryMediumThreshold = clamp(
    Math.round(
      Number.isFinite(mediumValue)
        ? mediumValue
        : Number.isFinite(fallbackMediumValue)
          ? fallbackMediumValue
          : MockData.ui.batteryMediumThreshold,
    ),
    0,
    batteryHighThreshold,
  );

  const batteryLowThreshold = clamp(
    Math.round(
      Number.isFinite(lowValue)
        ? lowValue
        : Number.isFinite(fallbackLowValue)
          ? fallbackLowValue
          : MockData.ui.batteryLowThreshold,
    ),
    0,
    batteryMediumThreshold,
  );

  const signalStrongValue = Number(uiData?.signalStrongThreshold);
  const signalMediumValue = Number(uiData?.signalMediumThreshold);
  const signalWeakValue = Number(uiData?.signalWeakThreshold);

  const fallbackSignalStrong = Number(fallbackUiData?.signalStrongThreshold);
  const fallbackSignalMedium = Number(fallbackUiData?.signalMediumThreshold);
  const fallbackSignalWeak = Number(fallbackUiData?.signalWeakThreshold);

  const looksLikeLegacyPercentScale = [
    signalStrongValue,
    signalMediumValue,
    signalWeakValue,
    fallbackSignalStrong,
    fallbackSignalMedium,
    fallbackSignalWeak,
  ]
    .some((value) => Number.isFinite(value) && value > 20);

  if (looksLikeLegacyPercentScale) {
    return {
      batteryFullThreshold,
      batteryHighThreshold,
      batteryMediumThreshold,
      batteryLowThreshold,
      signalStrongThreshold: MockData.ui.signalStrongThreshold,
      signalMediumThreshold: MockData.ui.signalMediumThreshold,
      signalWeakThreshold: MockData.ui.signalWeakThreshold,
    };
  }

  const signalStrongThreshold = clamp(
    Math.round(
      Number.isFinite(signalStrongValue)
        ? signalStrongValue
        : Number.isFinite(fallbackSignalStrong)
          ? fallbackSignalStrong
          : MockData.ui.signalStrongThreshold,
    ),
    -120,
    20,
  );

  const signalMediumThreshold = clamp(
    Math.round(
      Number.isFinite(signalMediumValue)
        ? signalMediumValue
        : Number.isFinite(fallbackSignalMedium)
          ? fallbackSignalMedium
          : MockData.ui.signalMediumThreshold,
    ),
    -120,
    signalStrongThreshold,
  );

  const signalWeakThreshold = clamp(
    Math.round(
      Number.isFinite(signalWeakValue)
        ? signalWeakValue
        : Number.isFinite(fallbackSignalWeak)
          ? fallbackSignalWeak
          : MockData.ui.signalWeakThreshold,
    ),
    -120,
    signalMediumThreshold,
  );

  return {
    batteryFullThreshold,
    batteryHighThreshold,
    batteryMediumThreshold,
    batteryLowThreshold,
    signalStrongThreshold,
    signalMediumThreshold,
    signalWeakThreshold,
  };
}

function normalizeSignalDb(signalValue, fallbackValue = -82) {
  if (typeof signalValue === 'number' && Number.isFinite(signalValue)) {
    return clamp(Math.round(signalValue), -120, 20);
  }

  const text = String(signalValue ?? '').trim();
  const lower = text.toLowerCase();

  if (!text) {
    return clamp(Math.round(fallbackValue), -120, 20);
  }

  const numberMatch = text.match(/-?\d+(\.\d+)?/);
  if (numberMatch) {
    return clamp(Math.round(Number(numberMatch[0])), -120, 20);
  }

  if (['强', 'high', 'strong', 'excellent'].includes(lower)) return -62;
  if (['中', 'medium', 'fair', '一般'].includes(lower)) return -80;
  if (['弱', 'low', 'poor'].includes(lower)) return -94;
  if (['无', 'none', 'offline', '离线', '失联', '0'].includes(lower)) return -110;

  return clamp(Math.round(fallbackValue), -120, 20);
}

function getSignalLevelFromDb(signalDb, uiThresholds) {
  if (signalDb >= uiThresholds.signalStrongThreshold) return 'strong';
  if (signalDb >= uiThresholds.signalMediumThreshold) return 'medium';
  if (signalDb >= uiThresholds.signalWeakThreshold) return 'weak';
  return 'none';
}

function updateSignalVisual(groupName, signalValue, uiThresholds, fallbackDb = -82) {
  const signalEl = document.getElementById(`drone-${groupName}-signal`);
  const dotEl = document.getElementById(`drone-${groupName}-dot`);
  const signalDb = normalizeSignalDb(signalValue, fallbackDb);
  const signalLevel = getSignalLevelFromDb(signalDb, uiThresholds);

  if (signalEl) {
    signalEl.textContent = `${signalDb} dB`;
    signalEl.classList.remove('drone-param__value--good', 'drone-param__value--fair', 'drone-param__value--poor', 'drone-param__value--none');

    if (signalLevel === 'strong') {
      signalEl.classList.add('drone-param__value--good');
    } else if (signalLevel === 'medium') {
      signalEl.classList.add('drone-param__value--fair');
    } else if (signalLevel === 'weak') {
      signalEl.classList.add('drone-param__value--poor');
    } else {
      signalEl.classList.add('drone-param__value--none');
    }
  }

  if (dotEl) {
    dotEl.classList.remove(
      'status-dot--active',
      'status-dot--battery-normal',
      'status-dot--battery-warn',
      'status-dot--battery-danger',
      'status-dot--battery-empty',
      'status-dot--signal-strong',
      'status-dot--signal-medium',
      'status-dot--signal-weak',
      'status-dot--signal-none',
    );

    dotEl.classList.add(`status-dot--signal-${signalLevel}`);
  }
}

function getBatteryLevel(batteryPercent, uiThresholds) {
  if (batteryPercent >= uiThresholds.batteryFullThreshold) return 'full';
  if (batteryPercent >= uiThresholds.batteryHighThreshold) return 'high';
  if (batteryPercent >= uiThresholds.batteryMediumThreshold) return 'medium';
  if (batteryPercent >= uiThresholds.batteryLowThreshold) return 'low';
  return 'empty';
}

function updateBatteryVisual(groupName, batteryPercent, uiThresholds) {
  const value = clamp(Math.round(Number(batteryPercent) || 0), 0, 100);
  const level = getBatteryLevel(value, uiThresholds);

  const batteryWrap = document.getElementById(`drone-${groupName}-battery-wrap`);
  const batteryIcon = document.getElementById(`drone-${groupName}-battery-icon`);
  const batteryText = document.getElementById(`drone-${groupName}-battery`);
  const iconEl = document.getElementById(`drone-${groupName}-icon`);

  if (batteryText) {
    batteryText.textContent = `${value}%`;
  }

  if (batteryIcon) {
    batteryIcon.classList.remove('fa-battery-full', 'fa-battery-three-quarters', 'fa-battery-half', 'fa-battery-quarter', 'fa-battery-empty');

    if (level === 'full') {
      batteryIcon.classList.add('fa-battery-full');
    } else if (level === 'high') {
      batteryIcon.classList.add('fa-battery-three-quarters');
    } else if (level === 'medium') {
      batteryIcon.classList.add('fa-battery-half');
    } else if (level === 'low') {
      batteryIcon.classList.add('fa-battery-quarter');
    } else {
      batteryIcon.classList.add('fa-battery-empty');
    }
  }

  if (batteryWrap) {
    batteryWrap.classList.remove(
      'drone-status-card__battery--normal',
      'drone-status-card__battery--warn',
      'drone-status-card__battery--danger',
      'drone-status-card__battery--empty',
    );

    if (level === 'medium') {
      batteryWrap.classList.add('drone-status-card__battery--warn');
    } else if (level === 'low') {
      batteryWrap.classList.add('drone-status-card__battery--danger');
    } else if (level === 'empty') {
      batteryWrap.classList.add('drone-status-card__battery--empty');
    } else {
      batteryWrap.classList.add('drone-status-card__battery--normal');
    }
  }

  if (iconEl) {
    iconEl.classList.remove(
      'drone-status-icon--strong',
      'drone-status-icon--medium',
      'drone-status-icon--weak',
      'drone-status-icon--none',
    );

    if (level === 'medium') {
      iconEl.classList.add('drone-status-icon--medium');
    } else if (level === 'low') {
      iconEl.classList.add('drone-status-icon--weak');
    } else if (level === 'empty') {
      iconEl.classList.add('drone-status-icon--none');
    } else {
      iconEl.classList.add('drone-status-icon--strong');
    }
  }
}

function generateRandomDashboardData(baseData) {
  const randomData = deepClone(baseData);

  if (randomData.weather) {
    const weatherOptions = ['晴天', '多云', '阴天'];
    randomData.weather.condition = weatherOptions[Math.floor(Math.random() * weatherOptions.length)];
    randomData.weather.windSpeed = +clamp((randomData.weather.windSpeed || 0) + (Math.random() - 0.5) * 1.2, 0, 12).toFixed(1);
    randomData.weather.temperature = +clamp((randomData.weather.temperature || 30) + (Math.random() - 0.5) * 1.5, -20, 50).toFixed(1);
  }

  if (randomData.drone) {
    randomData.drone.flightSpeed = +clamp((randomData.drone.flightSpeed || 10) + (Math.random() - 0.5) * 1.4, 0, 35).toFixed(2);
    randomData.drone.verticalSpeed = +((Math.random() - 0.5) * 2).toFixed(2);
    randomData.drone.windSpeed = +clamp((randomData.drone.windSpeed || 2) + (Math.random() - 0.5) * 0.8, 0, 15).toFixed(2);
    randomData.drone.altitude = +clamp((randomData.drone.altitude || 190) + (Math.random() - 0.5) * 5, 10, 500).toFixed(2);
    randomData.drone.battery = clamp(Math.round((randomData.drone.battery || 70) + (Math.random() - 0.5) * 3), 0, 100);
    randomData.drone.signalDb = +clamp((randomData.drone.signalDb ?? -62) + (Math.random() - 0.5) * 4, -120, 20).toFixed(1);
    randomData.drone.uploadQuality = clamp(Math.round((randomData.drone.uploadQuality || 100) + (Math.random() - 0.5) * 4), 0, 100);
    randomData.drone.downloadQuality = clamp(Math.round((randomData.drone.downloadQuality || 100) + (Math.random() - 0.5) * 4), 0, 100);
  }

  if (randomData.subDrone) {
    randomData.subDrone.battery = clamp(Math.round((randomData.subDrone.battery || 98) + (Math.random() - 0.5) * 2), 0, 100);
    randomData.subDrone.signalDb = +clamp((randomData.subDrone.signalDb ?? -66) + (Math.random() - 0.5) * 4, -120, 20).toFixed(1);
  }

  if (randomData.task) {
    const nextProgress = clamp(Math.round((randomData.task.progressPercent || 20) + (Math.random() - 0.5) * 8), 0, 100);
    randomData.task.progressPercent = nextProgress;
    randomData.task.estimatedSeconds = Math.round((1 - nextProgress / 100) * TASK_TOTAL_SECONDS);
  }

  return randomData;
}


// ==================== 通知弹窗系统 ====================

/**
 * 显示一个通知弹窗
 * @param {string} message - 通知文字
 * @param {'info'|'success'|'warning'} type - 通知类型（影响颜色）
 */
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  while (container.children.length >= MAX_TOAST_COUNT) {
    container.firstElementChild?.remove();
  }

  // 创建通知元素
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;

  // 根据类型选择图标
  const iconMap = {
    info: 'fas fa-info-circle',
    success: 'fas fa-check-circle',
    warning: 'fas fa-exclamation-triangle',
  };

  toast.innerHTML = `<i class="${iconMap[type]}"></i> ${message}`;
  container.appendChild(toast);

  // 设置自动消失定时器
  setTimeout(() => {
    if (!toast.isConnected) return;
    toast.classList.add('toast--fade-out');
    // 动画结束后移除 DOM 元素
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, TOAST_DURATION);
}

function normalizeAirportStorage(airportData = {}) {
  const storageText = typeof airportData.storage === 'string' ? airportData.storage.trim() : '';
  const storageTotal = typeof airportData.storageTotal === 'string' ? airportData.storageTotal.trim() : '';
  const storageUsed = typeof airportData.storageUsed === 'string' ? airportData.storageUsed.trim() : '';

  if (storageText.includes('/')) {
    const [legacyUsed = '', legacyTotal = ''] = storageText.split('/');
    const normalizedUsed = legacyUsed.trim() || storageUsed || '--';
    const normalizedTotal = legacyTotal.trim() || storageTotal || '--';
    return `${normalizedUsed}/${normalizedTotal}`;
  }

  if (storageUsed && storageTotal) {
    return `${storageUsed}/${storageTotal}`;
  }

  if (storageText) {
    return storageTotal ? `${storageText}/${storageTotal}` : storageText;
  }

  return `${storageUsed || '--'}/${storageTotal || '--'}`;
}

function normalizeVisualConfig(visualData = {}, fallbackVisualData = {}) {
  const mergedVisualData = {
    ...MockData.visual,
    ...(fallbackVisualData && typeof fallbackVisualData === 'object' ? fallbackVisualData : {}),
    ...(visualData && typeof visualData === 'object' ? visualData : {}),
  };
  const toLongitude = (value, fallbackValue) => {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return fallbackValue;
    return Number(clamp(numericValue, -180, 180).toFixed(6));
  };

  const toLatitude = (value, fallbackValue) => {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return fallbackValue;
    return Number(clamp(numericValue, -90, 90).toFixed(6));
  };

  const parseRoutePath = (pathText) => {
    if (typeof pathText !== 'string') return [];

    return pathText
      .split(/[;\n]+/)
      .map((segment) => segment.trim())
      .filter(Boolean)
      .map((segment) => {
        const [rawLng = '', rawLat = ''] = segment.split(',');
        const lng = Number(rawLng.trim());
        const lat = Number(rawLat.trim());
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
        if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
        return [lng, lat];
      })
      .filter(Boolean);
  };

  const stringifyRoutePath = (points) => {
    return points
      .map(([lng, lat]) => `${Number(lng).toFixed(6)},${Number(lat).toFixed(6)}`)
      .join(';');
  };

  const airportLongitude = toLongitude(mergedVisualData.airportLongitude, MockData.visual.airportLongitude);
  const airportLatitude = toLatitude(mergedVisualData.airportLatitude, MockData.visual.airportLatitude);
  const droneLongitude = toLongitude(mergedVisualData.droneLongitude, MockData.visual.droneLongitude);
  const droneLatitude = toLatitude(mergedVisualData.droneLatitude, MockData.visual.droneLatitude);

  const routeCoordinates = parseRoutePath(mergedVisualData.routePath);
  const normalizedRouteCoordinates = routeCoordinates.length >= 2
    ? routeCoordinates
    : [
      [airportLongitude, airportLatitude],
      [
        Number(((airportLongitude + droneLongitude) / 2).toFixed(6)),
        Number(((airportLatitude + droneLatitude) / 2).toFixed(6)),
      ],
      [droneLongitude, droneLatitude],
    ];

  return {
    activeView: mergedVisualData.activeView === 'map' ? 'map' : 'airport',
    airportLongitude,
    airportLatitude,
    droneLongitude,
    droneLatitude,
    routeCoordinates: normalizedRouteCoordinates,
    routePath: stringifyRoutePath(normalizedRouteCoordinates),
    routeAltitude: clamp(Math.round(Number(mergedVisualData.routeAltitude) || MockData.visual.routeAltitude), 0, 5000),
  };
}

function createMapStyle({ withTerrain = false } = {}) {
  const style = {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: [
          'https://webst01.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
          'https://webst02.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
          'https://webst03.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
          'https://webst04.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}'
        ],
        tileSize: 256,
        attribution: '© 高德地图',
      },
    },
    layers: [
      {
        id: 'osm-raster',
        type: 'raster',
        source: 'osm',
      },
    ],
  };

  if (withTerrain) {
    style.sources.dem = {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      tileSize: 256,
      encoding: 'terrarium',
      attribution: '© Terrain tiles',
      maxzoom: 14,
    };
  }

  return style;
}

function normalizeVector(x, y) {
  const length = Math.hypot(x, y);
  if (length < 1e-6) return null;
  return [x / length, y / length];
}

function getAverageLatitude(points, fallbackLat = 0) {
  const validLatitudes = (Array.isArray(points) ? points : [])
    .map((point) => Number(point?.[1]))
    .filter((value) => Number.isFinite(value));

  if (!validLatitudes.length) {
    return fallbackLat;
  }

  return validLatitudes.reduce((sum, value) => sum + value, 0) / validLatitudes.length;
}

function createMetersProjector(referenceLat) {
  const metersPerLng = 111320 * Math.max(0.00001, Math.cos((referenceLat * Math.PI) / 180));
  const metersPerLat = 110540;

  return {
    toXY(lngLat) {
      const lng = Number(lngLat?.[0]);
      const lat = Number(lngLat?.[1]);
      return [lng * metersPerLng, lat * metersPerLat];
    },
    toLngLat(xy) {
      const x = Number(xy?.[0]);
      const y = Number(xy?.[1]);
      return [x / metersPerLng, y / metersPerLat];
    },
  };
}

function sanitizeRouteCoordinates(routeCoordinates) {
  const sourceCoordinates = Array.isArray(routeCoordinates) ? routeCoordinates : [];
  const sanitized = [];

  sourceCoordinates.forEach((point) => {
    const lng = Number(point?.[0]);
    const lat = Number(point?.[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    const currentPoint = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
    const previousPoint = sanitized[sanitized.length - 1];
    if (!previousPoint) {
      sanitized.push(currentPoint);
      return;
    }

    if (Math.abs(previousPoint[0] - currentPoint[0]) < 1e-7 && Math.abs(previousPoint[1] - currentPoint[1]) < 1e-7) {
      return;
    }

    sanitized.push(currentPoint);
  });

  return sanitized;
}

function buildPolylineRibbonPolygon(routeCoordinates, widthMeters) {
  const sanitizedCoordinates = sanitizeRouteCoordinates(routeCoordinates);
  if (sanitizedCoordinates.length < 2) return null;

  const projector = createMetersProjector(getAverageLatitude(sanitizedCoordinates, sanitizedCoordinates[0][1]));
  const pointsMeters = sanitizedCoordinates.map((point) => projector.toXY(point));
  const segmentNormals = [];

  for (let index = 0; index < pointsMeters.length - 1; index += 1) {
    const [startX, startY] = pointsMeters[index];
    const [endX, endY] = pointsMeters[index + 1];
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    const segmentDirection = normalizeVector(deltaX, deltaY);
    if (!segmentDirection) {
      segmentNormals.push(index > 0 ? segmentNormals[index - 1] : [0, 1]);
      continue;
    }
    const [dirX, dirY] = segmentDirection;
    segmentNormals.push([-dirY, dirX]);
  }

  const halfWidth = Math.max(1.2, Number(widthMeters) || 1.2) / 2;
  const leftSidePoints = [];
  const rightSidePoints = [];

  for (let index = 0; index < pointsMeters.length; index += 1) {
    const [pointX, pointY] = pointsMeters[index];

    let pointNormal;
    if (index === 0) {
      pointNormal = segmentNormals[0] || [0, 1];
    } else if (index === pointsMeters.length - 1) {
      pointNormal = segmentNormals[segmentNormals.length - 1] || [0, 1];
    } else {
      const previousNormal = segmentNormals[index - 1] || [0, 1];
      const nextNormal = segmentNormals[index] || previousNormal;
      const blendedNormal = normalizeVector(previousNormal[0] + nextNormal[0], previousNormal[1] + nextNormal[1]);
      pointNormal = blendedNormal || nextNormal;
    }

    const [normalX, normalY] = pointNormal;
    leftSidePoints.push(projector.toLngLat([pointX + normalX * halfWidth, pointY + normalY * halfWidth]));
    rightSidePoints.push(projector.toLngLat([pointX - normalX * halfWidth, pointY - normalY * halfWidth]));
  }

  const polygon = [...leftSidePoints, ...rightSidePoints.reverse()];
  if (!polygon.length) return null;
  polygon.push(leftSidePoints[0]);
  return polygon;
}

function buildRouteRibbonFeatureCollection(routeCoordinates, {
  widthMeters,
  baseAltitude,
  topAltitude,
} = {}) {
  const polygonCoordinates = buildPolylineRibbonPolygon(routeCoordinates, widthMeters);
  if (!polygonCoordinates) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          base: baseAltitude,
          height: topAltitude,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [polygonCoordinates],
        },
      },
    ],
  };
}

function findNearestRouteProjection(routeCoordinates, targetPoint) {
  const sanitizedCoordinates = sanitizeRouteCoordinates(routeCoordinates);
  if (sanitizedCoordinates.length < 2) {
    return null;
  }

  const referenceLat = getAverageLatitude([...sanitizedCoordinates, targetPoint], targetPoint?.[1] || 0);
  const projector = createMetersProjector(referenceLat);
  const targetXY = projector.toXY(targetPoint);

  let accumulatedLength = 0;
  let nearestResult = {
    segmentIndex: 0,
    segmentT: 0,
    projectionPoint: sanitizedCoordinates[0],
    progressLength: 0,
    distanceToRoute: Number.POSITIVE_INFINITY,
    totalLength: 0,
  };

  for (let index = 0; index < sanitizedCoordinates.length - 1; index += 1) {
    const startPoint = sanitizedCoordinates[index];
    const endPoint = sanitizedCoordinates[index + 1];
    const startXY = projector.toXY(startPoint);
    const endXY = projector.toXY(endPoint);

    const segmentX = endXY[0] - startXY[0];
    const segmentY = endXY[1] - startXY[1];
    const segmentLength = Math.hypot(segmentX, segmentY);

    if (segmentLength < 0.1) {
      continue;
    }

    const vectorToTargetX = targetXY[0] - startXY[0];
    const vectorToTargetY = targetXY[1] - startXY[1];
    const rawT = (vectorToTargetX * segmentX + vectorToTargetY * segmentY) / (segmentLength * segmentLength);
    const clampedT = clamp(rawT, 0, 1);

    const projectionXY = [
      startXY[0] + segmentX * clampedT,
      startXY[1] + segmentY * clampedT,
    ];

    const distanceToRoute = Math.hypot(targetXY[0] - projectionXY[0], targetXY[1] - projectionXY[1]);
    const progressLength = accumulatedLength + segmentLength * clampedT;

    if (distanceToRoute < nearestResult.distanceToRoute) {
      nearestResult = {
        segmentIndex: index,
        segmentT: clampedT,
        projectionPoint: projector.toLngLat(projectionXY),
        progressLength,
        distanceToRoute,
        totalLength: nearestResult.totalLength,
      };
    }

    accumulatedLength += segmentLength;
    nearestResult.totalLength = accumulatedLength;
  }

  return nearestResult;
}

function buildActiveRouteCoordinates(visualData) {
  const routeCoordinates = sanitizeRouteCoordinates(visualData.routeCoordinates);
  const dronePoint = [visualData.droneLongitude, visualData.droneLatitude];

  if (routeCoordinates.length < 2) {
    return sanitizeRouteCoordinates([
      [visualData.airportLongitude, visualData.airportLatitude],
      dronePoint,
    ]);
  }

  const nearestProjection = findNearestRouteProjection(routeCoordinates, dronePoint);
  if (!nearestProjection) {
    const fallbackPath = routeCoordinates.slice(0, -1);
    fallbackPath.push(dronePoint);
    return sanitizeRouteCoordinates(fallbackPath);
  }

  const activeCoordinates = routeCoordinates.slice(0, nearestProjection.segmentIndex + 1);
  activeCoordinates.push(nearestProjection.projectionPoint);

  const lastPoint = activeCoordinates[activeCoordinates.length - 1];
  const shouldAppendDronePoint = !lastPoint
    || Math.abs(lastPoint[0] - dronePoint[0]) > 1e-7
    || Math.abs(lastPoint[1] - dronePoint[1]) > 1e-7;

  if (shouldAppendDronePoint) {
    activeCoordinates.push(dronePoint);
  }

  return sanitizeRouteCoordinates(activeCoordinates);
}

function buildLineFeatureCollection(coordinates, altitude) {
  const sanitized = sanitizeRouteCoordinates(coordinates);
  if (sanitized.length < 2) return { type: 'FeatureCollection', features: [] };
  const coords3D = typeof altitude === 'number' && altitude > 0
    ? sanitized.map(([lng, lat]) => [lng, lat, altitude])
    : sanitized;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords3D } }],
  };
}

function computeDroneHeadingDeg(visualData) {
  const dronePoint = [visualData.droneLongitude, visualData.droneLatitude];
  const activeCoords = buildActiveRouteCoordinates(visualData);
  const anchor = activeCoords.length >= 2
    ? activeCoords[activeCoords.length - 2]
    : [visualData.airportLongitude, visualData.airportLatitude];
  const dlng = dronePoint[0] - anchor[0];
  const dlat = dronePoint[1] - anchor[1];
  if (Math.abs(dlng) < 1e-7 && Math.abs(dlat) < 1e-7) return 0;
  return ((Math.atan2(dlng, dlat) * 180 / Math.PI) + 360) % 360;
}

function createDroneRouteMarkerElement() {
  const el = document.createElement('div');
  el.className = 'geo-marker geo-marker--drone geo-marker--route-drone';
  el.innerHTML = '<i class="fas fa-helicopter"></i>'
    + '<span class="geo-marker__label geo-marker__alt-label"></span>';
  return el;
}

function buildRouteVisualFeatureCollections(visualData) {
  const routeAltitude = clamp(Math.round(Number(visualData.routeAltitude) || MockData.visual.routeAltitude), 0, 5000);
  const estimatedCoords = sanitizeRouteCoordinates(visualData.routeCoordinates);
  const activeCoords = buildActiveRouteCoordinates(visualData);

  return {
    estimatedLine: buildLineFeatureCollection(estimatedCoords, routeAltitude),
    activeLine: buildLineFeatureCollection(activeCoords, routeAltitude),
  };
}

function formatAltitudeText(value) {
  const numericValue = Number(value);
  const altitude = Number.isFinite(numericValue) ? clamp(Math.round(numericValue), 0, 5000) : MockData.visual.routeAltitude;
  return `${altitude}m`;
}

function createGeoMarkerElement(type, options = {}) {
  const marker = document.createElement('div');
  marker.className = `geo-marker geo-marker--${type}`;

  const customLabel = typeof options.label === 'string' ? options.label.trim() : '';
  const markerLabel = customLabel || (type === 'airport' ? '机场' : '无人机');

  if (type === 'airport') {
    marker.innerHTML = `<i class="fas fa-map-marker-alt"></i><span class="geo-marker__label">${markerLabel}</span>`;
  } else {
    marker.innerHTML = `<i class="fas fa-helicopter"></i><span class="geo-marker__label">${markerLabel}</span>`;
  }

  return marker;
}

function setGeoMarkerLabel(marker, labelText) {
  const markerElement = marker?.getElement?.();
  if (!markerElement) return;

  const labelElement = markerElement.querySelector('.geo-marker__label');
  if (labelElement) {
    labelElement.textContent = labelText;
  }
}

function disableMarkerPointerCapture(marker) {
  const markerElement = marker?.getElement?.();
  if (!markerElement) return;

  markerElement.style.pointerEvents = 'none';

  const markerContainer = markerElement.parentElement;
  if (markerContainer && markerContainer.classList.contains('maplibregl-marker')) {
    markerContainer.style.pointerEvents = 'none';
  }
}

function updateRouteAltitudeInfo() {
  setText('route-planned-altitude', '预计航线');
  setText('route-active-altitude', '执行航线');
  setText('route-drone-altitude', '无人机');
}

function createBoundsFromPoints(points) {
  if (!Array.isArray(points) || !points.length || !window.maplibregl) return null;
  const [firstLng, firstLat] = points[0];
  const bounds = new window.maplibregl.LngLatBounds([firstLng, firstLat], [firstLng, firstLat]);
  points.slice(1).forEach(([lng, lat]) => bounds.extend([lng, lat]));
  return bounds;
}

function markMapAdjusted(mapKey) {
  const state = mapInteractionState[mapKey];
  if (!state) return;
  state.userAdjusted = true;
}

function bindMiddleMouseRotate(map, mapKey) {
  const canvas = map.getCanvas();
  let isRotating = false;
  let lastClientX = 0;
  let lastClientY = 0;

  const handleMouseDown = (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    isRotating = true;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    canvas.style.cursor = 'grabbing';
    markMapAdjusted(mapKey);
  };

  const handleMouseMove = (event) => {
    if (!isRotating) return;
    event.preventDefault();

    const deltaX = event.clientX - lastClientX;
    const deltaY = event.clientY - lastClientY;
    lastClientX = event.clientX;
    lastClientY = event.clientY;

    map.rotateTo(map.getBearing() + deltaX * 0.35, { duration: 0 });
    map.setPitch(clamp(map.getPitch() - deltaY * 0.25, 0, 75));
  };

  const stopMiddleRotate = () => {
    if (!isRotating) return;
    isRotating = false;
    canvas.style.cursor = '';
  };

  canvas.addEventListener('mousedown', handleMouseDown);
  window.addEventListener('mousemove', handleMouseMove);
  window.addEventListener('mouseup', stopMiddleRotate);
  canvas.addEventListener('mouseleave', stopMiddleRotate);
  canvas.addEventListener('auxclick', (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });
}

function enableMapInteractions(map, mapKey) {
  map.dragRotate.enable();
  map.keyboard.enable();
  map.touchZoomRotate.enableRotation();
  if (map.touchPitch && typeof map.touchPitch.enable === 'function') {
    map.touchPitch.enable();
  }

  ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'].forEach((eventName) => {
    map.on(eventName, () => markMapAdjusted(mapKey));
  });

  bindMiddleMouseRotate(map, mapKey);
}

function fitMapBoundsOnce(map, mapKey, points, options = {}) {
  const state = mapInteractionState[mapKey];
  if (!map || !state || state.userAdjusted || state.autoFitted) {
    return;
  }

  const bounds = createBoundsFromPoints(points);
  if (!bounds) return;

  map.fitBounds(bounds, {
    padding: options.padding ?? 40,
    duration: 0,
    maxZoom: options.maxZoom ?? 14,
  });

  state.autoFitted = true;
}

function applyVisualView(visualData) {
  const isAirportView = visualData.activeView !== 'map';

  const tabAirport = document.getElementById('tab-airport');
  const tabMap = document.getElementById('tab-map');
  tabAirport?.classList.toggle('view-tab--active', isAirportView);
  tabMap?.classList.toggle('view-tab--active', !isAirportView);

  const airportView = document.getElementById('view-airport');
  const routeView = document.getElementById('view-route');
  airportView?.classList.toggle('view-content--hidden', !isAirportView);
  routeView?.classList.toggle('view-content--hidden', isAirportView);

  setTimeout(() => {
    if (isAirportView) {
      airportLiveMap?.resize();
    } else {
      route3DMap?.resize();
    }
  }, 40);
}

function ensureAirportLiveMap(visualData) {
  if (!window.maplibregl || airportLiveMap) return;

  const container = document.getElementById('airport-live-map');
  if (!container) return;

  airportLiveMap = new window.maplibregl.Map({
    container: 'airport-live-map',
    style: createMapStyle(),
    center: [visualData.airportLongitude, visualData.airportLatitude],
    zoom: 12.5,
    pitch: 38,
    bearing: -15,
    antialias: true,
    attributionControl: false,
    dragRotate: true,
    pitchWithRotate: true,
  });

  enableMapInteractions(airportLiveMap, 'airport');
  airportLiveMap.addControl(new window.maplibregl.NavigationControl({ showCompass: true }), 'top-right');

  airportMapAirportMarker = new window.maplibregl.Marker({
    element: createGeoMarkerElement('airport'),
    anchor: 'bottom',
  }).setLngLat([visualData.airportLongitude, visualData.airportLatitude]).addTo(airportLiveMap);

  airportMapDroneMarker = new window.maplibregl.Marker({
    element: createGeoMarkerElement('drone', { label: `无人机 ${formatAltitudeText(visualData.droneAltitude)}` }),
    anchor: 'bottom',
  }).setLngLat([visualData.droneLongitude, visualData.droneLatitude]).addTo(airportLiveMap);
}

function ensureRoute3DMap(visualData) {
  if (!window.maplibregl || route3DMap) return;

  const container = document.getElementById('route-3d-map');
  if (!container) return;

  const routeCenter = visualData.routeCoordinates[Math.floor(visualData.routeCoordinates.length / 2)]
    || [visualData.airportLongitude, visualData.airportLatitude];

  route3DMap = new window.maplibregl.Map({
    container: 'route-3d-map',
    style: createMapStyle(),
    center: routeCenter,
    zoom: 12.5,
    pitch: 38,
    bearing: -15,
    antialias: true,
    attributionControl: false,
    dragRotate: true,
    pitchWithRotate: true,
  });

  enableMapInteractions(route3DMap, 'route');
  route3DMap.addControl(new window.maplibregl.NavigationControl({ showCompass: true }), 'top-right');

  route3DMap.on('load', () => {
    const collections = buildRouteVisualFeatureCollections(visualData);

    // Elevated route line sources
    route3DMap.addSource('route-est-line-src', { type: 'geojson', data: collections.estimatedLine });
    route3DMap.addSource('route-act-line-src', { type: 'geojson', data: collections.activeLine });

    // Estimated route line (dashed, at altitude)
    route3DMap.addLayer({
      id: 'route-est-line-layer',
      type: 'line',
      source: 'route-est-line-src',
      paint: {
        'line-color': '#6ee0ff',
        'line-opacity': 0.55,
        'line-width': 2.5,
        'line-dasharray': [6, 4],
      },
    });

    // Active route line glow (at altitude)
    route3DMap.addLayer({
      id: 'route-act-line-glow',
      type: 'line',
      source: 'route-act-line-src',
      paint: {
        'line-color': '#00ff88',
        'line-opacity': 0.25,
        'line-width': 10,
        'line-blur': 5,
      },
    });

    // Active route line (at altitude)
    route3DMap.addLayer({
      id: 'route-act-line-layer',
      type: 'line',
      source: 'route-act-line-src',
      paint: {
        'line-color': '#00ff88',
        'line-opacity': 0.85,
        'line-width': 3,
      },
    });

    routeMapAirportMarker = new window.maplibregl.Marker({
      element: createGeoMarkerElement('airport'),
      anchor: 'bottom',
    }).setLngLat([visualData.airportLongitude, visualData.airportLatitude]).addTo(route3DMap);

    // Drone marker - consistent helicopter icon with altitude label
    const droneMarkerEl = createDroneRouteMarkerElement();
    routeMapDroneMarker = new window.maplibregl.Marker({
      element: droneMarkerEl,
      anchor: 'center',
    }).setLngLat([visualData.droneLongitude, visualData.droneLatitude]).addTo(route3DMap);
    disableMarkerPointerCapture(routeMapDroneMarker);

    const altLabel = droneMarkerEl.querySelector('.geo-marker__alt-label');
    if (altLabel) altLabel.textContent = formatAltitudeText(visualData.droneAltitude);
  });
}

function updateVisualMaps(visualData) {
  if (!window.maplibregl) {
    const airportMapContainer = document.getElementById('airport-live-map');
    const routeMapContainer = document.getElementById('route-3d-map');
    if (airportMapContainer) {
      airportMapContainer.classList.add('map-canvas--error');
      airportMapContainer.textContent = '地图资源加载失败，请检查网络。';
    }
    if (routeMapContainer) {
      routeMapContainer.classList.add('map-canvas--error');
      routeMapContainer.textContent = '3D地图资源加载失败，请检查网络。';
    }
    return;
  }

  ensureAirportLiveMap(visualData);
  ensureRoute3DMap(visualData);
  updateRouteAltitudeInfo();

  if (airportMapAirportMarker) {
    airportMapAirportMarker.setLngLat([visualData.airportLongitude, visualData.airportLatitude]);
  }
  if (airportMapDroneMarker) {
    airportMapDroneMarker.setLngLat([visualData.droneLongitude, visualData.droneLatitude]);
    setGeoMarkerLabel(airportMapDroneMarker, `无人机 ${formatAltitudeText(visualData.droneAltitude)}`);
  }
  if (airportLiveMap) {
    fitMapBoundsOnce(
      airportLiveMap,
      'airport',
      [
        [visualData.airportLongitude, visualData.airportLatitude],
        [visualData.droneLongitude, visualData.droneLatitude],
      ],
      { padding: 40, maxZoom: 14 },
    );
  }

  if (route3DMap) {
    const collections = buildRouteVisualFeatureCollections(visualData);

    ['route-est-line-src', 'route-act-line-src'].forEach((srcId, i) => {
      const data = [collections.estimatedLine, collections.activeLine][i];
      const src = route3DMap.getSource(srcId);
      if (src) src.setData(data);
    });

    if (routeMapDroneMarker) {
      routeMapDroneMarker.setLngLat([visualData.droneLongitude, visualData.droneLatitude]);
      const markerEl = routeMapDroneMarker.getElement();
      if (markerEl) {
        const altLabel = markerEl.querySelector('.geo-marker__alt-label');
        if (altLabel) altLabel.textContent = formatAltitudeText(visualData.droneAltitude);
      }
    }
  }

  if (routeMapAirportMarker) {
    routeMapAirportMarker.setLngLat([visualData.airportLongitude, visualData.airportLatitude]);
  }
  if (route3DMap) {
    fitMapBoundsOnce(route3DMap, 'route', visualData.routeCoordinates, { padding: 40, maxZoom: 14 });
  }
}


// ==================== UI 更新模块 ====================

/**
 * 用数据对象更新页面上所有的显示元素
 * @param {Object} data - 完整的仪表盘数据对象
 */
function updateDashboard(data) {
  const manageConfig = getManageConfig();
  const { returnThreshold, landThreshold } = getBatteryThresholds(data.task, manageConfig.dashboardData?.task);
  const uiThresholds = getUiThresholds(data.ui, manageConfig.dashboardData?.ui);
  const visualConfig = normalizeVisualConfig(data.visual, manageConfig.dashboardData?.visual);
  visualConfig.droneAltitude = clamp(
    Math.round(
      Number(data?.drone?.altitude)
      || Number(manageConfig.dashboardData?.drone?.altitude)
      || visualConfig.routeAltitude,
    ),
    0,
    5000,
  );
  if (visualViewOverride) {
    visualConfig.activeView = visualViewOverride;
  }
  latestVisualData = { ...visualConfig };

  // -- 更新天气信息 --
  if (data.weather) {
    setText('weather-text', data.weather.condition);
    setText('weather-wind', data.weather.windSpeed);
    setText('weather-temp', data.weather.temperature);
  }

  // -- 更新无人机飞行数据 --
  if (data.drone) {
    const d = data.drone;
    setText('road-section', `(路段号${d.roadSection})`);
    setText('flight-speed', `${d.flightSpeed} m/s`);
    setText('vertical-speed', `${d.verticalSpeed.toFixed(2)} m/s`);
    setText('link-mode', d.linkMode);
    setText('satellite-quality', d.satelliteQuality);
    setText('wind-speed', `${d.windSpeed} m/s`);
    setText('altitude', `${d.altitude} m`);
    setText('upload-quality', d.uploadQuality);
    setText('download-quality', d.downloadQuality);
    setText('airport-distance', `${d.airportDistance} m`);
    setText('total-distance', `${d.totalDistance} km`);
    setText('storage-capacity', `${d.storageUsed}/${d.storageTotal}`);
    setText('gps-satellites', `${d.gpsSatellites} GPS`);
    setText('battery-value', `${d.battery}%`);

    // 更新电量进度条宽度
    const batteryFill = document.getElementById('battery-fill');
    if (batteryFill) {
      batteryFill.style.width = `${d.battery}%`;
      const isBelowReturnThreshold = d.battery <= returnThreshold;
      batteryFill.classList.toggle('battery-bar__fill--alert', isBelowReturnThreshold);
      batteryFill.style.background = '';
    }

    const batteryMarker = document.getElementById('battery-marker-state');
    if (batteryMarker) {
      const isLandingStage = d.battery <= returnThreshold;
      const markerPosition = isLandingStage ? landThreshold : returnThreshold;

      batteryMarker.style.left = `${clamp(markerPosition, 0, 100)}%`;
      batteryMarker.classList.toggle('battery-marker--landing', isLandingStage);
      batteryMarker.classList.toggle('battery-marker--return', !isLandingStage);
      batteryMarker.textContent = isLandingStage ? '降落' : '返航';
      batteryMarker.title = isLandingStage
        ? `降落电量阈值：${landThreshold}%`
        : `返航电量阈值：${returnThreshold}%`;
    }

    // 更新左侧无人机状态卡片 - 主机参数
    updateBatteryVisual('main', d.battery, uiThresholds);
    setText('drone-main-alt', `${d.altitude}m`);
    setText('drone-main-speed', `${d.flightSpeed}m/s`);
    updateSignalVisual('main', d.signalDb ?? d.signal, uiThresholds, -62);
  }

  // -- 更新子机状态 --
  if (data.subDrone) {
    const sd = data.subDrone;
    updateBatteryVisual('sub', sd.battery, uiThresholds);
    setText('drone-sub-mode', sd.mode);
    setText('drone-sub-endurance', `${sd.endurance}min`);
    updateSignalVisual('sub', sd.signalDb ?? sd.signal, uiThresholds, -66);
  }

  // -- 更新机场数据 --
  if (data.airport) {
    const a = data.airport;
    const airportStorage = normalizeAirportStorage(a);
    setText('airport-status', a.status);
    setText('ap-wind', `${a.windSpeed} m/s`);
    setText('ap-outdoor-temp', `${a.outdoorTemp} °c`);
    setText('ap-indoor-temp', `${a.indoorTemp} °c`);
    setText('ap-weather', a.weather);
    setText('ap-humidity', `${a.humidity} %`);
    setText('ap-network', `${a.networkSpeed} kb/s`);
    setText('ap-satellites', a.satellites);
    setText('ap-storage', airportStorage);
    setText('ap-photos', a.photos);
    setText('ap-tasks', a.tasks);
  }

  // -- 更新任务信息 --
  if (data.task) {
    const isBackendMode = manageConfig.sourceMode === 'backend';

    setText('task-status', data.task.status);

    // 根据状态切换颜色渐变类
    const statusEl = document.getElementById('task-status');
    if (statusEl) {
      statusEl.classList.remove('task-status__label--running', 'task-status__label--paused', 'task-status__label--returning', 'task-status__label--completed');
      if (data.task.status === '执行中') {
        statusEl.classList.add('task-status__label--running');
      } else if (data.task.status === '已暂停') {
        statusEl.classList.add('task-status__label--paused');
      } else if (data.task.status === '返航中') {
        statusEl.classList.add('task-status__label--returning');
      } else if (data.task.status === '已完成') {
        statusEl.classList.add('task-status__label--completed');
      }
    }

    // 多任务队列叠加效果
    const taskStack = document.getElementById('task-stack');
    if (taskStack) {
      if (data.task.queueCount && data.task.queueCount > 1) {
        taskStack.classList.remove('task-stack--hidden');
      } else {
        taskStack.classList.add('task-stack--hidden');
      }
    }

    if (isBackendMode) {
      // 后端模式：倒计时由本地时钟驱动，避免刷新抖动
      if (!countdownTimer && data.task.estimatedSeconds !== undefined) {
        countdownSeconds = data.task.estimatedSeconds;
        updateCountdownDisplay();
        updateGauge(data.task.progressPercent);
      }
    } else {
      // 手动/随机模式：以当前数据为准，允许管理面板完整覆盖
      if (data.task.estimatedSeconds !== undefined) {
        countdownSeconds = data.task.estimatedSeconds;
        updateCountdownDisplay();
      }
      updateGauge(data.task.progressPercent);
    }

    setText('task-name', data.task.taskName);
  }

  applyVisualView(visualConfig);
  updateVisualMaps(visualConfig);
}

/**
 * 安全地设置元素文本内容
 * @param {string} id - 元素 ID
 * @param {string|number} text - 要设置的文字
 */
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderGaugeLabels() {
  const labelsGroup = document.getElementById('gauge-labels');
  if (!labelsGroup) return;

  labelsGroup.innerHTML = '';

  const centerX = 100;
  const centerY = 100;
  const totalSteps = 10;

  for (let step = 0; step <= totalSteps; step += 1) {
    const value = step * 10;
    const ratio = step / totalSteps;
    const angle = TASK_GAUGE_LABEL_START_ANGLE + (TASK_GAUGE_LABEL_SWEEP_ANGLE * ratio);
    const radian = angle * (Math.PI / 180);
    const x = centerX + (Math.cos(radian) * TASK_GAUGE_LABEL_RADIUS);
    const y = centerY + (Math.sin(radian) * TASK_GAUGE_LABEL_RADIUS);

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', x.toFixed(2));
    label.setAttribute('y', y.toFixed(2));
    label.setAttribute('class', 'gauge-text');
    label.textContent = String(value);
    labelsGroup.appendChild(label);
  }
}

/**
 * 更新完成进度仪表盘（SVG 圆弧）
 * @param {number} percent - 完成进度百分比（0-100）
 */
function updateGauge(percent) {
  const arc = document.getElementById('gauge-arc');
  const valueEl = document.getElementById('gauge-value');
  if (!arc || !valueEl) return;

  const normalizedPercent = clamp(Number(percent) || 0, 0, 100);
  const displayPercent = Math.round(normalizedPercent);
  const fillLength = (normalizedPercent / 100) * TASK_GAUGE_MAX_ARC;

  // 设置 SVG stroke-dasharray 来控制填充长度
  arc.setAttribute('stroke-dasharray', `${fillLength} ${TASK_GAUGE_CIRCLE_LENGTH - fillLength}`);
  valueEl.textContent = displayPercent;
}

/**
 * 任务倒计时系统
 * 预留 API 接口：后端可通过 task.estimatedSeconds 更新剩余时间
 * 当前为本地倒计时模式
 */
let countdownSeconds = 0;
let countdownTimer = null;

function stopTaskCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function startTaskCountdown(initialSeconds = MockData.task.estimatedSeconds) {
  countdownSeconds = Number.isFinite(initialSeconds)
    ? clamp(Math.round(initialSeconds), 0, TASK_TOTAL_SECONDS)
    : (MockData.task.estimatedSeconds || TASK_TOTAL_SECONDS);

  // 清除旧定时器
  stopTaskCountdown();

  // 立即显示一次
  updateCountdownDisplay();
  const initialProgress = Math.round(((TASK_TOTAL_SECONDS - countdownSeconds) / TASK_TOTAL_SECONDS) * 100);
  updateGauge(clamp(initialProgress, 0, 100));

  // 每秒倒计时，同时联动更新进度
  countdownTimer = setInterval(() => {
    if (countdownSeconds > 0) {
      countdownSeconds--;
      updateCountdownDisplay();
      // 根据剩余时间计算当前进度
      const progress = Math.round(((TASK_TOTAL_SECONDS - countdownSeconds) / TASK_TOTAL_SECONDS) * 100);
      updateGauge(progress);
    } else {
      // 倒计时归零后短暂显示 00:00 / 100%，然后重新开始
      setText('task-time', '00:00');
      updateGauge(100);
      countdownSeconds = TASK_TOTAL_SECONDS;
    }
  }, 1000);
}

/**
 * 更新倒计时显示 mm:ss 格式
 */
function updateCountdownDisplay() {
  const min = Math.floor(countdownSeconds / 60);
  const sec = countdownSeconds % 60;
  const display = String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  setText('task-time', display);
}

/**
 * 更新视频时间戳显示
 * 每秒调用一次，显示当前时间
 */
function updateTimestamp() {
  const el = document.getElementById('video-timestamp');
  if (!el) return;

  const now = new Date();
  const formatted = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0') + ' ' +
    String(now.getHours()).padStart(2, '0') + ':' +
    String(now.getMinutes()).padStart(2, '0') + ':' +
    String(now.getSeconds()).padStart(2, '0');

  el.textContent = formatted;
}

function getActiveVoiceTabMode() {
  const activeVoiceTab = document.querySelector('.voice-tab--active');
  return activeVoiceTab?.dataset?.tab || 'voice';
}

function updateVoiceControlMode(mode) {
  const tabMode = mode || 'voice';
  const isVoiceMode = tabMode === 'voice';

  const audioSelect = document.getElementById('audio-file');
  const audioTextInput = document.getElementById('audio-text-input');
  const manageButton = document.getElementById('btn-manage-audio');
  const audioPlayback = document.querySelector('.audio-playback');
  const loopCheckbox = document.getElementById('chk-loop');

  if (audioSelect) {
    audioSelect.classList.toggle('audio-select--hidden', !isVoiceMode);
  }

  if (audioTextInput) {
    audioTextInput.classList.toggle('audio-input--hidden', isVoiceMode);
    audioTextInput.placeholder = tabMode === 'command' ? '请输入命令' : '请输入要转换的文字';
    if (isVoiceMode) {
      audioTextInput.value = '';
    }
  }

  if (manageButton) {
    manageButton.classList.toggle('action-btn--primary', !isVoiceMode);
    manageButton.innerHTML = isVoiceMode
      ? '<i class="fas fa-folder-open"></i> 管理'
      : '<i class="fas fa-paper-plane"></i> 发送';
    manageButton.title = isVoiceMode
      ? '管理音频文件'
      : tabMode === 'command'
        ? '发送命令'
        : '发送文字转语音';
  }

  if (audioPlayback) {
    audioPlayback.classList.toggle('audio-playback--hidden', !isVoiceMode);
  }

  if (!isVoiceMode && loopCheckbox) {
    loopCheckbox.checked = false;
  }
}

function setVideoRecordIndicator(isRecording) {
  const indicator = document.getElementById('video-record-indicator');
  if (!indicator) return;

  indicator.classList.toggle('video-record-indicator--active', Boolean(isRecording));
  indicator.setAttribute('aria-hidden', isRecording ? 'false' : 'true');
}


// ==================== 按钮交互事件 ====================

/**
 * 初始化所有按钮的点击事件绑定
 * 每个按钮在点击时会：
 *   1. 尝试通过 API 发送指令到后端
 *   2. 在前端显示视觉反馈（通知弹窗、样式变化等）
 */
function initButtonEvents() {

  // ---- 镜头模式切换（广角/变焦/红外/AI） ----
  const cameraModes = document.querySelectorAll('.camera-mode-btn');
  cameraModes.forEach(btn => {
    btn.addEventListener('click', () => {
      // 移除所有按钮的激活状态
      cameraModes.forEach(b => b.classList.remove('camera-mode-btn--active'));
      // 设置当前按钮为激活
      btn.classList.add('camera-mode-btn--active');

      const mode = btn.dataset.mode; // 从 data-mode 属性获取模式名
      showToast(`镜头已切换到 ${btn.textContent.trim()} 模式`, 'info');

      // 发送镜头切换指令到后端
      ApiService.sendControl('camera.mode', { mode });
    });
  });

  // ---- 云台方向控制（上/下/左/右） ----
  const gimbalDirs = {
    'gimbal-up': { direction: 'up', label: '上' },
    'gimbal-down': { direction: 'down', label: '下' },
    'gimbal-left': { direction: 'left', label: '左' },
    'gimbal-right': { direction: 'right', label: '右' },
  };

  Object.entries(gimbalDirs).forEach(([id, info]) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.addEventListener('click', () => {
        showToast(`云台向${info.label}移动`, 'info');
        ApiService.sendControl('gimbal.move', { direction: info.direction });
      });
    }
  });

  // ---- 云台回正 ----
  bindClick('btn-gimbal-reset', () => {
    showToast('云台已回正', 'success');
    ApiService.sendControl('gimbal.reset');
  });

  // ---- 云台向下 ----
  bindClick('btn-gimbal-down', () => {
    showToast('云台已向下', 'info');
    ApiService.sendControl('gimbal.lookdown');
  });

  // ---- 录像按钮（切换录制状态） ----
  bindClick('btn-record', () => {
    const btn = document.getElementById('btn-record');
    const isRecording = btn.classList.toggle('is-recording');
    setVideoRecordIndicator(isRecording);

    if (isRecording) {
      showToast('开始录像...', 'warning');
      ApiService.sendControl('camera.record', { action: 'start' });
    } else {
      showToast('录像已停止', 'success');
      ApiService.sendControl('camera.record', { action: 'stop' });
    }
  });

  const recordButton = document.getElementById('btn-record');
  setVideoRecordIndicator(recordButton?.classList.contains('is-recording'));

  // ---- 拍照按钮 ----
  bindClick('btn-photo', () => {
    // 拍照闪光效果
    const videoFeed = document.getElementById('video-feed');
    if (videoFeed) {
      videoFeed.style.transition = 'filter 0.1s';
      videoFeed.style.filter = 'brightness(2)';
      setTimeout(() => {
        videoFeed.style.filter = 'brightness(1)';
      }, 150);
    }
    showToast('拍照成功！', 'success');
    ApiService.sendControl('camera.photo');
  });

  // ---- 飞行控制方向按钮 ----
  const flightDirs = {
    'fly-up': { action: 'ascend', label: '上升' },
    'fly-down': { action: 'descend', label: '下降' },
    'fly-left': { action: 'yaw-left', label: '左旋' },
    'fly-right': { action: 'yaw-right', label: '右旋' },
    'fly-forward': { action: 'forward', label: '前进' },
    'fly-backward': { action: 'backward', label: '后退' },
    'fly-strafe-left': { action: 'strafe-left', label: '左移' },
    'fly-strafe-right': { action: 'strafe-right', label: '右移' },
  };

  Object.entries(flightDirs).forEach(([id, info]) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.addEventListener('click', () => {
        showToast(`执行: ${info.label}`, 'info');
        ApiService.sendControl('flight.move', { action: info.action });
      });
    }
  });

  // ---- 暂停飞行 ----
  bindClick('btn-pause', () => {
    showToast('飞行已暂停', 'warning');
    ApiService.sendControl('flight.pause');
    // 更新任务状态为已暂停（红色）
    const statusEl = document.getElementById('task-status');
    if (statusEl) {
      statusEl.textContent = '已暂停';
      statusEl.classList.remove('task-status__label--running', 'task-status__label--returning');
      statusEl.classList.add('task-status__label--paused');
    }
  });

  // ---- 继续飞行 ----
  bindClick('btn-continue', () => {
    showToast('继续飞行', 'success');
    ApiService.sendControl('flight.resume');
    // 更新任务状态为执行中（绿色）
    const statusEl = document.getElementById('task-status');
    if (statusEl) {
      statusEl.textContent = '执行中';
      statusEl.classList.remove('task-status__label--paused', 'task-status__label--returning');
      statusEl.classList.add('task-status__label--running');
    }
  });

  // ---- 一键返航 ----
  bindClick('btn-return-home', () => {
    showToast('无人机正在返航...', 'warning');
    ApiService.sendControl('flight.returnHome');
    // 更新任务状态为返航中（青色渐变）
    const statusEl = document.getElementById('task-status');
    if (statusEl) {
      statusEl.textContent = '返航中';
      statusEl.classList.remove('task-status__label--running', 'task-status__label--paused');
      statusEl.classList.add('task-status__label--returning');
    }
  });

  // ---- 切换手飞模式 ----
  bindClick('btn-manual', () => {
    const btn = document.getElementById('btn-manual');
    const isManual = btn.classList.toggle('action-btn--primary');

    if (isManual) {
      btn.classList.remove('action-btn--outline');
      showToast('已切换到手动飞行模式', 'warning');
    } else {
      btn.classList.add('action-btn--outline');
      showToast('已切换到自动飞行模式', 'success');
    }
    ApiService.sendControl('flight.mode', { mode: isManual ? 'manual' : 'auto' });
  });

  // ---- 灯光控制按钮（切换开关） ----
  const lightBtns = document.querySelectorAll('.light-btn');
  lightBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const isOn = btn.classList.toggle('is-on');
      const lightType = btn.dataset.light;
      const label = btn.textContent.trim();

      showToast(`${label} 已${isOn ? '开启' : '关闭'}`, isOn ? 'success' : 'info');
      ApiService.sendControl('light.toggle', { type: lightType, state: isOn });
    });
  });

  // ---- 语音模式标签切换 ----
  const voiceTabs = document.querySelectorAll('.voice-tab');
  voiceTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      voiceTabs.forEach(t => t.classList.remove('voice-tab--active'));
      tab.classList.add('voice-tab--active');
      updateVoiceControlMode(tab.dataset.tab || 'voice');
      showToast(`已切换到${tab.textContent.trim()}模式`, 'info');
    });
  });

  updateVoiceControlMode(getActiveVoiceTabMode());

  // ---- 音频播放 ----
  bindClick('btn-play-audio', () => {
    if (getActiveVoiceTabMode() !== 'voice') {
      return;
    }

    const audioFile = document.getElementById('audio-file').value;
    const loop = document.getElementById('chk-loop').checked;

    if (!audioFile) {
      showToast('请先选择音频文件', 'warning');
      return;
    }

    showToast(`播放音频: ${audioFile}${loop ? ' (循环)' : ''}`, 'info');
    ApiService.sendControl('audio.play', { file: audioFile, loop });
  });

  // ---- 音频管理 ----
  bindClick('btn-manage-audio', () => {
    const mode = getActiveVoiceTabMode();

    if (mode === 'command') {
      const commandInput = document.getElementById('audio-text-input');
      const commandText = commandInput?.value?.trim() || '';

      if (!commandText) {
        showToast('请输入命令', 'warning');
        return;
      }

      showToast(`命令已发送: ${commandText}`, 'success');
      ApiService.sendControl('audio.command', { command: commandText });
      return;
    }

    if (mode === 'tts') {
      const ttsInput = document.getElementById('audio-text-input');
      const text = ttsInput?.value?.trim() || '';

      if (!text) {
        showToast('请输入要转换的文字', 'warning');
        return;
      }

      showToast('文字转语音请求已发送', 'success');
      ApiService.sendControl('audio.tts', { text });
      return;
    }

    showToast('打开音频管理...', 'info');
  });

  // ---- 视觉区切换（机场位置 / 航线预览） ----
  const viewTabs = document.querySelectorAll('.view-tab');
  viewTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.view;
      visualViewOverride = view === 'map' ? 'map' : 'airport';

      const visualConfig = latestVisualData
        ? { ...latestVisualData, activeView: visualViewOverride }
        : normalizeVisualConfig({ activeView: visualViewOverride }, getManageConfig().dashboardData?.visual);

      applyVisualView(visualConfig);
      updateVisualMaps(visualConfig);
      showToast(view === 'airport' ? '机场位置预览' : '航线路径预览', 'info');
    });
  });

  // ---- 视频关闭按钮 ----
  bindClick('btn-video-close', () => {
    const videoFeed = document.getElementById('video-feed');
    if (videoFeed) {
      const isOff = videoFeed.classList.toggle('video-feed--off');
      if (window.DroneVideoStream) {
        if (isOff) {
          window.DroneVideoStream.pause();
        } else {
          window.DroneVideoStream.resume();
        }
      }
      showToast(isOff ? '视频窗口已关闭' : '视频窗口已恢复', 'info');
      return;
    }
    showToast('视频窗口已关闭', 'info');
  });

  // ---- 顶部调度按钮 ----
  bindClick('btn-dispatch', () => {
    showToast('打开调度面板...', 'info');
  });

  // ---- 顶部管理按钮 ----
  bindClick('btn-manage', () => {
    const panelWindow = window.open('manage.html', 'drone-manage-panel', 'width=1180,height=860');
    if (!panelWindow) {
      showToast('管理面板被拦截，请允许弹窗', 'warning');
      return;
    }
    panelWindow.focus();
    showToast('已打开管理面板', 'success');
  });
  // ---- 子机释放按钮 ----
  bindClick('btn-sub-release', () => {
    // 切换子机状态显示为"独立飞行"
    const stateEl = document.getElementById('drone-sub-state');
    if (stateEl) {
      stateEl.className = 'drone-status-card__state drone-status-card__state--released';
      stateEl.innerHTML = '<i class="fas fa-rocket"></i> 独立飞行';
    }
    showToast('子机已释放，进入独立飞行模式', 'warning');
    ApiService.sendControl('sub-drone.release');
  });

  // ---- 子机召回按钮 ----
  bindClick('btn-sub-recall', () => {
    const stateEl = document.getElementById('drone-sub-state');
    if (stateEl) {
      stateEl.className = 'drone-status-card__state drone-status-card__state--docked';
      stateEl.innerHTML = '<i class="fas fa-link"></i> 挂载中';
    }
    showToast('子机正在返回挂载...', 'success');
    ApiService.sendControl('sub-drone.recall');
  });}

/**
 * 绑定点击事件的便捷函数
 * @param {string} id - 元素 ID
 * @param {Function} handler - 点击回调函数
 */
function bindClick(id, handler) {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('click', handler);
  }
}


// ==================== 键盘快捷键 ====================

/**
 * 初始化键盘快捷键
 * 支持 WASD 控制云台方向（与界面标注一致）
 */
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // 如果焦点在输入框中，不处理快捷键
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

    const key = e.key.toLowerCase();

    switch (key) {
      // 云台控制 - W/A/S/D
      case 'w':
        triggerClick('gimbal-up');
        break;
      case 's':
        triggerClick('gimbal-down');
        break;
      case 'a':
        triggerClick('gimbal-left');
        break;
      case 'd':
        triggerClick('gimbal-right');
        break;

      // 空格键 - 暂停/继续
      case ' ':
        e.preventDefault(); // 阻止页面滚动
        triggerClick('btn-pause');
        break;

      // R 键 - 录像
      case 'r':
        triggerClick('btn-record');
        break;

      // P 键 - 拍照
      case 'p':
        triggerClick('btn-photo');
        break;

      // H 键 - 返航
      case 'h':
        triggerClick('btn-return-home');
        break;
    }
  });
}

/**
 * 程序化触发元素的点击事件
 * @param {string} id - 要触发点击的元素 ID
 */
function triggerClick(id) {
  const el = document.getElementById(id);
  if (el) {
    el.click();
    // 添加短暂的视觉反馈效果
    el.style.transform = 'scale(0.9)';
    setTimeout(() => { el.style.transform = ''; }, 150);
  }
}


// ==================== 数据刷新 ====================

/**
 * 从后端获取最新数据并更新 UI
 * 如果后端不可用，使用静态模拟数据
 */
async function refreshData() {
  const manageConfig = getManageConfig();
  const baseData = deepMerge(deepClone(MockData), manageConfig.dashboardData || {});

  if (manageConfig.sourceMode === 'manual') {
    stopTaskCountdown();
    updateDashboard(baseData);
    return;
  }

  if (manageConfig.sourceMode === 'random') {
    stopTaskCountdown();
    updateDashboard(generateRandomDashboardData(baseData));
    return;
  }

  const data = await ApiService.getDashboard();

  if (data) {
    if (!countdownTimer) {
      startTaskCountdown(data.task?.estimatedSeconds ?? baseData.task?.estimatedSeconds);
    }
    updateDashboard(data);
  } else {
    const simulated = generateRandomDashboardData(baseData);
    if (!countdownTimer) {
      startTaskCountdown(simulated.task?.estimatedSeconds ?? baseData.task?.estimatedSeconds);
    }
    updateDashboard(simulated);
  }
}


// ==================== 应用初始化 ====================

/**
 * 应用入口函数
 * 在 DOM 加载完成后执行
 */
document.addEventListener('DOMContentLoaded', () => {
  console.log('[系统] 无人机空地交通一体化系统启动中...');

  renderGaugeLabels();

  const manageConfig = getManageConfig();
  const initialData = deepMerge(deepClone(MockData), manageConfig.dashboardData || {});

  // 1. 首次渲染使用管理配置数据
  if (manageConfig.sourceMode === 'random') {
    stopTaskCountdown();
    updateDashboard(generateRandomDashboardData(initialData));
  } else {
    updateDashboard(initialData);
    if (manageConfig.sourceMode === 'backend') {
      startTaskCountdown(initialData.task?.estimatedSeconds);
    } else {
      stopTaskCountdown();
    }
  }

  // 2. 初始化所有按钮事件
  initButtonEvents();

  if (window.DroneVideoStream) {
    window.DroneVideoStream.init({
      apiBaseUrlGetter: getActiveApiBaseUrl,
      toast: showToast,
    });
  }

  // 3. 初始化键盘快捷键
  initKeyboardShortcuts();

  // 3.5 航线图例收起/展开
  const altInfoBox = document.getElementById('route-altitude-info');
  if (altInfoBox) {
    altInfoBox.addEventListener('click', () => {
      altInfoBox.classList.toggle('route-altitude-info--collapsed');
    });
  }

  // 4. 启动实时时间戳更新（每秒一次）
  setInterval(updateTimestamp, 1000);
  updateTimestamp(); // 立即执行一次

  // 5. 启动数据定时刷新（每 3 秒从后端拉取）
  setInterval(refreshData, REFRESH_INTERVAL);

  console.log('[系统] 初始化完成');
  console.log('[系统] 键盘快捷键: W/A/S/D=云台, R=录像, P=拍照, H=返航, Space=暂停');
});
