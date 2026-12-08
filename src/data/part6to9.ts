import type { CoursePart } from '../types/course';

export const PARTS_6_TO_9: CoursePart[] = [
  {
    id: 'part-6',
    number: 6,
    title: 'Streaming Responses (SSE) & Responsive Terminal UX',
    subtitle:
      'Eliminate 20-second blank terminal waits. Parse Server-Sent Events in pure Go, reassemble fragmented tool-call JSON deltas, and handle Ctrl+C cleanly.',
    readTimeMinutes: 45,
    artifactBuilt: 'Streaming `StreamComplete` method on `provider.Client` + Ctrl+C signal cancellation',
    refactorFate: 'Upgrades Part 3’s blocking `Complete` method; becomes the primary interactive UX of `anvil`.',
    goConcepts: ['bufio.Scanner', 'streaming io.Reader', 'strings.Builder & map[int]', 'signal.NotifyContext', 'os.Interrupt & context.Canceled'],
    agentConcepts: ['Server-Sent Events (SSE)', 'Incremental tool-call delta reassembly', 'Graceful stream interruption'],
    sections: [
      {
        id: 'how-sse-works',
        title: '6.1 How Server-Sent Events (SSE) actually cross the wire',
        blocks: [
          {
            type: 'prose',
            text: 'When you add `"stream": true` to an OpenAI or Anthropic request, the server keeps the HTTP response open and writes tiny event blocks separated by blank lines (`\\n\\n`). Compare OpenAI’s format against Anthropic’s named-event format:',
          },
          {
            type: 'code',
            language: 'text',
            filename: 'sse_stream_wire.txt',
            caption: 'OpenAI sends data-only SSE lines; tool arguments arrive split across multiple chunks.',
            code: `data: {"choices":[{"delta":{"content":"Let me "}}]}

data: {"choices":[{"delta":{"content":"check main.go."}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":""}}]}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"path\\":\\""}}]}}]}

data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"main.go\\"}"}}]}}]}

data: [DONE]`,
          },
          {
            type: 'code',
            language: 'text',
            filename: 'anthropic_sse_wire.txt',
            caption: 'Anthropic pairs an event: header with each data: line.',
            code: `event: content_block_start
data: {"index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"read_file","input":{}}}

event: content_block_delta
data: {"index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"main.go\\"}"}}

event: message_delta
data: {"delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":18}}`,
          },
          {
            type: 'prose',
            text: 'Notice something critical in both streams: **the model does not wait until a full JSON argument object is valid before streaming it**. It streams `"{\\"path\\":\\""` in one chunk and `"main.go\\"}"` in the next! You MUST accumulate those fragments by `index` and only parse/execute the tool once the stream finishes.',
          },
        ],
      },
      {
        id: 'bufio-scanner-sse',
        title: '6.2 Writing a reusable `ReadSSE` scanner in pure Go',
        blocks: [
          {
            type: 'prose',
            text: 'Go’s `bufio.Scanner` reads `resp.Body` line-by-line as bytes arrive over TCP—zero third-party SSE library needed. For **Exercise 6.1**, an SSE event ends at an empty line (or EOF). Notice how capturing `event:` and joining `data:` lines handles OpenAI, Anthropic, and Gemini (`?alt=sse`) with one helper:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/sse_snippet.go',
            caption: 'Reusable SSE line scanner supporting event: headers, multi-line data:, comments, and EOF flush.',
            code: `func ReadSSE(ctx context.Context, r io.Reader, onEvent func(event, data string) error) error {
    scanner := bufio.NewScanner(r)
    // Raise max line size from 64 KB to 4 MB for large tool chunks
    scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)

    var eventName string
    var dataLines []string

    flush := func() error {
        if len(dataLines) == 0 {
            eventName = ""
            return nil
        }
        err := onEvent(eventName, strings.Join(dataLines, "\\n"))
        eventName = ""
        dataLines = dataLines[:0] // Reuse backing slice capacity
        return err
    }

    for scanner.Scan() {
        if err := ctx.Err(); err != nil {
            return err
        }
        line := strings.TrimRight(scanner.Text(), "\\r")
        if line == "" {
            if err := flush(); err != nil {
                return err
            }
            continue
        }
        if strings.HasPrefix(line, ":") {
            continue // SSE comment / keep-alive ping
        }
        if rest, ok := strings.CutPrefix(line, "event:"); ok {
            eventName = strings.TrimSpace(rest)
        } else if rest, ok := strings.CutPrefix(line, "data:"); ok {
            dataLines = append(dataLines, strings.TrimSpace(rest))
        }
    }
    if err := scanner.Err(); err != nil {
        return fmt.Errorf("read sse stream: %w", err)
    }
    return flush() // Flush final event if stream closed without trailing blank line
}`,
          },
        ],
      },
      {
        id: 'tool-delta-reassembly',
        title: '6.3 Reassembling interleaved tool calls & graceful `Ctrl+C`',
        blocks: [
          {
            type: 'prose',
            text: 'For **Exercise 6.2**, a model might stream two parallel tool calls at once (`index: 0` and `index: 1`) interleaved across chunks. Keep a `map[int]*toolBuilder` keyed by `index`, append each argument fragment to a `strings.Builder`, and sort the keys at the end so tool execution order stays intact:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/delta_builder_snippet.go',
            caption: 'Accumulating streamed tool-call fragments safely by index.',
            code: `type toolBuilder struct {
    id   string
    name string
    args strings.Builder
}

builders := make(map[int]*toolBuilder)

// Inside onEvent for each delta chunk:
for _, dtc := range chunk.Choices[0].Delta.ToolCalls {
    b := builders[dtc.Index]
    if b == nil {
        b = &toolBuilder{}
        builders[dtc.Index] = b
    }
    if dtc.ID != "" {
        b.id = dtc.ID
    }
    if dtc.Function.Name != "" {
        b.name = dtc.Function.Name
    }
    b.args.WriteString(dtc.Function.Arguments)
}

// After ReadSSE finishes, sort keys 0, 1, 2... to build []ToolCall`,
          },
          {
            type: 'prose',
            text: 'Notice also a neat trick for **Exercise 6.2**: once `StreamComplete` works, your blocking `Complete(ctx, req)` method can simply call `StreamComplete(ctx, req, nil)`! Zero duplicated HTTP code.',
          },
          {
            type: 'prose',
            text: 'Finally, for **Exercise 6.3**, wrapping your root context in `signal.NotifyContext` lets `Ctrl+C` cancel an active HTTP stream or a runaway `exec.CommandContext` immediately:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'signal_stream_snippet.go',
            caption: 'Canceling streams cleanly on Ctrl+C and writing tokens without extra buffering.',
            code: `// In main.go run():
ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()

err := agent.Run(ctx, client, registry, cfg, prompt)
if errors.Is(err, context.Canceled) {
    fmt.Fprintln(os.Stderr, "\\ninterrupted by user")
    return nil
}

// Inside agent.Run():
streamedText := false
resp, err := client.StreamComplete(ctx, req, func(delta string) {
    streamedText = true
    os.Stdout.WriteString(delta) // Immediate unbuffered write to terminal
})
if streamedText {
    os.Stdout.WriteString("\\n") // End line cleanly before stderr tool logs
}`,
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
      'Prevent long coding sessions from overflowing context limits or breaking API invariants. Build head-tail truncation, invariant-safe pruning, and JSONL session persistence.',
    readTimeMinutes: 45,
    artifactBuilt: '`internal/contextmgr` budget tracker, smart output truncation, compactor, and JSONL session save/resume',
    refactorFate: 'Plugs directly into `internal/agent/loop.go` to protect long multi-file coding runs.',
    goConcepts: ['utf8.RuneStart slicing', 'slice partitioning & cloning', 'JSONL (json.NewEncoder / Scanner)', 'os.OpenFile append flags'],
    agentConcepts: ['Context window exhaustion', 'Tool-pair invariants', 'Conversation compaction', 'Session persistence'],
    sections: [
      {
        id: 'why-sessions-blow-up',
        title: '7.1 Layer 1: Head-tail output truncation & UTF-8 safety',
        blocks: [
          {
            type: 'prose',
            text: 'In a coding harness, 80% of tokens are not your prompt—they are **tool outputs**. One careless `grep_search` or reading a minified JS bundle can dump 40,000 tokens into `history` in a single step, blowing past the model’s context limit.',
          },
          {
            type: 'prose',
            text: 'Simply keeping the *first* N characters throws away test failure summaries (which print at the bottom!). Keeping both the **head** and **tail** preserves compiler errors at the top AND test summaries at the bottom. For **Exercise 7.1**, watch out for the single-line 50 KB minified file edge case—slicing arbitrary bytes can split a multi-byte UTF-8 character unless you align using `utf8.RuneStart`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/contextmgr/truncate_snippet.go',
            caption: 'Head-tail line truncation plus UTF-8-safe byte fallback for huge single lines.',
            code: `func TruncateOutput(text string, maxLines, maxBytes int) string {
    lines := strings.Split(text, "\\n")
    if len(lines) <= maxLines && len(text) <= maxBytes {
        return text
    }

    // Step 1: Line-based head + tail when line count exceeds maxLines
    if len(lines) > maxLines && maxLines >= 2 {
        headCount := maxLines / 2
        tailCount := maxLines - headCount
        omitted := len(lines) - headCount - tailCount
        head := strings.Join(lines[:headCount], "\\n")
        tail := strings.Join(lines[len(lines)-tailCount:], "\\n")
        text = fmt.Sprintf("%s\\n... [truncated %d lines] ...\\n%s", head, omitted, tail)
    }

    // Step 2: Byte-based cap (handles giant single-line files safely)
    if len(text) > maxBytes && maxBytes > 64 {
        half := (maxBytes - 48) / 2
        headEnd := half
        for headEnd > 0 && !utf8.RuneStart(text[headEnd]) {
            headEnd-- // Step backward so we don't slice mid-UTF-8 character
        }
        tailStart := len(text) - half
        for tailStart < len(text) && !utf8.RuneStart(text[tailStart]) {
            tailStart++ // Step forward to valid rune boundary
        }
        dropped := tailStart - headEnd
        return fmt.Sprintf("%s\\n... [truncated %d bytes] ...\\n%s", text[:headEnd], dropped, text[tailStart:])
    }
    return text
}`,
          },
        ],
      },
      {
        id: 'tool-pair-invariant',
        title: '7.2 Layer 2: Pair-safe turn grouping & compaction',
        blocks: [
          {
            type: 'callout',
            kind: 'pitfall',
            title: 'Never Orphan a `tool_result` from Its `tool_call`!',
            body: [
              'Suppose you naively slice `history = history[len(history)-6:]` to shrink context. If index `-6` happens to land on a `RoleTool` message whose parent `RoleAssistant` message (carrying `ToolCalls`) was at index `-7`, **OpenAI, Anthropic, and Gemini will all reject the request with HTTP 400**!',
              'An `assistant` message with `ToolCalls` and all its immediately following `RoleTool` responses form an **atomic group**.',
            ],
          },
          {
            type: 'prose',
            text: 'For **Exercise 7.2**, first partition `[]provider.Message` into atomic `[]TurnGroup` slices before deciding what to summarize and what to keep verbatim:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/contextmgr/compact_snippet.go',
            caption: 'Token estimation and atomic turn partitioning so tool_call + tool_result pairs stay glued.',
            code: `type TurnGroup []provider.Message

func EstimateTokens(msgs []provider.Message) int {
    chars := 0
    for _, m := range msgs {
        chars += len(m.Text)
        for _, tc := range m.ToolCalls {
            chars += len(tc.Name) + len(tc.Args)
        }
    }
    return chars / 4 // Fast ~4 chars/token English+code heuristic
}

func PartitionTurns(msgs []provider.Message) []TurnGroup {
    var groups []TurnGroup
    for i := 0; i < len(msgs); {
        if msgs[i].Role == provider.RoleAssistant && len(msgs[i].ToolCalls) > 0 {
            end := i + 1
            // Absorb all immediately following RoleTool replies into this atomic group
            for end < len(msgs) && msgs[end].Role == provider.RoleTool {
                end++
            }
            groups = append(groups, msgs[i:end])
            i = end
            continue
        }
        groups = append(groups, msgs[i:i+1])
        i++
    }
    return groups
}`,
          },
          {
            type: 'prose',
            text: 'Once partitioned, if `len(groups) <= keepRecent` (e.g. 4), there’s nothing older to compact. Otherwise, flatten `groups[:len(groups)-keepRecent]` into a readable transcript string, ask `client.Complete` to summarize decisions/files/errors in ~8 bullet points, and return `[RoleUser{Text: "[Prior conversation summary]\\n" + summary}, recentMessages...]`.',
          },
        ],
      },
      {
        id: 'session-jsonl',
        title: '7.3 Layer 3: Crash-safe JSONL session persistence',
        blocks: [
          {
            type: 'prose',
            text: 'For **Exercise 7.3**, JSONL (one JSON object per line) beats saving one giant JSON array because you can append a new turn with `os.O_APPEND` without rewriting the whole file—and if the process crashes mid-write, earlier turns remain valid:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/contextmgr/session_snippet.go',
            caption: 'Appending messages as JSONL and tolerating blank or truncated trailing lines on reload.',
            code: `func AppendMessage(path string, msg provider.Message) error {
    if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
        return err
    }
    f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
    if err != nil {
        return err
    }
    defer f.Close()
    // json.NewEncoder(f).Encode automatically appends a trailing '\\n'
    return json.NewEncoder(f).Encode(msg)
}

func LoadSession(path string) ([]provider.Message, error) {
    f, err := os.Open(path)
    if err != nil {
        return nil, err
    }
    defer f.Close()

    var msgs []provider.Message
    scanner := bufio.NewScanner(f)
    scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
    for scanner.Scan() {
        line := strings.TrimSpace(scanner.Text())
        if line == "" {
            continue
        }
        var m provider.Message
        if err := json.Unmarshal([]byte(line), &m); err != nil {
            // Optionally ignore a partial final line from a hard crash
            continue
        }
        msgs = append(msgs, m)
    }
    return msgs, scanner.Err()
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
    readTimeMinutes: 40,
    artifactBuilt: '`internal/prompt` embedded prompt templates + repo map + `AGENTS.md` loader + pre-edit diff preview',
    refactorFate: 'Finalizes the intelligence & developer UX layer of `anvil`.',
    goConcepts: ['//go:embed directive', 'filepath.Match & .gitignore', 'runtime.GOOS', 'os.ErrNotExist', 'ModeCharDevice ANSI colors'],
    agentConcepts: ['Repo map injection', 'Repository instruction files (AGENTS.md)', 'Verification-first system prompts'],
    sections: [
      {
        id: 'why-prompts-matter',
        title: '8.1 Embedded system prompts, `AGENTS.md`, and `runtime.GOOS`',
        blocks: [
          {
            type: 'prose',
            text: 'Two harnesses running the *exact same model* and *exact same tools* can have wildly different solve rates. Why? **Upfront orientation and behavioral discipline** in the system prompt.',
          },
          {
            type: 'prose',
            text: 'Instead of scattering giant prompt strings inside `.go` files, store your base prompt in `internal/prompt/system_base.txt` and bake it right into the binary at compile time with `//go:embed`:',
          },
          {
            type: 'code',
            language: 'text',
            filename: 'internal/prompt/system_base.txt',
            caption: 'Example concise, verification-first base prompt (under ~30 lines).',
            code: `You are anvil, a precise coding assistant working in a local repository.
Rules:
1. Inspect files with read_file or grep_search before proposing edits. Never guess symbols or line contents.
2. Prefer surgical edit_file changes over full write_file rewrites.
3. After modifying code, run the project's tests or build command via run_command to verify your fix.
4. If a tool returns an error, diagnose why and adjust rather than repeating the exact same call.
5. Keep final explanations concise and cite only file paths and test outputs you directly observed.`,
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/prompt/builder_snippet.go',
            caption: 'Combining //go:embed base prompt, runtime OS context, optional AGENTS.md, and repo map.',
            code: `package prompt

import (
    _ "embed"
    "errors"
    "fmt"
    "os"
    "path/filepath"
    "runtime"
    "strings"
)

//go:embed system_base.txt
var baseSystemPrompt string

func BuildSystemPrompt(repoRoot string) (string, error) {
    var b strings.Builder
    b.WriteString(strings.TrimSpace(baseSystemPrompt))
    fmt.Fprintf(&b, "\\n\\nEnvironment: OS=%s Arch=%s Workspace=%s\\n",
        runtime.GOOS, runtime.GOARCH, filepath.Base(repoRoot))

    // Optional repository-specific rules (AGENTS.md)
    agentsData, err := os.ReadFile(filepath.Join(repoRoot, "AGENTS.md"))
    if err == nil && len(agentsData) > 0 {
        const maxAgentsBytes = 8 * 1024
        if len(agentsData) > maxAgentsBytes {
            agentsData = agentsData[:maxAgentsBytes]
        }
        b.WriteString("\\n<project_instructions>\\n")
        b.Write(agentsData)
        b.WriteString("\\n</project_instructions>\\n")
    } else if err != nil && !errors.Is(err, os.ErrNotExist) {
        return "", fmt.Errorf("read AGENTS.md: %w", err)
    }

    // Append BuildRepoMap(repoRoot, 120) here...
    return b.String(), nil
}`,
          },
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Why `//go:embed` Rocks for CLI Tools',
            body: [
              'Notice `import _ "embed"`—that blank import enables the `//go:embed filename` compiler directive. At build time, Go copies `system_base.txt` straight into your executable binary.',
              'Your final `anvil` binary remains a **single file** you can copy to `/usr/local/bin/anvil` with no external template folders to lose!',
            ],
          },
        ],
      },
      {
        id: 'gitignore-repomap',
        title: '8.2 Building a `.gitignore`-aware repo map',
        blocks: [
          {
            type: 'prose',
            text: 'For **Exercise 8.1**, if you drop an agent cold into a 200-file repository, it wastes 3–4 turns calling `list_files`. Injecting a compact sorted file list in turn 1 eliminates that wasted round-trip—as long as you respect `.gitignore` so you don’t list 10,000 `node_modules` or `.log` files:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/prompt/repomap_snippet.go',
            caption: 'Parsing simple .gitignore patterns and matching entries during filepath.WalkDir.',
            code: `func loadIgnorePatterns(root string) []string {
    patterns := []string{".git", "node_modules", "dist", "vendor"}
    raw, err := os.ReadFile(filepath.Join(root, ".gitignore"))
    if err != nil {
        return patterns // Missing .gitignore is normal
    }
    for _, line := range strings.Split(string(raw), "\\n") {
        line = strings.TrimSpace(line)
        if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "!") {
            continue
        }
        patterns = append(patterns, strings.TrimSuffix(line, "/"))
    }
    return patterns
}

func isIgnored(rel string, name string, patterns []string) bool {
    for _, pat := range patterns {
        if name == pat || rel == pat {
            return true
        }
        if matched, _ := filepath.Match(pat, name); matched {
            return true
        }
        if matched, _ := filepath.Match(pat, rel); matched {
            return true
        }
    }
    return false
}`,
          },
        ],
      },
      {
        id: 'diff-preview',
        title: '8.3 Showing color-aware diff previews before `edit_file` writes',
        blocks: [
          {
            type: 'prose',
            text: 'In Part 5, our `[y/N]` prompt asked `"Allow edit_file ...? [y/N]"`. Asking a developer to approve an edit without seeing *what* changes is bad UX. Because `edit_file` already gives you exact `old_str` and `new_str`, rendering `-` / `+` lines for **Exercise 8.3** is clean and fast—and gating ANSI colors on `os.Stderr.Stat()` keeps piped logs readable:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/sandbox/diff_snippet.go',
            caption: 'Rendering a human-readable diff preview with terminal-only ANSI colors.',
            code: `func stderrIsTTY() bool {
    stat, err := os.Stderr.Stat()
    return err == nil && (stat.Mode()&os.ModeCharDevice) != 0
}

func FormatDiffPreview(path, oldStr, newStr string) string {
    color := stderrIsTTY()
    var b strings.Builder
    fmt.Fprintf(&b, "--- %s\\n+++ %s\\n", path, path)

    writeLines := func(prefix, block, ansi string) {
        if block == "" {
            return
        }
        for _, line := range strings.Split(block, "\\n") {
            if color {
                fmt.Fprintf(&b, "%s%s %s\\033[0m\\n", ansi, prefix, line)
            } else {
                fmt.Fprintf(&b, "%s %s\\n", prefix, line)
            }
        }
    }
    writeLines("-", oldStr, "\\033[31m") // Red
    writeLines("+", newStr, "\\033[32m") // Green
    return b.String()
}`,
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
    readTimeMinutes: 40,
    artifactBuilt: '`ScriptedProvider` behavioral test suite + `--trace` logger + compiled standalone `anvil` binary',
    refactorFate: 'Completes the full production-grade, model-agnostic coding harness.',
    goConcepts: ['interface-driven mock testing', 't.TempDir() Go module tests', 'nil-safe receivers', 'structured JSONL tracing', 'go build -ldflags'],
    agentConcepts: ['Deterministic replay testing', 'Self-correction loop verification', 'Observability & trace logs'],
    sections: [
      {
        id: 'testing-nondeterministic-agents',
        title: '9.1 Deterministic E2E testing with `ScriptedProvider` & `t.TempDir()`',
        blocks: [
          {
            type: 'prose',
            text: 'Because we designed `internal/agent` around the `provider.Client` interface back in Part 3, testing the entire harness—tool registry, path sandbox, edit tool, shell runner, compaction, and loop termination—requires **zero network calls**.',
          },
          {
            type: 'prose',
            text: 'You implement a `ScriptedProvider` in your test file that returns a pre-recorded slice of `provider.Response` turns, and records every `provider.Request` it received so your test can assert what real tool observations the harness fed back:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/e2e_test_snippet.go',
            caption: 'ScriptedProvider implementing StreamComplete + seeding a real temporary Go module for E2E verification.',
            code: `type ScriptedProvider struct {
    Turns    []provider.Response
    Recorded []provider.Request
    idx      int
}

func (s *ScriptedProvider) StreamComplete(
    ctx context.Context,
    req provider.Request,
    onDelta func(string),
) (provider.Response, error) {
    s.Recorded = append(s.Recorded, req)
    if s.idx >= len(s.Turns) {
        return provider.Response{}, fmt.Errorf("unexpected turn %d", s.idx)
    }
    resp := s.Turns[s.idx]
    s.idx++
    if onDelta != nil && resp.Text != "" {
        onDelta(resp.Text)
    }
    return resp, nil
}

// Inside TestAgentSelfCorrection(t *testing.T):
workDir := t.TempDir()
os.WriteFile(filepath.Join(workDir, "go.mod"), []byte("module scratch\\n\\ngo 1.22\\n"), 0o644)
os.WriteFile(filepath.Join(workDir, "math.go"), []byte("package scratch\\nfunc Add(a, b int) int { return a - b }\\n"), 0o644)
os.WriteFile(filepath.Join(workDir, "math_test.go"), []byte("package scratch\\nimport \\"testing\\"\\nfunc TestAdd(t *testing.T) { if Add(2, 3) != 5 { t.Fatal(\\"bad\\") } }\\n"), 0o644)

// Script Turn 1: read_file("math.go")
// Script Turn 2: run_command("go test ./...")  -> observes real FAIL!
// Script Turn 3: edit_file("math.go", "a - b", "a + b") + run_command("go test ./...") -> observes real PASS!
// Script Turn 4: final summary text`,
          },
          {
            type: 'prose',
            text: 'Notice how powerful that test is: `ScriptedProvider` replays fixed model intents, while `read_file`, `edit_file`, and `run_command("go test ./...")` execute **for real** against `workDir`! If your sandbox or `edit_file` or `run_command` has a bug, the test catches it in under a second.',
          },
        ],
      },
      {
        id: 'trace-logging-and-shipping',
        title: '9.2 `--trace` JSONL observability & shipping with `-ldflags`',
        blocks: [
          {
            type: 'prose',
            text: 'For **Exercise 9.2**, adding `-trace trace.jsonl` lets you inspect every turn, latency, token count, and tool call after a run. In Go, a method on a pointer receiver (`*Tracer`) can safely check `if tr == nil { return }`—making disabled tracing a zero-overhead no-op without cluttering `loop.go` with `if tracer != nil` everywhere:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/trace_snippet.go',
            caption: 'Nil-safe JSONL Tracer struct measuring step duration in milliseconds.',
            code: `type TraceEvent struct {
    Timestamp  time.Time      \`json:"ts"\`
    Step       int            \`json:"step"\`
    Kind       string         \`json:"kind"\` // "model" | "tool"
    ToolName   string         \`json:"tool_name,omitempty"\`
    DurationMs int64          \`json:"duration_ms"\`
    Usage      provider.Usage \`json:"usage,omitempty"\`
    Error      string         \`json:"error,omitempty"\`
}

type Tracer struct {
    file *os.File
    enc  *json.Encoder
}

func (t *Tracer) Log(ev TraceEvent) {
    if t == nil {
        return // Zero-overhead when -trace is disabled!
    }
    ev.Timestamp = time.Now().UTC()
    _ = t.enc.Encode(ev)
}

func (t *Tracer) Close() error {
    if t == nil || t.file == nil {
        return nil
    }
    return t.file.Close()
}`,
          },
          {
            type: 'prose',
            text: 'Finally, for **Exercise 9.3**, declare `var version = "dev"` in `main.go` and inject the release tag at compile time using `-ldflags` (`-s -w` strips debug symbol tables for a smaller binary, and `-X main.version=1.0.0` sets the variable):',
          },
          {
            type: 'code',
            language: 'bash',
            caption: 'Verify zero external modules, run race-checked tests, and compile the standalone binary.',
            code: `go list -m all
go test -race ./...
go build -ldflags="-s -w -X main.version=1.0.0" -o anvil .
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
        goal: 'Create a temporary Go project in `t.TempDir()` containing a deliberate compile or logic bug, and run the real `agent.Run` loop with a `ScriptedProvider` simulating a 4-turn fix-and-verify cycle.',
        requirements: [
          'Turn 1: `ScriptedProvider` requests `read_file("math.go")`.',
          'Turn 2: requests `run_command("go test ./...")` (fails with real test/compiler error!).',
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
