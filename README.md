<p align="center">
  <img src="apps/desktop/build/appicon.png" width="64" height="64" alt="LLM Test Studio app icon">
</p>

<h1 align="center">LLM Test Studio</h1>

<p align="center">
  <strong>Open-source LLM API testing and benchmarking.</strong><br>
  Test OpenAI-compatible APIs, validate native OpenAI Responses and Anthropic Messages,
  and compare performance across AI gateways, model providers, and self-hosted endpoints.
</p>

<p align="center">
  <strong><a href="https://github.com/894x/llm-test-studio/releases/latest">Download for Windows or macOS</a></strong><br>
  <a href="#cli-examples">Go CLI</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="assets/readme/hero.svg" width="100%" alt="Reuse JSON test cases across model channels, then compare reports with token timing and SLA results">
</p>

`v0.2.5` adds two video gateway protocols, expands the built-in Wan 3.0 and Seedance 2.x test suites, and improves Quick Test and the report Case Matrix. [v0.2.5 release notes](doc/releases/v0.2.5.md)

## Desktop preview

[![LLM Test Studio desktop app showing the reusable API test case catalog and case revision details](doc/images/llm-test-studio-cases.png)](doc/images/llm-test-studio-cases.png)

<p align="center"><sub>The desktop case catalog shows the request, execution policy, and revision details for each test.</sub></p>

## What you can test

- **LLM API compatibility.** Validate request parameters, server-sent events (SSE), tool calls, structured output, multimodal inputs, token usage, and expected errors.
- **LLM load testing.** Run single requests, fixed concurrency, or open-loop requests per second. Measure end-to-end latency, time to first token (TTFT), time per output token (TPOT), throughput, and SLA failures.
- **AI gateway and provider comparison.** Run the same test plan for one logical model across channels, then compare 2–16 saved functional or performance reports against a baseline. Inspect request evidence or export the comparison.
- **Video generation API testing.** Test Seedance, Wan, and MiniMax video APIs with model-specific request cases, task polling, and expected parameter errors where covered.
- **LLM dataset evaluation.** Run local Inspect AI evaluations on datasets such as GSM8K, AIME, and MMLU-Pro. Read per-sample scores in the desktop app.

## Quick start

