# 无人机空地交通一体化系统

前后端分离的无人机监控演示项目，包含：
- 主仪表盘（实时状态、地图、任务信息）
- 管理面板（配置数据源与参数）
- 后端 Mock API（可读写状态、控制指令、视频流配置）
- 多档视频回退与弱网自适应播放

---

## 目录结构

```text
drone/
├─ backend/
│  ├─ server.js
│  ├─ package.json
│  └─ Dockerfile
├─ frontend/
│  ├─ index.html
│  ├─ manage.html
│  ├─ css/
|  ├─ icons/
│  ├─ js/
│  ├─ videos/
│  ├─ nginx.conf
│  └─ Dockerfile
├─ docker-compose.yml
└─ README.md
```

---

## 一、Windows 本地开发（推荐）

### 1) 启动后端（Terminal A）

```powershell
cd backend
npm install
npm run start
```

成功后可访问：
- `http://localhost:8790/api/health`

### 2) 启动前端静态服务（Terminal B）

```powershell
cd frontend
python -m http.server 8080
```

访问：
- 主页面：`http://localhost:8080`
- 管理页：`http://localhost:8080/manage.html`

### 3) 开发模式联调说明（已内置）

- 前端运行在非 `80/443` 端口（如 `8080`）时：
	- API 自动走 `http://<当前主机>:8790`
	- 本地视频 `videos/*.mp4` 自动重写为 `http://<当前主机>:8790/videos/*.mp4`
- 这样可以避免 `python -m http.server` 对视频 Range 请求支持不完整导致的连接异常。

> 注意：本地开发时请保持后端运行，否则本地视频地址不可达，前端会回退到远程 `remoteUrl`（若配置可用）。

---

## 二、Docker 部署（Linux/Windows Docker Desktop）

### 1) 一键启动

```bash
docker compose up -d --build
```

### 2) 访问地址

- 前端页面：`http://<服务器IP>:8888`
- 管理页面：`http://<服务器IP>:8888/manage.html`
- 后端 API：`http://<服务器IP>:8790/api/health`

### 3) 关键端口映射

- `8888 -> frontend:80`
- `8790 -> backend:8790`

### 4) 说明

- Docker 前端由 Nginx 托管，`/api/*` 自动反向代理到后端。
- 生产访问时无需手改前端 API 基地址。

---

## 三、后端 API 概览

后端默认端口：`8790`

### 基础与元信息

- `GET /api`：API 根入口
- `GET /api/health`：健康检查
- `GET /health`：兼容健康检查
- `GET /api/meta`：接口元信息
- `GET /api.meta`：兼容误写路径（建议改用 `/api/meta`）

### 仪表盘与模块

- `GET /api/dashboard`
- `GET /api/modules`

- `GET /api/weather`
- `GET /api/weather/current`

- `GET /api/route-flight`
- `GET /api/route-flight/metrics`
- `GET /api/route-flight/link`

- `GET /api/drone-status`
- `GET /api/drone-status/main`
- `PUT /api/drone-status/main`
- `GET /api/drone-status/sub-drone`
- `PUT /api/drone-status/sub-drone`
- `GET /api/drone-status/thresholds`
- `PUT /api/drone-status/thresholds`

- `GET /api/visual`
- `GET /api/visual/view`
- `PUT /api/visual/view`
- `GET /api/visual/position`
- `PUT /api/visual/position`
- `GET /api/visual/route`
- `PUT /api/visual/route`

- `GET /api/task`
- `GET /api/task/progress`
- `PUT /api/task/progress`

- `GET /api/airport`
- `GET /api/airport/environment`
- `PUT /api/airport/environment`
- `GET /api/airport/storage`
- `PUT /api/airport/storage`

- 兼容接口：
	- `GET /api/drone`
	- `GET /api/drone/flight`
	- `GET /api/drone/storage`
	- `GET /api/sub-drone`
	- `GET /api/sub-drone/link`

### 控制与日志

- `POST /api/control`
- `GET /api/control/log`

控制指令示例：

```json
{
	"type": "camera.mode",
	"payload": { "mode": "infrared" }
}
```

### 视频流配置

- `GET /api/video/stream-config`
- `PUT /api/video/stream-config`
- `POST /api/reserved/video/stream`（预留外部推流地址更新）

`PUT /api/video/stream-config` 示例：

```json
{
	"startupTimeoutMs": 9000,
	"retryDelayMs": 500,
	"loop": true,
	"realtime": {
		"enabled": true,
		"label": "无人机实时画面",
		"hlsUrl": "https://example.com/live/drone.m3u8",
		"mp4Url": "https://example.com/live/drone.mp4"
	},
	"profiles": [
		{
			"id": "high",
			"label": "高清巡航",
			"type": "mp4",
			"url": "videos/drone-patrol-1080p.mp4",
			"remoteUrl": "https://videos.pexels.com/video-files/3683883/3683883-hd_1920_1080_30fps.mp4",
			"bandwidthKbps": 2600
		},
		{
			"id": "low",
			"label": "流畅巡航",
			"type": "mp4",
			"url": "videos/drone-patrol-360p.mp4",
			"remoteUrl": "https://videos.pexels.com/video-files/3683883/3683883-sd_640_360_30fps.mp4",
			"bandwidthKbps": 700
		}
	]
}
```

### 预留接入

- `POST /api/reserved/dashboard/ingest`：外部系统推送仪表盘数据

---

## 四、环境变量（可选）

- `DRONE_REALTIME_HLS_URL`：启动时注入实时 HLS 地址
- `DRONE_REALTIME_MP4_URL`：启动时注入实时 MP4 地址

PowerShell 示例：

```powershell
$env:DRONE_REALTIME_HLS_URL="https://example.com/live/drone.m3u8"
$env:DRONE_REALTIME_MP4_URL="https://example.com/live/drone.mp4"
npm run start
```

---

## 五、常见问题排查

### 1) `GET /api/dashboard` 返回 404（来自 8080）

原因：请求打到了 Python 静态服务而不是后端。

处理：
1. 确认后端已启动（`http://localhost:8790/api/health` 可访问）
2. 浏览器执行硬刷新（`Ctrl + Shift + R`）
3. 如仍异常，清除本地配置并重载：

```js
localStorage.removeItem('droneDashboardManageConfig');
location.reload();
```

### 2) Python 终端出现 `ConnectionResetError [WinError 10054]`

这通常是浏览器对视频连接的主动中断日志，不一定代表业务错误。若要避免该日志：
- 保持后端运行，并让视频请求走 `http://localhost:8790/videos/*`
- 确认已硬刷新，加载最新前端脚本

### 3) 端口占用

```powershell
netstat -ano | findstr :8080
netstat -ano | findstr :8790
taskkill /PID <PID> /F
```

---

## 六、常用运维命令（Docker）

```bash
docker compose ps
docker compose logs -f
docker compose logs -f backend
docker compose logs -f frontend
docker compose restart backend
docker compose down
docker compose down --rmi local
```
