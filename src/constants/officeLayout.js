export const LOGICAL_WIDTH = 1040;
export const LOGICAL_HEIGHT = 660;

export const STATE_META = {
  IDLE: { label: 'IDLE', ko: '대기 중', color: '#64748b', bg: 'rgba(100,116,139,0.16)' },
  WORKING: { label: 'WORKING', ko: '작업 중', color: '#3b82f6', bg: 'rgba(59,130,246,0.16)' },
  BLOCKED: { label: 'BLOCKED', ko: '중단/오류', color: '#d97706', bg: 'rgba(217,119,6,0.16)' },
  DONE: { label: 'DONE', ko: '완료', color: '#10b981', bg: 'rgba(16,185,129,0.16)' }
};

const SHIRT_PALETTE = [
  '#4f46e5',
  '#2563eb',
  '#0284c7',
  '#0d9488',
  '#d97706',
  '#475569',
  '#3b6e8c',
  '#6d5a82'
];

const LOUNGE_CHIPS = [
  { label: 'IDLE', color: '#64748b' },
  { label: 'DONE', color: '#10b981' }
];

const OFFICE_CHIPS = [
  { label: 'WORKING', color: '#3b82f6' },
  { label: 'BLOCKED', color: '#d97706' }
];

export const ZONES = {
  LOUNGE: {
    id: 'LOUNGE',
    name: '휴게실',
    x: 28,
    y: 20,
    w: 616,
    h: 236,
    fill: '#121720',
    border: '#253042',
    statusChips: LOUNGE_CHIPS
  },
  LIBRARY: {
    id: 'LIBRARY',
    name: '서재',
    x: 658,
    y: 20,
    w: 354,
    h: 236,
    fill: '#121822',
    border: '#293850',
    statusChips: []
  },
  OFFICE: {
    id: 'OFFICE',
    name: '사무실',
    x: 28,
    y: 270,
    w: 984,
    h: 370,
    fill: '#131922',
    border: '#263040',
    statusChips: OFFICE_CHIPS
  }
};

// 동적 워커 슬롯 기본 fallback (assignAgentSeats에서 현재 모드 기준으로 재계산됨)
const EXTRA_WORKER_SLOTS = SHIRT_PALETTE.slice(4).map((shirtColor, idx) => ({
  desk: { x: 400 + idx * 60, y: 460 },
  lounge: { x: 240 + idx * 80, y: 170 },
  shirtColor
}));

/**
 * 2구역(LOUNGE + OFFICE) 중앙 집중형 동적 좌석 계산기 생성 (가로/세로 공용)
 * @author Jangsung
 * @param {Object} lounge
 * @param {Object} office
 * @param {Object} opts
 * @return {Function}
 */
function createCenteredSeatResolver(lounge, office, { maxDeskCols, deskPitchX, maxRowPitchY, maxLoungeCols, loungePitchX }) {
  const officeCenterX = office.x + office.w / 2;
  const loungeCenterX = lounge.x + lounge.w / 2;

  return (idx, totalCount = 3) => {
    const safeTotal = Math.max(1, totalCount);

    // 1. 사무실: 중앙 정렬 그리드 배치 (행마다 실제 인원 기준으로 중앙 균등 정렬)
    const deskCols = safeTotal <= maxDeskCols
      ? safeTotal
      : Math.min(maxDeskCols, Math.ceil(safeTotal / Math.ceil(safeTotal / maxDeskCols)));
    const deskRows = Math.ceil(safeTotal / deskCols);
    const dRow = Math.floor(idx / deskCols);
    const dCol = idx % deskCols;
    const dRowItems = Math.min(deskCols, safeTotal - dRow * deskCols);
    const deskX = Math.round(officeCenterX - ((dRowItems - 1) * deskPitchX) / 2 + dCol * deskPitchX);

    const usableTop = office.y + 92;
    const usableBot = office.y + office.h - 76;
    const dStepY = deskRows > 1
      ? Math.min(maxRowPitchY, Math.floor(Math.max(96, usableBot - usableTop) / (deskRows - 1)))
      : 0;
    const deskStartY = Math.round((usableTop + usableBot) / 2 - ((deskRows - 1) * dStepY) / 2);
    const deskY = deskStartY + dRow * dStepY;

    // 2. 휴게실: 상단 개인 사물함 하단에 중앙 정렬 배치
    const loungeCols = Math.min(maxLoungeCols, safeTotal);
    const loungeRows = Math.ceil(safeTotal / loungeCols);
    const lRow = Math.floor(idx / loungeCols);
    const lCol = idx % loungeCols;
    const lRowItems = Math.min(loungeCols, safeTotal - lRow * loungeCols);
    const effLoungePitch = lRowItems > 1
      ? Math.min(loungePitchX, Math.floor((lounge.w - 120) / (lRowItems - 1)))
      : 0;
    const loungeX = Math.round(loungeCenterX - ((lRowItems - 1) * effLoungePitch) / 2 + lCol * effLoungePitch);
    const lUsableTop = lounge.y + 154;
    const lUsableBot = lounge.y + lounge.h - 44;
    const lStepY = loungeRows > 1
      ? Math.min(64, Math.floor(Math.max(48, lUsableBot - lUsableTop) / (loungeRows - 1)))
      : 0;
    const lStartY = loungeRows === 1
      ? Math.round(lounge.y + lounge.h * 0.67)
      : Math.round((lUsableTop + lUsableBot) / 2 - ((loungeRows - 1) * lStepY) / 2);
    const loungeY = lStartY + lRow * lStepY;

    return {
      desk: { x: deskX, y: deskY },
      lounge: { x: loungeX, y: loungeY },
      shirtColor: SHIRT_PALETTE[idx % SHIRT_PALETTE.length]
    };
  };
}

