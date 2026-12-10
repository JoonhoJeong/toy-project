<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 언어

모든 대화는 한글로 한다. 답변, 질문, 커밋 메시지, PR 문안까지 해당된다.

경로, 명령어, 식별자, 라이브러리 이름, 로그 인용은 원문을 유지한다.

# 디자인

- 화면을 만들거나 리뷰하는 작업은 `DESIGN.md`를 먼저 읽는다.

# 브라우저 검증

- 실행 중인 앱의 런타임 검증은 `next-dev-loop` 스킬(`/_next/mcp` + `agent-browser`)로 한다. 브라우저 확인을 요구하는 다른 스킬(`implement`, `build-prototype` 등)도 같은 도구를 쓴다.
- `agent-browser`를 세션에서 처음 쓰기 전에 `agent-browser skills get core`를 실행해 설치된 버전의 사용법을 읽고 따른다.
- Playwright(`e2e/*.spec.ts`, `bun run test:e2e`)는 반복 실행할 E2E 테스트 코드 전용이다. 런타임 검증을 Playwright 스크립트로 대신하지 않는다.

<!-- BEGIN:stack-context three -->
# three.js

- `three`를 쓰는 코드를 작성하거나 고치기 전에 공식 LLM 문서 https://threejs.org/docs/llms.txt 를 읽는다. 세부 API가 필요하면 https://threejs.org/docs/llms-full.txt 를 본다.
- 문서는 최신 릴리스 기준이다. `node_modules/three/package.json`의 설치 버전과 대조하고, 어긋나면 설치 버전의 타입(`@types/three`)과 소스를 따른다.
- 문서를 받지 못하면 받지 못했다고 밝히고, 기억에 의존해 최신 API라고 단정하지 않는다.
<!-- END:stack-context three -->
