/**
 * 초 단위 숫자를 표준 SRT 타임코드(HH:MM:SS,mmm)로 포맷
 * @author Jangsung
 * @param {Number} totalSec
 * @return {String}
 */
export function formatSrtTime(totalSec) {
  const safeMs = Math.max(0, Math.round((Number(totalSec) || 0) * 1000));
  const hrs = Math.floor(safeMs / 3600000);
  const mins = Math.floor((safeMs % 3600000) / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const ms = safeMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * 컷별 스토리보드 배열에서 CapCut/유튜브 호환 표준 .srt 자막 문자열 생성
 * @author Jangsung
 * @param {Array<Object>} cuts
 * @return {String}
 */
export function buildSrtFromCuts(cuts = []) {
  if (!Array.isArray(cuts) || cuts.length === 0) return '';
  const blocks = [];
  let cursorSec = 0;
  let seq = 1;

  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    if (!cut) continue;
    const duration = Math.max(1, Number(cut.durationSec) || 3);
    const caption = String(cut.caption || '').trim();
    const startSec = cursorSec;
    const endSec = cursorSec + duration;
    cursorSec = endSec;
    if (!caption) continue;

    blocks.push(
      `${seq}\n${formatSrtTime(startSec)} --> ${formatSrtTime(endSec)}\n${caption}`
    );
    seq += 1;
  }

  return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '');
}

/**
 * AI 응답에서 <travel-vlog-storyboard> 4개 고정 섹션 파싱
 * @author Jangsung
 * @param {String} rawText
 * @param {Array<Object>} attachments
 * @return {Object|null}
 */
export function parseTravelStoryboard(rawText, attachments = []) {
  if (!rawText || typeof rawText !== 'string') return null;

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const sections = { titles: [], summary: [], cuts: [], desc: [] };
  let curKey = null;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const heading = trimmed.replace(/^#{1,4}\s*/, '').replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
    const isHeaderLine = /^#{1,4}\s+/.test(trimmed) || /^\*\*[^*]+\*\*$/.test(trimmed);

    if (isHeaderLine) {
      if (/영상\s*제목/.test(heading)) {
        curKey = 'titles';
        continue;
      }
      if (/전체\s*구성\s*요약|구성\s*요약/.test(heading)) {
        curKey = 'summary';
        continue;
      }
      if (/컷별\s*스토리보드|스토리보드/.test(heading)) {
        curKey = 'cuts';
        continue;
      }
      if (/유튜브\s*설명|설명\s*및\s*태그/.test(heading)) {
        curKey = 'desc';
        continue;
      }
    }

    if (curKey) {
      sections[curKey].push(lines[i]);
    }
  }

  if (sections.cuts.length === 0) return null;

  const photoByName = new Map();
  const photoList = Array.isArray(attachments) ? attachments : [];
  for (let i = 0; i < photoList.length; i++) {
    const p = photoList[i];
    if (p && p.name) photoByName.set(String(p.name).toLowerCase(), p);
  }

  const cuts = [];
  for (let i = 0; i < sections.cuts.length; i++) {
    const line = sections.cuts[i].trim();
    if (!line) continue;
    const m = line.match(/^(?:[-*]\s*)?\[컷\s*(\d+)\s*\|\s*(\d+(?:\.\d+)?)\s*초\s*\|\s*([^\]]+)\]\s*(.*)$/i);
    if (!m) continue;
    const idxNum = Number(m[1]) || (cuts.length + 1);
    const durationSec = Math.max(1, Math.min(30, Number(m[2]) || 3));
    const fileName = String(m[3] || '').trim();
    const rest = String(m[4] || '').trim();
    const splitPipe = rest.split('|');
    const caption = (splitPipe[0] || '').trim();
    const note = splitPipe.slice(1).join('|').trim();
    const matched = photoByName.get(fileName.toLowerCase()) || photoList[idxNum - 1] || null;

    cuts.push({
      index: idxNum,
      durationSec,
      fileName,
      path: matched ? matched.path : '',
      dayIndex: matched ? matched.dayIndex : null,
      timeLabel: matched ? matched.timeLabel : '',
      caption,
      note
    });
  }

  if (cuts.length === 0) return null;

  const titles = sections.titles
    .map(l => l.trim().replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean);

  const summaryLines = sections.summary
    .map(l => l.trim().replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);

  const descriptionText = sections.desc.join('\n').trim();
  const totalSec = cuts.reduce((acc, c) => acc + (Number(c.durationSec) || 3), 0);

  return {
    titles,
    summaryLines,
    cuts,
    totalSec,
    descriptionText,
    rawText
  };
}

/**
 * 한 줄 수정 요청 프롬프트 생성
 * @author Jangsung
 * @param {String} requestText
 * @return {String}
 */
export function buildTravelRevisionPrompt(requestText) {
  const clean = String(requestText || '').trim();
  if (!clean) return '';
  return `<travel-vlog-storyboard> 방금 작성한 여행 브이로그 스토리보드를 아래 요청에 맞게 수정해서, 동일한 4개 섹션 형식으로 다시 출력해줘.\n\n[수정 요청]\n${clean}`;
}
