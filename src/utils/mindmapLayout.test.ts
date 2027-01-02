import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdownToMindmap } from './mindmapParser.ts';
import {
  computeMindmapLayout,
  findOverlappingNodePairs,
  findAdjacentNodeInDirection,
  shouldArrowExpandCollapsedNode,
  getExpandedFirstChildId,
  shouldCtrlArrowCollapseToParent,
  measureNodeDimensions,
  QUICK_ACTION_POPUP_CLEARANCE,
  OVERDUE_BADGE_TOP_CLEARANCE,
  OVERDUE_RING_BOTTOM_CLEARANCE,
  SIBLING_VERTICAL_GAP,
} from './mindmapLayout.ts';

const SAMPLE_COMPLEX_MD = `# 🧠 소프트웨어 품질보증 절차서 (IL-NQAP-0303) 마인드맵

## 1. 개요 (Overview)
* **목적**: 원자력 시설 컴퓨터 SW 신뢰성 확보 (요구사항 만족 설계 및 검증)
* **적용 범위**: 원자력 시설의 설계, 건설, 운전, 유지보수 등에 적용되는 SW 개발 및 관리
* **기준 규격**: KEPIC QAP-1 (설계관리), KEPIC QAP-2 (원자력시설용 컴퓨터 SW 품질보증요건) 등
* **SW 생명주기 (Lifecycle)**: 계획 ➔ 요건 ➔ 설계 ➔ 구현 ➔ 통합 ➔ 검증 ➔ 운영 및 유지보수 ➔ 폐기

## 2. 역할과 책임 (Roles & Responsibilities)
* **품질보증팀장**: SW 품질보증 전반적 감사
* **SW 연구개발팀장**: SW 전 과정 검토/승인, 방침/계획서 수립, 불일치사항/형상관리 확인
* **SW 연구개발 담당자**: SW 개발 및 QA 절차 이행, 프로세스 전반 형상관리 수행
* **SW 확인 및 검증 담당자**: 철저하게 설계에 참여하지 않은 독립적인 인원으로 구성되어 V&V 수행

## 3. 핵심 업무 절차 (Business Procedures)
### 3.1 일반 원칙
* 양방향 추적성 보장 및 문서화 관리
* **독립성**: 설계 문서 검토 및 확인(V&V)은 설계를 수행하지 않은 자 또는 제3자 조직이 수행

### 3.2 단계별 수행 업무 (생명주기별)
* **계획 수립 (Planning)**:
  * 출력물: 11종의 계획서 (SW 관리, 개발, 통합, 설치, QA, 유지보수, 교육, 운전, 배포, 위험관리)
* **요건 (Requirements)**:
  * 활동: 기능, 성능, 인터페이스, 보안 등 분석
  * 출력물: SW 요구사항 명세서

## 4. 기록 관리 및 양식 (Records & Forms)
* **문서 보존**: 비영구보존 품질보증기록으로 분류되며, 효력 상실 후 3년 보관
* **주요 사용 양식**:
  * [부록 7.1] SW 설계 출력문서 (갑/을)
  * [부록 7.2] 시험부적합사항 보고서 (TER)
  * [부록 7.3] 이상상태 보고서 (ANR)
`;

test('computeMindmapLayout in tree mode produces zero overlapping nodes', () => {
  const root = parseMarkdownToMindmap(SAMPLE_COMPLEX_MD);
  const { flatNodes, connections, bounds } = computeMindmapLayout(root, 'tree');

  assert.ok(flatNodes.length > 20, 'Should position all nodes');
  assert.equal(connections.length, flatNodes.length - 1, 'Every non-root node has 1 connection');
  assert.ok(bounds.width > 400 && bounds.height > 400, 'Bounds are computed accurately');

  const overlaps = findOverlappingNodePairs(flatNodes, 4);
  assert.equal(overlaps.length, 0, 'No two nodes should overlap in tree mode');
});