/**
 * 패널 가용 크기(availW, availH)에 맞춰 가로형(wide) 또는 세로형(tall) 2구역 오피스 레이아웃 사양 생성
 * @author Jangsung
 * @param {Number} availW
 * @param {Number} availH
 * @return {Object}
 */
export function buildResponsiveOfficeSpec(availW, availH) {
  const ratio = availH > 0 ? availW / availH : 1.5;
  if (ratio >= 1.05) {
    return {
      mode: 'wide',
      width: LOGICAL_WIDTH,
      height: LOGICAL_HEIGHT,
      zones: ZONES,
      getSeat: createCenteredSeatResolver(ZONES.LOUNGE, ZONES.OFFICE, {
        maxDeskCols: 4,
        deskPitchX: 158,
        maxRowPitchY: 138,
        maxLoungeCols: 4,
        loungePitchX: 132
      })
    };
  }

  // 세로형(tall) 모드: 상단 휴게실 + 서재 2분할, 하단 사무실 배치
  const width = 580;
  const height = Math.max(740, Math.min(1160, Math.round(width * (availH / Math.max(1, availW)))));
  const padX = 16;
  const innerW = width - padX * 2;
  const gapX = 10;
  const gapY = 12;

  const loungeH = Math.max(236, Math.round(height * 0.30));
  const loungeY = 14;
  const loungeW = Math.round((innerW - gapX) * 0.60);
  const libraryW = innerW - gapX - loungeW;
  const officeY = loungeY + loungeH + gapY;
  const officeH = Math.max(360, height - officeY - 14);

  const zones = {
    LOUNGE: {
      id: 'LOUNGE',
      name: '휴게실',
      x: padX,
      y: loungeY,
      w: loungeW,
      h: loungeH,
      fill: '#121720',
      border: '#253042',
      statusChips: LOUNGE_CHIPS
    },
    LIBRARY: {
      id: 'LIBRARY',
      name: '서재',
      x: padX + loungeW + gapX,
      y: loungeY,
      w: libraryW,
      h: loungeH,
      fill: '#121822',
      border: '#293850',
      statusChips: []
    },
    OFFICE: {
      id: 'OFFICE',
      name: '사무실',
      x: padX,
      y: officeY,
      w: innerW,
      h: officeH,
      fill: '#131922',
      border: '#263040',
      statusChips: OFFICE_CHIPS
    }
  };

  return {
    mode: 'tall',
    width,
    height,
    zones,
    getSeat: createCenteredSeatResolver(zones.LOUNGE, zones.OFFICE, {
      maxDeskCols: 2,
      deskPitchX: 176,
      maxRowPitchY: 142,
      maxLoungeCols: 3,
      loungePitchX: 98
    })
  };
}

/**
 * 휴게실 이동 대상 상태(IDLE, DONE) 판별
 * @author Jangsung
 * @param {String} state
 * @return {Boolean}
 */
export function isLoungeState(state) {
  return state === 'IDLE' || state === 'DONE';
}

/**
 * 활성 에이전트 목록/맵을 받아 레이아웃 사양 기준 좌표 및 색상 배정
 * @author Jangsung
 * @param {Object|Array} agentSource
 * @param {Object} layoutSpec
 * @return {Array<Object>}
 */
export function assignAgentSeats(agentSource, layoutSpec = null) {
  const entries = Array.isArray(agentSource) ? agentSource : Object.values(agentSource || {});
  if (entries.length === 0) return [];
  const spec = layoutSpec || buildResponsiveOfficeSpec(LOGICAL_WIDTH, LOGICAL_HEIGHT);

  return entries.map((agent, workIndex) => {
    const slot = spec.getSeat(workIndex, entries.length);
    const state = agent.state || 'IDLE';
    const targetPos = isLoungeState(state) ? slot.lounge : slot.desk;

    return {
      ...agent,
      name: agent.name || agent.id,
      role: agent.role || '실무 에이전트',
      shirtColor: slot.shirtColor,
      desk: slot.desk,
      lounge: slot.lounge,
      state,
      bubbleText: agent.bubbleText || '대기 중',
      currentTask: agent.currentTask || '-',
      currentTaskSummary: agent.currentTaskSummary || '-',
      currentTaskRaw: agent.currentTaskRaw || '-',
      currentTool: agent.currentTool || '-',
      logs: Array.isArray(agent.logs) ? agent.logs : [],
      targetX: targetPos.x,
      targetY: targetPos.y,
      isDynamicWorker: Boolean(agent.isDynamicWorker)
    };
  });
}

