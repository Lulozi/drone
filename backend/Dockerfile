# ── 后端 Dockerfile ──
# Node 20 Alpine，体积小、启动快

FROM node:20-alpine

# 设置工作目录
WORKDIR /app

# 先拷贝依赖描述，利用 Docker 层缓存
COPY package.json package-lock.json ./

# 安装生产依赖（不安装 devDependencies）
RUN npm ci --omit=dev

# 拷入应用代码
COPY server.js ./

# 后端监听 8790
EXPOSE 8790

# 启动
CMD ["node", "server.js"]