test('computeMindmapLayout in balanced mode distributes branches left and right without overlap', () => {
  const root = parseMarkdownToMindmap(SAMPLE_COMPLEX_MD);
  const { flatNodes, rootItem } = computeMindmapLayout(root, 'balanced');

  const leftNodes = flatNodes.filter((n) => !n.isRoot && n.direction === 'left');
  const rightNodes = flatNodes.filter((n) => !n.isRoot && n.direction === 'right');

  assert.ok(leftNodes.length > 0, 'Should have nodes positioned on the left of root');
  assert.ok(rightNodes.length > 0, 'Should have nodes positioned on the right of root');

  for (const lNode of leftNodes) {
    assert.ok(
      lNode.x + lNode.width <= rootItem.x,
      'Left branch nodes must be strictly to the left of root'
    );
  }
  for (const rNode of rightNodes) {
    assert.ok(
      rNode.x >= rootItem.x + rootItem.width,
      'Right branch nodes must be strictly to the right of root'
    );
  }

  const overlaps = findOverlappingNodePairs(flatNodes, 4);
  assert.equal(overlaps.length, 0, 'No two nodes should overlap in balanced mode');
});

test('measureNodeDimensions scales height when long Korean text wraps across lines', () => {
  const shortNode = {
    id: 'n1',
    text: '짧은 제목',
    level: 2,
    children: [],
  };
  const longNode = {
    id: 'n2',
    text: '원자력 시설의 설계, 건설, 운전, 유지보수 등에 적용되는 컴퓨터 소프트웨어 개발 및 품질보증 절차',
    level: 2,
    children: [],
  };

  const shortDim = measureNodeDimensions(shortNode, false);
  const longDim = measureNodeDimensions(longNode, false);

  assert.ok(longDim.textLines > shortDim.textLines, 'Long text should wrap into multiple lines');
  assert.ok(longDim.height > shortDim.height, 'Multi-line node should have taller height');

  // Verify very long paragraph (5+ lines) is not capped at 4 lines and dynamically scales height
  const veryLongNode = {
    id: 'n3',
    text: '소프트웨어 형상관리(Configuration Management)는 소프트웨어 생명주기 전 과정에 걸쳐 생성되는 모든 산출물(요구사항 명세서, 설계 문서, 소스코드, 테스트 케이스, 운영 매뉴얼 등)의 변경 사항을 체계적으로 식별, 통제, 기록 및 감사하여 무결성과 추적성을 유지하는 핵심 품질보증 활동입니다.',
    level: 2,
    children: [],
  };
  const veryLongDim = measureNodeDimensions(veryLongNode, false);
  assert.ok(
    veryLongDim.textLines >= 5,
    `Very long node text should wrap into >= 5 lines without 4-line cap, got ${veryLongDim.textLines}`
  );
  assert.ok(
    veryLongDim.height > longDim.height + 20,
    'Very long node height should dynamically grow beyond 4-line height'
  );
});

test('single-child nodes (no siblings, y1 === y2) receive valid non-white branch connector colors', () => {
  const root = parseMarkdownToMindmap(SAMPLE_COMPLEX_MD);
  const { connections } = computeMindmapLayout(root, 'balanced');

  const horizontalConnections = connections.filter((c) => c.y1 === c.y2);
  assert.ok(
    horizontalConnections.length > 0,
    'Sample mindmap contains single-child nodes with horizontal connection lines'
  );

  for (const conn of horizontalConnections) {
    assert.ok(
      conn.color && conn.color.toLowerCase() !== '#ffffff',
      `Single-child connector ${conn.id} must have a visible branch color, got ${conn.color}`
    );
  }
});

