const fs = require('fs');
const path = require('path');

const VALID_STATUSES = new Set(['preparing', 'applied', 'won', 'reviewed', 'rejected']);

const DEFAULT_PROFILE = {
  blogUrl: '',
  nickname: '',
  categories: '',
  strengths: '',
  visitTimes: ''
};

/**
 * 로컬 체험단 데이터 파일 경로 반환 (office_campaigns.json)
 * @author Jangsung
 * @param {String} projectRoot
 * @return {String}
 */
function getCampaignDataFile(projectRoot) {
  return path.join(projectRoot, 'office_campaigns.json');
}

/**
 * 날짜 문자열(YYYY-MM-DD) 기준 D-day 정수 계산 (음수면 경과, 0이면 당일, 양수면 남음)
 * @author Jangsung
 * @param {String} dateStr
 * @param {Date} [nowDate]
 * @return {Number|null}
 */
function computeDday(dateStr, nowDate = new Date()) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const targetUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const todayUtc = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  return Math.round((targetUtc - todayUtc) / 86400000);
}

/**
 * 저장소 JSON 안전 읽기
 * @author Jangsung
 * @param {String} projectRoot
 * @return {{ profile: Object, campaigns: Array<Object> }}
 */
function readCampaignStore(projectRoot) {
  const filePath = getCampaignDataFile(projectRoot);
  if (!fs.existsSync(filePath)) {
    return { profile: { ...DEFAULT_PROFILE }, campaigns: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const profile = {
      ...DEFAULT_PROFILE,
      ...(raw && typeof raw.profile === 'object' ? raw.profile : {})
    };
    const campaigns = Array.isArray(raw && raw.campaigns) ? raw.campaigns : [];
    return { profile, campaigns };
  } catch (_) {
    return { profile: { ...DEFAULT_PROFILE }, campaigns: [] };
  }
}

/**
 * 저장소 JSON 쓰기
 * @author Jangsung
 * @param {String} projectRoot
 * @param {Object} data
 */
function writeCampaignStore(projectRoot, data) {
  const filePath = getCampaignDataFile(projectRoot);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * 트래커 항목에 D-day 계산 메타 부여
 * @author Jangsung
 * @param {Object} item
 * @return {Object}
 */
function enrichCampaignItem(item) {
  const reviewDday = computeDday(item.reviewDeadline);
  const announceDday = computeDday(item.announceDate);
  const isUrgent = item.status === 'won' && reviewDday !== null && reviewDday >= 0 && reviewDday <= 3;
  return {
    ...item,
    reviewDday,
    announceDday,
    isUrgent
  };
}

/**
 * 블로거 기본 프로필 저장 (SPEC-01)
 * @author Jangsung
 * @param {String} projectRoot
 * @param {Object} input
 * @return {Object}
 */
function saveBloggerProfile(projectRoot, input = {}) {
  const store = readCampaignStore(projectRoot);
  const nextProfile = {
    blogUrl: String(input.blogUrl || '').trim().slice(0, 300),
    nickname: String(input.nickname || '').trim().slice(0, 80),
    categories: String(input.categories || '').trim().slice(0, 200),
    strengths: String(input.strengths || '').trim().slice(0, 400),
    visitTimes: String(input.visitTimes || '').trim().slice(0, 200)
  };
  writeCampaignStore(projectRoot, {
    ...store,
    profile: nextProfile
  });
  return nextProfile;
}

/**
 * 신청·당첨·마감 트래커 항목 생성 또는 갱신 (SPEC-09)
 * @author Jangsung
 * @param {String} projectRoot
 * @param {Object} input
 * @return {{ item: Object, campaigns: Array<Object> }}
 */
function upsertCampaign(projectRoot, input = {}) {
  const store = readCampaignStore(projectRoot);
  const nowIso = new Date().toISOString();
  const cleanId = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : '';
  const status = VALID_STATUSES.has(input.status) ? input.status : 'preparing';

  const idx = cleanId ? store.campaigns.findIndex(c => c && c.id === cleanId) : -1;
  let savedItem;

  if (idx >= 0) {
    const prev = store.campaigns[idx];
    savedItem = {
      ...prev,
      title: input.title !== undefined ? String(input.title).trim().slice(0, 200) : prev.title,
      url: input.url !== undefined ? String(input.url).trim().slice(0, 600) : prev.url,
      siteName: input.siteName !== undefined ? String(input.siteName).trim().slice(0, 80) : prev.siteName,
      benefit: input.benefit !== undefined ? String(input.benefit).trim().slice(0, 300) : prev.benefit,
      guideline: input.guideline !== undefined ? String(input.guideline).trim().slice(0, 4000) : prev.guideline,
      pitchText: input.pitchText !== undefined ? String(input.pitchText).trim().slice(0, 2000) : prev.pitchText,
      status: input.status !== undefined && VALID_STATUSES.has(input.status) ? input.status : prev.status,
      announceDate: input.announceDate !== undefined ? String(input.announceDate).trim().slice(0, 20) : prev.announceDate,
      reviewDeadline: input.reviewDeadline !== undefined ? String(input.reviewDeadline).trim().slice(0, 20) : prev.reviewDeadline,
      updatedAtIso: nowIso
    };
    const nextList = store.campaigns.slice();
    nextList[idx] = savedItem;
    writeCampaignStore(projectRoot, { ...store, campaigns: nextList });
    return {
      item: enrichCampaignItem(savedItem),
      campaigns: nextList.map(enrichCampaignItem)
    };
  }

  savedItem = {
    id: `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: String(input.title || '제목 없는 체험단').trim().slice(0, 200),
    url: String(input.url || '').trim().slice(0, 600),
    siteName: String(input.siteName || '네이버 체험단').trim().slice(0, 80),
    benefit: String(input.benefit || '').trim().slice(0, 300),
    guideline: String(input.guideline || '').trim().slice(0, 4000),
    pitchText: String(input.pitchText || '').trim().slice(0, 2000),
    status,
    announceDate: String(input.announceDate || '').trim().slice(0, 20),
    reviewDeadline: String(input.reviewDeadline || '').trim().slice(0, 20),
    createdAtIso: nowIso,
    updatedAtIso: nowIso
  };
  const nextList = [savedItem, ...store.campaigns];
  writeCampaignStore(projectRoot, { ...store, campaigns: nextList });
  return {
    item: enrichCampaignItem(savedItem),
    campaigns: nextList.map(enrichCampaignItem)
  };
}

/**
 * 트래커 항목 삭제 (SPEC-11)
 * @author Jangsung
 * @param {String} projectRoot
 * @param {String} id
 * @return {Array<Object>}
 */
function deleteCampaign(projectRoot, id) {
  const cleanId = String(id || '').trim();
  const store = readCampaignStore(projectRoot);
  const nextList = store.campaigns.filter(c => c && c.id !== cleanId);
  writeCampaignStore(projectRoot, { ...store, campaigns: nextList });
  return nextList.map(enrichCampaignItem);
}

/**
 * 전체 상태 조회 (프로필 + D-day 포함 트래커 목록)
 * @author Jangsung
 * @param {String} projectRoot
 * @return {{ profile: Object, campaigns: Array<Object> }}
 */
function getCampaignState(projectRoot) {
  const store = readCampaignStore(projectRoot);
  return {
    profile: store.profile,
    campaigns: store.campaigns.map(enrichCampaignItem)
  };
}

module.exports = {
  VALID_STATUSES,
  computeDday,
  getCampaignState,
  saveBloggerProfile,
  upsertCampaign,
  deleteCampaign
};
