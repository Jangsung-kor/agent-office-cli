/**
 * 전용 로컬 Chrome 프로필(.agent-office-campaign-profile) 동시 접근 방지용 FIFO 순차 Lock 큐
 * @author Jangsung
 */

let queueTail = Promise.resolve();
let pendingCount = 0;
let activeTaskLabel = '';

function getCampaignLockStatus() {
  return {
    busy: Boolean(activeTaskLabel),
    activeTaskLabel,
    pendingCount
  };
}

function enqueueCampaignChromeTask(label, taskFn) {
  const cleanLabel = typeof label === 'string' && label.trim() ? label.trim() : '체험단 Chrome 작업';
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

  queueTail = run.then(() => undefined, () => undefined);
  return run;
}

module.exports = {
  getCampaignLockStatus,
  enqueueCampaignChromeTask
};
