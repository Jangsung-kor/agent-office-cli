const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { translateErrorByRules } = require('../server/errorTranslator');
const { listTeamPresets } = require('../server/teamPresets');
const { isValidAgentId, extractAgentMetaFromRuleFile, applyTeamBatch, createWorkspaceAgent, scanWorkspaceSkills } = require('../server/agentRegistry');
const { extractPromptSummaryAndRaw } = require('../server/transcript');

const ROOT = path.resolve(__dirname, '..');

function testServerSyntax() {
  const serverFiles = [
    'server/bridge.js',
    'server/transcript.js',
    'server/agyRunner.js',
    'server/agentRegistry.js',
    'server/errorTranslator.js',
    'server/teamPresets.js',
    'shared/teamBuilder.mjs',
    'server/providers/index.js',
    'server/providers/antigravityProvider.js',
    'server/providers/codexProvider.js'
  ];
  for (const rel of serverFiles) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
  }
}

function testErrorTranslatorRules() {
  const cases = [
    { input: 'trajectory not found for id xyz', id: 'session_not_found', aiExplainable: false },
    { input: 'HTTP 429 resource_exhausted quota', id: 'quota_exceeded', aiExplainable: false },
    { input: 'listen EADDRINUSE :::3110', id: 'port_in_use', aiExplainable: true },
    { input: 'unhandled native panic', id: 'unknown', aiExplainable: true }
  ];
  for (const c of cases) {
    const res = translateErrorByRules(c.input);
    assert.strictEqual(res.id, c.id, `Expected ${c.id}, got ${res.id}`);
    assert.strictEqual(res.aiExplainable, c.aiExplainable, `Expected aiExplainable=${c.aiExplainable}`);
  }
}

function testSimplifiedFourStates() {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/constants/officeLayout.js'), 'utf8');
  assert.ok(!/\bPLANNING\b/.test(layoutSrc), 'officeLayout.js must not contain PLANNING state');
  assert.ok(!/\bREVIEW\b/.test(layoutSrc), 'officeLayout.js must not contain REVIEW state');
  for (const st of ['IDLE', 'WORKING', 'DONE', 'BLOCKED']) {
    assert.ok(new RegExp(`\\b${st}\\b`).test(layoutSrc), `officeLayout.js missing ${st}`);
  }
}

