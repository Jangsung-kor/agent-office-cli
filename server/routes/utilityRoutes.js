const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  startMobileUploadSession,
  stopMobileUploadSession,
  getMobileUploadStatus
} = require('../mobileUploadServer');
const {
  getModuleImageRoots,
  resolveModuleSkillFile
} = require('../moduleLoader');
const { translateErrorByRules, explainErrorWithProvider } = require('../errorTranslator');

function copyDirRecursiveSync(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i];
    const srcPath = path.join(srcDir, ent.name);
    const destPath = path.join(destDir, ent.name);
    if (ent.isDirectory()) {
      copyDirRecursiveSync(srcPath, destPath);
    } else if (ent.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * 파일 업로드·오류 해석·문서 미리보기·스킬 설치·안전 종료 REST 라우트 처리
 * @returns {Promise<boolean>} 요청을 처리했으면 true
 */
async function handleUtilityRoutes(req, res, urlPath, ctx) {
  const {
    PROJECT_ROOT,
    getTargetWorkspace,
    getWorkspaceRoster,
    isValidAgentId,
    resolveAgentWorkspace,
    getActiveProvider,
    broadcastSnapshot,
    broadcastSseEvent,
    readRequestBody,
    sendJson
  } = ctx;

  // 8-2. 대용량 파일 바이너리 스트리밍 업로드 (최대 100MB, Base64 팽창 없이 디스크 직접 저장)
  if (req.method === 'POST' && urlPath === '/api/uploads') {
    const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
    let rawName = 'upload.bin';
    try {
      rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload.bin'));
    } catch (_) {
      rawName = String(req.headers['x-file-name'] || 'upload.bin');
    }
    const base = path.basename(rawName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'upload.bin';
    const safeName = base.slice(0, 120);
    const reqAgentId = String(req.headers['x-agent-id'] || '').trim();
    const targetWs = isValidAgentId(reqAgentId) ? resolveAgentWorkspace(reqAgentId) : getTargetWorkspace();
    const uploadDir = path.resolve(targetWs, '.agent-office-uploads');
    const storedName = `${Date.now()}-${safeName}`;
    const absPath = path.resolve(uploadDir, storedName);
    if (!absPath.startsWith(uploadDir + path.sep)) {
      sendJson(res, 400, { ok: false, error: '허용되지 않은 파일 경로입니다.' });
      return true;
    }

    try {
      fs.mkdirSync(uploadDir, { recursive: true });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
      return true;
    }

    const ws = fs.createWriteStream(absPath);
    let receivedBytes = 0;
    let aborted = false;

    const cleanupPartial = () => {
      try { ws.destroy(); } catch (_) {}
      try { if (fs.existsSync(absPath)) fs.unlinkSync(absPath); } catch (_) {}
    };

    req.on('data', chunk => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_UPLOAD_BYTES) {
        aborted = true;
        cleanupPartial();
        sendJson(res, 413, { ok: false, error: '파일 크기는 최대 100MB까지 첨부할 수 있습니다.' });
        return;
      }
      if (!ws.write(chunk)) {
        req.pause();
      }
    });

    ws.on('drain', () => {
      if (!aborted) req.resume();
    });

    req.on('end', () => {
      if (aborted) return;
      ws.end(() => {
        sendJson(res, 200, {
          ok: true,
          name: safeName,
          path: absPath,
          relPath: `.agent-office-uploads/${storedName}`,
          size: receivedBytes,
          isImage: /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(safeName)
        });
      });
    });

    req.on('error', err => {
      if (aborted) return;
      aborted = true;
      cleanupPartial();
      sendJson(res, 400, { ok: false, error: err.message });
    });

    ws.on('error', err => {
      if (aborted) return;
      aborted = true;
      cleanupPartial();
      sendJson(res, 500, { ok: false, error: err.message });
    });
    return true;
  }

  // 10-2. CLI 오류 원문 해석 (0토큰 규칙 해석 + 세션 격리 단발 AI 해석)
  if (req.method === 'POST' && urlPath === '/api/error/explain') {
    try {
      const body = await readRequestBody(req);
      const errorText = typeof body.errorText === 'string' ? body.errorText.trim() : '';
      const commandLine = typeof body.commandLine === 'string' ? body.commandLine.trim() : '';
      const mode = body.mode === 'rule' ? 'rule' : 'ai';
      const agentId = isValidAgentId(body.agentId) ? body.agentId : 'Master';
      if (!errorText) {
        sendJson(res, 400, { ok: false, error: '해석할 오류 로그가 비어 있습니다.' });
        return true;
      }

      const ruleHint = translateErrorByRules(errorText);
      if (mode === 'rule') {
        sendJson(res, 200, { ok: true, mode: 'rule', ruleHint, aiExplanation: null });
        return true;
      }

      if (!ruleHint.aiExplainable) {
        sendJson(res, 200, {
          ok: true,
          mode: 'rule_fallback',
          ruleHint,
          aiExplanation: null,
          skippedReason: '인증·쿼터·네트워크·세션 만료 오류는 추가 AI 호출 없이 1차 규칙 안내로 대체했습니다.'
        });
        return true;
      }

      const provider = getActiveProvider();
      const explained = await explainErrorWithProvider({
        provider,
        errorText,
        commandLine,
        cwd: resolveAgentWorkspace(agentId)
      });
      sendJson(res, 200, {
        ok: true,
        mode: 'ai',
        ruleHint,
        modelUsed: explained.modelUsed,
        tokensUsed: explained.tokensUsed,
        aiExplanation: explained.aiExplanation
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10-1. 허용 경로 내 문서/텍스트 파일 안전 조회 (아티팩트·마크다운 미리보기용)
  if (req.method === 'GET' && urlPath === '/api/file') {
    try {
      const reqUrl = new URL(req.url, 'http://127.0.0.1');
      let rawPath = (reqUrl.searchParams.get('path') || '').trim();
      const convId = (reqUrl.searchParams.get('convId') || '').trim();
      if (!rawPath) {
        sendJson(res, 400, { ok: false, error: '조회할 파일 경로(path)가 비어 있습니다.' });
        return true;
      }

      rawPath = rawPath.split('#')[0];
      if (rawPath.startsWith('file:///')) {
        rawPath = decodeURIComponent(rawPath.slice(8));
        if (process.platform !== 'win32' && !rawPath.startsWith('/')) {
          rawPath = '/' + rawPath;
        }
      } else if (rawPath.startsWith('file://')) {
        rawPath = decodeURIComponent(rawPath.slice(7));
      }

      const workspaceRoster = getWorkspaceRoster();
      const baseWorkspace = path.resolve((workspaceRoster && workspaceRoster.targetWorkspace) || PROJECT_ROOT);
      const allowedRoots = [
        baseWorkspace,
        path.resolve(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
        path.resolve(os.homedir(), '.gemini', 'antigravity', 'brain'),
        ...getModuleImageRoots()
      ];

      const isUnderAllowedRoot = candidate => {
        const resolved = path.resolve(candidate);
        const cmpResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        return allowedRoots.some(root => {
          const cmpRoot = process.platform === 'win32' ? root.toLowerCase() : root;
          return cmpResolved === cmpRoot || cmpResolved.startsWith(cmpRoot + path.sep);
        });
      };

      let targetPath = null;
      if (path.isAbsolute(rawPath)) {
        targetPath = path.resolve(rawPath);
      } else {
        const cleanRel = rawPath.replace(/^[/\\]+/, '');
        const candidates = [];
        if (convId && !convId.includes('..') && !convId.includes('/') && !convId.includes('\\')) {
          candidates.push(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain', convId, cleanRel));
          candidates.push(path.join(os.homedir(), '.gemini', 'antigravity', 'brain', convId, cleanRel));
        }
        candidates.push(path.join(baseWorkspace, cleanRel));
        targetPath = candidates.find(c => isUnderAllowedRoot(c) && fs.existsSync(c)) || candidates[candidates.length - 1];
      }

      if (!isUnderAllowedRoot(targetPath)) {
        sendJson(res, 403, { ok: false, error: '허용된 작업 폴더 및 세션 아티팩트 경로 밖의 파일은 조회할 수 없습니다.' });
        return true;
      }
      if (!fs.existsSync(targetPath)) {
        sendJson(res, 404, { ok: false, error: `파일을 찾을 수 없습니다: ${targetPath}` });
        return true;
      }
      const stat = fs.statSync(targetPath);
      if (!stat.isFile()) {
        sendJson(res, 400, { ok: false, error: '디렉터리가 아닌 파일만 조회할 수 있습니다.' });
        return true;
      }
      if (stat.size > 512 * 1024) {
        sendJson(res, 413, { ok: false, error: '512KB를 초과하는 파일은 미리보기를 지원하지 않습니다.' });
        return true;
      }

      const content = fs.readFileSync(targetPath, 'utf8');
      sendJson(res, 200, {
        ok: true,
        path: targetPath,
        name: path.basename(targetPath),
        size: stat.size,
        content
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10-3. 허용 경로 내 이미지 바이너리 안전 서빙 (작업 폼·블로그 미리보기 썸네일 전용)
  if (req.method === 'GET' && urlPath === '/api/file/raw') {
    const IMAGE_MIME = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.bmp': 'image/bmp'
    };
    try {
      const reqUrl = new URL(req.url, 'http://127.0.0.1');
      const rawPath = (reqUrl.searchParams.get('path') || '').trim();
      if (!rawPath) {
        sendJson(res, 400, { ok: false, error: '조회할 이미지 경로(path)가 비어 있습니다.' });
        return true;
      }
      const workspaceRoster = getWorkspaceRoster();
      const baseWorkspace = path.resolve((workspaceRoster && workspaceRoster.targetWorkspace) || PROJECT_ROOT);
      const allowedRoots = [
        baseWorkspace,
        path.resolve(os.homedir(), '.gemini', 'antigravity-cli', 'brain'),
        path.resolve(os.homedir(), '.gemini', 'antigravity', 'brain'),
        ...getModuleImageRoots()
      ];
      const targetPath = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(baseWorkspace, rawPath);
      const cmpTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
      const allowed = allowedRoots.some(root => {
        const cmpRoot = process.platform === 'win32' ? root.toLowerCase() : root;
        return cmpTarget === cmpRoot || cmpTarget.startsWith(cmpRoot + path.sep);
      });
      if (!allowed) {
        sendJson(res, 403, { ok: false, error: '허용된 경로 밖의 이미지는 조회할 수 없습니다.' });
        return true;
      }
      const ext = path.extname(targetPath).toLowerCase();
      const mime = IMAGE_MIME[ext];
      if (!mime) {
        sendJson(res, 400, { ok: false, error: '미리보기를 지원하는 이미지 형식이 아닙니다.' });
        return true;
      }
      if (!fs.existsSync(targetPath)) {
        sendJson(res, 404, { ok: false, error: '이미지 파일을 찾을 수 없습니다.' });
        return true;
      }
      const stat = fs.statSync(targetPath);
      if (!stat.isFile() || stat.size > 20 * 1024 * 1024) {
        sendJson(res, 413, { ok: false, error: '이미지가 너무 크거나 유효한 파일이 아닙니다.' });
        return true;
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Cache-Control': 'private, max-age=300'
      });
      fs.createReadStream(targetPath).pipe(res);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10-4. 오피스 내장 스킬을 현재 작업 폴더(.agents/skills/<skillName>)에 설치
  if (req.method === 'POST' && urlPath === '/api/skills/install') {
    try {
      const body = await readRequestBody(req);
      const skillName = typeof body.skillName === 'string' ? body.skillName.trim() : '';
      if (!/^[a-z0-9_-]{2,60}$/i.test(skillName)) {
        sendJson(res, 400, { ok: false, error: '유효하지 않은 스킬 이름입니다.' });
        return true;
      }
      const builtInRoot = path.resolve(PROJECT_ROOT, '.agents', 'skills');
      const srcDir = path.resolve(builtInRoot, skillName);
      const hasBuiltIn = srcDir.startsWith(builtInRoot + path.sep) && fs.existsSync(path.join(srcDir, 'SKILL.md'));
      const moduleSkillFile = !hasBuiltIn && ctx.CONFIG_FILE
        ? resolveModuleSkillFile(PROJECT_ROOT, ctx.CONFIG_FILE, skillName)
        : null;
      if (!hasBuiltIn && !moduleSkillFile) {
        sendJson(res, 404, { ok: false, error: `내장 스킬을 찾을 수 없습니다: ${skillName}` });
        return true;
      }
      const targetWs = path.resolve(getTargetWorkspace() || PROJECT_ROOT);
      const destRoot = path.resolve(targetWs, '.agents', 'skills');
      const destDir = path.resolve(destRoot, skillName);
      if (!destDir.startsWith(destRoot + path.sep)) {
        sendJson(res, 400, { ok: false, error: '허용되지 않은 대상 경로입니다.' });
        return true;
      }
      if (hasBuiltIn) {
        if (srcDir.toLowerCase() !== destDir.toLowerCase()) {
          copyDirRecursiveSync(srcDir, destDir);
        }
      } else if (moduleSkillFile) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(moduleSkillFile, path.join(destDir, 'SKILL.md'));
      }
      if (typeof broadcastSnapshot === 'function') {
        broadcastSnapshot();
      }
      sendJson(res, 200, {
        ok: true,
        skillName,
        installedPath: destDir
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10-5. 아이폰 QR 직통 사진 업로드 임시 서버 제어 (127.0.0.1 로컬 전용 제어 API)
  if (req.method === 'POST' && urlPath === '/api/mobile-upload/start') {
    try {
      const body = await readRequestBody(req);
      const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
      const maxPhotos = Number(body.maxPhotos) || 30;
      const preferredIp = typeof body.preferredIp === 'string' ? body.preferredIp.trim() : '';
      const targetWs = (agentId && typeof isValidAgentId === 'function' && isValidAgentId(agentId))
        ? resolveAgentWorkspace(agentId)
        : getTargetWorkspace();
      const result = await startMobileUploadSession({
        agentId,
        targetWorkspace: targetWs || PROJECT_ROOT,
        maxPhotos,
        preferredIp,
        onFileUploaded: (targetAgentId, fileMeta, receivedCount) => {
          if (typeof broadcastSseEvent === 'function') {
            broadcastSseEvent('workflow_photos_added', {
              agentId: targetAgentId,
              file: fileMeta,
              receivedCount
            });
          }
        }
      });
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/mobile-upload/stop') {
    try {
      await stopMobileUploadSession();
      sendJson(res, 200, { ok: true, active: false });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  if (req.method === 'GET' && urlPath === '/api/mobile-upload/status') {
    sendJson(res, 200, getMobileUploadStatus());
    return true;
  }

  // 11. 안전 종료
  if (req.method === 'POST' && urlPath === '/api/shutdown') {
    await stopMobileUploadSession();
    sendJson(res, 200, { ok: true });
    setTimeout(() => process.exit(0), 100);
    return true;
  }

  return false;
}

module.exports = { handleUtilityRoutes };