test('computeMindmapLayout reserves bottom clearance for selected node quick-action popup without covering sibling', () => {
  const md = `# 루트
## 대주제 1
* 형제 노드 A
* 형제 노드 B
* 형제 노드 C
`;
  const root = parseMarkdownToMindmap(md);
  const siblingA = root.children[0].children[0];
  const siblingB = root.children[0].children[1];

  const normalLayout = computeMindmapLayout(root, 'balanced');
  const normalA = normalLayout.flatNodes.find((n) => n.node.id === siblingA.id)!;
  const normalB = normalLayout.flatNodes.find((n) => n.node.id === siblingB.id)!;
  const normalGap = normalB.y - (normalA.y + normalA.height);
  assert.equal(normalGap, SIBLING_VERTICAL_GAP);

  const popupLayout = computeMindmapLayout(root, 'balanced', undefined, {
    [siblingA.id]: QUICK_ACTION_POPUP_CLEARANCE,
  });
  const popupA = popupLayout.flatNodes.find((n) => n.node.id === siblingA.id)!;
  const popupB = popupLayout.flatNodes.find((n) => n.node.id === siblingB.id)!;
  const expandedGap = popupB.y - (popupA.y + popupA.height);

  assert.equal(popupA.height, normalA.height, 'Node box height itself should not stretch');
  assert.equal(
    expandedGap,
    SIBLING_VERTICAL_GAP + QUICK_ACTION_POPUP_CLEARANCE,
    'Gap below selected node should expand by QUICK_ACTION_POPUP_CLEARANCE'
  );
  assert.equal(findOverlappingNodePairs(popupLayout.flatNodes, 4).length, 0);
});

test('computeMindmapLayout separates adjacent overdue nodes and selected-above-overdue siblings without overlay collisions', () => {
  const md = `# 루트
## 대주제 1
* 일정 초과 노드 A
* 일정 초과 노드 B
* 일반 노드 C
`;
  const root = parseMarkdownToMindmap(md);
  const nodeA = root.children[0].children[0];
  const nodeB = root.children[0].children[1];
  const nodeC = root.children[0].children[2];

  // Case 1: Both A and B are overdue
  const overdueLayout = computeMindmapLayout(
    root,
    'balanced',
    undefined,
    {
      [nodeA.id]: OVERDUE_RING_BOTTOM_CLEARANCE,
      [nodeB.id]: OVERDUE_RING_BOTTOM_CLEARANCE,
    },
    {
      [nodeA.id]: OVERDUE_BADGE_TOP_CLEARANCE,
      [nodeB.id]: OVERDUE_BADGE_TOP_CLEARANCE,
    }
  );
  const posA1 = overdueLayout.flatNodes.find((n) => n.node.id === nodeA.id)!;
  const posB1 = overdueLayout.flatNodes.find((n) => n.node.id === nodeB.id)!;
  const posC1 = overdueLayout.flatNodes.find((n) => n.node.id === nodeC.id)!;

  assert.equal(
    posB1.y - (posA1.y + posA1.height),
    OVERDUE_RING_BOTTOM_CLEARANCE + SIBLING_VERTICAL_GAP + OVERDUE_BADGE_TOP_CLEARANCE,
    'Adjacent overdue siblings must reserve both bottom ring and top badge clearances'
  );
  assert.equal(
    posC1.y - (posB1.y + posB1.height),
    OVERDUE_RING_BOTTOM_CLEARANCE + SIBLING_VERTICAL_GAP,
    'Normal sibling below overdue node should clear the outer red ring'
  );
  assert.equal(findOverlappingNodePairs(overdueLayout.flatNodes, 4).length, 0);

  // Case 2: A is selected (quick-action popup) AND overdue, directly above overdue B
  const combinedLayout = computeMindmapLayout(
    root,
    'balanced',
    undefined,
    {
      [nodeA.id]: Math.max(OVERDUE_RING_BOTTOM_CLEARANCE, QUICK_ACTION_POPUP_CLEARANCE),
      [nodeB.id]: OVERDUE_RING_BOTTOM_CLEARANCE,
    },
    {
      [nodeA.id]: OVERDUE_BADGE_TOP_CLEARANCE,
      [nodeB.id]: OVERDUE_BADGE_TOP_CLEARANCE,
    }
  );
  const posA2 = combinedLayout.flatNodes.find((n) => n.node.id === nodeA.id)!;
  const posB2 = combinedLayout.flatNodes.find((n) => n.node.id === nodeB.id)!;
  assert.equal(
    posB2.y - (posA2.y + posA2.height),
    QUICK_ACTION_POPUP_CLEARANCE + SIBLING_VERTICAL_GAP + OVERDUE_BADGE_TOP_CLEARANCE,
    'Selected node above overdue sibling must clear both the popup bar and the overdue badge'
  );
  assert.equal(findOverlappingNodePairs(combinedLayout.flatNodes, 4).length, 0);
});

