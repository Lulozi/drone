const DASHBOARD_CONFIG_KEY = 'droneDashboardManageConfig';
const DEFAULT_API_BASE_URL = 'http://localhost:8790';
const DATA_SOURCE_MODES = ['backend', 'manual', 'random'];
const TASK_TOTAL_SECONDS = 480;

let editorMode = 'json';
let currentDashboardData = null;
let fieldSearchKeyword = '';

const FORM_MODULES = [
  { id: 'weather', label: '天气模块' },
  { id: 'routeFlight', label: '航线飞行模块' },
  { id: 'droneStatus', label: '无人机状态模块' },
  { id: 'task', label: '任务详情模块' },
  { id: 'visual', label: '视觉区模块' },
  { id: 'airport', label: '机场信息模块' },
];

const MODULE_FIELD_PATHS = {
  weather: [
    'weather.condition',
    'weather.windSpeed',
    'weather.temperature',
  ],
  routeFlight: [
    'drone.flightSpeed',
    'drone.verticalSpeed',
    'drone.linkMode',
    'drone.satelliteQuality',
    'drone.windSpeed',
    'drone.altitude',
    'drone.uploadQuality',
    'drone.downloadQuality',
    'drone.airportDistance',
    'drone.totalDistance',
    'drone.storageUsed',
    'drone.storageTotal',
    'drone.gpsSatellites',
    'drone.battery',
    'task.returnBattery',
    'task.landBattery',
  ],
  droneStatus: [
    'drone.battery',
    'drone.altitude',
    'drone.flightSpeed',
    'drone.signalDb',
    'subDrone.state',
    'subDrone.battery',
    'subDrone.mode',
    'subDrone.endurance',
    'subDrone.signalDb',
    'subDrone.linkStatus',
    'ui.batteryFullThreshold',
    'ui.batteryHighThreshold',
    'ui.batteryMediumThreshold',
    'ui.batteryLowThreshold',
    'ui.signalStrongThreshold',
    'ui.signalMediumThreshold',
    'ui.signalWeakThreshold',
  ],
  task: [
    'task.status',
    'task.estimatedSeconds',
    'task.progressPercent',
    'task.taskName',
    'task.queueCount',
  ],
  visual: [
    'visual.activeView',
    'visual.airportLongitude',
    'visual.airportLatitude',
    'visual.droneLongitude',
    'visual.droneLatitude',
    'visual.routePath',
    'visual.routeAltitude',
  ],
  airport: [
    'airport.status',
    'airport.windSpeed',
    'airport.outdoorTemp',
    'airport.indoorTemp',
    'airport.weather',
    'airport.humidity',
    'airport.networkSpeed',
    'airport.satellites',
    'airport.storageUsed',
    'airport.storageTotal',
    'airport.photos',
    'airport.tasks',
  ],
};

const FIELD_ENUM_OPTIONS = {
  'weather.condition': ['晴天', '多云', '阴天', '雨天'],
  'drone.linkMode': ['4G融合', '5G融合', '专网'],
  'task.status': ['执行中', '已暂停', '返航中', '已完成'],
  'subDrone.state': ['挂载中', '独立飞行', '离线'],
  'subDrone.mode': ['待命', '巡检', '返航'],
  'subDrone.linkStatus': ['正常', '异常', '中断'],
  'visual.activeView': ['airport', 'map'],
};

const FIELD_CONSTRAINTS = {
  'weather.windSpeed': { min: 0, max: 60, step: 0.1 },
  'weather.temperature': { min: -40, max: 70, step: 0.1 },
  'drone.flightSpeed': { min: 0, max: 50, step: 0.01 },
  'drone.verticalSpeed': { min: -20, max: 20, step: 0.01 },
  'drone.windSpeed': { min: 0, max: 40, step: 0.01 },
  'drone.altitude': { min: 0, max: 10000, step: 0.01 },
  'drone.uploadQuality': { min: 0, max: 100, step: 1 },
  'drone.downloadQuality': { min: 0, max: 100, step: 1 },
  'drone.airportDistance': { min: 0, max: 200000, step: 0.01 },
  'drone.totalDistance': { min: 0, max: 200000, step: 0.01 },
  'drone.gpsSatellites': { min: 0, max: 200, step: 1 },
  'drone.battery': { min: 0, max: 100, step: 1 },
  'drone.signalDb': { min: -120, max: 20, step: 1 },
  'subDrone.battery': { min: 0, max: 100, step: 1 },
  'subDrone.endurance': { min: 0, max: 600, step: 1 },
  'subDrone.signalDb': { min: -120, max: 20, step: 1 },
  'task.estimatedSeconds': { min: 0, max: TASK_TOTAL_SECONDS, step: 1 },
  'task.progressPercent': { min: 0, max: 100, step: 1 },
  'task.queueCount': { min: 1, max: 999, step: 1 },
  'task.returnBattery': { min: 0, max: 100, step: 1 },
  'task.landBattery': { min: 0, max: 100, step: 1 },
  'ui.batteryFullThreshold': { min: 0, max: 100, step: 1 },
  'ui.batteryHighThreshold': { min: 0, max: 100, step: 1 },
  'ui.batteryMediumThreshold': { min: 0, max: 100, step: 1 },
  'ui.batteryLowThreshold': { min: 0, max: 100, step: 1 },
  'ui.signalStrongThreshold': { min: -120, max: 20, step: 1 },
  'ui.signalMediumThreshold': { min: -120, max: 20, step: 1 },
  'ui.signalWeakThreshold': { min: -120, max: 20, step: 1 },
  'airport.windSpeed': { min: 0, max: 60, step: 0.1 },
  'airport.outdoorTemp': { min: -40, max: 80, step: 0.1 },
  'airport.indoorTemp': { min: -20, max: 80, step: 0.1 },
  'airport.humidity': { min: 0, max: 100, step: 1 },
  'airport.networkSpeed': { min: 0, max: 100000, step: 0.1 },
  'airport.photos': { min: 0, max: 999999, step: 1 },
  'airport.tasks': { min: 0, max: 999999, step: 1 },
  'visual.airportLongitude': { min: -180, max: 180, step: 0.000001 },
  'visual.airportLatitude': { min: -90, max: 90, step: 0.000001 },
  'visual.droneLongitude': { min: -180, max: 180, step: 0.000001 },
  'visual.droneLatitude': { min: -90, max: 90, step: 0.000001 },
  'visual.routeAltitude': { min: 0, max: 5000, step: 1 },
};