1. Download the Windows amd64 installer or macOS Universal DMG from [GitHub Releases](https://github.com/894x/llm-test-studio/releases/latest). ZIP packages are also available.
2. In the desktop app, open Quick Test. Choose a saved channel or enter your API endpoint, upstream model ID, protocol, and credentials.
3. Start with a connectivity or functional check. Open the run report to inspect assertion results and request evidence. Use a performance test when you need latency and throughput measurements.

Read the [release notes](https://github.com/894x/llm-test-studio/releases) for platform packages and upgrade requirements. Back up an existing workspace and check the [compatibility and data-upgrade policy](doc/compatibility-policy.md) before upgrading.

### CLI examples

From a source checkout, list the built-in OpenAI-compatible Chat test cases without calling a provider:

```bash
go run ./cmd/llm-test-studio audit list \
  --suite openai-chat \
  --cases-root data/cases \
  --format human
```

Run the non-streaming usage compatibility check against your gateway in Bash. Replace the example URL, model ID, and key with your own values. Add `--dry-run` to preview the request without sending it.

```bash
API_AUDIT_API_KEY='replace-me' go run ./cmd/llm-test-studio audit run \
  --suite openai-chat \
  --cases-root data/cases \
  --base-url https://gateway.example/v1 \
  --model kimi-k3 \
  --case must.usage_non_stream \
  --format human
```

Run a streaming load test with 100 requests and up to 10 concurrent requests:

```bash
LOADTEST_API_KEY='replace-me' \
LOADTEST_URL='https://gateway.example/v1/chat/completions' \
LOADTEST_MODEL='kimi-k3' \
go run ./cmd/llm-test-studio load run \
  --requests 100 \
  --concurrency 10 \
  --stream \
  --input-tokens 100 \
  --max-tokens 10 \
  --output load-result.json
```

For open-loop load, use `--rate` and `--duration` in place of `--requests` and `--concurrency`. `--request-file` accepts a JSON request body or a `case.json` file. In PowerShell, set credentials with `$env:API_AUDIT_API_KEY = 'replace-me'` or `$env:LOADTEST_API_KEY = 'replace-me'` before running the corresponding command. The load command takes the full endpoint URL.

## How tests and reports work

1. A **Case** defines a request, workflow, and assertions for each supported protocol. A **Suite** groups Cases for one protocol.
2. A **Plan** sets the execution order, inputs, load, timeouts, and SLA thresholds. Each channel maps a logical model to its upstream model ID.
3. A **Run** binds the target and credential, then freezes the selected Case revisions and execution settings in a snapshot. The **Report** records request observations and assertion outcomes, and supports export as JSON, standalone HTML, PNG, or PDF.

The desktop app and CLI share a Go runtime. Cases, Suites, and Plans are file-backed, run history and reports use local SQLite, and saved channel keys use the operating system credential store. Desktop test requests go to the configured endpoint. See [report comparison](doc/design/report-comparison.md) for how saved results, baselines, and differences are aligned.

## Built-in test case library

| API or model family | Where to start |
| --- | --- |
| **OpenAI-compatible Chat Completions** | [Chat cases](data/cases/openai-chat) cover streaming, tool calls, reasoning, multimodal inputs, usage, and error handling. |
| **OpenAI Responses and Anthropic Messages** | [Native text API guide](doc/design/multi-protocol-cases.md) explains supported protocols and how a shared Case ID can carry separate native requests and assertions. |
| **Kimi and GLM** | [Kimi K3 case catalog](data/cases/kimi-k3/README.md) and [GLM 5.3 API cases](doc/cases/glm-5.3/README.en.md) describe model-specific scenarios and coverage limits. |
| **Seedance, Wan, and MiniMax video** | Browse [Seedance cases](data/cases/seedance), [Wan video API cases](data/cases/wan-video/README.en.md), and [MiniMax H3 video API cases](data/cases/minimax-video/README.en.md). |

Select cases for the target's protocol and model. Automated runs use enabled automatic Cases. The catalog also includes manual scenarios and disabled templates.

## Frequently asked questions

### Can I test an OpenAI-compatible gateway with a custom Base URL?

Yes. Configure the gateway Base URL, the upstream model ID it accepts, and the API key. Use a connectivity check first, then run Chat Completions cases for the features your application calls, such as SSE streaming, tool calling, or token usage.

### How do I compare two providers serving the same model?

Map the same logical model to each provider's upstream model ID. Run the same Plan with matching inputs and load on both channels. Open the saved reports in the comparison view to check changed results and review the evidence for each case.

### Can I use the CLI for automated API regression checks?

Yes. Use `audit list` to discover cases, `audit run` for compatibility checks, and `load run` for load testing. Audit output supports human-readable, JSON, and JSONL formats. `audit run --dry-run` prepares requests without sending them. Cases with empty assertions produce observations only.

### Which platforms have downloads?

Desktop packages are available for Windows amd64 and macOS Universal (Intel and Apple Silicon). Linux amd64 and arm64 assets are remote runners. Check the [release assets](https://github.com/894x/llm-test-studio/releases/latest) for your version.

## Documentation

- [Dataset evaluation with Inspect AI](doc/benchmark-testing.md)
- [Functional and performance report comparison](doc/design/report-comparison.md)
- [Case formats and native protocol behavior](doc/design/multi-protocol-cases.md)
- [Workspace upgrades and downgrade requirements](doc/compatibility-policy.md)
- [Remote runner upgrades](doc/architecture/remote-runner-upgrade.md)
- [Release notes](https://github.com/894x/llm-test-studio/releases) and [unreleased changes](doc/releases/unreleased.md)
- [Contribution guide](CONTRIBUTING.md) and [AI documentation index](llms.txt)

## Build from source

### Desktop

Use Go 1.26.11, Node.js 24, pnpm 10.30.3, and Wails CLI v2.15.0. Run `wails version` and confirm it reports `v2.15.0` before building.

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.15.0
wails version

cd apps/desktop/frontend
pnpm install --frozen-lockfile
pnpm test
pnpm build

cd ..
wails build -nosyncgomod
```

Use `wails dev -nosyncgomod` for desktop development. The application creates its operational data under the operating system's user configuration directory.

### CLI

```bash
go build -o llm-test-studio ./cmd/llm-test-studio
./llm-test-studio doctor --format human
```

On Windows PowerShell, run the binary as `.\llm-test-studio.exe`.

### Verify a source checkout

```bash
go test ./... -count=1
go vet ./...

cd apps/desktop/frontend
pnpm test
pnpm build
```

Run `bash scripts/test_llm_benchmark.sh` from the repository root to verify the standalone load-engine fixture against its Go mock endpoint.

## Catalog and local data

<details>
<summary>File paths, protocol IDs, and runtime behavior</summary>

Built-in Cases, Suites, and performance Plans are embedded in release binaries. Desktop-authored files and catalog lock files are stored under `data/` beside the executable. CLI catalog commands default `--cases-root` to `data/cases` relative to the working directory.

| Data | Path |
| --- | --- |
| Cases | `data/cases/<group>/<case>/case.json` |
| Suites | `data/suites/<group>/<suite>/suite.json` |
| Model profile fixtures (source only) | `data/definitions/models/*.json` |
| User models | `data/models.json` |
| Channels and model mappings | `data/channels.json` |
| Built-in performance Plans (source, embedded) | `data/performanceplans/*.json` |
| User Plans | `data/plans/<id>.json` |

A user Case with the same identity overrides a built-in Case. Cases use schema 2 or 3 with protocol-keyed `definitions`. Suites use schema 1 with ordered Case references and input bindings. Runtime protocol IDs are `openai-chat`, `openai-responses`, `anthropic-messages`, `seedance`, `wan-video`, `minimax-video`, `openai-video`, and `video-generations`. The two gateway video protocols use `/v1/videos` and `/v1/video/generations`, respectively.

`audit run --seed 42 --inputs '{"prompt":"Hello"}'` accepts inputs declared by the selected Cases and otherwise uses their defaults when `--inputs` is omitted. `--all-cases` selects enabled automatic Cases. Waiting behavior is declared in `workflow.mode`. Run snapshots retain the resolved inputs, settings, and revisions used for execution.

Dataset evaluation uses a separate report reader and requires `uv` to prepare the pinned Python environment. Functional and performance report comparison uses saved run results. See the [dataset evaluation guide](doc/benchmark-testing.md) for setup and scoring.

</details>

## License

LLM Test Studio source code, built-in Case definitions, and project-owned media fixtures are available under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE), [third-party notices](THIRD_PARTY_NOTICES.md), and [case and media provenance](data/cases/PROVENANCE.md) for attribution and scope.
