// synteq-xray-app: Express + Xray on Synteq Apps (Free plan)
// Synteq 网关只转发 HTTP/HTTPS/WebSocket 到 $PORT, 所以 Express 监听 $PORT,
// 把 /vless /vmess /trojan 的 WebSocket 升级请求反代到本地 Xray (8081)。
// 网关在边缘终结 TLS, 边缘是 HTTP/1.1, 所以节点里必须带 alpn=http/1.1 (和 Choreo 一样的教训)。
// /sub 直接生成 App 域名的节点, 导入就能用, 不用手动改。
// 部署前在 Synteq 里设置环境变量: UUID (必填), APP_DOMAIN (可选, 不填就用请求里的 Host)。
// Xray 二进制由 Dockerfile 在构建时从官方 release 下载, 仓库里只有小文件, 不用拆包上传。

const fs = require('fs');
const { spawn } = require('child_process');
const http = require('http');
const express = require('express');
const httpProxy = require('http-proxy');

// ---------- 环境变量 ----------
const UUID = process.env.UUID || '11111111-2222-4333-8444-555555555555';
const APP_DOMAIN = process.env.APP_DOMAIN || ''; // 例如 xxx.synteq.app, 不填就用请求 Host
const NAME = process.env.NAME || 'Synteq';
const PORT = process.env.PORT || 8080;
const XRAY_PORT = 18081; // Xray 监听端口, 只给本地反代用; 用 18081 是为了避开 Synteq 可能注入的 $PORT (如 8080/8081)

if (!UUID || UUID === '11111111-2222-4333-8444-555555555555') console.error('[warn] UUID is not set: set it in Synteq App Settings > Environment variables.');

// ---------- 1. 用环境变量里的 UUID 生成 config.json ----------
// 模板在 config.template.json, 里面的 __UUID__ 会被替换成上面的 UUID。
// 写到系统临时目录: Synteq 的镜像层可能是只读挂载, 临时目录一定可写。
const CONFIG_PATH = require('path').join(require('os').tmpdir(), 'synteq-xray-config.json');
try {
  const tpl = fs.readFileSync('./config.template.json', 'utf-8');
  const cfg = tpl.split('__UUID__').join(UUID).replace('__XRAY_PORT__', String(XRAY_PORT));
  fs.writeFileSync(CONFIG_PATH, cfg);
  console.log(`config.json generated: ${CONFIG_PATH} xray port=${XRAY_PORT}`);
} catch (e) {
  console.error(`generate config.json failed: ${e}`);
}

// ---------- 2. Express: / 和 /sub ----------
// / 返回 Hello world! (也是 Synteq 的健康检查路径, 必须返回 <400)。
// /sub 直接生成 App 域名的节点: 地址、SNI、ws host 都是 App 域名,
// WS 路径就是 /vless?ed=2048, 和 Xray 的 fallback 路径一致, 导入就能用。
// APP_DOMAIN 为空时回退到请求里的 Host 头。端口固定 443, TLS, 传输 ws, ALPN 强制 http/1.1。
const app = express();
app.get('/', (req, res) => res.send('Hello world!'));

function nodeHost(req) {
  if (APP_DOMAIN) return APP_DOMAIN;
  return (req.get('host') || '').split(':')[0].trim();
}
// 客户端用的 WS 路径, 例如 /vless?ed=2048
function wsPath(p) { return `${p}?ed=2048`; }
// vless/trojan 链接里的 path 参数: 斜杠编码成 %2F, ?ed=2048 保持原样 (和原来写法一致)
function encWsPath(p) { return encodeURIComponent(wsPath(p)).replace(/%3F/g, '?').replace(/%3D/g, '='); }

app.get('/sub', (req, res) => {
  const host = nodeHost(req);
  const VMESS = { v: '2', ps: `${NAME}`, add: host, port: '443', id: UUID, aid: '0', scy: 'none', net: 'ws', type: 'none', host: host, path: wsPath('/vmess'), tls: 'tls', sni: host, alpn: 'http/1.1' };
  const vlessURL = `vless://${UUID}@${host}:443?encryption=none&security=tls&sni=${host}&type=ws&host=${host}&path=${encWsPath('/vless')}&alpn=http%2F1.1#${NAME}`;
  const vmessURL = `vmess://${Buffer.from(JSON.stringify(VMESS)).toString('base64')}`;
  const trojanURL = `trojan://${UUID}@${host}:443?security=tls&sni=${host}&type=ws&host=${host}&path=${encWsPath('/trojan')}&alpn=http%2F1.1#${NAME}`;
  const base64Content = Buffer.from(`${vlessURL}\n\n${vmessURL}\n\n${trojanURL}`).toString('base64');
  res.type('text/plain; charset=utf-8').send(base64Content);
});

// ---------- 3. HTTP server + WebSocket 反代到 Xray ----------
// 网关把 WS 升级请求发到 $PORT, 这里原样转发给 127.0.0.1:8081 的 Xray 主入口,
// Xray 再按路径 fallback 到 /vless(3002) /vmess(3003) /trojan(3004) 各自的 WS 入站。
const server = http.createServer(app);
const proxy = httpProxy.createProxyServer({ target: `http://127.0.0.1:${XRAY_PORT}`, ws: true });
proxy.on('error', (err, req, socket) => {
  console.error(`proxy error: ${err.message}`);
  if (socket && !socket.destroyed) socket.destroy();
});
server.on('upgrade', (req, socket, head) => {
  proxy.ws(req, socket, head);
});
server.listen(PORT, () => console.log(`App is listening on port ${PORT}!`));

// ---------- 4. 启动 Xray: 死了 5 秒后自动重启 ----------
function startProcess(name, cmd, args) {
  console.log(`starting ${name}: ${cmd} ${args.join(' ')}`);
  const child = spawn(cmd, args, { stdio: 'inherit' });
  child.on('error', (err) => console.error(`${name} start error: ${err}`));
  child.on('exit', (code, signal) => {
    console.error(`${name} exited code=${code} signal=${signal}, restarting in 5s`);
    setTimeout(() => startProcess(name, cmd, args), 5000);
  });
  return child;
}

startProcess('xray', './xray', ['-c', CONFIG_PATH]);
