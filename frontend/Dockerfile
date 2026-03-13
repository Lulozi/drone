# ── 前端 Dockerfile ──
# 使用 Nginx Alpine 托管纯静态文件，镜像仅 ~40 MB

FROM nginx:1.25-alpine

# 删除默认站点配置
RUN rm /etc/nginx/conf.d/default.conf

# 拷入自定义 Nginx 配置
COPY nginx.conf /etc/nginx/conf.d/default.conf

# 拷入前端静态资源
COPY index.html    /usr/share/nginx/html/
COPY manage.html   /usr/share/nginx/html/
COPY css/          /usr/share/nginx/html/css/
COPY js/           /usr/share/nginx/html/js/
COPY videos/       /usr/share/nginx/html/videos/

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
