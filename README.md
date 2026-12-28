# YPmbok_PC

`PMBOK_PC_Rust`와 `YPmind_PC`를 단일 Tauri v2 + Rust 데스크톱 애플리케이션(`YPmbok.exe`)으로 통합한 프로젝트입니다. 홈 런처에서 기존 **Weekly Scrum**을 제거하고 **YPmind**를 1행 중앙에 배치했으며, 모든 프론트엔드 자산을 바이너리에 내장하여 오프라인 환경에서 동작합니다.

- **제품명 / 실행 파일**: `YPmbok` / `release/YPmbok.exe` (`com.ypmbok.manager`)
- **WebView2 프로필**: 실행 파일과 동일 경로의 `YPmbok_Manager_Profile/`
- **백엔드**: Rust (Tauri v2, Axum 0.8, Tokio, reqwest)
- **프론트엔드**: PMBOK 정적 HTML/JS(로컬 `tailwind-cdn.js`, `sortable.min.js`, `mermaid.min.js`) + YPmind React 19 / TypeScript / Vite 8 / Tailwind CSS v4

---

## 1. 주요 기능 및 데이터 파일 매핑

| 앱 | 엔트리 파일 | 주요 기능 | 기본 저장 / 초기 로드 JSON | 저장 API |
| --- | --- | --- | --- | --- |
| Home (Launcher) | `index.html` | 3x3 앱 런처 (드래그 순서 변경, 빠른 클릭 오작동 방지 `6px` 임계치) | `index.json` | `PUT /api/save-index` |
| Gantt Chart | `gantt.html` | WBS/간트 차트, PNG 이미지 저장, GROUP(각진 바) vs TASK/ITEM(둥근 pill 바, 상·하 10% 슬림) 구분 | `default.json` | `PUT /api/save-gantt` |
| YPmind | `ypmind.html` | 마인드맵 편집, PDF/MD/JSON/Excel/Flow 연동, 다중 창 실행, Level 1 노드별 연결선 색상 구분 | `.last_mindmap.json`, `ypimg/` | `POST /api/last-mindmap`, `POST /api/ypimg` |
| Weekly Flow | `flow.html` | 주차별 업무 흐름 관리, 일정 초과 강조 표시, 상태별 연결선/화살표(완료: 녹색, 초과: 빨간색, 선택: 노란색) | `default_flow.json` | `PUT /api/save` |
| Flow (Etc) | `flow_etc.html` | 보조 업무 흐름 관리 (`flow.html`과 동일한 일정 초과/연결선 색상 및 클릭 선택 동작) | `default_flow_etc.json` | `PUT /api/save-etc` |
| Calendar | `calender.html` | 월간 일정 및 스티키 메모 | `default_calendar.json`, `calender_sticky.json` | `PUT /api/save-calendar`, `PUT /api/save-calendar-sticky` |
| W-Calendar | `wcalender.html` | 주간/월간 메모 (홈 화면 `APPLICATIONS` 타이틀 클릭으로 진입) | `default_wcalendar.json` | `PUT /api/save-wcalendar` |
| Group List | `glist.html` | 그룹형 목록/노트 관리 및 PDF 내보내기 | `default_glist.json` | `PUT /api/save-glist` |
| List | `list.html` | 탭 기반 체크/목록 관리 | `default_list.json` | `PUT /api/save-list` |
| Memo | `memo.html` | 그룹별 리치 텍스트 메모, 단독 HTML 추출, 이미지 라이트박스 | `default_memo.json` | `PUT /api/save-memo` |
| V&V Tracking | `v_v.html` | 모듈별 V&V 검증 현황 및 HTML 보고서 추출 | `default_vv.json` | `PUT /api/save-vv` |
| Gantt (Simple) | `gantt_simple.html` | 경량 간트 차트 | `default_gantt_simple.json` | `PUT /api/save-gantt-simple` |