test('balanced layout keeps rootX anchored when toggling between 1 and 2 branches', () => {
  const oneBranch = parseMarkdownToMindmap('# 루트\n## 1. 첫 번째 주제\n* 항목');
  const twoBranches = parseMarkdownToMindmap(
    '# 루트\n## 1. 첫 번째 주제\n* 항목\n## 2. 두 번째 주제\n* 항목'
  );
  const layout1 = computeMindmapLayout(oneBranch, 'balanced');
  const layout2 = computeMindmapLayout(twoBranches, 'balanced');
  assert.equal(
    layout1.rootItem.x,
    layout2.rootItem.x,
    'rootX must remain constant in balanced mode regardless of branch count'
  );
});

test('findAdjacentNodeInDirection navigates naturally in balanced layout with arrows', () => {
  const md = `# 루트
## 오른쪽 1
* R1-A
* R1-B
## 왼쪽 1
* L1-A
`;
  const root = parseMarkdownToMindmap(md);
  const { flatNodes } = computeMindmapLayout(root, 'balanced');

  const rightBranch = root.children[0];
  const r1a = rightBranch.children[0];
  const r1b = rightBranch.children[1];
  const leftBranch = root.children[1];

  // From root: right -> right branch, left -> left branch
  assert.equal(
    findAdjacentNodeInDirection(flatNodes, root.id, 'right'),
    rightBranch.id
  );
  assert.equal(
    findAdjacentNodeInDirection(flatNodes, root.id, 'left'),
    leftBranch.id
  );
  // From right branch: right -> child, left -> root
  assert.equal(
    findAdjacentNodeInDirection(flatNodes, rightBranch.id, 'right'),
    r1a.id
  );
  assert.equal(
    findAdjacentNodeInDirection(flatNodes, rightBranch.id, 'left'),
    root.id
  );
  // Vertical navigation between siblings
  assert.equal(findAdjacentNodeInDirection(flatNodes, r1a.id, 'down'), r1b.id);
  assert.equal(findAdjacentNodeInDirection(flatNodes, r1b.id, 'up'), r1a.id);
});

test('findAdjacentNodeInDirection always moves to the FIRST child node (not middle/second)', () => {
  const md = `# 루트
## 우측 브랜치
* 첫 번째 자식
* 두 번째 자식
* 세 번째 자식
## 좌측 브랜치
* 좌측 첫 번째
* 좌측 두 번째
* 좌측 세 번째
`;
  const root = parseMarkdownToMindmap(md);
  const { flatNodes } = computeMindmapLayout(root, 'balanced');
  const rightBranch = root.children[0];
  const leftBranch = root.children[1];

  assert.equal(
    findAdjacentNodeInDirection(flatNodes, rightBranch.id, 'right'),
    rightBranch.children[0].id,
    'ArrowRight on 3-child right branch must select FIRST child'
  );
  assert.equal(
    findAdjacentNodeInDirection(flatNodes, leftBranch.id, 'left'),
    leftBranch.children[0].id,
    'ArrowLeft on 3-child left branch must select FIRST child'
  );
  assert.equal(
    getExpandedFirstChildId(rightBranch, 'right', 'balanced'),
    rightBranch.children[0].id
  );
  assert.equal(
    getExpandedFirstChildId(leftBranch, 'left', 'balanced'),
    leftBranch.children[0].id
  );
});