const FORM_MODULE_MAP = FORM_MODULES.reduce((result, module) => {
  result[module.id] = module;
  return result;
}, {});

const FIELD_LABEL_MAP = {
  'weather.condition': '天气',
  'weather.windSpeed': '风速',
  'weather.temperature': '温度',
  'drone.flightSpeed': '飞行速度',
  'drone.verticalSpeed': '垂直速度',
  'drone.linkMode': '链路模式',
  'drone.satelliteQuality': '搜星质量',
  'drone.windSpeed': '风速',
  'drone.altitude': '地面高度',
  'drone.uploadQuality': '上传质量',
  'drone.downloadQuality': '下载质量',
  'drone.airportDistance': '机场距离',
  'drone.totalDistance': '累计里程',
  'drone.storageUsed': '已用存储',
  'drone.storageTotal': '总存储',
  'drone.gpsSatellites': '定位卫星',
  'drone.battery': '主机电量',
  'drone.signalDb': '主机信号(dB)',
  'subDrone.state': '子机状态',
  'subDrone.battery': '子机电量',
  'subDrone.mode': '子机模式',
  'subDrone.endurance': '子机续航',
  'subDrone.signalDb': '子机信号(dB)',
  'subDrone.linkStatus': '编队链路',
  'airport.status': '机场状态',
  'airport.windSpeed': '机场风速',
  'airport.outdoorTemp': '室外温度',
  'airport.indoorTemp': '室内温度',
  'airport.weather': '机场天气',
  'airport.humidity': '湿度',
  'airport.networkSpeed': '网速',
  'airport.satellites': '机场搜星',
  'airport.storageUsed': '机场存储',
  'airport.storageTotal': '机场总存储',
  'airport.photos': '图片数',
  'airport.tasks': '任务数',
  'task.status': '任务状态',
  'task.estimatedSeconds': '预计剩余秒数',
  'task.progressPercent': '任务进度',
  'task.taskName': '任务名称',
  'task.queueCount': '任务队列数',
  'task.returnBattery': '返航电量阈值(%)',
  'task.landBattery': '降落电量阈值(%)',
  'ui.batteryFullThreshold': '满格电量阈值(%)',
  'ui.batteryHighThreshold': '三格电量阈值(%)',
  'ui.batteryMediumThreshold': '两格电量阈值(%)',
  'ui.batteryLowThreshold': '一格电量阈值(%)',
  'ui.signalStrongThreshold': '信号强阈值(dB)',
  'ui.signalMediumThreshold': '信号中阈值(dB)',
  'ui.signalWeakThreshold': '信号弱阈值(dB)',
  'visual.activeView': '默认视觉视图',
  'visual.airportLongitude': '机场经度',
  'visual.airportLatitude': '机场纬度',
  'visual.droneLongitude': '无人机经度',
  'visual.droneLatitude': '无人机纬度',
  'visual.routePath': '3D航线路径(经纬度串)',
  'visual.routeAltitude': '3D航线高度(米)',
};

