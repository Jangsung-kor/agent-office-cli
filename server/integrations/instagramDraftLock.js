/**
 * 단일 로컬 Chrome 인스타그램 프로필(.agent-office-instagram-profile) 동시 접근 충돌 방지를 위한 FIFO 순차 Lock 큐
 * @author Jangsung
 */

let queueTail = Promise.resolve();
let pendingCount = 0;
let activeTaskLabel = '';

/**
 * 현재 인스타그램 Chrome Lock 큐 대기 현황 조회
 * @author Jangsung
 * @return {Object}
 */
function getInstagramLockStatus() {
  return {
    busy: Boolean(activeTaskLabel),
    activeTaskLabel,
    pendingCount
  };
}

/**
 * 인스타그램 Chrome 자동화 작업을 FIFO 큐에 넣어 한 번에 1건만 순차 실행
 * @author Jangsung
 * @param {String} label
 * @param {Function} taskFn
 * @return {Promise<Object>}
 */
function enqueueInstagramChromeTask(label, taskFn) {
  const cleanLabel = typeof label === 'string' && label.trim() ? label.trim() : '인스타그램 Chrome 작업';
  const wasBusy = Boolean(activeTaskLabel) || pendingCount > 0;
  const queuedAhead = pendingCount + (activeTaskLabel ? 1 : 0);
  const enqueuedAtMs = Date.now();
  pendingCount += 1;

  const run = queueTail.then(async () => {
    pendingCount = Math.max(0, pendingCount - 1);
    activeTaskLabel = cleanLabel;
    const waitMs = Math.max(0, Date.now() - enqueuedAtMs);
    try {
      const result = await taskFn();
      return {
        ...result,
        queueMeta: {
          queued: wasBusy,
          queuedAhead,
          waitMs
        }
      };
    } finally {
      activeTaskLabel = '';
    }
  });

  // 한 작업이 실패하더라도 다음 대기 작업이 이어서 실행되도록 queueTail은 항상 resolve 유지
  queueTail = run.then(() => undefined, () => undefined);
  return run;
}

module.exports = {
  getInstagramLockStatus,
  enqueueInstagramChromeTask
};
