# synteq-xray-app: Xray on Synteq Apps (Free plan)
# Synteq 网关只转发 HTTP/HTTPS/WebSocket 到 $PORT, 所以 Express 监听 $PORT,
# 把 /vless /vmess /trojan 的 WebSocket 升级请求反代到本地 Xray (18081)。
# 网关在边缘终结 TLS, 边缘是 HTTP/1.1, 所以节点里必须带 alpn=http/1.1 (和 Choreo 一样的教训)。
# Xray 二进制在构建时从官方 release 下载, 仓库里只有小文件, 不用拆包上传。

FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      curl unzip ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

# 下载官方 Xray 26.11.9 (linux-64), 解压后就是 ./xray
RUN curl -L -o /tmp/xray.zip \
      https://github.com/XTLS/Xray-core/releases/download/v26.11.9/Xray-linux-64.zip \
    && unzip -o /tmp/xray.zip -d /app \
    && rm /tmp/xray.zip \
    && chmod +x /app/xray \
    && /app/xray version

COPY . .

# 告诉 Synteq 端口自动检测: Express 监听 $PORT, 默认 8080
EXPOSE 8080

CMD ["node", "index.js"]