const DEFAULT_DASHBOARD_DATA = {
  weather: {
    condition: '晴天',
    windSpeed: 0,
    temperature: 35.6,
  },
  drone: {
    roadSection: 'K2618+793',
    flightSpeed: 10.03,
    verticalSpeed: 0,
    linkMode: '4G融合',
    satelliteQuality: '33 RTK',
    windSpeed: 2.5,
    altitude: 190.92,
    uploadQuality: 100,
    downloadQuality: 100,
    airportDistance: 277.05,
    totalDistance: 122.54,
    storageUsed: '20.78G',
    storageTotal: '29G',
    gpsSatellites: 32,
    battery: 71,
    signalDb: -62,
    signal: '强',
  },
  subDrone: {
    state: '挂载中',
    battery: 98,
    signalDb: -66,
    mode: '待命',
    endurance: 25,
    signal: '强',
    linkStatus: '正常',
  },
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
  task: {
    status: '执行中',
    estimatedSeconds: Math.round((1 - 0.21) * TASK_TOTAL_SECONDS),
    progressPercent: 21,
    taskName: '古水巡检03A',
    queueCount: 3,
    returnBattery: 30,
    landBattery: 15,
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

function getDefaultConfig() {
  return {
    sourceMode: 'backend',
    apiBaseUrl: DEFAULT_API_BASE_URL,
    dashboardData: deepClone(DEFAULT_DASHBOARD_DATA),
  };
}

function loadConfig() {
  const defaults = getDefaultConfig();

  try {
    const raw = localStorage.getItem(DASHBOARD_CONFIG_KEY);
    if (!raw) return defaults;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    return {
      sourceMode: DATA_SOURCE_MODES.includes(parsed.sourceMode) ? parsed.sourceMode : defaults.sourceMode,
      apiBaseUrl: typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl.trim()
        ? parsed.apiBaseUrl.trim()
        : defaults.apiBaseUrl,
      dashboardData: deepMerge(
        deepClone(DEFAULT_DASHBOARD_DATA),
        parsed.dashboardData && typeof parsed.dashboardData === 'object' ? parsed.dashboardData : {},
      ),
    };
  } catch (error) {
    showStatus(`读取配置失败：${error.message}`, 'error');
    return defaults;
  }
}

function saveConfig(config) {
  localStorage.setItem(DASHBOARD_CONFIG_KEY, JSON.stringify(config));
}

function showStatus(message, type = 'info') {
  const status = document.getElementById('status-msg');
  if (!status) return;

  status.textContent = message;
  status.className = `status-msg ${type === 'success' ? 'success' : type === 'error' ? 'error' : ''}`;
}

function getModeHint(mode) {
  if (mode === 'backend') {
    return '后端接口模式：主页面将优先读取 /api/dashboard，接口失败时自动回退。';
  }
  if (mode === 'random') {
    return '随机模式：主页面每次刷新都会基于当前数据生成随机波动。';
  }
  return '手动模式：主页面固定使用下方 JSON 数据展示。';
}

function renderConfig(config) {
  document.getElementById('source-mode').value = config.sourceMode;
  document.getElementById('api-base-url').value = config.apiBaseUrl;
  currentDashboardData = deepClone(config.dashboardData);
  normalizeAirportStorageFields(currentDashboardData);
  normalizeVisualFields(currentDashboardData);
  applyFieldConstraints(currentDashboardData);
  normalizeBatteryThresholds(currentDashboardData);
  document.getElementById('dashboard-json').value = JSON.stringify(currentDashboardData, null, 2);
  const searchInput = document.getElementById('field-search');
  if (searchInput) searchInput.value = fieldSearchKeyword;
  renderFieldForm(currentDashboardData, fieldSearchKeyword);
  document.getElementById('mode-hint').textContent = getModeHint(config.sourceMode);
}

function getFieldLabel(path) {
  const name = FIELD_LABEL_MAP[path] || path.split('.').slice(-1)[0];
  return `${name} (${path})`;
}

function getModuleLabel(path) {
  const module = FORM_MODULES.find((item) => {
    const modulePaths = MODULE_FIELD_PATHS[item.id] || [];
    return modulePaths.includes(path);
  });

  if (module) {
    return module.label;
  }

  const sourceKey = path.split('.')[0];
  const fallbackMap = {
    weather: FORM_MODULE_MAP.weather?.label,
    drone: FORM_MODULE_MAP.routeFlight?.label,
    subDrone: FORM_MODULE_MAP.droneStatus?.label,
    task: FORM_MODULE_MAP.task?.label,
    visual: FORM_MODULE_MAP.visual?.label,
    airport: FORM_MODULE_MAP.airport?.label,
    ui: FORM_MODULE_MAP.droneStatus?.label,
  };

  return fallbackMap[sourceKey] || `${sourceKey || '其他'} 模块`;
}

function normalizeSearchKeyword(keyword) {
  return String(keyword || '').trim().toLowerCase();
}

function getFieldConstraint(path) {
  return FIELD_CONSTRAINTS[path] || null;
}

function getFieldEnumOptions(path) {
  return FIELD_ENUM_OPTIONS[path] || null;
}

function matchFieldByKeyword(path, keyword) {
  if (!keyword) return true;

  const pathText = path.toLowerCase();
  const labelText = getFieldLabel(path).toLowerCase();
  const moduleText = getModuleLabel(path).toLowerCase();
  return pathText.includes(keyword) || labelText.includes(keyword) || moduleText.includes(keyword);
}

function flattenLeafFields(value, prefix = '', list = []) {
  if (value === null || value === undefined) {
    if (prefix) {
      list.push({ path: prefix, value });
    }
    return list;
  }

  if (typeof value === 'object' && !Array.isArray(value)) {
    Object.keys(value).forEach((key) => {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      flattenLeafFields(value[key], nextPath, list);
    });
    return list;
  }

  if (prefix) {
    list.push({ path: prefix, value });
  }
  return list;
}

function setValueByPath(target, path, value) {
  const keys = path.split('.');
  let cursor = target;

  for (let index = 0; index < keys.length - 1; index += 1) {
    const key = keys[index];
    if (!cursor[key] || typeof cursor[key] !== 'object') {
      cursor[key] = {};
    }
    cursor = cursor[key];
  }

  cursor[keys[keys.length - 1]] = value;
}

function getValueByPath(target, path) {
  return path.split('.').reduce((result, key) => {
    if (result === null || result === undefined) return undefined;
    return result[key];
  }, target);
}

function parseFieldValue(path, inputType, rawValue, checked, originalValue) {
  if (inputType === 'checkbox') {
    return checked;
  }

  const enumOptions = getFieldEnumOptions(path);
  if (Array.isArray(enumOptions) && enumOptions.length) {
    return rawValue;
  }

  if (typeof originalValue === 'number') {
    const parsedNumber = Number(rawValue);
    if (Number.isNaN(parsedNumber)) {
      return originalValue;
    }

    const constraint = getFieldConstraint(path);
    if (!constraint) {
      return parsedNumber;
    }

    let nextValue = parsedNumber;
    if (Number.isFinite(constraint.min)) {
      nextValue = Math.max(constraint.min, nextValue);
    }
    if (Number.isFinite(constraint.max)) {
      nextValue = Math.min(constraint.max, nextValue);
    }
    if (constraint.step >= 1) {
      nextValue = Math.round(nextValue);
    }

    return nextValue;
  }

  return rawValue;
}

function syncJsonEditor() {
  document.getElementById('dashboard-json').value = JSON.stringify(currentDashboardData, null, 2);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeBatteryThresholds(dashboardData) {
  if (!dashboardData.task || typeof dashboardData.task !== 'object') {
    dashboardData.task = {};
  }

  const rawReturn = Number(dashboardData.task.returnBattery);
  const rawLand = Number(dashboardData.task.landBattery);

  const returnThreshold = Number.isFinite(rawReturn)
    ? clamp(Math.round(rawReturn), 0, 100)
    : DEFAULT_DASHBOARD_DATA.task.returnBattery;

  const landThreshold = Number.isFinite(rawLand)
    ? clamp(Math.round(rawLand), 0, returnThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.task.landBattery, 0, returnThreshold);

  dashboardData.task.returnBattery = returnThreshold;
  dashboardData.task.landBattery = landThreshold;

  if (!dashboardData.ui || typeof dashboardData.ui !== 'object') {
    dashboardData.ui = {};
  }

  const rawBatteryFull = Number(dashboardData.ui.batteryFullThreshold);
  const rawBatteryHigh = Number(dashboardData.ui.batteryHighThreshold);
  const rawBatteryMedium = Number(dashboardData.ui.batteryMediumThreshold);
  const rawBatteryLow = Number(dashboardData.ui.batteryLowThreshold);

  const batteryFullThreshold = Number.isFinite(rawBatteryFull)
    ? clamp(Math.round(rawBatteryFull), 0, 100)
    : DEFAULT_DASHBOARD_DATA.ui.batteryFullThreshold;

  const batteryHighThreshold = Number.isFinite(rawBatteryHigh)
    ? clamp(Math.round(rawBatteryHigh), 0, batteryFullThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.ui.batteryHighThreshold, 0, batteryFullThreshold);

  const batteryMediumThreshold = Number.isFinite(rawBatteryMedium)
    ? clamp(Math.round(rawBatteryMedium), 0, batteryHighThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.ui.batteryMediumThreshold, 0, batteryHighThreshold);

  const batteryLowThreshold = Number.isFinite(rawBatteryLow)
    ? clamp(Math.round(rawBatteryLow), 0, batteryMediumThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.ui.batteryLowThreshold, 0, batteryMediumThreshold);

  dashboardData.ui.batteryFullThreshold = batteryFullThreshold;
  dashboardData.ui.batteryHighThreshold = batteryHighThreshold;
  dashboardData.ui.batteryMediumThreshold = batteryMediumThreshold;
  dashboardData.ui.batteryLowThreshold = batteryLowThreshold;

  const rawSignalStrong = Number(dashboardData.ui.signalStrongThreshold);
  const rawSignalMedium = Number(dashboardData.ui.signalMediumThreshold);
  const rawSignalWeak = Number(dashboardData.ui.signalWeakThreshold);

  const looksLikeLegacyPercentScale = [rawSignalStrong, rawSignalMedium, rawSignalWeak]
    .some((value) => Number.isFinite(value) && value > 20);

  if (looksLikeLegacyPercentScale) {
    dashboardData.ui.signalStrongThreshold = DEFAULT_DASHBOARD_DATA.ui.signalStrongThreshold;
    dashboardData.ui.signalMediumThreshold = DEFAULT_DASHBOARD_DATA.ui.signalMediumThreshold;
    dashboardData.ui.signalWeakThreshold = DEFAULT_DASHBOARD_DATA.ui.signalWeakThreshold;
    return;
  }

  const signalStrongThreshold = Number.isFinite(rawSignalStrong)
    ? clamp(Math.round(rawSignalStrong), -120, 20)
    : DEFAULT_DASHBOARD_DATA.ui.signalStrongThreshold;

  const signalMediumThreshold = Number.isFinite(rawSignalMedium)
    ? clamp(Math.round(rawSignalMedium), -120, signalStrongThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.ui.signalMediumThreshold, -120, signalStrongThreshold);

  const signalWeakThreshold = Number.isFinite(rawSignalWeak)
    ? clamp(Math.round(rawSignalWeak), -120, signalMediumThreshold)
    : clamp(DEFAULT_DASHBOARD_DATA.ui.signalWeakThreshold, -120, signalMediumThreshold);

  dashboardData.ui.signalStrongThreshold = signalStrongThreshold;
  dashboardData.ui.signalMediumThreshold = signalMediumThreshold;
  dashboardData.ui.signalWeakThreshold = signalWeakThreshold;
}

function normalizeAirportStorageFields(dashboardData) {
  if (!dashboardData.airport || typeof dashboardData.airport !== 'object') {
    dashboardData.airport = {};
  }

  const airportData = dashboardData.airport;
  const rawStorage = typeof airportData.storage === 'string' ? airportData.storage.trim() : '';
  const rawStorageTotal = typeof airportData.storageTotal === 'string' ? airportData.storageTotal.trim() : '';
  const rawStorageUsed = typeof airportData.storageUsed === 'string' ? airportData.storageUsed.trim() : '';

  let storageText = rawStorage;

  if (!storageText) {
    if (rawStorageUsed && rawStorageTotal) {
      storageText = `${rawStorageUsed}/${rawStorageTotal}`;
    } else if (rawStorageUsed) {
      storageText = rawStorageUsed;
    } else {
      storageText = DEFAULT_DASHBOARD_DATA.airport.storage;
    }
  }

  if (storageText.includes('/')) {
    const [used = '', total = ''] = storageText.split('/');
    const storageUsed = used.trim() || rawStorageUsed || DEFAULT_DASHBOARD_DATA.airport.storageUsed;
    const storageTotal = total.trim() || rawStorageTotal || DEFAULT_DASHBOARD_DATA.airport.storageTotal;

    airportData.storageUsed = storageUsed;
    airportData.storageTotal = storageTotal;
    airportData.storage = `${storageUsed}/${storageTotal}`;
    return;
  }

  const storageUsed = rawStorageUsed || storageText || DEFAULT_DASHBOARD_DATA.airport.storageUsed;
  const storageTotal = rawStorageTotal || DEFAULT_DASHBOARD_DATA.airport.storageTotal;

  airportData.storageUsed = storageUsed;
  airportData.storageTotal = storageTotal;
  airportData.storage = `${storageUsed}/${storageTotal}`;
}

function parseRoutePathPoints(rawPath) {
  const pathText = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!pathText) return [];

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
}

function stringifyRoutePath(points = []) {
  return points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
}

function normalizeVisualFields(dashboardData) {
  if (!dashboardData.visual || typeof dashboardData.visual !== 'object') {
    dashboardData.visual = {};
  }

  const visualData = dashboardData.visual;
  const defaultVisualData = DEFAULT_DASHBOARD_DATA.visual;

  const toCoordinate = (rawValue, min, max, fallbackValue) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return fallbackValue;
    }
    return Number(clamp(parsed, min, max).toFixed(6));
  };

  visualData.activeView = visualData.activeView === 'map' ? 'map' : defaultVisualData.activeView;

  visualData.airportLongitude = toCoordinate(
    visualData.airportLongitude,
    -180,
    180,
    defaultVisualData.airportLongitude,
  );
  visualData.airportLatitude = toCoordinate(
    visualData.airportLatitude,
    -90,
    90,
    defaultVisualData.airportLatitude,
  );
  visualData.droneLongitude = toCoordinate(
    visualData.droneLongitude,
    -180,
    180,
    defaultVisualData.droneLongitude,
  );
  visualData.droneLatitude = toCoordinate(
    visualData.droneLatitude,
    -90,
    90,
    defaultVisualData.droneLatitude,
  );

  const rawRoutePath = typeof visualData.routePath === 'string' ? visualData.routePath.trim() : '';
  const currentRoutePoints = parseRoutePathPoints(rawRoutePath);
  const fallbackRoutePoints = parseRoutePathPoints(defaultVisualData.routePath);

  visualData.routePath = currentRoutePoints.length >= 2
    ? stringifyRoutePath(currentRoutePoints)
    : stringifyRoutePath(
      fallbackRoutePoints.length >= 2
        ? fallbackRoutePoints
        : [
          [visualData.airportLongitude, visualData.airportLatitude],
          [visualData.droneLongitude, visualData.droneLatitude],
        ],
    );

  const routeAltitude = Number(visualData.routeAltitude);
  visualData.routeAltitude = Number.isFinite(routeAltitude)
    ? clamp(Math.round(routeAltitude), 0, 5000)
    : defaultVisualData.routeAltitude;
}