test('shouldArrowExpandCollapsedNode expands right branch on ArrowRight and left branch on ArrowLeft', () => {
  const tree = parseMarkdownToMindmap(`# 중심 주제
## 우측 1
* 우측 자식
## 좌측 1
* 좌측 자식
`);
  tree.children[0].collapsed = true;
  tree.children[1].collapsed = true;
  const layout = computeMindmapLayout(tree, 'balanced');
  const rightCollapsed = layout.flatNodes.find((n) => n.node.text === '우측 1')!;
  const leftCollapsed = layout.flatNodes.find((n) => n.node.text === '좌측 1')!;

  assert.equal(shouldArrowExpandCollapsedNode(rightCollapsed, 'right', 'balanced'), true);
  assert.equal(shouldArrowExpandCollapsedNode(rightCollapsed, 'left', 'balanced'), false);
  assert.equal(shouldArrowExpandCollapsedNode(leftCollapsed, 'left', 'balanced'), true);
  assert.equal(shouldArrowExpandCollapsedNode(leftCollapsed, 'right', 'balanced'), false);
  assert.equal(shouldArrowExpandCollapsedNode(rightCollapsed, 'down', 'balanced'), false);

  // Expanded branch returns false so arrow key navigates to child instead
  tree.children[0].collapsed = false;
  const expandedLayout = computeMindmapLayout(tree, 'balanced');
  const rightExpanded = expandedLayout.flatNodes.find((n) => n.node.text === '우측 1')!;
  assert.equal(shouldArrowExpandCollapsedNode(rightExpanded, 'right', 'balanced'), false);
});

test('shouldCtrlArrowCollapseToParent triggers inward Ctrl+Arrow only on non-root nodes', () => {
  const tree = parseMarkdownToMindmap(`# 중심
## 우측 브랜치
* 우측 자식
## 좌측 브랜치
* 좌측 자식
`);
  const layout = computeMindmapLayout(tree, 'balanced');
  const rightBranch = layout.flatNodes.find((n) => n.node.text === '우측 브랜치')!;
  const leftBranch = layout.flatNodes.find((n) => n.node.text === '좌측 브랜치')!;

  assert.equal(shouldCtrlArrowCollapseToParent(rightBranch, 'left'), true);
  assert.equal(shouldCtrlArrowCollapseToParent(rightBranch, 'right'), false);
  assert.equal(shouldCtrlArrowCollapseToParent(leftBranch, 'right'), true);
  assert.equal(shouldCtrlArrowCollapseToParent(leftBranch, 'left'), false);
  assert.equal(shouldCtrlArrowCollapseToParent(layout.rootItem, 'left'), false);
  assert.equal(shouldCtrlArrowCollapseToParent(layout.rootItem, 'right'), false);
});

