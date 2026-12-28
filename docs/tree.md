# onebusaway-mcp-server - Directory Structure

Generated on: 2026-12-28 14:09:12

```text
onebusaway-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   ├── 0.4.x/
│   ├── 0.5.x/
│   ├── 0.6.x/
│   ├── 0.7.x/
│   └── template.md
├── docs/
│   ├── design.md
│   └── idea.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── release-github.ts
│   ├── split-changelog.ts
│   └── tree.ts
├── skills/
│   └── onebusaway-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   ├── resources/
│   │   │   └── definitions/
│   │   │       ├── route.resource.ts
│   │   │       └── stop.resource.ts
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── find-routes.tool.ts
│   │       │   ├── find-stops.tool.ts
│   │       │   ├── get-alert.tool.ts
│   │       │   ├── get-arrivals.tool.ts
│   │       │   ├── get-block.tool.ts
│   │       │   ├── get-route.tool.ts
│   │       │   ├── get-schedule-for-route.tool.ts
│   │       │   ├── get-schedule-for-stop.tool.ts
│   │       │   ├── get-stop-context.tool.ts
│   │       │   ├── get-stop.tool.ts
│   │       │   ├── get-trip.tool.ts
│   │       │   ├── get-vehicles.tool.ts
│   │       │   ├── list-agencies.tool.ts
│   │       │   ├── list-alerts.tool.ts
│   │       │   ├── list-routes-for-agency.tool.ts
│   │       │   ├── search-routes.tool.ts
│   │       │   └── search-stops.tool.ts
│   │       ├── alert-shared.ts
│   │       ├── arrivals-shared.ts
│   │       ├── fold-route-name.ts
│   │       ├── format-helpers.ts
│   │       ├── page-by-id.ts
│   │       ├── read-limits.ts
│   │       ├── schedule-selection.ts
│   │       ├── stop-shared.ts
│   │       └── telemetry.ts
│   ├── services/
│   │   └── onebusaway/
│   │       ├── alert-feed.ts
│   │       ├── decode-alert-feed.ts
│   │       ├── identifier.ts
│   │       ├── invalid-upstream-request.ts
│   │       ├── onebusaway-service.ts
│   │       ├── route-schedule.ts
│   │       ├── route-stops.ts
│   │       ├── timetable-response.ts
│   │       └── types.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── fixtures/
│   │   ├── arrivals-and-departures-1_570.json
│   │   ├── load-fixture.helper.ts
│   │   ├── onebusaway-replay.ts
│   │   └── situation-1_94915.json
│   ├── prompts/
│   ├── resources/
│   │   └── onebusaway.resource.test.ts
│   ├── scripts/
│   │   └── clean-mcpb.test.ts
│   ├── services/
│   │   └── onebusaway/
│   │       ├── alert-feed.test.ts
│   │       ├── identifier.test.ts
│   │       ├── onebusaway-service-mapping.test.ts
│   │       ├── onebusaway-service.test.ts
│   │       ├── pending-reads.test.ts
│   │       ├── schedule-selection.test.ts
│   │       └── upstream-error-classification.test.ts
│   ├── tools/
│   │   ├── agencies.tool.test.ts
│   │   ├── alert-references.tool.test.ts
│   │   ├── alerts-and-blocks.tool.test.ts
│   │   ├── arrivals.tool.test.ts
│   │   ├── discovery.tool.test.ts
│   │   ├── edge-cases.tool.test.ts
│   │   ├── error-contracts.tool.test.ts
│   │   ├── fold-route-name.test.ts
│   │   ├── format-parity.helper.ts
│   │   ├── input-validation.tool.test.ts
│   │   ├── list-alerts.tool.test.ts
│   │   ├── markdown.tool.test.ts
│   │   ├── page-by-id.test.ts
│   │   ├── read-markdown.mjs
│   │   ├── route-stops.tool.test.ts
│   │   ├── routes.tool.test.ts
│   │   ├── schedules.tool.test.ts
│   │   ├── security.tool.test.ts
│   │   ├── stop-context.tool.test.ts
│   │   ├── stops.tool.test.ts
│   │   ├── telemetry.tool.test.ts
│   │   ├── tool-context.helper.ts
│   │   ├── trip.tool.test.ts
│   │   └── vehicles.tool.test.ts
│   └── index.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