function testArchitectureConventions() {
  const componentsDir = path.join(ROOT, 'src', 'components');
  const files = fs.readdirSync(componentsDir).filter(f => f.endsWith('.vue'));
  for (const file of files) {
    const src = fs.readFileSync(path.join(componentsDir, file), 'utf8');
    assert.ok(!/\bfetch\s*\(/.test(src), `${file} must not call fetch() directly`);
    assert.ok(!/\blocalStorage\b/.test(src), `${file} must not access localStorage directly`);
  }
  const modalFiles = [
    'HandoverModal.vue',
    'ModelGuideModal.vue',
    'SessionManagerModal.vue',
    'TeamRosterModal.vue',
    'TokenUsageModal.vue',
    'AgentChatPanel.vue'
  ];
  for (const file of modalFiles) {
    const src = fs.readFileSync(path.join(componentsDir, file), 'utf8');
    assert.ok(src.includes('<BaseModal'), `${file} should use shared <BaseModal>`);
  }
}

function testTeamPresetsAndMetaParsing() {
  const presets = listTeamPresets();
  assert.ok(Array.isArray(presets) && presets.length >= 3, 'Must expose at least 3 generic team presets');
  for (const preset of presets) {
    assert.ok(preset.id && preset.title, 'Preset must have id and title');
    assert.ok(Array.isArray(preset.agents) && preset.agents.length > 0, 'Preset must have agents');
    for (const ag of preset.agents) {
      assert.ok(isValidAgentId(ag.id), `Invalid preset agent id: ${ag.id}`);
      assert.ok(ag.name && ag.role, `Preset agent ${ag.id} must have name and role`);
      assert.ok(Array.isArray(ag.quickPrompts) && ag.quickPrompts.length > 0, `Preset agent ${ag.id} must have quickPrompts`);
    }
  }

  const tmpFile = path.join(os.tmpdir(), `agent-meta-test-${Date.now()}.md`);
  try {
    fs.writeFileSync(tmpFile, [
      '# scheduler - 일정 및 마감 관리',
      '',
      '- 이름: 일정 담당',
      '- 역할: 예약 및 마감일 캘린더 관리',
      '',
      '## 핵심 업무 지침',
      '- 마감일 순으로 정리합니다.',
      '',
      '## 자주 쓰는 작업',
      '- 오늘 마감 일정 확인',
      '- 이번 주 일정표 정리',
      ''
    ].join('\n'), 'utf8');
    const meta = extractAgentMetaFromRuleFile(tmpFile, 'scheduler');
    assert.strictEqual(meta.name, '일정 담당');
    assert.strictEqual(meta.role, '예약 및 마감일 캘린더 관리');
    assert.deepStrictEqual(meta.quickPrompts, ['오늘 마감 일정 확인', '이번 주 일정표 정리']);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }

  const parsedPrompt = extractPromptSummaryAndRaw(
    '[담당 역할: 일정 담당 (마감 관리) | 지침 파일: .agents/rules/scheduler.md을 먼저 읽고 이 역할 기준으로 수행하세요.]\n오늘 마감 일정 정리해줘'
  );
  assert.strictEqual(parsedPrompt.raw, '오늘 마감 일정 정리해줘');
}

async function testEmptyWorkspaceBatchInit() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-empty-'));
  const tmpCfg = path.join(tmpDir, 'office_config.json');
  try {
    const res = await applyTeamBatch(
      tmpCfg,
      tmpDir,
      {
        agents: [
          { id: 'Master', name: '총괄 매니저', role: '전체 조율', quickPrompts: ['현황 정리해줘'] },
          { id: 'scheduler', name: '일정 담당', role: '마감 관리', quickPrompts: ['오늘 일정 확인'] }
        ]
      },
      { includeCliAgents: false }
    );
    assert.strictEqual(res.workspaceMode, 'single-project');
    assert.ok(fs.existsSync(path.join(tmpDir, 'AGENTS.md')), 'AGENTS.md must be created for empty folder');
    assert.ok(fs.existsSync(path.join(tmpDir, '.agents', 'rules', 'scheduler.md')), 'Rule file must be created');
    const agentsMd = fs.readFileSync(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    assert.ok(agentsMd.includes('일정 담당'), 'AGENTS.md should list Korean display name');

    // 기존 AGENTS.md가 있으면 덮어쓰지 않아야 함
    fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), '# CUSTOM_KEEP\n', 'utf8');
    await applyTeamBatch(
      tmpCfg,
      tmpDir,
      { agents: [{ id: 'writer', name: '작성 담당', role: '초안 작성', quickPrompts: ['초안 작성해줘'] }] },
      { includeCliAgents: false }
    );
    const kept = fs.readFileSync(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    assert.strictEqual(kept, '# CUSTOM_KEEP\n', 'Existing AGENTS.md must not be overwritten');

    // ## 에이전트 구성 표가 있는 AGENTS.md에는 createWorkspaceAgent 시 신규 행이 자동 추가되어야 함
    fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), [
      '# 팀 에이전트 운영 지침 (AGENTS.md)',
      '',
      '## 에이전트 구성',
      '| 표시 이름 | ID | 역할 | 규칙 파일 |',
      '| --- | --- | --- | --- |',
      '| 총괄 매니저 | `Master` | 조율 | `.agents/rules/Master.md` |',
      ''
    ].join('\n'), 'utf8');
    await createWorkspaceAgent(
      tmpCfg,
      tmpDir,
      { id: 'video-mgr', name: '영상·쇼츠 담당', role: '쇼츠 대본 및 편집 가이드' },
      { includeCliAgents: false }
    );
    const updatedAgentsMd = fs.readFileSync(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    assert.ok(updatedAgentsMd.includes('`video-mgr`'), 'createWorkspaceAgent must append new agent row to AGENTS.md table');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testCustomTeamBuilder() {
  const {
    buildTeamFromTitle,
    buildDetailsFromRole,
    recommendAgentForPrompt,
    parseDelegationBlocks,
    parseAgentAdditionBlocks
  } = await import('../shared/teamBuilder.mjs');
  const blogTeam = buildTeamFromTitle('블로그 체험단 운영팀');
  assert.ok(blogTeam.length >= 4, 'Matched custom team should generate at least 4 members');
  assert.strictEqual(blogTeam[0].id, 'Master');
  assert.ok(blogTeam.some(m => m.id === 'apply-mgr'), 'Blog experience team should include apply-mgr');
  assert.ok(blogTeam.some(m => m.id === 'scheduler'), 'Blog experience team should include scheduler');
  for (const m of blogTeam) {
    assert.ok(isValidAgentId(m.id), `Invalid generated id: ${m.id}`);
    assert.ok(Array.isArray(m.instructions) && m.instructions.length > 0, 'Generated instructions required');
    assert.ok(Array.isArray(m.quickPrompts) && m.quickPrompts.length > 0, 'Generated quickPrompts required');
  }

  const genericTeam = buildTeamFromTitle('반려견 수제간식 공방');
  assert.ok(genericTeam.length >= 4, 'Unseen custom team title should fallback to 4-member team');
  assert.strictEqual(genericTeam[0].id, 'Master');

  const details = buildDetailsFromRole('체험단 당첨 발표 및 일정 마감 관리', '매니저');
  assert.ok(details.instructions.length > 0 && details.quickPrompts.length > 0, 'Role auto-fill must return instructions and quickPrompts');

  const customRole = buildDetailsFromRole('매일 식단 칼로리 기록', '식단 담당');
  assert.ok(customRole.quickPrompts.some(q => q.includes('매일 식단 칼로리 기록')), 'Custom role quickPrompts should incorporate role phrase');

  const recSchedule = recommendAgentForPrompt('오늘 마감되는 체험단 일정을 날짜순으로 정리해줘', blogTeam, 'Master');
  assert.ok(recSchedule && recSchedule.agent.id === 'scheduler', 'Should recommend scheduler for schedule prompt');

  const recWriter = recommendAgentForPrompt('어제 다녀온 PT 리뷰 초안 작성해줘', blogTeam, 'Master');
  assert.ok(recWriter && recWriter.agent.id === 'writer', 'Should recommend writer for review draft prompt');

  const cards = parseDelegationBlocks([
    '1단계: 초안 작성',
    '[위임: writer | 어제 다녀온 피아노 실습 사진 선별 및 리뷰 초안 작성]',
    '2단계: 검수 및 업로드',
    '[위임: 검수·발행 담당 | 태그와 공정위 문구 점검 후 업로드]',
    '[위임: unknown-id | 무시되어야 함]'
  ].join('\n'), blogTeam);
  assert.strictEqual(cards.length, 2, 'Should parse 2 valid delegation cards and ignore unknown agent');
  assert.strictEqual(cards[0].agentId, 'writer');
  assert.strictEqual(cards[1].agentId, 'publisher');

  const hires = parseAgentAdditionBlocks([
    '[에이전트 추가: video-mgr | 영상·쇼츠 담당 | 쇼츠 대본·편집 가이드 | 첫 쇼츠 기획안 잡아줘]',
    '[에이전트 추가: writer | 초안·작성 담당 | 중복 테스트]'
  ].join('\n'), blogTeam);
  assert.strictEqual(hires.length, 2);
  assert.strictEqual(hires[0].id, 'video-mgr');
  assert.strictEqual(hires[0].alreadyExists, false);
  assert.strictEqual(hires[0].prompt, '첫 쇼츠 기획안 잡아줘');
  assert.strictEqual(hires[1].alreadyExists, true);

  const skills = scanWorkspaceSkills(ROOT);
  assert.ok(skills.some(s => s.name === 'ux-copy'), 'scanWorkspaceSkills should detect ux-copy');
  assert.ok(skills.some(s => s.name === 'design-review'), 'scanWorkspaceSkills should detect design-review');
}

async function run() {
  testServerSyntax();
  testErrorTranslatorRules();
  testSimplifiedFourStates();
  testArchitectureConventions();
  testTeamPresetsAndMetaParsing();
  await testEmptyWorkspaceBatchInit();
  await testCustomTeamBuilder();
  console.log('ALL_VERIFY_TESTS_PASSED');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