### 저장·초기화 동작 원칙
- **기본 JSON 부재 시 동일 초기화**: `YPmbok.exe`(HTTP `404`)와 HTML 직접 실행(`file://`) 모두 동일한 초기값으로 시작합니다. (예: Gantt는 오늘 기준 이번 주 월~금 `Sample Project -> Sample Group -> Sample Task -> Sample Item`)
- **미저장 세션 캐시**: `YPmbok.exe` 실행 중 다른 앱을 다녀올 때는 `flow.html`, `flow_etc.html`의 미저장/불러온 변경분이 유지되며, 앱을 종료 후 재실행하거나 데이터 폴더를 변경/초기화하면 `window.__YPMBOK_SESSION_ID__` 비교를 통해 미저장 `localStorage` 캐시가 일괄 정리됩니다.
- **네이티브 저장 대화상자**: `YPmbok.exe`에서는 `window.__PMBOK_SAVE_FILE__`(텍스트/JSON/JS/HTML) 및 `window.__PMBOK_SAVE_DATA_URL__`(PNG 이미지)을 통해 Windows 저장 대화상자를 사용합니다.
- **미니멀 피드백**: 저장/내보내기 완료 시 팝업이나 체크 이모지 토스트를 띄우지 않고, 실패 시에만 간결한 오류 메시지를 표시합니다.

---

## 2. 윈도우 구조 (YPmbok / YPmind)

- **메인 창 (`main`)**: OS 기본 타이틀바 + Tauri 네이티브 메뉴(`Navigation`, `Data`, `View`). `YPmind` 및 `key-dialog` 창에는 네이티브 메뉴바를 부착하지 않습니다.
- **YPmind 다중 창 (`ypmind`, `ypmind-2`, ...)**:
  - 비동기(`async fn`) 창 생성으로 Windows WebView2 메시지 펌프 교착을 방지합니다.
  - 현재 열린 YPmind 창이 없을 때만 `.last_mindmap.json`을 동기 로드해 복원하며, 이미 열린 창이 있는 상태에서 추가 실행 시 `ypmind.html?fresh=1` + `window.__YPMBOK_YPMIND_FRESH__ = true`로 `새 마인드맵` 상태로 시작합니다.
  - 마지막 YPmind 창이 닫힐 때(`active_ypmind_labels`가 비는 시점) Rust의 `ypimg` 인메모리 캐시를 회수합니다.
- **데이터 폴더 공유**: `Data -> Change Data Folder...` / `Reset to Default Folder` 실행 시 PMBOK JSON과 YPmind(`.env`, `ypimg/`, `.last_mindmap.json`) 경로가 동시에 전환되고 열린 창이 새로고침됩니다.

---

## 3. 디렉터리 구조

```text
YPmbok_PC/
├── .agents/                    # 프로젝트 규칙(.agents/rules/html.md) 및 Git 스킬(7종)
├── index.html                  # 홈 런처 (3x3)
├── index.json                  # 기본 런처 배치 순서 배열
├── *.html                      # PMBOK 정적 HTML 11종 + YPmind 엔트리(ypmind.html)
├── gantt-tailwind.css          # Gantt 전용 오프라인 CSS
├── mermaid.min.js              # 로컬 Mermaid 라이브러리
├── sortable.min.js             # 로컬 Sortable 라이브러리
├── tailwind-cdn.js             # 로컬 Tailwind 런타임
├── public/key-dialog.html      # Gemini API Key 입력 다이얼로그
├── scripts/build-desktop.mjs   # 통합 빌드 스크립트 (Vite + 정적 스테이징 + Cargo release)
├── src/                        # YPmind React/TypeScript 소스 및 단위 테스트
│   ├── App.tsx
│   ├── desktopBridge.ts
│   ├── components/
│   └── utils/
├── src-tauri/
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/default.json
│   ├── icons/
│   └── src/
│       ├── main.rs             # 실행 엔트리포인트
│       ├── lib.rs              # Tauri 창/메뉴/IPC/세션 초기화 스크립트
│       ├── api.rs              # 통합 Axum 라우터, 라우트별 Body 제한, 계측 미들웨어
│       ├── state.rs            # 공유 AppState, ypimg LRU 캐시, 단일 백그라운드 flusher
│       ├── dialogs.rs          # Windows 네이티브 폴더/저장 대화상자 및 탐색기 연동
│       ├── gemini.rs           # Gemini PDF 분석 및 노드 확장 (Bytes 무복제 전달)
│       ├── pdf_extract.rs      # 로컬 PDF FlateDecode 텍스트 추출 (8 MB 스트림 상한)
│       └── telemetry.rs        # 인메모리 계측, Win32 메모리/핸들 샘플러, 회전 JSONL 출력
└── release/
    └── YPmbok.exe              # 최종 단일 실행 파일 (기타 런타임 데이터는 .gitignore 제외)
```

---

## 4. 성능·메모리 누수 방지 및 계측(`telemetry.rs`)