/**
 * 세션 용량 건강도 3단계(+미연결) 판정 기준 안내 메타
 * @author Jangsung
 */
export const HEALTH_CRITERIA = [
  {
    level: 'ok',
    label: '양호',
    cls: 'health-ok',
    threshold: '< 5 MB',
    desc: '세션 크기가 쾌적하여 정상적으로 대화를 이어갈 수 있습니다.'
  },
  {
    level: 'warn',
    label: '주의',
    cls: 'health-warn',
    threshold: '5 MB ~ 10 MB 미만',
    desc: '로그가 누적되어 응답 지연이 시작될 수 있습니다. [세션 정리]를 권장합니다.'
  },
  {
    level: 'danger',
    label: '위험',
    cls: 'health-danger',
    threshold: '≥ 10 MB',
    desc: '컨텍스트 비대화 위험이 큽니다. [세션 정리] 후 새 세션 전환을 권장합니다.'
  },
  {
    level: 'none',
    label: '미연결',
    cls: 'health-none',
    threshold: '세션 없음',
    desc: '에이전트에 연결된 CLI 세션이 없습니다.'
  }
];

/**
 * 세션 파일 크기(MB) 기반 3단계 건강도 메타 반환
 * @author Jangsung
 * @param {Number} fileSizeMB
 * @param {Boolean} hasSession
 * @return {Object}
 */
export function getHealthMeta(fileSizeMB, hasSession) {
  if (!hasSession) {
    return { level: 'none', label: '미연결', cls: 'health-none' };
  }
  const mb = Number(fileSizeMB || 0);
  if (mb >= 10) {
    return { level: 'danger', label: '위험', cls: 'health-danger' };
  }
  if (mb >= 5) {
    return { level: 'warn', label: '주의', cls: 'health-warn' };
  }
  return { level: 'ok', label: '양호', cls: 'health-ok' };
}

/**
 * 팀 로스터에 매핑되지 않은 활성 CLI 세션을 오피스 보조 워커 슬롯으로 변환
 * @author Jangsung
 * @param {Array<Object>} sessions
 * @param {Set<String>} assignedConvIds
 * @return {Array<Object>}
 */
function normalizeWsKey(rawPath) {
  return String(rawPath || '').trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

function isSessionInTargetWorkspace(sessionWs, targetWs) {
  const baseKey = normalizeWsKey(targetWs);
  if (!baseKey) return true;
  const sKey = normalizeWsKey(sessionWs);
  if (!sKey) return false;
  return sKey === baseKey || sKey.startsWith(`${baseKey}/`);
}

export function resolveDynamicWorkers(sessions, assignedConvIds, targetWorkspace = '') {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];
  const unassignedActive = sessions.filter(
    s =>
      !s.archived &&
      !s.role &&
      !assignedConvIds.has(s.convId) &&
      (s.state === 'WORKING' || s.ageSec <= 600) &&
      isSessionInTargetWorkspace(s.workspacePath, targetWorkspace)
  );
  return unassignedActive.slice(0, EXTRA_WORKER_SLOTS.length).map((s, idx) => {
    const slot = EXTRA_WORKER_SLOTS[idx];
    const isCodex = s.origin === 'codex';
    return {
      id: `CLI_${s.convId.slice(0, 6)}`,
      name: `${isCodex ? 'CDX' : 'CLI'}-${s.convId.slice(0, 4)}`,
      role: isCodex ? 'Codex 세션 워커' : 'CLI 세션 워커',
      domainPath: isCodex ? '~/.codex/sessions' : '~/.gemini/antigravity-cli',
      shirtColor: slot.shirtColor,
      desk: slot.desk,
      lounge: slot.lounge,
      isDynamicWorker: true,
      convId: s.convId,
      convOrigin: s.origin || 'cli',
      state: s.state || 'IDLE',
      bubbleText: s.titlePreview || 'CLI 세션',
      currentTask: s.titlePreview || '-',
      currentTaskSummary: s.titlePreview || '-',
      currentTaskRaw: s.titlePreview || '-',
      currentTool: s.currentTool || '-',
      fileSizeMB: s.fileSizeMB || 0,
      lastStepIndex: s.lastStepIndex || 0,
      lastActiveIso: s.lastActiveIso || null,
      cliRunning: s.state === 'WORKING',
      logs: []
    };
  });
}
