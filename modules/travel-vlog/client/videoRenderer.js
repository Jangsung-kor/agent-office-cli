/**
 * 브라우저 내장 API(Canvas + MediaRecorder + Web Audio) 기반 여행 브이로그 동영상 렌더러
 * 외부 실행 파일(FFmpeg)이나 추가 npm 패키지 없이 로컬 브라우저에서 직접 영상을 생성한다.
 * @author Jangsung
 */

const MIME_CANDIDATES = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1,mp4a', ext: 'mp4' },
  { mimeType: 'video/mp4', ext: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mimeType: 'video/webm', ext: 'webm' }
];

const ASPECT_PRESETS = {
  '16:9': { width: 1280, height: 720, label: '16:9 유튜브 (1280x720)' },
  '9:16': { width: 720, height: 1280, label: '9:16 쇼츠 (720x1280)' }
};

const FADE_DURATION_SEC = 0.45;

/**
 * 현재 브라우저 MediaRecorder가 지원하는 최적 동영상 포맷 선택
 * @author Jangsung
 * @return {{ mimeType: String, ext: String }|null}
 */
export function pickSupportedVideoMime() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return null;
  }
  const MR = window.MediaRecorder;
  if (typeof MR.isTypeSupported !== 'function') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  for (let i = 0; i < MIME_CANDIDATES.length; i++) {
    const item = MIME_CANDIDATES[i];
    try {
      if (MR.isTypeSupported(item.mimeType)) return item;
    } catch (_) {}
  }
  return null;
}

/**
 * 캔버스 폭에 맞춰 한글/영문 자막을 최대 2줄로 자동 줄바꿈
 * @author Jangsung
 * @param {CanvasRenderingContext2D} ctx
 * @param {String} text
 * @param {Number} maxWidth
 * @return {Array<String>}
 */
export function wrapSubtitleLines(ctx, text, maxWidth) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const chars = Array.from(clean);
  const lines = [];
  let current = '';

  for (let i = 0; i < chars.length; i++) {
    const next = current + chars[i];
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      // 공백 기준으로 자연스럽게 끊을 수 있으면 마지막 공백에서 분리
      const lastSpace = current.lastIndexOf(' ');
      if (lastSpace > Math.floor(current.length * 0.45)) {
        lines.push(current.slice(0, lastSpace).trim());
        current = current.slice(lastSpace + 1) + chars[i];
      } else {
        lines.push(current.trim());
        current = chars[i];
      }
      if (lines.length >= 2) break;
    } else {
      current = next;
    }
  }
  if (current.trim() && lines.length < 2) {
    lines.push(current.trim());
  }
  return lines.slice(0, 2);
}

/**
 * 컷 배열의 누적 타임라인 구간(startSec ~ endSec) 계산
 * @author Jangsung
 * @param {Array<Object>} cuts
 * @return {{ items: Array<Object>, totalSec: Number }}
 */
export function buildCutTimeline(cuts = []) {
  const items = [];
  let cursor = 0;
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    if (!cut) continue;
    const durationSec = Math.max(1, Math.min(20, Number(cut.durationSec) || 3));
    items.push({
      ...cut,
      durationSec,
      startSec: cursor,
      endSec: cursor + durationSec
    });
    cursor += durationSec;
  }
  return { items, totalSec: cursor };
}

/**
 * 로컬 이미지 URL을 Canvas에 안전하게 그릴 수 있도록 로드
 * @author Jangsung
 * @param {String} url
 * @return {Promise<HTMLImageElement|null>}
 */
function loadImageForCanvas(url) {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * 프레임당 블러 연산 병목을 없애기 위해 컷별 블러 배경을 소형 오프스크린 캔버스에 1회 사전 렌더링
 * @author Jangsung
 * @param {HTMLImageElement|null} img
 * @param {Number} width
 * @param {Number} height
 * @return {HTMLCanvasElement|null}
 */
function buildBlurredBgCanvas(img, width, height) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const bgW = Math.max(160, Math.round(width / 6));
  const bgH = Math.max(160, Math.round(height / 6));
  const off = document.createElement('canvas');
  off.width = bgW;
  off.height = bgH;
  const octx = off.getContext('2d');
  if (!octx) return null;

  const coverScale = Math.max(bgW / img.naturalWidth, bgH / img.naturalHeight);
  const dw = img.naturalWidth * coverScale;
  const dh = img.naturalHeight * coverScale;
  const dx = (bgW - dw) / 2;
  const dy = (bgH - dh) / 2;

  octx.filter = 'blur(8px) brightness(0.45)';
  octx.drawImage(img, dx, dy, dw, dh);
  octx.filter = 'none';
  return off;
}

