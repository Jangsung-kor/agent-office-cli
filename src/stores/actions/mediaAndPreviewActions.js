import { readJsonResponse } from '@/utils/http';
import { createEmptyFilePreview } from '@/stores/officeStorePrefs';

/**
 * 문서 미리보기·세션 미리보기·첨부파일 업로드 관련 스토어 액션 처리
 * @returns {Promise<boolean>} 액션을 처리했으면 true
 */
export async function handleMediaAndPreviewAction(type, payload, ctx) {
  const {
    selectedAgentId,
    selectedAgent,
    filePreview,
    mobileUploadSession,
    sessionPreview,
    attachmentsByAgent,
    workflowPhotosByAgent,
    uploadingAttachmentsByAgent,
    naverDraftState,
    naverDraftStateByAgent,
    instagramDraftState,
    instagramDraftStateByAgent,
    modules,
    lastError
  } = ctx;

  const setNaverState = (agentId, nextState) => {
    naverDraftState.value = nextState;
    if (agentId && naverDraftStateByAgent) {
      naverDraftStateByAgent.value = {
        ...naverDraftStateByAgent.value,
        [agentId]: nextState
      };
    }
  };

  const setInstagramState = (agentId, nextState) => {
    if (instagramDraftState) instagramDraftState.value = nextState;
    if (agentId && instagramDraftStateByAgent) {
      instagramDraftStateByAgent.value = {
        ...instagramDraftStateByAgent.value,
        [agentId]: nextState
      };
    }
  };

  const resolveAttachmentStore = target => (target === 'workflow' ? workflowPhotosByAgent : attachmentsByAgent);

  switch (type) {
    case 'OPEN_FILE_PREVIEW': {
      const cleanHref = String((payload && payload.path) || '').trim();
      if (!cleanHref) return true;
      const convId = String((payload && payload.convId) || (selectedAgent.value && selectedAgent.value.convId) || '').trim();
      const fallbackName = cleanHref.split(/[\\/]/).pop().split('#')[0] || '문서 미리보기';
      filePreview.value = {
        open: true,
        loading: true,
        name: fallbackName,
        path: '',
        content: '',
        isMarkdown: /\.(md|markdown)(#.*)?$/i.test(cleanHref),
        error: ''
      };
      try {
        const res = await fetch(
          `/api/file?path=${encodeURIComponent(cleanHref)}&convId=${encodeURIComponent(convId)}`
        );
        const data = await readJsonResponse(res, '문서 미리보기');
        if (!res.ok || !data.ok) {
          filePreview.value = {
            ...filePreview.value,
            loading: false,
            error: (data && data.error) || `문서를 불러오지 못했습니다 (HTTP ${res.status}).`
          };
        } else {
          const resolvedName = data.name || fallbackName;
          filePreview.value = {
            open: true,
            loading: false,
            name: resolvedName,
            path: data.path || cleanHref,
            content: data.content || '',
            isMarkdown: /\.(md|markdown)$/i.test(resolvedName),
            error: ''
          };
        }
      } catch (err) {
        filePreview.value = {
          ...filePreview.value,
          loading: false,
          error: (err && err.message) || '문서 조회 중 네트워크 오류가 발생했습니다.'
        };
      }
      return true;
    }
    case 'CLOSE_FILE_PREVIEW': {
      filePreview.value = createEmptyFilePreview();
      return true;
    }
    case 'PREVIEW_SESSION_MESSAGES': {
      const convId = String((payload && payload.convId) || '').trim();
      if (!convId) return true;
      sessionPreview.value = {
        convId,
        title: (payload && payload.title) || convId.slice(0, 8),
        loading: true,
        messages: [],
        error: ''
      };
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(convId)}/messages?limit=30`);
        const data = await readJsonResponse(res, '세션 내용 미리보기');
        if (!res.ok || !data.ok) {
          sessionPreview.value = {
            ...sessionPreview.value,
            loading: false,
            error: (data && data.error) || '세션 대화 내역을 불러오지 못했습니다.'
          };
        } else {
          sessionPreview.value = {
            ...sessionPreview.value,
            loading: false,
            messages: Array.isArray(data.messages) ? data.messages : [],
            error: ''
          };
        }
      } catch (err) {
        sessionPreview.value = {
          ...sessionPreview.value,
          loading: false,
          error: (err && err.message) || '세션 미리보기 조회 오류'
        };
      }
      return true;
    }
    case 'CLOSE_SESSION_PREVIEW': {
      sessionPreview.value = { convId: '', title: '', loading: false, messages: [], error: '' };
      return true;
    }
    case 'UPLOAD_ATTACHMENTS': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      const files = Array.isArray(payload && payload.files) ? payload.files : [];
      const bucketRef = resolveAttachmentStore(payload && payload.target);
      if (!targetAgentId || files.length === 0) return true;
      const prevList = Array.isArray(bucketRef.value[targetAgentId])
        ? bucketRef.value[targetAgentId]
        : [];
      const maxFiles = Math.max(1, Math.min(30, Number(payload && payload.maxFiles) || 5));
      const remainingSlots = Math.max(0, maxFiles - prevList.length);
      const queue = files.slice(0, remainingSlots);
      if (queue.length === 0) {
        lastError.value = `파일은 최대 ${maxFiles}개까지 동시에 첨부할 수 있습니다.`;
        return true;
      }
      uploadingAttachmentsByAgent.value = { ...uploadingAttachmentsByAgent.value, [targetAgentId]: true };
      try {
        const added = [];
        for (const file of queue) {
          if (!file) continue;
          if (file.size > 100 * 1024 * 1024) {
            lastError.value = `${file.name}: 파일 크기는 최대 100MB까지 첨부할 수 있습니다.`;
            continue;
          }
          const res = await fetch('/api/uploads', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-File-Name': encodeURIComponent(file.name || 'upload.bin'),
              'X-Agent-Id': targetAgentId
            },
            body: file
          });
          const data = await readJsonResponse(res, '파일 첨부');
          if (!res.ok || !data.ok) {
            lastError.value = (data && data.error) || `${file.name} 업로드 실패`;
          } else {
            added.push({
              name: data.name,
              path: data.path,
              relPath: data.relPath,
              size: data.size,
              isImage: Boolean(data.isImage)
            });
          }
        }
        if (added.length > 0) {
          lastError.value = '';
          bucketRef.value = {
            ...bucketRef.value,
            [targetAgentId]: prevList.concat(added)
          };
        }
      } finally {
        uploadingAttachmentsByAgent.value = { ...uploadingAttachmentsByAgent.value, [targetAgentId]: false };
      }
      return true;
    }
    case 'REMOVE_ATTACHMENT': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      const targetPath = payload && payload.path;
      const bucketRef = resolveAttachmentStore(payload && payload.target);
      if (!targetAgentId || !targetPath) return true;
      const prevList = Array.isArray(bucketRef.value[targetAgentId])
        ? bucketRef.value[targetAgentId]
        : [];
      bucketRef.value = {
        ...bucketRef.value,
        [targetAgentId]: prevList.filter(item => item.path !== targetPath)
      };
      return true;
    }
    case 'CLEAR_ATTACHMENTS': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      const bucketRef = resolveAttachmentStore(payload && payload.target);
      if (!targetAgentId) return true;
      bucketRef.value = {
        ...bucketRef.value,
        [targetAgentId]: []
      };
      return true;
    }
    case 'OPEN_NAVER_LOGIN': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      setNaverState(targetAgentId, { loading: true, message: '', error: '', needsLogin: false });
      try {
        const res = await fetch('/api/integrations/naver-blog/login', { method: 'POST' });
        const data = await readJsonResponse(res, '네이버 로그인 창 열기');
        if (!res.ok || !data.ok) {
          setNaverState(targetAgentId, {
            loading: false,
            message: '',
            error: (data && data.error) || '네이버 로그인 창 실행 실패',
            needsLogin: true
          });
        } else {
          setNaverState(targetAgentId, {
            loading: false,
            message: data.message || 'Chrome 창에서 로그인을 완료해 주세요.',
            error: '',
            needsLogin: false
          });
        }
      } catch (err) {
        setNaverState(targetAgentId, {
          loading: false,
          message: '',
          error: (err && err.message) || '네이버 로그인 창 호출 오류',
          needsLogin: true
        });
      }
      return true;
    }
    case 'EXPORT_NAVER_DRAFT': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      const title = String((payload && payload.title) || '').trim();
      const blocks = Array.isArray(payload && payload.blocks) ? payload.blocks : [];
      setNaverState(targetAgentId, {
        loading: true,
        message: 'Chrome에서 네이버 블로그 임시저장 진행 중 (다른 작업 시 대기 후 순차 실행)...',
        error: '',
        needsLogin: false
      });
      try {
        const res = await fetch('/api/integrations/naver-blog/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, blocks })
        });
        const data = await readJsonResponse(res, '네이버 블로그 임시저장');
        if (!res.ok || !data.ok) {
          setNaverState(targetAgentId, {
            loading: false,
            message: '',
            error: (data && data.error) || '네이버 블로그 임시저장 실패',
            needsLogin: Boolean(data && data.needsLogin)
          });
        } else {
          const queuedNote = data.queueMeta && data.queueMeta.queued ? ' (순차 대기열 처리 완료)' : '';
          setNaverState(targetAgentId, {
            loading: false,
            message: `${data.message || '네이버 블로그 임시저장 완료'}${queuedNote}`,
            error: '',
            needsLogin: false
          });
        }
      } catch (err) {
        setNaverState(targetAgentId, {
          loading: false,
          message: '',
          error: (err && err.message) || '네이버 임시저장 요청 오류',
          needsLogin: false
        });
      }
      return true;
    }
    case 'OPEN_INSTAGRAM_LOGIN': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      setInstagramState(targetAgentId, { loading: true, message: '', error: '', needsLogin: false });
      try {
        const res = await fetch('/api/integrations/instagram/login', { method: 'POST' });
        const data = await readJsonResponse(res, '인스타그램 로그인 창 열기');
        if (!res.ok || !data.ok) {
          setInstagramState(targetAgentId, {
            loading: false,
            message: '',
            error: (data && data.error) || '인스타그램 로그인 창 실행 실패',
            needsLogin: true
          });
        } else {
          setInstagramState(targetAgentId, {
            loading: false,
            message: data.message || 'Chrome 창에서 인스타그램 로그인을 완료해 주세요.',
            error: '',
            needsLogin: false
          });
        }
      } catch (err) {
        setInstagramState(targetAgentId, {
          loading: false,
          message: '',
          error: (err && err.message) || '인스타그램 로그인 창 호출 오류',
          needsLogin: true
        });
      }
      return true;
    }
    case 'PREPARE_INSTAGRAM_POST': {
      const targetAgentId = (payload && payload.agentId) || selectedAgentId.value;
      const caption = String((payload && payload.caption) || '').trim();
      const photoPaths = Array.isArray(payload && payload.photoPaths) ? payload.photoPaths : [];
      setInstagramState(targetAgentId, {
        loading: true,
        message: 'Chrome에서 인스타그램 업로드 준비 중 (다른 작업 시 대기 후 순차 실행)...',
        error: '',
        needsLogin: false
      });
      try {
        const res = await fetch('/api/integrations/instagram/prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caption, photoPaths })
        });
        const data = await readJsonResponse(res, '인스타그램 업로드 준비');
        if (!res.ok || !data.ok) {
          setInstagramState(targetAgentId, {
            loading: false,
            message: '',
            error: (data && data.error) || '인스타그램 업로드 준비 실패',
            needsLogin: Boolean(data && data.needsLogin)
          });
        } else {
          const queuedNote = data.queueMeta && data.queueMeta.queued ? ' (순차 대기열 처리 완료)' : '';
          setInstagramState(targetAgentId, {
            loading: false,
            message: `${data.message || '인스타그램 업로드 준비 완료'}${queuedNote}`,
            error: '',
            needsLogin: false
          });
        }
      } catch (err) {
        setInstagramState(targetAgentId, {
          loading: false,
          message: '',
          error: (err && err.message) || '인스타그램 업로드 준비 요청 오류',
          needsLogin: false
        });
      }
      return true;
    }
    case 'INSTALL_WORKSPACE_SKILL': {
      const skillName = typeof (payload && payload.skillName) === 'string' ? payload.skillName.trim() : '';
      if (!skillName) return true;
      try {
        const res = await fetch('/api/skills/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ skillName })
        });
        const data = await readJsonResponse(res, '스킬 설치');
        if (!res.ok || !data.ok) {
          lastError.value = (data && data.error) || '스킬 설치 실패';
        } else {
          lastError.value = '';
        }
      } catch (err) {
        lastError.value = (err && err.message) || '스킬 설치 중 오류 발생';
      }
      return true;
    }
    case 'OPEN_MOBILE_UPLOAD_QR':
    case 'SWITCH_MOBILE_UPLOAD_IP': {
      const targetAgentId = (payload && payload.agentId)
        || (mobileUploadSession && mobileUploadSession.value && mobileUploadSession.value.agentId)
        || selectedAgentId.value
        || '';
      const maxPhotos = Number((payload && payload.maxPhotos)
        || (mobileUploadSession && mobileUploadSession.value && mobileUploadSession.value.maxPhotos)
        || 30);
      const preferredIp = String((payload && payload.preferredIp) || '').trim();
      if (mobileUploadSession) {
        mobileUploadSession.value = {
          ...mobileUploadSession.value,
          open: true,
          loading: true,
          agentId: targetAgentId,
          maxPhotos,
          error: ''
        };
      }
      try {
        const res = await fetch('/api/mobile-upload/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentId: targetAgentId, maxPhotos, preferredIp })
        });
        const data = await readJsonResponse(res, '모바일 QR 업로드 준비');
        if (!res.ok || !data.ok) {
          if (mobileUploadSession) {
            mobileUploadSession.value = {
              ...mobileUploadSession.value,
              loading: false,
              error: (data && data.error) || 'QR 업로드 서버 시작 실패'
            };
          }
        } else if (mobileUploadSession) {
          mobileUploadSession.value = {
            open: true,
            loading: false,
            agentId: targetAgentId,
            maxPhotos,
            url: data.url || '',
            qrDataUrl: data.qrDataUrl || '',
            lanIp: data.lanIp || '',
            candidates: Array.isArray(data.candidates) ? data.candidates : [],
            port: data.port || 0,
            expiresAtIso: data.expiresAtIso || '',
            receivedCount: Number(data.receivedCount) || 0,
            error: ''
          };
        }
      } catch (err) {
        if (mobileUploadSession) {
          mobileUploadSession.value = {
            ...mobileUploadSession.value,
            loading: false,
            error: (err && err.message) || 'QR 업로드 서버 호출 오류'
          };
        }
      }
      return true;
    }
    case 'CLOSE_MOBILE_UPLOAD_QR': {
      if (mobileUploadSession) {
        mobileUploadSession.value = {
          ...mobileUploadSession.value,
          open: false,
          loading: false,
          url: '',
          qrDataUrl: '',
          error: ''
        };
      }
      try {
        await fetch('/api/mobile-upload/stop', { method: 'POST' });
      } catch (_) {}
      return true;
    }
    case 'SET_WORKFLOW_PHOTOS': {
      const targetId = (payload && payload.agentId) || selectedAgentId.value;
      const list = Array.isArray(payload && payload.photos) ? payload.photos : [];
      if (!targetId) return true;
      workflowPhotosByAgent.value = {
        ...workflowPhotosByAgent.value,
        [targetId]: list.slice(0, 60)
      };
      return true;
    }
    case 'TOGGLE_MODULE': {
      const moduleId = String((payload && (payload.moduleId || payload.id)) || '').trim();
      const enabled = payload && payload.enabled !== undefined ? Boolean(payload.enabled) : true;
      if (!moduleId) return true;
      try {
        const res = await fetch('/api/modules/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moduleId, enabled })
        });
        const data = await readJsonResponse(res, '모듈 상태 변경');
        if (!res.ok || !data.ok) {
          lastError.value = (data && data.error) || '모듈 상태 변경 실패';
        } else if (modules && Array.isArray(data.modules)) {
          modules.value = data.modules;
          lastError.value = '';
        }
      } catch (err) {
        lastError.value = (err && err.message) || '모듈 상태 변경 중 오류 발생';
      }
      return true;
    }
    default:
      return false;
  }
}
