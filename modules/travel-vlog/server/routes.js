const fs = require('fs');
const path = require('path');
const { readPhotoMeta } = require('./exifReader');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);
const MAX_SCAN_PHOTOS = 100;

/**
 * 로컬 YYYY-MM-DD 날짜 키 및 시:분(HH:mm)·시간대 라벨 추출
 * @author Jangsung
 * @param {String} iso
 * @return {Object}
 */
function describeLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateKey: '', timeLabel: '', timeSlot: '' };
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  let timeSlot = '저녁';
  if (hh < 6) timeSlot = '새벽';
  else if (hh < 11) timeSlot = '오전';
  else if (hh < 14) timeSlot = '점심';
  else if (hh < 18) timeSlot = '오후';
  return {
    dateKey: `${y}-${m}-${day}`,
    timeLabel: `${String(hh).padStart(2, '0')}:${mm}`,
    timeSlot
  };
}

/**
 * 사진 경로 목록을 촬영 시각순으로 정렬하고 일차(Day 1, Day 2...) 부여
 * @author Jangsung
 * @param {Array<String>} filePaths
 * @return {Array<Object>}
 */
function buildSortedPhotoTimeline(filePaths) {
  const items = [];
  for (let i = 0; i < filePaths.length; i++) {
    const absPath = path.resolve(filePaths[i]);
    if (!fs.existsSync(absPath)) continue;
    const ext = path.extname(absPath).toLowerCase();
    if (!IMAGE_EXTS.has(ext)) continue;
    try {
      const meta = readPhotoMeta(absPath);
      const tInfo = describeLocalTime(meta.takenAtIso);
      items.push({
        name: path.basename(absPath),
        path: absPath,
        size: meta.size,
        isImage: true,
        takenAtIso: meta.takenAtIso,
        takenAtMs: new Date(meta.takenAtIso).getTime() || 0,
        hasExifDate: meta.hasExifDate,
        dateKey: tInfo.dateKey,
        timeLabel: tInfo.timeLabel,
        timeSlot: tInfo.timeSlot,
        gps: meta.gps
      });
    } catch (_) {}
  }

  items.sort((a, b) => a.takenAtMs - b.takenAtMs || a.name.localeCompare(b.name));

  const dayMap = new Map();
  let daySeq = 0;
  return items.map(item => {
    let dayIndex = 1;
    if (item.dateKey) {
      if (!dayMap.has(item.dateKey)) {
        daySeq += 1;
        dayMap.set(item.dateKey, daySeq);
      }
      dayIndex = dayMap.get(item.dateKey);
    }
    const { takenAtMs, ...clean } = item;
    return {
      ...clean,
      dayIndex
    };
  });
}

/**
 * travel-vlog 모듈 전용 REST 라우트 처리 (/api/modules/travel-vlog/*)
 * @author Jangsung
 * @return {Promise<boolean>}
 */
async function handleRoutes(req, res, subPath, ctx) {
  const { readRequestBody, sendJson, registerModuleImageRoot } = ctx;

  if (req.method === 'POST' && subPath === '/scan-photos') {
    try {
      const body = await readRequestBody(req);
      const folderPath = typeof body.folderPath === 'string' ? body.folderPath.trim() : '';
      const rawPaths = Array.isArray(body.paths) ? body.paths : [];
      let targetPaths = [];

      if (folderPath) {
        const resolvedDir = path.resolve(folderPath);
        if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
          sendJson(res, 400, { ok: false, error: `유효한 사진 폴더를 찾을 수 없습니다: ${resolvedDir}` });
          return true;
        }
        if (typeof registerModuleImageRoot === 'function') {
          registerModuleImageRoot(resolvedDir);
        }
        const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
        for (let i = 0; i < entries.length; i++) {
          const ent = entries[i];
          if (!ent.isFile()) continue;
          const ext = path.extname(ent.name).toLowerCase();
          if (!IMAGE_EXTS.has(ext)) continue;
          targetPaths.push(path.join(resolvedDir, ent.name));
          if (targetPaths.length >= MAX_SCAN_PHOTOS) break;
        }
      } else if (rawPaths.length > 0) {
        targetPaths = rawPaths
          .filter(p => typeof p === 'string' && p.trim())
          .slice(0, MAX_SCAN_PHOTOS);
      } else {
        sendJson(res, 400, { ok: false, error: '스캔할 폴더 경로 또는 사진 목록이 필요합니다.' });
        return true;
      }

      const photos = buildSortedPhotoTimeline(targetPaths);
      sendJson(res, 200, {
        ok: true,
        totalCount: photos.length,
        dayCount: photos.reduce((max, p) => Math.max(max, p.dayIndex || 1), 0),
        photos
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message || '사진 스캔 실패' });
    }
    return true;
  }

  return false;
}

module.exports = {
  buildSortedPhotoTimeline,
  handleRoutes
};