function applyFieldConstraints(dashboardData) {
  Object.entries(FIELD_CONSTRAINTS).forEach(([path, constraint]) => {
    const rawValue = getValueByPath(dashboardData, path);
    if (rawValue === null || rawValue === undefined || rawValue === '') return;

    const parsedNumber = Number(rawValue);
    if (!Number.isFinite(parsedNumber)) return;

    let normalizedValue = parsedNumber;
    if (Number.isFinite(constraint.min)) {
      normalizedValue = Math.max(constraint.min, normalizedValue);
    }
    if (Number.isFinite(constraint.max)) {
      normalizedValue = Math.min(constraint.max, normalizedValue);
    }
    if (constraint.step >= 1) {
      normalizedValue = Math.round(normalizedValue);
    }

    setValueByPath(dashboardData, path, normalizedValue);
  });

  Object.entries(FIELD_ENUM_OPTIONS).forEach(([path, options]) => {
    if (!Array.isArray(options) || !options.length) return;
    const rawValue = getValueByPath(dashboardData, path);
    const nextValue = typeof rawValue === 'string' ? rawValue.trim() : String(rawValue ?? '').trim();
    if (!options.includes(nextValue)) {
      setValueByPath(dashboardData, path, options[0]);
    }
  });
}

function createFieldEditor(field) {
  const enumOptions = getFieldEnumOptions(field.path);
  const constraint = getFieldConstraint(field.path);
  let input;

  if (typeof field.value === 'boolean') {
    input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = field.value;
  } else if (Array.isArray(enumOptions) && enumOptions.length) {
    input = document.createElement('select');

    const currentValue = field.value === null || field.value === undefined ? '' : String(field.value);
    const optionValues = enumOptions.includes(currentValue)
      ? enumOptions
      : currentValue
        ? [currentValue, ...enumOptions]
        : enumOptions;

    optionValues.forEach((optionValue) => {
      const option = document.createElement('option');
      option.value = optionValue;
      option.textContent = optionValue;
      input.appendChild(option);
    });

    input.value = optionValues.includes(currentValue) ? currentValue : optionValues[0];
  } else {
    input = document.createElement('input');
    input.type = typeof field.value === 'number' ? 'number' : 'text';
    input.value = field.value ?? '';

    if (input.type === 'number') {
      input.step = String(constraint?.step ?? 'any');
      if (constraint && Number.isFinite(constraint.min)) {
        input.min = String(constraint.min);
      }
      if (constraint && Number.isFinite(constraint.max)) {
        input.max = String(constraint.max);
      }
    }
  }

  input.dataset.path = field.path;
  input.dataset.originalType = typeof field.value;
  return input;
}