/**
 * 단일 컷 레이어 렌더링 (배경 블러 + Ken Burns 미세 줌인)
 * @author Jangsung
 * @param {CanvasRenderingContext2D} ctx
 * @param {Number} width
 * @param {Number} height
 * @param {Object} asset
 * @param {Number} localProgress 0..1
 * @param {Boolean} enableZoom
 * @param {Number} alpha 0..1
 */
function drawCutVisual(ctx, width, height, asset, localProgress, enableZoom, alpha) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  if (asset && asset.bgCanvas) {
    ctx.drawImage(asset.bgCanvas, 0, 0, width, height);
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
  }

  if (asset && asset.img && asset.img.naturalWidth > 0) {
    const img = asset.img;
    const containScale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    const zoom = enableZoom ? (1 + 0.07 * Math.max(0, Math.min(1, localProgress))) : 1;
    const drawW = img.naturalWidth * containScale * zoom;
    const drawH = img.naturalHeight * containScale * zoom;
    const drawX = (width - drawW) / 2;
    const drawY = (height - drawH) / 2;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 24;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

/**
 * 하단 자막 박스 및 텍스트 번인 렌더링
 * @author Jangsung
 * @param {CanvasRenderingContext2D} ctx
 * @param {Number} width
 * @param {Number} height
 * @param {String} caption
 */
function drawSubtitleOverlay(ctx, width, height, caption) {
  const clean = String(caption || '').trim();
  if (!clean) return;

  const isVertical = height > width;
  const fontSize = isVertical ? 32 : 34;
  const lineHeight = Math.round(fontSize * 1.38);
  const maxTextWidth = Math.round(width * 0.84);

  ctx.save();
  ctx.font = `700 ${fontSize}px "Malgun Gothic", "Pretendard", "Apple SD Gothic Neo", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines = wrapSubtitleLines(ctx, clean, maxTextWidth);
  if (lines.length === 0) {
    ctx.restore();
    return;
  }

  let widest = 0;
  for (let i = 0; i < lines.length; i++) {
    widest = Math.max(widest, ctx.measureText(lines[i]).width);
  }

  const padX = 28;
  const padY = 14;
  const boxW = Math.min(width - 40, widest + padX * 2);
  const boxH = lines.length * lineHeight + padY * 2;
  const boxX = (width - boxW) / 2;
  const bottomMargin = isVertical ? Math.round(height * 0.14) : Math.round(height * 0.08);
  const boxY = height - bottomMargin - boxH;

  // 반투명 둥근 배경 박스
  const radius = 12;
  ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
  ctx.beginPath();
  ctx.moveTo(boxX + radius, boxY);
  ctx.lineTo(boxX + boxW - radius, boxY);
  ctx.quadraticCurveTo(boxX + boxW, boxY, boxX + boxW, boxY + radius);
  ctx.lineTo(boxX + boxW, boxY + boxH - radius);
  ctx.quadraticCurveTo(boxX + boxW, boxY + boxH, boxX + boxW - radius, boxY + boxH);
  ctx.lineTo(boxX + radius, boxY + boxH);
  ctx.quadraticCurveTo(boxX, boxY + boxH, boxX, boxY + boxH - radius);
  ctx.lineTo(boxX, boxY + radius);
  ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY);
  ctx.closePath();
  ctx.fill();

  // 텍스트 외곽선 + 흰색 본문
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.lineWidth = 4;
  for (let i = 0; i < lines.length; i++) {
    const ty = boxY + padY + lineHeight * i + lineHeight / 2;
    ctx.strokeText(lines[i], width / 2, ty);
    ctx.fillText(lines[i], width / 2, ty);
  }
  ctx.restore();
}

/**
 * 스토리보드 컷 목록을 브라우저 내장 Canvas + MediaRecorder로 동영상 Blob 생성
 * @author Jangsung
 * @param {Object} options
 * @param {Array<Object>} options.cuts
 * @param {String} [options.aspectRatio='16:9']
 * @param {Boolean} [options.enableZoom=true]
 * @param {Boolean} [options.burnSubtitles=true]
 * @param {File|null} [options.bgmFile=null]
 * @param {Function} [options.buildImageUrl]
 * @param {Function} [options.onProgress]
 * @param {AbortSignal} [options.signal]
 * @return {Promise<Object>}
 */
export async function renderVlogVideo({
  cuts = [],
  aspectRatio = '16:9',
  enableZoom = true,
  burnSubtitles = true,
  bgmFile = null,
  buildImageUrl = (p) => (p ? `/api/file/raw?path=${encodeURIComponent(p)}` : ''),
  onProgress = null,
  signal = null
} = {}) {
  const format = pickSupportedVideoMime();
  if (!format) {
    throw new Error('현재 브라우저가 MediaRecorder 동영상 녹화를 지원하지 않습니다. 최신 Chrome 또는 Edge를 사용해 주세요.');
  }

  const timeline = buildCutTimeline(cuts);
  if (timeline.items.length === 0 || timeline.totalSec <= 0) {
    throw new Error('렌더링할 스토리보드 컷이 없습니다.');
  }

  const preset = ASPECT_PRESETS[aspectRatio] || ASPECT_PRESETS['16:9'];
  const { width, height } = preset;

  const report = (pct, stageText, remainingSec = 0) => {
    if (typeof onProgress === 'function') {
      onProgress({
        percent: Math.max(0, Math.min(100, Math.round(pct))),
        stage: stageText,
        remainingSec: Math.max(0, Math.ceil(remainingSec))
      });
    }
  };

  if (signal && signal.aborted) {
    throw new DOMException('렌더링이 중단되었습니다.', 'AbortError');
  }

  // 1단계: 모든 컷 이미지 사전 로드 및 블러 배경 캐싱 (진행률 0~15%)
  report(2, '사진 불러오는 중...', timeline.totalSec);
  const assets = [];
  for (let i = 0; i < timeline.items.length; i++) {
    if (signal && signal.aborted) {
      throw new DOMException('렌더링이 중단되었습니다.', 'AbortError');
    }
    const item = timeline.items[i];
    const url = item.path ? buildImageUrl(item.path) : '';
    const img = await loadImageForCanvas(url);
    const bgCanvas = buildBlurredBgCanvas(img, width, height);
    assets.push({ img, bgCanvas });
    report(2 + ((i + 1) / timeline.items.length) * 13, `사진 준비 중 (${i + 1}/${timeline.items.length})`, timeline.totalSec);
  }

  // 2단계: 캔버스 및 오디오 스트림 구성
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('2D 캔버스 컨텍스트를 생성할 수 없습니다.');
  }

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream();
  canvasStream.getVideoTracks().forEach(t => combinedStream.addTrack(t));

  let audioCtx = null;
  let audioSource = null;
  let silentOsc = null;

  try {
    const AudioCtxCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtxCtor) {
      audioCtx = new AudioCtxCtor();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const dest = audioCtx.createMediaStreamDestination();

      if (bgmFile) {
        report(16, 'BGM 오디오 준비 중...', timeline.totalSec);
        const arrBuf = await bgmFile.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrBuf);
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = decoded;
        audioSource.loop = true;

        const gain = audioCtx.createGain();
        const now = audioCtx.currentTime;
        const fadeLen = Math.min(2.0, timeline.totalSec * 0.25);
        gain.gain.setValueAtTime(0.85, now);
        gain.gain.setValueAtTime(0.85, now + Math.max(0, timeline.totalSec - fadeLen));
        gain.gain.linearRampToValueAtTime(0.0001, now + timeline.totalSec);

        audioSource.connect(gain);
        gain.connect(dest);
        audioSource.start(now);
      } else {
        // 오디오 코덱이 포함된 MediaRecorder가 무음 상태에서도 끊기지 않도록 0-gain 무음 트랙 연결
        silentOsc = audioCtx.createOscillator();
        const silentGain = audioCtx.createGain();
        silentGain.gain.setValueAtTime(0, audioCtx.currentTime);
        silentOsc.connect(silentGain);
        silentGain.connect(dest);
        silentOsc.start();
      }

      dest.stream.getAudioTracks().forEach(t => combinedStream.addTrack(t));
    }
  } catch (audioErr) {
    if (bgmFile) {
      throw new Error(`BGM 오디오 디코딩 실패: ${audioErr.message || '지원하지 않는 오디오 형식'}`);
    }
  }

  // 3단계: MediaRecorder 실시간 프레임 렌더링 (진행률 18~98%)
  const chunks = [];
  const recorder = new window.MediaRecorder(combinedStream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: 5000000
  });

  const cleanupResources = () => {
    try { if (audioSource) audioSource.stop(); } catch (_) {}
    try { if (silentOsc) silentOsc.stop(); } catch (_) {}
    try { if (audioCtx && audioCtx.state !== 'closed') audioCtx.close(); } catch (_) {}
    try { combinedStream.getTracks().forEach(t => t.stop()); } catch (_) {}
  };

  return await new Promise((resolve, reject) => {
    let rafId = 0;
    let settled = false;
    let aborted = false;

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      if (rafId) cancelAnimationFrame(rafId);
      cleanupResources();
      reject(err);
    };

    const onAbort = () => {
      aborted = true;
      if (rafId) cancelAnimationFrame(rafId);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch (_) {}
      finishError(new DOMException('렌더링이 중단되었습니다.', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = (ev) => {
      const msg = (ev && ev.error && ev.error.message) || '동영상 인코딩 오류';
      finishError(new Error(msg));
    };

    recorder.onstop = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (aborted || settled) return;
      settled = true;
      if (rafId) cancelAnimationFrame(rafId);
      cleanupResources();

      const blob = new Blob(chunks, { type: format.mimeType });
      const url = URL.createObjectURL(blob);
      report(100, '완료', 0);
      resolve({
        blob,
        url,
        ext: format.ext,
        mimeType: format.mimeType,
        durationSec: timeline.totalSec,
        sizeBytes: blob.size,
        width,
        height
      });
    };

    const startMs = performance.now();
    recorder.start(250);

    const drawStep = (nowMs) => {
      if (aborted || settled) return;
      const elapsedSec = (nowMs - startMs) / 1000;

      if (elapsedSec >= timeline.totalSec) {
        // 마지막 프레임 1회 더 그린 뒤 종료
        const lastIdx = timeline.items.length - 1;
        drawCutVisual(ctx, width, height, assets[lastIdx], 1, enableZoom, 1);
        if (burnSubtitles) {
          drawSubtitleOverlay(ctx, width, height, timeline.items[lastIdx].caption);
        }
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch (_) {}
        return;
      }

      // 현재 시각에 해당하는 컷 탐색
      let curIdx = 0;
      for (let i = 0; i < timeline.items.length; i++) {
        if (elapsedSec < timeline.items[i].endSec) {
          curIdx = i;
          break;
        }
      }

      const curCut = timeline.items[curIdx];
      const localElapsed = Math.max(0, elapsedSec - curCut.startSec);
      const localProgress = Math.min(1, localElapsed / curCut.durationSec);

      drawCutVisual(ctx, width, height, assets[curIdx], localProgress, enableZoom, 1);

      // 다음 컷으로 넘어가는 마지막 FADE_DURATION_SEC 구간 페이드 디졸브
      const nextIdx = curIdx + 1;
      const remainInCut = curCut.endSec - elapsedSec;
      const fadeWindow = Math.min(FADE_DURATION_SEC, curCut.durationSec * 0.4);
      if (nextIdx < timeline.items.length && remainInCut < fadeWindow) {
        const fadeAlpha = 1 - (remainInCut / fadeWindow);
        drawCutVisual(ctx, width, height, assets[nextIdx], 0, enableZoom, fadeAlpha);
      }

      if (burnSubtitles) {
        drawSubtitleOverlay(ctx, width, height, curCut.caption);
      }

      const pct = 18 + (elapsedSec / timeline.totalSec) * 80;
      report(pct, `영상 렌더링 중 (${curIdx + 1}/${timeline.items.length}컷)`, timeline.totalSec - elapsedSec);
      rafId = requestAnimationFrame(drawStep);
    };

    rafId = requestAnimationFrame(drawStep);
  });
}

export { ASPECT_PRESETS };