### 반영된 주요 개선 사항
- **라우트별 Body 제한**: 전역 `300 MB` 제한을 제거하고 제어/조회 `1 MB`, JSON 저장/마인드맵/이미지 `50 MB`, PDF 분석 `120 MB`로 분리
- **`ypimg` LRU 캐시**: 메타데이터 인덱스와 Base64 캐시 분리(`16 MB` / `32`개 상한), 모든 YPmind 창 종료·데이터 폴더 변경 시 즉시 해제
- **단일 백그라운드 flusher**: 저장마다 30초 슬립 `tokio::spawn` 생성하던 구조를 `Notify` 기반 단일 태스크로 교체
- **마크다운 dirty 비교 지문**: 원문 문자열 중복 보관 대신 `(byte_len, fnv64)` 비교
- **PDF 메모리 상한**: `bytes::Bytes` 참조 공유로 `Vec<u8>` 복제 제거, `ZlibDecoder.take(8 MB)` 상한 적용
- **프론트엔드 상한**: Undo(`past`)/Redo(`future`) 대칭 `30`개 제한, `IMAGE_STORE` `32 MB` / `100`개 LRU 상한 및 `clearImageStore()` 제공
- **원자적 저장**: 임시 파일 작성 후 rename(`write_file_atomic_*`), 대용량 직렬화는 `spawn_blocking`으로 오프로드

### 계측 및 진단 엔드포인트
- `GET /api/telemetry/snapshot?recent=32` — 프로세스 메모리(`working_set`, `private_usage`, `peak`), 핸들 수, 캐시 점유량, 활성 창 수, 라우트별 고정 버킷 지연시간 히스토그램(p50/p95/max) 반환
- `POST /api/telemetry/export` 또는 메뉴 `View -> Export Telemetry Snapshot` — `<DATA_DIR>/logs/ypmbok_telemetry.jsonl` 수동 출력 (파일 로깅 기본 OFF, 회전 상한 `5 MB x 3 = 15 MB`)
- 링버퍼 상한 `256`건, 라우트 키 카디널리티 상한 `128`개

### 검증 결과 요약 (초기 통합 기준)
- `npm run lint` (`tsc --noEmit`): 오류 `0`건
- `npm test` (`src/utils/*.test.ts`): `55 / 55` 통과
- `cargo test --lib` (단위 + 500회 반복 소크 테스트): `12 / 12` 통과
  - `private_usage_bytes`: `2.68 MB -> 2.68 MB` (`+0.00 MB`)
  - `handle_count` 변화: `+0`
  - 주요 라우트 평균 지연시간: `0.00 ~ 1.05 ms` (p95 버킷 상한 `<= 5 ms`, 오류 `0`건)

---

## 5. 개발 및 빌드 명령

### 사전 요구 사항
- Node.js / npm
- Rust (`cargo`, MSVC Build Tools — Windows)
- WebView2 Runtime (Windows 10/11 기본 포함)

### 주요 스크립트

```powershell
# 의존성 설치
npm ci

# TypeScript 타입 검사
npm run lint

# 프론트엔드 단위 테스트
npm test

# Vite 프로덕션 빌드 (dist/ypmind.html + key-dialog.html)
npm run build

# Rust 단위/소크 테스트 (dist/가 존재해야 실행됨)
npm run test:rust

# 단일 실행 파일 빌드 -> release/YPmbok.exe (완료 후 임시 dist/ 자동 삭제)
npm run build:exe

# 임시 빌드 산출물 정리
npm run clean
```

> `scripts/build-desktop.mjs`는 Vite 빌드, PMBOK 정적 자산 스테이징, `cargo build --release --features custom-protocol`, `release/YPmbok.exe` 패키징을 한 번에 수행하며 임시 `dist/` 폴더를 자동으로 정리합니다.

---

## 6. 보안 및 배포 참고

- 런타임 사용자 데이터(`default*.json`, `default_*.js`, `.last_mindmap.json`, `calender_sticky.json`, `calendar_sticky.json`, `ypimg/`), 비밀 정보(`.env`, `.env.*`), 로그(`logs/`, `*.jsonl*`), WebView2 프로필(`YPmbok_Manager_Profile/`), 임시/빌드 파일은 `.gitignore`에서 제외되어 있습니다.
- `Gemini API Key`는 실행 파일과 동일 폴더의 `.env`에 저장되며 `.env.example`을 참고해 설정할 수 있습니다.