function renderFieldForm(data, searchKeyword = fieldSearchKeyword) {
  const container = document.getElementById('field-form');
  const keyword = normalizeSearchKeyword(searchKeyword);
  const allFields = flattenLeafFields(data);
  const fieldMap = new Map(allFields.map((field) => [field.path, field]));

  container.innerHTML = '';
  let hasMatchedField = false;

  FORM_MODULES.forEach((module) => {
    const modulePaths = MODULE_FIELD_PATHS[module.id] || [];
    const moduleFields = modulePaths
      .map((path) => fieldMap.get(path))
      .filter(Boolean)
      .filter((field) => matchFieldByKeyword(field.path, keyword));

    if (keyword && !moduleFields.length) {
      return;
    }

    if (moduleFields.length) {
      hasMatchedField = true;
    }

    const group = document.createElement('section');
    group.className = 'field-group';

    const title = document.createElement('h3');
    title.className = 'field-group__title';
    title.textContent = module.label;
    group.appendChild(title);

    if (!moduleFields.length) {
      const moduleEmptyState = document.createElement('div');
      moduleEmptyState.className = 'field-form-empty';
      moduleEmptyState.textContent = '当前模块暂无可编辑字段。';
      group.appendChild(moduleEmptyState);
      container.appendChild(group);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'field-group__grid';

    moduleFields.forEach((field) => {
      const item = document.createElement('div');
      item.className = 'field-item';
      if (keyword) {
        item.classList.add('field-item--match');
      }

      const label = document.createElement('label');
      label.className = 'field-item__label';
      label.textContent = getFieldLabel(field.path);

      const input = createFieldEditor(field);

      item.appendChild(label);
      item.appendChild(input);
      grid.appendChild(item);
    });

    group.appendChild(grid);
    container.appendChild(group);
  });

  if (keyword && !hasMatchedField) {
    container.innerHTML = '';
    const emptyState = document.createElement('div');
    emptyState.className = 'field-form-empty';
    emptyState.textContent = `未找到匹配字段：${searchKeyword}`;
    container.appendChild(emptyState);
  }
}

function locateMatchedField() {
  const fieldForm = document.getElementById('field-form');
  const firstMatch = fieldForm.querySelector('.field-item--match');

  if (!firstMatch) {
    showStatus('没有匹配字段可定位。', 'error');
    return;
  }

  const targetInput = firstMatch.querySelector('input, select');
  firstMatch.classList.add('field-item--focus');
  firstMatch.scrollIntoView({ behavior: 'smooth', block: 'center' });

  if (targetInput instanceof HTMLInputElement || targetInput instanceof HTMLSelectElement) {
    targetInput.focus({ preventScroll: true });
  }

  setTimeout(() => {
    firstMatch.classList.remove('field-item--focus');
  }, 1200);

  showStatus('已定位到首个匹配字段。', 'success');
}

function tryApplyJsonToFormData() {
  const jsonText = document.getElementById('dashboard-json').value;
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('JSON 必须是对象');
  }

  currentDashboardData = deepMerge(deepClone(DEFAULT_DASHBOARD_DATA), parsed);
  normalizeAirportStorageFields(currentDashboardData);
  normalizeVisualFields(currentDashboardData);
  applyFieldConstraints(currentDashboardData);
  normalizeBatteryThresholds(currentDashboardData);
  renderFieldForm(currentDashboardData, fieldSearchKeyword);
}