test('vertical arrows move to nearest vertical visible node across branches without skipping', () => {
  // Reproduces Screenshots 1-3 (Down) and 4-6 (Up)
  const md = `# 중심 주제
## 3. 기기 검증의 기본 원칙 (Principles of Qualification)
### 검증 목적 (Qualification Objective)
* 전기 1급 기기가 DBE 전·중·후에 공통원인고장 없이 안전기능을 수행할 수 있음을 합리적으로 입증
* 설계 관리, 품질 관리, 검증, 설치, 보수, 주기적 시험 및 감시 프로그램과 연계
### 환경별 기본 요건
* 온화한 환경
* 가혹한 환경
### 검증 필수 요소 (Qualification Elements)
* 사양서
* 허용기준
* 시험 결과
* 문서화
* 유지보수
## 4. 검증 방법론 (Qualification Methods)
### 초기 검증 (Initial Qualification)
* 형식시험 (Type Testing):
  * 가장 선호되는 방식, 대표 표본을 시험 순서에 따라 가혹한 조건에 노출하여 입증
* 운전경험 (Operating Experience):
  * 동일/유사 기기의 성공적 과거 가동 데이터 기반
* 해석 (Analysis):
  * 물리적 법칙 및 유효한 수학적 모델 이용
* 조합된 방법 (Combined Methods):
  * 대형 조립체 등 전체 시험이 불가능할 때 부품 시험 + 계통 해석의 결합 방식 사용
### 검증수명 연장
* 항목 1
`;
  const root = parseMarkdownToMindmap(md);
  // Match screenshot collapsed states
  const sec3 = root.children[0];
  sec3.children[1].collapsed = true; // 환경별 기본 요건 (+2)
  sec3.children[2].collapsed = true; // 검증 필수 요소 (+5)
  const sec4 = root.children[1];
  const initialQual = sec4.children[0];
  initialQual.children[1].collapsed = true;
  initialQual.children[2].collapsed = true;
  initialQual.children[3].collapsed = true;
  sec4.children[1].collapsed = true;

  // Test RIGHT side (tree mode matches Screenshots 4-6)
  const treeLayout = computeMindmapLayout(root, 'tree');
  const firstChildOfFormTest = initialQual.children[0].children[0];
  const requiredElements = sec3.children[2];
  const envReqs = sec3.children[1];
  const objChild2 = sec3.children[0].children[1];

  // Screenshot 1 -> 3: Down from objChild2 must select envReqs (+2), NOT requiredElements (+5)
  assert.equal(
    findAdjacentNodeInDirection(treeLayout.flatNodes, objChild2.id, 'down'),
    envReqs.id
  );
  // Screenshot 4 -> 6: Up from firstChildOfFormTest must select requiredElements (+5), NOT objChild2
  assert.equal(
    findAdjacentNodeInDirection(treeLayout.flatNodes, firstChildOfFormTest.id, 'up'),
    requiredElements.id
  );

  // Test LEFT side (balanced mode where sec3 is on the left matches Screenshots 1-3)
  const balancedMd = `# 중심
## 좌측더미1
* a
## 좌측더미2
* b
## 3. 기기 검증의 기본 원칙
### 검증 목적
* 전기 1급 기기
* 설계 관리
### 환경별 기본 요건
* 온화
* 가혹
### 검증 필수 요소
* 사양서
* 허용기준
`;
  const bRoot = parseMarkdownToMindmap(balancedMd);
  const bSec3 = bRoot.children[2];
  bSec3.children[1].collapsed = true;
  bSec3.children[2].collapsed = true;
  const balLayout = computeMindmapLayout(bRoot, 'balanced');
  assert.equal(
    findAdjacentNodeInDirection(balLayout.flatNodes, bSec3.children[0].children[1].id, 'down'),
    bSec3.children[1].id
  );
  assert.equal(
    findAdjacentNodeInDirection(balLayout.flatNodes, bSec3.children[0].children[0].id, 'down'),
    bSec3.children[0].children[1].id
  );
});

test('vertical up arrow skips deeper leaf nodes of neighboring branch to select same-level branch (Images 1-3)', () => {
  const md = `# 중심
## 3. 기기 검증의 기본 원칙
### 환경별 기본 요건
* 온화한 환경 기기:
  * 설계/구매 시방서에 성능 요건 명시
  * 주요 노화 메커니즘이 없는 경우 검증수명 명시가 필수적이지 않음
  * 제작자 권고사항에 따른 보수/감시 프로그램 적용
* 가혹한 환경 기기:
  * 엄격한 검증수명 및 검증 조건 확립 필수
  * 노화와 사고 환경의 상호작용 검증
### 검증 필수 요소
* 안전기능이 명기된 기기 사양서
* 정량적/정성적 허용기준
`;
  const root = parseMarkdownToMindmap(md);
  const treeLayout = computeMindmapLayout(root, 'tree');
  const sec3 = root.children[0];
  const harshEnv = sec3.children[0].children[1]; // 가혹한 환경 기기: (level 3)
  const safetySpec = sec3.children[1].children[0]; // 안전기능이 명기된 기기 사양서 (level 3)

  // Up from safetySpec must jump to harshEnv (level 3), NOT its deeper child '노화와 사고 환경...' (level 4)
  assert.equal(
    findAdjacentNodeInDirection(treeLayout.flatNodes, safetySpec.id, 'up'),
    harshEnv.id
  );
  // Symmetric Down from harshEnv must jump to safetySpec (level 3)
  assert.equal(
    findAdjacentNodeInDirection(treeLayout.flatNodes, harshEnv.id, 'down'),
    safetySpec.id
  );
});

