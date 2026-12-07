const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const DEFAULT_MOBILE_PORT = Number(process.env.OFFICE_MOBILE_PORT || 3115);
const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_MOBILE_FILE_BYTES = 25 * 1024 * 1024;
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic', '.heif']);
const VIRTUAL_IFACE_PATTERN = /(vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|tailscale|zerotier|hamachi|loopback|utun|tun|tap)/i;

let activeServer = null;
let activeSession = null;
let expiryTimer = null;

/**
 * 사설 IPv4 대역 여부 판별
 * @author Jangsung
 * @param {String} ip
 * @return {Boolean}
 */
function isPrivateIpv4(ip) {
  if (!ip || typeof ip !== 'string') return false;
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

/**
 * 같은 Wi-Fi 접속용 LAN IPv4 후보 목록 수집 (가상 어댑터 후순위 배치)
 * @author Jangsung
 * @return {Array<Object>}
 */
function listLanIpv4Candidates() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, addrs] of Object.entries(nets || {})) {
    if (!Array.isArray(addrs)) continue;
    for (let i = 0; i < addrs.length; i++) {
      const info = addrs[i];
      if (!info || info.internal) continue;
      const isV4 = info.family === 'IPv4' || info.family === 4;
      if (!isV4 || !info.address || info.address.startsWith('169.254.')) continue;

      const isVirtual = VIRTUAL_IFACE_PATTERN.test(ifaceName);
      const isPrivate = isPrivateIpv4(info.address);
      const isWifi = /(wi-fi|wifi|wlan|wireless)/i.test(ifaceName);
      let score = 0;
      if (!isVirtual) score += 100;
      if (isPrivate) score += 50;
      if (isWifi) score += 30;
      if (info.address.startsWith('192.168.')) score += 20;

      candidates.push({
        ip: info.address,
        iface: ifaceName,
        isVirtual,
        score
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.iface.localeCompare(b.iface));
  return candidates;
}

/**
 * 상수 시간 토큰 비교 (타이밍 공격 방지)
 * @author Jangsung
 * @param {String} provided
 * @param {String} expected
 * @return {Boolean}
 */
function isTokenMatch(provided, expected) {
  if (!provided || !expected || typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

/**
 * 아이폰 Safari 최적화 모바일 사진 업로드 HTML 페이지 생성
 * (1장씩 순차 JPEG 리사이즈·변환 후 전송해 HEIC 호환 및 메모리 안정성 확보)
 * @author Jangsung
 * @param {Object} session
 * @return {String}
 */
function buildMobileUploadHtml(session) {
  const safeToken = String(session.token || '');
  const maxPhotos = Number(session.maxPhotos) || 30;
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>사진 올리기 — Agent Office</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px 16px 40px;
      background: #0d1117;
      color: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Segoe UI", sans-serif;
    }
    .card {
      max-width: 460px;
      margin: 0 auto;
      background: #141a24;
      border: 1px solid #263144;
      border-radius: 12px;
      padding: 20px 16px;
    }
    h1 { margin: 0 0 6px; font-size: 18px; color: #f8fafc; }
    .sub { margin: 0 0 18px; font-size: 13px; color: #94a3b8; line-height: 1.5; }
    .pick-label {
      display: block;
      width: 100%;
      padding: 15px 14px;
      text-align: center;
      background: #1e2761;
      border: 1px solid #3b4b8c;
      border-radius: 8px;
      color: #f8fafc;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    .pick-label.is-disabled { opacity: 0.5; pointer-events: none; }
    #fileInput { display: none; }
    .progress-wrap {
      margin-top: 16px;
      display: none;
    }
    .progress-bar-bg {
      height: 8px;
      background: #10151c;
      border: 1px solid #263144;
      border-radius: 99px;
      overflow: hidden;
    }
    .progress-bar-fill {
      height: 100%;
      width: 0%;
      background: #3b82f6;
      transition: width 0.2s ease;
    }
    .status {
      margin-top: 10px;
      font-size: 13px;
      color: #cbd5e1;
      line-height: 1.5;
    }
    .status.ok { color: #34d399; }
    .status.err { color: #fb7185; }
    .sent-list {
      margin: 14px 0 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 240px;
      overflow-y: auto;
    }
    .sent-item {
      padding: 7px 10px;
      background: #10151c;
      border: 1px solid #263144;
      border-radius: 6px;
      font-size: 12px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .sent-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #e2e8f0; }
    .sent-ok { color: #34d399; flex-shrink: 0; }
    .sent-fail { color: #fb7185; flex-shrink: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>PC 작업 폼으로 사진 올리기</h1>
    <p class="sub">앨범에서 사진을 여러 장 선택하면 PC 가상 오피스 작업 폼에 바로 추가됩니다. (최대 ${maxPhotos}장)</p>
    <label id="pickLabel" class="pick-label" for="fileInput">앨범에서 사진 선택</label>
    <input id="fileInput" type="file" accept="image/*" multiple />
    <div id="progressWrap" class="progress-wrap">
      <div class="progress-bar-bg"><div id="progressFill" class="progress-bar-fill"></div></div>
    </div>
    <div id="statusText" class="status"></div>
    <ul id="sentList" class="sent-list"></ul>
  </div>
  <script>
    (function () {
      var TOKEN = ${JSON.stringify(safeToken)};
      var MAX_PHOTOS = ${maxPhotos};
      var MAX_EDGE = 2048;
      var input = document.getElementById('fileInput');
      var pickLabel = document.getElementById('pickLabel');
      var progressWrap = document.getElementById('progressWrap');
      var progressFill = document.getElementById('progressFill');
      var statusText = document.getElementById('statusText');
      var sentList = document.getElementById('sentList');

      function normalizeImageToJpeg(file) {
        return new Promise(function (resolve) {
          var lower = (file.name || '').toLowerCase();
          var baseName = (file.name || 'photo.jpg').replace(/\\.[^.]+$/, '') + '.jpg';
          var url = URL.createObjectURL(file);
          var img = new Image();
          img.onload = function () {
            try {
              var w = img.naturalWidth || img.width;
              var h = img.naturalHeight || img.height;
              var scale = Math.min(1, MAX_EDGE / Math.max(w || 1, h || 1));
              var tw = Math.max(1, Math.round(w * scale));
              var th = Math.max(1, Math.round(h * scale));
              var canvas = document.createElement('canvas');
              canvas.width = tw;
              canvas.height = th;
              var ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, tw, th);
              URL.revokeObjectURL(url);
              canvas.toBlob(function (blob) {
                if (blob && blob.size > 0) {
                  resolve({ blob: blob, name: baseName });
                } else {
                  resolve({ blob: file, name: file.name || 'photo.jpg' });
                }
              }, 'image/jpeg', 0.88);
            } catch (_) {
              URL.revokeObjectURL(url);
              resolve({ blob: file, name: file.name || 'photo.jpg' });
            }
          };
          img.onerror = function () {
            URL.revokeObjectURL(url);
            resolve({ blob: file, name: lower.endsWith('.heic') ? file.name : (file.name || 'photo.jpg') });
          };
          img.src = url;
        });
      }

      function appendRow(name, ok, msg) {
        var li = document.createElement('li');
        li.className = 'sent-item';
        var spanName = document.createElement('span');
        spanName.className = 'sent-name';
        spanName.textContent = name;
        var spanState = document.createElement('span');
        spanState.className = ok ? 'sent-ok' : 'sent-fail';
        spanState.textContent = ok ? '완료' : (msg || '실패');
        li.appendChild(spanName);
        li.appendChild(spanState);
        sentList.appendChild(li);
      }

      input.addEventListener('change', async function () {
        var files = Array.prototype.slice.call(input.files || []);
        input.value = '';
        if (!files.length) return;
        if (files.length > MAX_PHOTOS) {
          files = files.slice(0, MAX_PHOTOS);
        }

        pickLabel.classList.add('is-disabled');
        progressWrap.style.display = 'block';
        progressFill.style.width = '0%';
        statusText.className = 'status';
        var successCount = 0;

        for (var i = 0; i < files.length; i++) {
          var rawFile = files[i];
          statusText.textContent = (i + 1) + ' / ' + files.length + '장 변환 및 전송 중...';
          try {
            var prepared = await normalizeImageToJpeg(rawFile);
            var res = await fetch('/api/mobile/upload?t=' + encodeURIComponent(TOKEN), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'X-File-Name': encodeURIComponent(prepared.name)
              },
              body: prepared.blob
            });
            var data = await res.json();
            if (!res.ok || !data.ok) {
              appendRow(prepared.name, false, (data && data.error) || '오류');
            } else {
              successCount += 1;
              appendRow(prepared.name, true, '');
            }
          } catch (err) {
            appendRow(rawFile.name || '사진', false, '전송 오류');
          }
          progressFill.style.width = Math.round(((i + 1) / files.length) * 100) + '%';
        }

        pickLabel.classList.remove('is-disabled');
        if (successCount > 0) {
          statusText.className = 'status ok';
          statusText.textContent = successCount + '장 전송 완료. PC 작업 폼을 확인하세요. (추가 전송 가능)';
        } else {
          statusText.className = 'status err';
          statusText.textContent = '전송에 실패했습니다. PC에서 QR 창이 열려 있는지 확인하세요.';
        }
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * 활성 모바일 업로드 서버 및 세션 즉시 종료
 * @author Jangsung
 * @return {Promise<void>}
 */
function stopMobileUploadSession() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  activeSession = null;
  const srv = activeServer;
  activeServer = null;
  if (!srv) return Promise.resolve();
  return new Promise(resolve => {
    try {
      srv.close(() => resolve());
    } catch (_) {
      resolve();
    }
  });
}

/**
 * 임시 서버 바인딩 (지정 포트 충돌 시 OS 가용 포트 자동 fallback)
 * @author Jangsung
 * @param {http.Server} server
 * @param {Number} port
 * @return {Promise<Number>}
 */
function listenOnLanPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = err => {
      if (err && err.code === 'EADDRINUSE' && port !== 0) {
        server.removeListener('error', onError);
        server.listen(0, '0.0.0.0', () => {
          const addr = server.address();
          resolve(addr && addr.port ? addr.port : 0);
        });
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(port, '0.0.0.0', () => {
      server.removeListener('error', onError);
      const addr = server.address();
      resolve(addr && addr.port ? addr.port : port);
    });
  });
}

/**
 * 온디맨드 모바일 업로드 세션 시작 및 QR Data URL 발급
 * @author Jangsung
 * @param {Object} opts
 * @return {Promise<Object>}
 */
async function startMobileUploadSession({
  agentId,
  targetWorkspace,
  maxPhotos = 30,
  preferredIp = '',
  port = DEFAULT_MOBILE_PORT,
  onFileUploaded = null
} = {}) {
  await stopMobileUploadSession();

  const candidates = listLanIpv4Candidates();
  const chosenIp = (preferredIp && candidates.some(c => c.ip === preferredIp))
    ? preferredIp
    : (candidates[0] ? candidates[0].ip : '127.0.0.1');

  const safeMaxPhotos = Math.max(1, Math.min(30, Number(maxPhotos) || 30));
  const token = crypto.randomBytes(24).toString('hex');
  const nowMs = Date.now();
  const expiresAtMs = nowMs + SESSION_TTL_MS;
  const uploadBaseWs = targetWorkspace ? path.resolve(targetWorkspace) : process.cwd();

  activeSession = {
    token,
    agentId: String(agentId || '').trim(),
    targetWorkspace: uploadBaseWs,
    maxPhotos: safeMaxPhotos,
    receivedCount: 0,
    lanIp: chosenIp,
    candidates,
    port: 0,
    expiresAtIso: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    onFileUploaded
  };

  const server = http.createServer((req, res) => {
    const session = activeSession;
    if (!session || Date.now() > session.expiresAtMs) {
      res.writeHead(410, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: '업로드 세션이 만료되었습니다.' }));
      return;
    }

    let parsed = null;
    try {
      parsed = new URL(req.url, 'http://127.0.0.1');
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const reqPath = parsed.pathname;
    const reqToken = parsed.searchParams.get('t') || '';

    // 2개 전용 경로 외 모든 요청 차단
    if (reqPath !== '/m/upload' && reqPath !== '/api/mobile/upload') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    if (!isTokenMatch(reqToken, session.token)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: '유효하지 않은 업로드 토큰입니다.' }));
      return;
    }

    if (req.method === 'GET' && reqPath === '/m/upload') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(buildMobileUploadHtml(session));
      return;
    }

    if (req.method === 'POST' && reqPath === '/api/mobile/upload') {
      if (session.receivedCount >= 50) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '세션당 최대 전송 장수를 초과했습니다.' }));
        return;
      }

      let rawName = 'photo.jpg';
      try {
        rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'photo.jpg'));
      } catch (_) {
        rawName = String(req.headers['x-file-name'] || 'photo.jpg');
      }
      const cleanBase = path.basename(rawName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'photo.jpg';
      const safeName = cleanBase.slice(0, 120);
      const ext = path.extname(safeName).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '이미지 파일만 업로드할 수 있습니다.' }));
        return;
      }

      const chunks = [];
      let totalSize = 0;
      let aborted = false;

      req.on('data', chunk => {
        if (aborted) return;
        totalSize += chunk.length;
        if (totalSize > MAX_MOBILE_FILE_BYTES) {
          aborted = true;
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '파일 크기가 25MB를 초과했습니다.' }));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (aborted) return;
        try {
          const uploadDir = path.join(session.targetWorkspace, '.agent-office-uploads');
          fs.mkdirSync(uploadDir, { recursive: true });
          const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
          const rand = crypto.randomBytes(2).toString('hex');
          const savedName = `${stamp}_${rand}_${safeName}`;
          const savedPath = path.join(uploadDir, savedName);
          const buf = Buffer.concat(chunks);
          fs.writeFileSync(savedPath, buf);

          session.receivedCount += 1;
          const fileMeta = {
            name: safeName,
            path: savedPath,
            relPath: `.agent-office-uploads/${savedName}`,
            size: buf.length,
            isImage: true
          };
          if (typeof session.onFileUploaded === 'function') {
            session.onFileUploaded(session.agentId, fileMeta, session.receivedCount);
          }

          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, file: fileMeta, receivedCount: session.receivedCount }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: err.message || '파일 저장 실패' }));
        }
      });

      req.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '전송이 중단되었습니다.' }));
        }
      });
      return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  });

  const boundPort = await listenOnLanPort(server, port);
  activeServer = server;
  activeSession.port = boundPort;

  expiryTimer = setTimeout(() => {
    stopMobileUploadSession();
  }, SESSION_TTL_MS);

  const uploadUrl = `http://${chosenIp}:${boundPort}/m/upload?t=${token}`;
  const qrDataUrl = await QRCode.toDataURL(uploadUrl, {
    width: 240,
    margin: 2,
    color: { dark: '#0d1117', light: '#ffffff' }
  });

  return {
    ok: true,
    active: true,
    agentId: activeSession.agentId,
    url: uploadUrl,
    qrDataUrl,
    lanIp: chosenIp,
    candidates,
    port: boundPort,
    expiresAtIso: activeSession.expiresAtIso,
    receivedCount: 0
  };
}

/**
 * 현재 모바일 업로드 세션 상태 조회
 * @author Jangsung
 * @return {Object}
 */
function getMobileUploadStatus() {
  if (!activeSession || !activeServer) {
    return { ok: true, active: false, receivedCount: 0 };
  }
  return {
    ok: true,
    active: true,
    agentId: activeSession.agentId,
    lanIp: activeSession.lanIp,
    port: activeSession.port,
    expiresAtIso: activeSession.expiresAtIso,
    receivedCount: activeSession.receivedCount
  };
}

module.exports = {
  listLanIpv4Candidates,
  startMobileUploadSession,
  stopMobileUploadSession,
  getMobileUploadStatus
};