function switchEditorMode(mode) {
  if (!['json', 'form'].includes(mode)) return;
  if (mode === editorMode) return;

  if (mode === 'form') {
    try {
      tryApplyJsonToFormData();
    } catch (error) {
      showStatus(`切换失败：${error.message}`, 'error');
      return;
    }
  } else {
    syncJsonEditor();
  }

  editorMode = mode;

  const jsonWrap = document.getElementById('editor-json-wrap');
  const formWrap = document.getElementById('editor-form-wrap');
  const jsonBtn = document.getElementById('btn-editor-json');
  const formBtn = document.getElementById('btn-editor-form');

  if (editorMode === 'json') {
    jsonWrap.classList.remove('editor-hidden');
    formWrap.classList.add('editor-hidden');
    jsonBtn.classList.add('btn-primary');
    formBtn.classList.remove('btn-primary');
  } else {
    formWrap.classList.remove('editor-hidden');
    jsonWrap.classList.add('editor-hidden');
    formBtn.classList.add('btn-primary');
    jsonBtn.classList.remove('btn-primary');
  }
}

function collectConfigFromForm() {
  const sourceMode = document.getElementById('source-mode').value;
  const apiBaseUrl = document.getElementById('api-base-url').value.trim() || DEFAULT_API_BASE_URL;

  let parsedData = currentDashboardData;

  if (editorMode === 'json') {
    const jsonText = document.getElementById('dashboard-json').value;
    try {
      parsedData = JSON.parse(jsonText);
    } catch (error) {
      throw new Error(`JSON 格式错误：${error.message}`);
    }

    if (!parsedData || typeof parsedData !== 'object') {
      throw new Error('JSON 必须是对象');
    }
  }

  return {
    sourceMode: DATA_SOURCE_MODES.includes(sourceMode) ? sourceMode : 'backend',
    apiBaseUrl,
    dashboardData: (() => {
      const mergedData = deepMerge(deepClone(DEFAULT_DASHBOARD_DATA), deepClone(parsedData));
      normalizeAirportStorageFields(mergedData);
      normalizeVisualFields(mergedData);
      applyFieldConstraints(mergedData);
      normalizeBatteryThresholds(mergedData);
      return mergedData;
    })(),
  };
}

