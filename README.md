# Xray 代理 on Synteq Apps（免费套餐）

在 Synteq Apps 的免费套餐上跑 Xray，VLESS / VMess / Trojan 三种节点，WebSocket 传输。

## 原理

- Synteq 网关只转发 HTTP / HTTPS / WebSocket 到 App 的 `$PORT`，不暴露原始 TCP/UDP，所以节点只能走 WS。
- 网关在边缘终结 TLS，边缘是 HTTP/1.1，所以节点必须带 `alpn=http/1.1`（和 Choreo 一样的教训，客户端默认 HTTP/2 会连不上）。
- Express 监听 `$PORT`：`/` 返回 Hello world（也是健康检查路径），`/sub` 生成订阅链接，`/vless`、`/vmess`、`/trojan` 的 WebSocket 升级请求反代到本地 Xray（127.0.0.1:18081）。
- Xray 二进制由 Dockerfile 在构建时从官方 release 下载（26.11.9，x86-64），仓库里只有几个小文件，不用拆包上传。

## 免费套餐够不够

Free 套餐：0.25 vCPU、512MB 内存、250GB 流量、一直在线不休眠、可绑自己域名。Xray + Node 只要几十 MB 内存，个人用完全够。注意：注册免费套餐要绑卡或 PayPal（只验证，不扣费）。

## 部署步骤

1. 在 GitHub 新建一个空仓库（比如 `synteq-xray`），把本目录的 6 个文件传上去：`Dockerfile`、`package.json`、`index.js`、`config.template.json`、`.dockerignore`、`README.md`。
2. 注册 Synteq 账号：https://cloud.synteq.com ，登录后新建一个 App，选择刚才的 GitHub 仓库，地区选 Dallas 或 Chicago（Apps 目前只有这两个机房）。
3. 在 App 的 Settings → Environment variables 里加：`UUID`（填你自己的 UUID，没有就生成一个；和 Choreo 那个用同一个也行），可选加 `APP_DOMAIN`（不填就自动用 App 的域名）。
4. 在 Settings → Build & deploy 里确认：Port 留空（自动检测 `$PORT`），Health check path 填 `/`。
5. 点 Deploy，等状态变成 Running，打开 `https://你的App域名/sub`，就是订阅链接，导入客户端直接用。

## 节点

`/sub` 生成 3 个节点，地址就是 App 域名（或 `APP_DOMAIN`），端口 443，TLS，SNI 和 ws host 都是这个域名，`type=ws`，路径 `/vless`、`/vmess`、`/trojan`（带 `?ed=2048`），`alpn=http/1.1`。

## 注意

- Apps 只能跑无状态服务，Xray 本身无状态，没问题；但不要在里面放数据库。
- WebSocket 空闲 5 分钟双向没流量会被网关断开，客户端重连即可，正常浏览不受影响。
- Synteq 的 AUP 没有明文禁止个人代理，但别拿去做违法或滥用的事，也别共享给很多人用，流量异常可能被风控。