test('balanced layout vertical navigation stays on the same side across root siblings (Images 1-4)', () => {
  const md = `# 중심
## 1. 개요
* a
* b
* c
## 2. 정의
* d
* e
* f
* g
* h
* i
## 3. 기본 원칙
* j
* k
* l
## 4. 방법론
* m
* n
## 5. 계획
* o
## 6. 문서화
* p
`;
  const root = parseMarkdownToMindmap(md);
  const { flatNodes } = computeMindmapLayout(root, 'balanced');

  const rightBranches = flatNodes
    .filter((n) => !n.isRoot && n.node.level === 1 && n.direction === 'right')
    .sort((a, b) => a.y - b.y);
  const leftBranches = flatNodes
    .filter((n) => !n.isRoot && n.node.level === 1 && n.direction === 'left')
    .sort((a, b) => a.y - b.y);

  assert.ok(rightBranches.length >= 2 && leftBranches.length >= 2);

  // Moving DOWN through every right-side root branch must stay strictly on the right side
  for (let i = 0; i < rightBranches.length - 1; i++) {
    assert.equal(
      findAdjacentNodeInDirection(flatNodes, rightBranches[i].node.id, 'down'),
      rightBranches[i + 1].node.id
    );
  }
  // Moving UP through every right-side root branch must stay strictly on the right side
  for (let i = rightBranches.length - 1; i > 0; i--) {
    assert.equal(
      findAdjacentNodeInDirection(flatNodes, rightBranches[i].node.id, 'up'),
      rightBranches[i - 1].node.id
    );
  }
  // Moving DOWN through every left-side root branch must stay strictly on the left side
  for (let i = 0; i < leftBranches.length - 1; i++) {
    assert.equal(
      findAdjacentNodeInDirection(flatNodes, leftBranches[i].node.id, 'down'),
      leftBranches[i + 1].node.id
    );
  }
});

test('balanced layout keeps branch sides stable with quick-action popup and ArrowDown crosses to top-most opposite Level-1 branch', () => {
  // Reproduces mermaid / 김지현(4 children, right) / 이병인(+2, top-left) / 이승철(3 children, bottom-left)
  const md = `# mermaid
## 김지현
* COSA-IDE
* 새 항목
* 새 항목
* 새 항목
## 이병인
* 항목 A
* 항목 B
## 이승철
* 새 하위 항목
* 새 항목
* 새 항목
`;
  const root = parseMarkdownToMindmap(md);
  const kim = root.children[0];
  const leeBI = root.children[1];
  const leeSC = root.children[2];
  leeBI.collapsed = true;

  const kimLast = kim.children[3];
  const leeSCLast = leeSC.children[2];

  // Layout when kimLast is selected (quick-action popup adds 38px bottom clearance)
  const layoutKimSel = computeMindmapLayout(root, 'balanced', undefined, {
    [kimLast.id]: QUICK_ACTION_POPUP_CLEARANCE,
  });
  // Layout when leeSCLast is selected (quick-action popup adds 38px bottom clearance)
  const layoutLeeSel = computeMindmapLayout(root, 'balanced', undefined, {
    [leeSCLast.id]: QUICK_ACTION_POPUP_CLEARANCE,
  });

  const dirOf = (layout: ReturnType<typeof computeMindmapLayout>, id: string) =>
    layout.flatNodes.find((n) => n.node.id === id)!.direction;

  // Selecting different nodes must NOT flip 이병인 between left and right sides
  assert.equal(dirOf(layoutKimSel, kim.id), 'right');
  assert.equal(dirOf(layoutKimSel, leeBI.id), 'left');
  assert.equal(dirOf(layoutKimSel, leeSC.id), 'left');
  assert.equal(dirOf(layoutLeeSel, kim.id), 'right');
  assert.equal(dirOf(layoutLeeSel, leeBI.id), 'left');
  assert.equal(dirOf(layoutLeeSel, leeSC.id), 'left');

  // ArrowDown from bottom-most child of 김지현 (right) must select 이병인 (top-left), NOT 이승철's leaf
  assert.equal(
    findAdjacentNodeInDirection(layoutKimSel.flatNodes, kimLast.id, 'down'),
    leeBI.id
  );
  // Symmetric ArrowUp from 이병인 (top-left) must select 김지현 (right)
  assert.equal(
    findAdjacentNodeInDirection(layoutKimSel.flatNodes, leeBI.id, 'up'),
    kim.id
  );
});