async function testBackend() {
  const baseUrl = document.getElementById('api-base-url').value.trim() || DEFAULT_API_BASE_URL;

  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    showStatus(`后端连接成功：${baseUrl}/api/health`, 'success');
  } catch (error) {
    showStatus(`后端连接失败：${error.message}`, 'error');
  }
}

function syncMirroredFieldInputs(path, value) {
  const fieldForm = document.getElementById('field-form');
  if (!fieldForm) return;

  const controls = fieldForm.querySelectorAll('[data-path]');
  controls.forEach((control) => {
    if (control.dataset.path !== path) return;

    if (control instanceof HTMLInputElement) {
      if (control.type === 'checkbox') {
        control.checked = Boolean(value);
        return;
      }
      control.value = value ?? '';
      return;
    }

    if (control instanceof HTMLSelectElement) {
      control.value = String(value ?? '');
    }
  });
}

function bindEvents() {
  const fieldForm = document.getElementById('field-form');
  const sourceMode = document.getElementById('source-mode');
  const fieldSearch = document.getElementById('field-search');

  document.getElementById('btn-editor-json').addEventListener('click', () => {
    switchEditorMode('json');
  });

  document.getElementById('btn-editor-form').addEventListener('click', () => {
    switchEditorMode('form');
  });

  const handleFieldInputEvent = (event) => {
    const target = event.target;
    const isInput = target instanceof HTMLInputElement;
    const isSelect = target instanceof HTMLSelectElement;
    if (!isInput && !isSelect) return;

    if (event.type === 'input' && isSelect) return;
    if (event.type === 'change' && isInput && target.type !== 'checkbox') return;

    const path = target.dataset.path;
    if (!path) return;

    const originalType = target.dataset.originalType;
    const originalValue = originalType === 'number'
      ? 0
      : originalType === 'boolean'
        ? false
        : '';

    const parsedValue = parseFieldValue(
      path,
      isSelect ? 'select-one' : target.type,
      target.value,
      isInput ? target.checked : false,
      originalValue,
    );

    setValueByPath(currentDashboardData, path, parsedValue);

    applyFieldConstraints(currentDashboardData);
    normalizeBatteryThresholds(currentDashboardData);
    normalizeAirportStorageFields(currentDashboardData);
    normalizeVisualFields(currentDashboardData);

    const syncPaths = new Set([path]);

    if (path.startsWith('task.') || path.startsWith('ui.')) {
      [
        'task.returnBattery',
        'task.landBattery',
        'ui.batteryFullThreshold',
        'ui.batteryHighThreshold',
        'ui.batteryMediumThreshold',
        'ui.batteryLowThreshold',
        'ui.signalStrongThreshold',
        'ui.signalMediumThreshold',
        'ui.signalWeakThreshold',
      ].forEach((fieldPath) => syncPaths.add(fieldPath));
    }

    if (path.startsWith('airport.')) {
      ['airport.storage', 'airport.storageUsed', 'airport.storageTotal'].forEach((fieldPath) => syncPaths.add(fieldPath));
    }

    if (path.startsWith('visual.')) {
      [
        'visual.activeView',
        'visual.airportLongitude',
        'visual.airportLatitude',
        'visual.droneLongitude',
        'visual.droneLatitude',
        'visual.routePath',
        'visual.routeAltitude',
      ].forEach((fieldPath) => syncPaths.add(fieldPath));
    }

    syncPaths.forEach((fieldPath) => {
      syncMirroredFieldInputs(fieldPath, getValueByPath(currentDashboardData, fieldPath));
    });

    syncJsonEditor();
  };

  fieldForm.addEventListener('input', handleFieldInputEvent);
  fieldForm.addEventListener('change', handleFieldInputEvent);

  if (fieldSearch) {
    fieldSearch.addEventListener('input', () => {
      fieldSearchKeyword = fieldSearch.value.trim();
      renderFieldForm(currentDashboardData, fieldSearchKeyword);
    });

    fieldSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        locateMatchedField();
      }
    });
  }

  document.getElementById('btn-field-clear').addEventListener('click', () => {
    fieldSearchKeyword = '';
    if (fieldSearch) fieldSearch.value = '';
    renderFieldForm(currentDashboardData, fieldSearchKeyword);
    showStatus('已清空搜索条件。', 'success');
  });

  sourceMode.addEventListener('change', () => {
    document.getElementById('mode-hint').textContent = getModeHint(sourceMode.value);
  });

  document.getElementById('btn-save').addEventListener('click', () => {
    try {
      const config = collectConfigFromForm();
      saveConfig(config);
      showStatus('配置已保存，主页面会在下一次刷新周期自动应用。', 'success');
    } catch (error) {
      showStatus(error.message, 'error');
    }
  });

  document.getElementById('btn-test-backend').addEventListener('click', () => {
    testBackend();
  });

  document.getElementById('btn-backend-mode').addEventListener('click', () => {
    sourceMode.value = 'backend';
    document.getElementById('mode-hint').textContent = getModeHint('backend');
    showStatus('已切换为后端接口模式，点击“保存配置”生效。');
  });

  document.getElementById('btn-random-mode').addEventListener('click', () => {
    sourceMode.value = 'random';
    document.getElementById('mode-hint').textContent = getModeHint('random');
    showStatus('已切换为随机数据模式，点击“保存配置”生效。');
  });

  document.getElementById('btn-reset-default').addEventListener('click', () => {
    renderConfig(getDefaultConfig());
    showStatus('已恢复默认数据，点击“保存配置”后写入主页面。');
  });

  document.getElementById('btn-open-dashboard').addEventListener('click', () => {
    if (window.opener && !window.opener.closed) {
      window.opener.focus();
      window.close();
      return;
    }
    window.location.href = 'index.html';
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const config = loadConfig();
  renderConfig(config);
  switchEditorMode('form');
  bindEvents();
  showStatus('管理面板已就绪。');
});
