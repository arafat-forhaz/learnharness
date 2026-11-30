import type { CoursePart } from '../types/course';

export const PARTS_6_TO_9: CoursePart[] = [
  {
    id: 'part-6',
    number: 6,
    title: 'Streaming Responses (SSE) & Responsive Terminal UX',
    subtitle:
      'Eliminate 20-second blank terminal waits. Parse Server-Sent Events in pure Go, reassemble fragmented tool-call JSON deltas, and handle Ctrl+C cleanly.',
    readTimeMinutes: 35,
    artifactBuilt: 'Streaming `StreamComplete` method on `provider.Client` + Ctrl+C signal cancellation',
    refactorFate: 'Upgrades Part 3’s blocking `Complete` method; becomes the primary interactive UX of `anvil`.',
    goConcepts: ['bufio.Scanner', 'streaming io.Reader', 'callback closures (onDelta)', 'signal.NotifyContext', 'os.Interrupt'],
    agentConcepts: ['Server-Sent Events (SSE)', 'Incremental tool-call delta reassembly', 'Graceful stream interruption'],
    sections: [
      {
        id: 'how-sse-works',
        title: '6.1 How Server-Sent Events (SSE) actually cross the wire',
        blocks: [
          {
            type: 'prose',
            text: 'When you add `"stream": true` to an OpenAI or Anthropic request, the server keeps the HTTP response open and writes tiny `data: {...}` lines as tokens are generated, separated by blank lines:',
          },
          {
            type: 'code',
            language: 'text',
            filename: 'sse_stream_wire.txt',
            caption: 'Raw HTTP response stream for text and incremental tool-call fragments.',
            code: `data: {"choices":[{"delta":{"content":"Let me "}}]}

data: {"choices":[{"delta":{"content":"check main.go."}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":""}}]}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"path\\":\\""}}]}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"main.go\\"}"}}]}}]}

data: [DONE]`,
          },
          {
            type: 'prose',
            text: 'Notice something critical in lines 5–9 above: **the model does not wait until a full JSON argument object is valid before streaming it**. It streams `"{\\"path\\":\\""` in one chunk and `"main.go\\"}"` in the next! You MUST accumulate those fragments by `index` and only parse/execute the tool once `[DONE]` (or `stop_reason`) arrives.',
          },
        ],
      },
      {
        id: 'bufio-scanner-sse',
        title: '6.2 Parsing SSE streams with `bufio.Scanner`',
        blocks: [
          {
            type: 'prose',
            text: 'Go’s `bufio.Scanner` reads `resp.Body` line-by-line as bytes arrive over TCP—zero third-party SSE library needed. Just remember to raise `scanner.Buffer` above its default 64 KB cap in case a single chunk carries a huge tool payload:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/sse_snippet.go',
            caption: 'Reading data: lines incrementally and checking scanner.Err() after the loop.',
            code: `scanner := bufio.NewScanner(resp.Body)
scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024) // Up to 4 MB per line

for scanner.Scan() {
    line := scanner.Text()
    if !strings.HasPrefix(line, "data:") {
        continue // Ignore empty separator lines and "event:" lines or parse event: if needed
    }
    payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
    if payload == "[DONE]" {
        break
    }
    // Unmarshal chunk, invoke onDelta(text), or append tool_call argument fragments
}
if err := scanner.Err(); err != nil {
    return Response{}, fmt.Errorf("read stream: %w", err)
}`,
          },
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Graceful Ctrl+C with `signal.NotifyContext`',
            body: [
              'If a model goes off track or a shell command hangs, pressing `Ctrl+C` should cancel the active HTTP stream or child process immediately rather than waiting 60 seconds.',
              'Wrapping your root context in `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)` propagates cancellation automatically into `http.NewRequestWithContext` AND `exec.CommandContext`!',
            ],
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-6-1',
        number: '6.1',
        title: 'Build a Reusable SSE Line Scanner Helper',
        artifact: 'internal/provider/sse.go',
        goal: 'Write a clean SSE reader helper `ReadSSE(ctx context.Context, r io.Reader, onEvent func(event, data string) error) error` handling multi-line `data:` blocks and `event:` headers (needed by Anthropic & Gemini SSE).',
        requirements: [
          'Capture `event:` lines and accumulate `data:` lines until a blank line dispatches `onEvent(event, data)`.',
          'Handle `[DONE]` cleanly and raise `scanner.Buffer` max token size to 4 MB.',
          'Check `ctx.Err()` on each iteration so cancellation stops reading promptly.',
        ],
        edgeCases: [
          'Stream ends immediately after the final `data:` line without a trailing blank line—flush the last buffered event on EOF.',
          'Ignore SSE comment lines starting with `:` (e.g. `: keep-alive` proxies send).',
        ],
        verifyCommand: 'go test -v ./internal/provider/...',
        hints: [
          'OpenAI uses only `data:` lines, whereas Anthropic sends `event: content_block_delta` followed by `data: {...}`. Capturing both `event` and `data` makes `ReadSSE` work for every provider.',
        ],
      },
      {
        id: 'ex-6-2',
        number: '6.2',
        title: 'Stream Text & Reassemble Tool-Call Deltas',
        artifact: 'StreamComplete on OpenAI & Anthropic adapters',
        goal: 'Extend `provider.Client` (or add a `Streamer` interface) so `StreamComplete(ctx, req, onDelta func(string))` prints assistant text live while buffering fragmented `ToolCall` arguments by index.',
        requirements: [
          'Keep `Complete` working (or implement `Complete` by calling `StreamComplete` with a no-op callback—a classic simplification!).',
          'Accumulate `ToolCall` fragments in a `map[int]*toolBuilder` keyed by `index`, preserving original order when building the final `[]ToolCall`.',
          'Accumulate `Usage` when sent in the final SSE chunk (`stream_options: {"include_usage": true}` for OpenAI).',
        ],
        edgeCases: [
          'Two parallel tool calls streamed interleaved at `index: 0` and `index: 1` must not mix their JSON argument strings.',
        ],
        verifyCommand: 'go test -race -v ./internal/provider/...',
        hints: [
          'Use `strings.Builder` inside each `toolBuilder` to accumulate argument string chunks efficiently.',
        ],
      },
      {
        id: 'ex-6-3',
        number: '6.3',
        title: 'Wire `signal.NotifyContext` into `anvil`',
        artifact: 'Graceful interrupt handling in main.go & loop.go',
        goal: 'Ensure pressing `Ctrl+C` mid-stream or mid-shell-command cleanly aborts the in-flight request, resets terminal output with a newline, and exits gracefully.',
        requirements: [
          'Use `signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)` in `main.go` and `defer stop()`.',
          'Pass `onDelta` to `StreamComplete` in `agent.Run` so text streams to `os.Stdout` immediately, followed by a newline when the turn ends.',
          'Print a clear `"interrupted by user"` message on `errors.Is(err, context.Canceled)`.',
        ],
        edgeCases: [
          'Ensure if the model streams partial prose AND a tool call in the same turn, you print a newline before logging `[step N] tool_name(...)` to stderr.',
        ],
        verifyCommand: 'go run . -dir . -prompt "Explain how internal/agent/loop.go works"',
        hints: [
          'Call `os.Stdout.WriteString(delta)` without extra buffering so partial words appear instantly.',
        ],
      },
    ],
  },
  {
    id: 'part-7',
    number: 7,
    title: 'Context Windows, Token Budgets & Compaction',
    subtitle:
      'Prevent long coding sessions from overflowing context limits or breaking API invariants. Build head-tail truncation, invariant-safe pruning, and session persistence.',
    readTimeMinutes: 35,
    artifactBuilt: '`internal/contextmgr` budget tracker, smart output truncation, compactor, and JSONL session save/resume',
    refactorFate: 'Plugs directly into `internal/agent/loop.go` to protect long multi-file coding runs.',
    goConcepts: ['slice trimming & cloning', 'head/tail string slicing', 'JSONL (line-delimited JSON)', 'token estimation heuristics'],
    agentConcepts: ['Context window exhaustion', 'Tool-pair invariants', 'Conversation compaction', 'Session persistence'],
    sections: [
      {
        id: 'why-sessions-blow-up',
        title: '7.1 Why coding agents get stupider (or crash) after 15 turns',
        blocks: [
          {
            type: 'prose',
            text: 'In a coding harness, 80% of tokens are not your prompt—they are **tool outputs**. One careless `grep_search` or reading a minified JSON file can dump 40,000 tokens into `history` in a single step, blowing past the model’s context limit or degrading reasoning quality.',
          },
          {
            type: 'prose',
            text: 'You need three layers of defense:',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              {
                title: 'Layer 1 — Tool Output Truncation',
                body: 'Cap every tool output *before* it enters `history`. Keep the **head** (first N lines) and **tail** (last M lines, where test failures and stack traces usually live!), inserting a marker explaining how many lines were omitted.',
              },
              {
                title: 'Layer 2 — Pair-Safe History Compaction',
                body: 'When estimated tokens cross ~75% of the model’s context budget, compact older turns into a concise summary while keeping the system prompt and recent turns intact.',
              },
              {
                title: 'Layer 3 — Session Persistence (JSONL)',
                body: 'Write every turn as one JSON line to `.anvil/sessions/<id>.jsonl` so you can resume interrupted tasks with `-resume <id>`.',
              },
            ],
          },
        ],
      },
      {
        id: 'tool-pair-invariant',
        title: '7.2 The fatal mistake when trimming message history',
        blocks: [
          {
            type: 'callout',
            kind: 'pitfall',
            title: 'Never Orphan a `tool_result` from Its `tool_call`!',
            body: [
              'Suppose you naively slice `history = history[len(history)-6:]` to shrink context. If index `-6` happens to land on a `RoleTool` message whose parent `RoleAssistant` message (carrying `ToolCalls`) was at index `-7`, **OpenAI, Anthropic, and Gemini will all reject the request with HTTP 400**!',
              'An `assistant` message with `ToolCalls` and all its immediately following `RoleTool` responses form an **atomic group**. When pruning or compacting old turns, always advance the cut boundary to the next `RoleUser` turn or complete atomic group.',
            ],
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/contextmgr/prune_snippet.go',
            caption: 'Grouping turns atomically before dropping or summarizing older messages.',
            code: `// Group messages so an AssistantToolCall + its RoleTool replies stay glued together
type TurnGroup []provider.Message

func EstimateTokens(msgs []provider.Message) int {
    chars := 0
    for _, m := range msgs {
        chars += len(m.Text)
        for _, tc := range m.ToolCalls {
            chars += len(tc.Name) + len(tc.Args)
        }
    }
    return chars / 4 // Fast ~4 chars/token English+code heuristic
}`,
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-7-1',
        number: '7.1',
        title: 'Implement Head-Tail Line-Aware Output Truncation',
        artifact: 'internal/contextmgr/truncate.go',
        goal: 'Write `TruncateOutput(text string, maxLines, maxBytes int) string` that preserves the top and bottom of large outputs and reports how much was dropped.',
        requirements: [
          'If `text` fits within `maxLines` and `maxBytes`, return it unchanged.',
          'Otherwise keep the first `maxLines/2` lines and last `maxLines/2` lines with `\\n... [truncated X lines / Y bytes] ...\\n` in the middle.',
          'Wire this into `Registry.Execute` so *every* tool automatically respects a safe budget (e.g. 200 lines / 12 KB).',
        ],
        edgeCases: [
          'Single-line 50 KB minified JS file (`maxLines` is 1, but `maxBytes` triggers)—slice head/tail bytes safely without splitting mid-UTF-8 rune (`utf8.RuneStart`).',
        ],
        verifyCommand: 'go test -v ./internal/contextmgr/...',
        hints: [
          'Remember that `go test` failure summaries appear at the **bottom** of stdout, while compiler errors often appear at the **top**. Head+tail keeps both visible!',
        ],
      },
      {
        id: 'ex-7-2',
        number: '7.2',
        title: 'Build Turn-Pair Safe History Compaction',
        artifact: 'internal/contextmgr/compact.go',
        goal: 'Implement `Compact(ctx, client, model, msgs, maxBudgetTokens)` that triggers when `EstimateTokens(msgs) > int(0.75 * float64(maxBudgetTokens))`, summarizes older atomic turn groups using `client.Complete`, and keeps the newest turns untouched.',
        requirements: [
          'Partition `msgs` into atomic groups so no `RoleAssistant` tool call is ever separated from its `RoleTool` results.',
          'Always preserve at least the most recent N groups (e.g. last 4 groups) verbatim.',
          'Replace older groups with a single synthetic `RoleUser` summary block (`[Prior conversation summary]\\n...`).',
        ],
        edgeCases: [
          'Test with a synthetic 10-turn history containing parallel tool calls; assert that after compaction, every `RoleTool` message in the output still has a matching preceding `ToolCall.ID`.',
        ],
        verifyCommand: 'go test -v ./internal/contextmgr/...',
        hints: [
          'If the conversation only has 1 giant recent group, compaction shouldn’t drop the active task; rely on Layer 1 truncation and warn if still over budget.',
        ],
      },
      {
        id: 'ex-7-3',
        number: '7.3',
        title: 'Add JSONL Session Save & `-resume` Support',
        artifact: 'internal/contextmgr/session.go',
        goal: 'Persist conversation turns incrementally to `.anvil/sessions/<timestamp>.jsonl` and allow continuing any prior session via `-resume <session-id>` and a follow-up `-prompt`.',
        requirements: [
          'Encode one `provider.Message` per line using `json.NewEncoder(file).Encode(msg)`.',
          'Add `-session` / `-resume` flag in `main.go` to reload history from disk before entering `agent.Run`.',
          'Ensure `.anvil/` stays inside the workspace (or `~/.anvil/sessions`) and does not pollute `git status` unexpectedly (warn or use user cache dir option).',
        ],
        edgeCases: [
          'Handle empty lines or trailing partial line if a process crashed mid-write.',
        ],
        verifyCommand: 'go test -v ./internal/contextmgr/...',
        hints: [
          'JSONL (one JSON object per line) is crash-resistant: appending a line does not require rewriting the entire file.',
        ],
      },
    ],
  },
  {
    id: 'part-8',
    number: 8,
    title: 'Project Awareness, `AGENTS.md` & Prompt Craft',
    subtitle:
      'Turn a generic tool loop into a sharp coding harness: inject a `.gitignore`-aware repo map, load repo `AGENTS.md` rules, embed prompts with `//go:embed`, and preview unified diffs.',
    readTimeMinutes: 30,
    artifactBuilt: '`internal/prompt` embedded prompt templates + repo map + `AGENTS.md` loader + pre-edit diff preview',
    refactorFate: 'Finalizes the intelligence & developer UX layer of `anvil`.',
    goConcepts: ['//go:embed directive', 'embed.FS', 'filepath.WalkDir & .gitignore matching', 'line diff rendering'],
    agentConcepts: ['Repo map injection', 'Repository instruction files (AGENTS.md)', 'Verification-first system prompts'],
    sections: [
      {
        id: 'why-prompts-matter',
        title: '8.1 What separates a mediocre harness from a great one',
        blocks: [
          {
            type: 'prose',
            text: 'Two harnesses running the *exact same model* and *exact same tools* can have wildly different solve rates. Why? **Upfront orientation and behavioral discipline** in the system prompt.',
          },
          {
            type: 'prose',
            text: 'If you drop an agent cold into a 200-file repository, it wastes 3–4 turns just running `list_files` to figure out the stack. If instead your harness automatically injects a compact **repo map** (top ~80 file paths), detects `go.mod` / `package.json`, and loads any `AGENTS.md` file in the project root, the agent starts turn 1 already oriented.',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/prompt/system.go',
            caption: 'Baking default system prompts directly into the compiled Go binary using //go:embed.',
            code: `package prompt

import _ "embed"

//go:embed system_base.txt
var baseSystemPrompt string

// BuildSystemPrompt combines the embedded harness rules, optional AGENTS.md,
// and a compact workspace file tree so turn 1 starts with full orientation.
func BuildSystemPrompt(repoRoot string) (string, error) {
    // 1. Start with baseSystemPrompt (inspect before editing, verify with tests)
    // 2. Check for AGENTS.md in repoRoot; append if present
    // 3. Append compact repo file tree (skipping .git and .gitignore patterns)
    return assembled, nil
}`,
          },
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Why `//go:embed` Rocks for CLI Tools',
            body: [
              'Remember `import _ "embed"`—that blank import enables the `//go:embed filename` compiler directive. At build time, Go copies `system_base.txt` straight into your executable binary.',
              'Your final `anvil` binary remains a **single file** you can copy to `/usr/local/bin/anvil` with no external template folders to lose!',
            ],
          },
        ],
      },
      {
        id: 'diff-preview',
        title: '8.2 Showing human-readable diffs before `edit_file` writes',
        blocks: [
          {
            type: 'prose',
            text: 'In Part 5, our `[y/N]` prompt asked `"Allow edit_file on parser.go? [y/N]"`. Asking a developer to approve an edit without seeing *what* changes is bad UX. Computing a small context diff between `old_str` and `new_str` (prefixing removed lines with `-` and added lines with `+`) makes approval immediate and trustworthy.',
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-8-1',
        number: '8.1',
        title: 'Build a `.gitignore`-Aware Repo Map Generator',
        artifact: 'internal/prompt/repomap.go',
        goal: 'Write `BuildRepoMap(root string, maxFiles int) (string, error)` that walks `root`, skips `.git` plus simple patterns read from `.gitignore` (directory names, `*.ext`, exact filenames), and formats a compact file list.',
        requirements: [
          'Always ignore `.git`, `node_modules`, `dist`, and `vendor` by default, plus lines parsed from `.gitignore` (ignoring `#` comments and blank lines).',
          'Cap at `maxFiles` (e.g. 120) with `"... (N more files)"` if larger.',
          'Use `filepath.Match` for glob patterns like `*.log`.',
        ],
        edgeCases: [
          'Works cleanly in a repo with no `.gitignore` at all.',
          'Returns sorted deterministic paths.',
        ],
        verifyCommand: 'go test -v ./internal/prompt/...',
        hints: [
          'In Go’s `filepath.WalkDir`, returning `filepath.SkipDir` on ignored directories avoids descending into thousands of dependency files.',
        ],
      },
      {
        id: 'ex-8-2',
        number: '8.2',
        title: 'Embed `system_base.txt` & Load `AGENTS.md`',
        artifact: 'internal/prompt/system_base.txt & builder.go',
        goal: 'Write a crisp system prompt embedded via `//go:embed` that teaches verification discipline (read before editing, make minimal diffs, run tests after changes), and automatically load `AGENTS.md` if present in `workspaceRoot`.',
        requirements: [
          'Embed `system_base.txt` using `//go:embed`.',
          'Read `AGENTS.md` safely (cap at e.g. 8 KB) and wrap it in a clear `<project_instructions>` section.',
          'Include current OS (`runtime.GOOS`) and workspace root name so shell commands match the user’s platform.',
        ],
        edgeCases: [
          'Do not fail if `AGENTS.md` does not exist (`errors.Is(err, os.ErrNotExist)`).',
        ],
        verifyCommand: 'go test -v ./internal/prompt/...',
        hints: [
          'Keep `system_base.txt` concise (under ~40 lines). Overly long system prompts waste tokens on every single loop turn and dilute key rules.',
        ],
      },
      {
        id: 'ex-8-3',
        number: '8.3',
        title: 'Render Unified Diff Previews in the Approval Gate',
        artifact: 'internal/sandbox/diff.go',
        goal: 'Before asking `[y/N]` for `edit_file`, print a clean `-old` / `+new` diff block to `os.Stderr` so the user can review the exact change.',
        requirements: [
          'Format removed lines with `- ` and added lines with `+ `, plus the target filename header.',
          'Optionally colorize `-` (red) and `+` (green) only when `os.Stderr` is a terminal (`ModeCharDevice`), keeping piped logs clean.',
        ],
        edgeCases: [
          'Handle multi-line `old_str` and `new_str` cleanly, including additions (empty `old_str` in `write_file`) or deletions (empty `new_str`).',
        ],
        verifyCommand: 'go test -v ./internal/sandbox/...',
        hints: [
          'Because `edit_file` already gives you the exact `old_str` and `new_str` strings, you do not even need a complex Myers diff algorithm to show a crystal-clear preview!',
        ],
      },
    ],
  },
  {
    id: 'part-9',
    number: 9,
    title: 'Deterministic Verification, Replay Mocks & Production Binary',
    subtitle:
      'Test a nondeterministic agent harness deterministically without spending API credits, add `--trace` JSONL debugging logs, and compile your standalone `anvil` binary.',
    readTimeMinutes: 30,
    artifactBuilt: '`ScriptedProvider` behavioral test suite + `--trace` logger + compiled standalone `anvil` binary',
    refactorFate: 'Completes the full production-grade, model-agnostic coding harness.',
    goConcepts: ['interface-driven mock testing', 't.TempDir() isolation', 'structured JSONL tracing', 'go build -ldflags'],
    agentConcepts: ['Deterministic replay testing', 'Self-correction loop verification', 'Observability & trace logs'],
    sections: [
      {
        id: 'testing-nondeterministic-agents',
        title: '9.1 How do you test an agent harness without burning tokens?',
        blocks: [
          {
            type: 'prose',
            text: 'Because we designed `internal/agent` around the `provider.Client` interface back in Part 3, testing the entire harness—tool registry, path sandbox, edit tool, shell runner, compaction, and loop termination—requires **zero network calls**.',
          },
          {
            type: 'prose',
            text: 'You simply implement a `ScriptedProvider` in your test file that returns a pre-recorded slice of `provider.Response` turns, and also records every `provider.Request` it received so your test can assert what observations the harness fed back!',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/loop_test.go',
            caption: 'ScriptedProvider replays deterministic multi-step coding scenarios in milliseconds.',
            code: `type ScriptedProvider struct {
    Turns    []provider.Response
    Recorded []provider.Request
    idx      int
}

func (s *ScriptedProvider) Complete(ctx context.Context, req provider.Request) (provider.Response, error) {
    s.Recorded = append(s.Recorded, req)
    if s.idx >= len(s.Turns) {
        return provider.Response{}, fmt.Errorf("unexpected turn %d", s.idx)
    }
    resp := s.Turns[s.idx]
    s.idx++
    return resp, nil
}`,
          },
        ],
      },
      {
        id: 'trace-logging-and-shipping',
        title: '9.2 `--trace` observability & building the static binary',
        blocks: [
          {
            type: 'prose',
            text: 'When an agent does something surprising in a real repo, guessing why is frustrating. Adding a `--trace trace.jsonl` flag that logs each step, latency, token usage, tool name, and truncated observation lets you inspect the exact sequence afterward.',
          },
          {
            type: 'code',
            language: 'bash',
            caption: 'Compile a stripped, standalone binary with embedded version metadata.',
            code: `go build -ldflags="-s -w -X main.version=1.0.0" -o anvil .
./anvil -version`,
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-9-1',
        number: '9.1',
        title: 'Build `ScriptedProvider` & End-to-End Self-Correction Test',
        artifact: 'internal/agent/e2e_test.go',
        goal: 'Create a temporary Go project in `t.TempDir()` containing a deliberate compile bug, and run the real `agent.Run` loop with a `ScriptedProvider` simulating a 4-turn fix-and-verify cycle.',
        requirements: [
          'Turn 1: `ScriptedProvider` requests `read_file("math.go")`.',
          'Turn 2: requests `run_command("go test ./...")` (fails with real compiler error!).',
          'Turn 3: requests `edit_file` fixing the bug, then `run_command("go test ./...")` (passes!).',
          'Turn 4: returns final text; assert `Recorded` requests contain the real `exit_code: 0` output and the file on disk actually compiles.',
        ],
        edgeCases: [
          'Also test a `maxSteps` exhaustion scenario and a path-traversal attempt (`read_file("../../etc/passwd")`) verifying the harness returns the sandbox error to the model without reading disk.',
        ],
        verifyCommand: 'go test -race -v ./...',
        hints: [
          'Note that running `go test` inside `t.TempDir()` creates a real temporary Go module if you write a tiny `go.mod` + `math.go` + `math_test.go` inside `t.TempDir()`!',
        ],
      },
      {
        id: 'ex-9-2',
        number: '9.2',
        title: 'Add `--trace` JSONL Transcript Logging',
        artifact: 'internal/agent/trace.go',
        goal: 'Add an optional `-trace <file.jsonl>` flag recording every step’s timestamp, provider latency in ms, tool calls, and token usage.',
        requirements: [
          'Define a `TraceEvent` struct (`Step`, `Kind`, `DurationMs`, `ToolName`, `Usage`, `Error`).',
          'Write events incrementally without buffering the whole run in RAM.',
          'Verify `-trace ""` (disabled) has zero overhead.',
        ],
        edgeCases: [
          'Ensure file handle is closed cleanly via `defer` even when the loop exits early on error or `Ctrl+C`.',
        ],
        verifyCommand: 'go test -v ./internal/agent/...',
        hints: [
          'Measure `start := time.Now()` before `Complete` / `Execute` and compute `time.Since(start).Milliseconds()`.',
        ],
      },
      {
        id: 'ex-9-3',
        number: '9.3',
        title: 'Compile & Run `anvil` Against a Real Coding Task',
        artifact: 'Standalone `anvil` binary',
        goal: 'Compile `anvil` with `go build`, verify `go.mod` still has zero external dependencies, and test your finished harness with at least two different model providers on a real bug-fix task.',
        requirements: [
          'Confirm `go list -m all` lists only `example.com/anvil`.',
          'Confirm `go test -race ./...` passes across all packages.',
          'Run `anvil` against a small scratch repo using two different `-provider` configurations (e.g. local Ollama + a cloud API, or OpenAI + Anthropic/Gemini) to verify model-agnostic execution.',
        ],
        edgeCases: [
          'Test `-approve ask` declining one edit (`n`) and confirming the agent recovers gracefully.',
        ],
        verifyCommand: 'go test -race ./... && go build -ldflags="-s -w" -o anvil . && ./anvil -version',
        hints: [
          'Congratulations—you now understand every layer inside modern AI coding agents, built cleanly from first principles in pure Go!',
        ],
      },
    ],
  },
];
