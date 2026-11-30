import type { CoursePart } from '../types/course';

export const PARTS_3_TO_5: CoursePart[] = [
  {
    id: 'part-3',
    number: 3,
    title: 'Model-Agnostic Architecture: The `Provider` Interface',
    subtitle:
      'Delete Part 1’s hardcoded caller. Design a canonical Go `interface` and thin wire adapters so one loop can drive OpenAI, Anthropic, Gemini, or local Ollama.',
    readTimeMinutes: 40,
    artifactBuilt: '`internal/provider` package with canonical types + OpenAI-compatible & Anthropic/Gemini adapters',
    refactorFate: 'Replaces Part 1’s hardcoded client; becomes the permanent model abstraction layer.',
    goConcepts: ['interfaces (implicit satisfaction)', 'json.RawMessage', 'internal/ packages', 'httptest.NewServer', 'custom error types'],
    agentConcepts: ['Canonical message model', 'Provider wire divergence', 'Role & system prompt normalization'],
    sections: [
      {
        id: 'why-providers-diverge',
        title: '3.1 Comparing the Big Four wire protocols',
        blocks: [
          {
            type: 'prose',
            text: 'If you want `anvil` to be genuinely **model-agnostic**—able to switch from Claude Sonnet to GPT-4.1 to Gemini Flash to a local Qwen model on Ollama with a single CLI flag—you first have to inspect where their HTTP APIs disagree.',
          },
          {
            type: 'table',
            caption: 'Key wire differences across major LLM APIs that your adapter layer must hide.',
            headers: ['Concept', 'OpenAI / Ollama', 'Anthropic Messages', 'Google Gemini'],
            rows: [
              ['Auth Header', '`Authorization: Bearer ...`', '`x-api-key: ...` + `anthropic-version`', '`x-goog-api-key: ...`'],
              ['System Prompt', 'Message with `role: "system"` inside `messages`', 'Top-level `"system"` string field', 'Top-level `"systemInstruction"` object'],
              ['Assistant Role', '`role: "assistant"`', '`role: "assistant"`', '`role: "model"`'],
              ['Tool Call Args', 'JSON **string** inside `function.arguments`', 'JSON **object** inside `input`', 'JSON **object** inside `args`'],
              ['Tool Result', '`role: "tool"` with `tool_call_id`', '`role: "user"` with `tool_result` block', '`role: "user"` with `functionResponse`'],
            ],
          },
          {
            type: 'prose',
            text: 'Look at that table carefully. None of those differences change *what the agent is doing*—they are purely translation details at the network edge. Every provider accepts a system instruction, a sequence of turns, and tool definitions, and returns text and/or tool calls.',
          },
        ],
      },
      {
        id: 'go-interfaces-primer',
        title: '3.2 Go interfaces & canonical domain types',
        blocks: [
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Implicit Interfaces in Go',
            body: [
              'In Java or TypeScript, a class explicitly writes `implements Provider`. In Go, interfaces are satisfied **implicitly**: any struct that defines a matching `Complete(ctx, req)` method automatically satisfies the `Provider` interface without declaring it.',
              'Keep Go interfaces small—often just 1 or 2 methods. Define the interface in the package that *uses* or *owns* the abstraction (`internal/provider`), and keep concrete wire structs private (lowercase!) inside each adapter file (`openai.go`, `anthropic.go`, `gemini.go`).',
            ],
          },
          {
            type: 'prose',
            text: 'Here is how clean your canonical contract in `internal/provider/types.go` can look. Notice `json.RawMessage` for tool arguments: it holds raw unparsed JSON bytes until the tool itself decodes them into its own typed struct.',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/types.go',
            caption: 'Canonical domain types shared by the agent loop—completely independent of any vendor.',
            code: `package provider

import (
    "context"
    "encoding/json"
)

type Role string

const (
    RoleSystem    Role = "system"
    RoleUser      Role = "user"
    RoleAssistant Role = "assistant"
    RoleTool      Role = "tool"
)

type ToolCall struct {
    ID   string          // Correlation ID required by OpenAI & Anthropic
    Name string
    Args json.RawMessage // Always normalized to raw JSON object bytes!
}

type Message struct {
    Role       Role
    Text       string
    ToolCalls  []ToolCall // Populated on RoleAssistant when calling tools
    ToolCallID string     // Populated on RoleTool
    ToolName   string     // Needed by Gemini's functionResponse
}

type Request struct {
    Model     string
    System    string
    Messages  []Message
    Tools     []ToolDef
    MaxTokens int
}

type Response struct {
    Text      string
    ToolCalls []ToolCall
    Usage     Usage
}

type Client interface {
    Complete(ctx context.Context, req Request) (Response, error)
}`,
          },
          {
            type: 'prose',
            text: 'Notice two subtle design wins here: `System` is a dedicated field on `Request` (making Anthropic and Gemini translation trivial, while OpenAI simply prepends a `{role: "system"}` item), and `ToolName` sits on `RoleTool` messages (which OpenAI ignores, while Gemini requires it).',
          },
        ],
      },
      {
        id: 'refactoring-part1',
        title: '3.3 Retiring Part 1’s hardcoded caller & testing with `httptest`',
        blocks: [
          {
            type: 'prose',
            text: 'Once `internal/provider` exists, delete Part 1’s `llm_client.go` from `package main` and move its logic into `internal/provider/openai.go` as an adapter implementing `provider.Client`. Because OpenAI’s wire format is also spoken by Ollama (`/v1`), Groq, OpenRouter, vLLM, and LM Studio, a single parameterized `OpenAIAdapter{BaseURL, APIKey}` unlocks dozens of local and cloud models.',
          },
          {
            type: 'prose',
            text: 'How do you test three different provider adapters without burning money or needing three API keys in CI? Go’s `net/http/httptest` package spins up a real in-memory HTTP server inside your unit test in microseconds:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/anthropic_test.go',
            caption: 'Testing an adapter end-to-end against a local httptest.NewServer.',
            code: `srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
    // 1. Assert adapter sent the right path and auth headers
    if r.Header.Get("x-api-key") != "test-key" {
        t.Fatalf("missing x-api-key header")
    }
    // 2. Inspect outgoing JSON body, then write canned provider JSON back
    w.Header().Set("Content-Type", "application/json")
    fmt.Fprint(w, \`{"content":[{"type":"text","text":"ok"}],"usage":{"input_tokens":5,"output_tokens":2}}\`)
}))
defer srv.Close()

adapter := NewAnthropic(srv.URL, "test-key")
resp, err := adapter.Complete(context.Background(), Request{Model: "claude-sonnet-4-20250514", Messages: ...})`,
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-3-1',
        number: '3.1',
        title: 'Create `internal/provider` Canonical Types & Delete Part 1’s Direct Client',
        artifact: 'internal/provider/types.go',
        goal: 'Extract the canonical `Client` interface, `Message`, `ToolCall`, `ToolDef`, `Request`, `Response`, and `Usage` structs into `internal/provider`, and delete the old hardcoded structs from `main.go`.',
        requirements: [
          'Create directory `internal/provider/` (in Go, `internal/` prevents external modules from importing private internals, cleanly structuring your codebase).',
          'Define `Client` interface with `Complete(ctx context.Context, req Request) (Response, error)`.',
          'Add a factory function `NewClient(kind, baseURL, apiKey string) (Client, error)` that selects the right adapter.',
        ],
        edgeCases: [
          'Return a clear error on unknown `-provider` names listing supported options.',
        ],
        verifyCommand: 'go build ./...',
        hints: [
          'Define `ToolDef` with `Name string`, `Description string`, and `Parameters json.RawMessage` (or `map[string]any`) so any JSON Schema can pass through.',
        ],
      },
      {
        id: 'ex-3-2',
        number: '3.2',
        title: 'Implement the OpenAI-Compatible Adapter',
        artifact: 'internal/provider/openai.go',
        goal: 'Port Part 1’s HTTP caller into `OpenAIAdapter` implementing `provider.Client`, mapping `req.System` into a leading system message and normalizing both text replies and `tool_calls`.',
        requirements: [
          'Convert `req.System` (when non-empty) to the first wire message `{Role: "system", Content: req.System}`.',
          'Normalize OpenAI’s string-encoded `function.arguments` into `json.RawMessage` bytes on `provider.ToolCall.Args`.',
          'Add `-provider`, `-base-url`, and `-model` flags to `main.go` wired through `provider.NewClient`.',
        ],
        edgeCases: [
          'Handle providers that return `content: null` when `tool_calls` is non-empty (in Go, `string` unmarshals JSON `null` to `""`, which is safe, whereas pointer `*string` would be `nil`).',
          'Preserve `ToolCall.ID` so later tool responses link back properly.',
        ],
        verifyCommand: 'go test -v ./internal/provider/...',
        hints: [
          'In OpenAI wire JSON, `function.arguments` is a JSON string like `"{\\"path\\":\\"go.mod\\"}"`, so unmarshal it into a Go `string` first, then convert `json.RawMessage(wireCall.Function.Arguments)`.',
        ],
      },
      {
        id: 'ex-3-3',
        number: '3.3',
        title: 'Implement a Second Adapter (Anthropic Messages or Gemini)',
        artifact: 'internal/provider/anthropic.go (or gemini.go)',
        goal: 'Prove your harness is genuinely model-agnostic by implementing a second adapter with a different wire schema—and verify `main.go` works identically with either `-provider`.',
        requirements: [
          'Send `req.System` in the provider’s top-level system field (`"system"` for Anthropic, `"systemInstruction"` for Gemini) rather than inside `messages`.',
          'Translate `RoleTool` messages into the provider’s expected user-turn tool-result block (`tool_result` for Anthropic, `functionResponse` for Gemini).',
          'Ensure `tool_use.input` / `functionCall.args` (already JSON objects) normalize cleanly to `json.RawMessage` bytes.',
        ],
        edgeCases: [
          'Anthropic requires `"max_tokens"` to be set (> 0); default it to `4096` inside the adapter if `req.MaxTokens == 0`.',
          'Anthropic concatenates multiple `"text"` blocks inside `content[]`; join them safely.',
        ],
        verifyCommand: 'go test -v ./internal/provider/...',
        hints: [
          'If an assistant turn had multiple `ToolCalls` followed by multiple `RoleTool` results, Anthropic allows packing consecutive `RoleTool` items into a single `"user"` message with multiple `tool_result` content blocks.',
        ],
      },
      {
        id: 'ex-3-4',
        number: '3.4',
        title: 'Write `httptest` Adapter Contract Tests',
        artifact: 'internal/provider/adapters_test.go',
        goal: 'Write automated `httptest.NewServer` tests verifying both adapters correctly translate requests, headers, tool calls, tool results, and HTTP error codes.',
        requirements: [
          'Assert exact auth headers and URL paths sent by each adapter.',
          'Test a round-trip where the mock server returns a `tool_call`, then receives the `RoleTool` result on the follow-up request.',
          'Test a `429` or `401` response and verify a non-nil error containing status details is returned.',
        ],
        edgeCases: [
          'Test malformed JSON returned by a broken proxy server (`{"bad` -> clean unmarshal error).',
        ],
        verifyCommand: 'go test -race -v ./internal/provider/...',
        hints: [
          'Passing `-race` to `go test` runs Go’s built-in race detector—a great habit to start early.',
        ],
      },
    ],
  },
  {
    id: 'part-4',
    number: 4,
    title: 'Native Tool Calling & The Agent Loop',
    subtitle:
      'Delete Part 2’s fragile XML parser. Build a JSON Schema `ToolRegistry` and the bounded `for` loop that turns any model into a multi-step autonomous agent.',
    readTimeMinutes: 40,
    artifactBuilt: '`internal/tools` registry + `internal/agent` ReAct loop with `list_files`, `read_file`, and `grep_search`',
    refactorFate: 'Deletes Part 2’s XML parser; becomes the permanent core execution loop of `anvil`.',
    goConcepts: ['map[string]Tool dispatch', 'json.Unmarshal into typed args', 'context.Context step cancellation', 'error-as-observation pattern'],
    agentConcepts: ['JSON Schema tool definitions', 'The ReAct agent loop', 'Tool error feedback', 'Max-steps safety bound'],
    sections: [
      {
        id: 'the-agent-loop-demystified',
        title: '4.1 Strip away the hype: an agent is a `for` loop',
        blocks: [
          {
            type: 'prose',
            text: 'Once you have `provider.Client`, building the actual agent loop takes surprisingly little code. An agent is simply a `for` loop bounded by `maxSteps` that keeps calling `client.Complete(...)` as long as the model keeps requesting tools:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/loop_sketch.go',
            caption: 'The entire conceptual skeleton of a coding agent loop.',
            code: `for step := 1; step <= cfg.MaxSteps; step++ {
    resp, err := client.Complete(ctx, provider.Request{
        Model:    cfg.Model,
        System:   cfg.SystemPrompt,
        Messages: history,
        Tools:    registry.Definitions(),
    })
    if err != nil {
        return fmt.Errorf("step %d completion: %w", step, err)
    }

    // Record what the model just said or asked for
    history = append(history, provider.Message{
        Role:      provider.RoleAssistant,
        Text:      resp.Text,
        ToolCalls: resp.ToolCalls,
    })

    // Termination condition: no tool calls means the model is done!
    if len(resp.ToolCalls) == 0 {
        fmt.Println(resp.Text)
        return nil
    }

    // Execute every requested tool and append its output as an observation
    for _, call := range resp.ToolCalls {
        output := registry.Execute(ctx, call.Name, call.Args)
        history = append(history, provider.Message{
            Role:       provider.RoleTool,
            ToolCallID: call.ID,
            ToolName:   call.Name,
            Text:       output,
        })
    }
}`,
          },
          {
            type: 'callout',
            kind: 'architecture',
            title: 'Critical Rule: Never Crash the Loop on a Tool Error',
            body: [
              'Suppose the model calls `read_file` on `"config.yaml"`, which does not exist. Should `registry.Execute` return a Go error that aborts `anvil`?',
              '**No!** Return the error *to the model* as a string (`"error: file config.yaml does not exist"`). When the model sees that observation on the next step, it self-corrects—calling `list_files` to find `"config.yml"` instead. Reserve Go loop abort errors strictly for fatal failures like dead API keys or `ctx.Done()`.',
            ],
          },
        ],
      },
      {
        id: 'json-schema-registry',
        title: '4.2 Describing tools with JSON Schema & `Registry` dispatch',
        blocks: [
          {
            type: 'prose',
            text: 'How does the model know what arguments `read_file` or `grep_search` takes? You send a **JSON Schema** alongside each tool name. You don’t need a third-party schema library—a small `json.RawMessage` literal or helper struct works cleanly across OpenAI, Anthropic, Gemini, and Ollama:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/registry_snippet.go',
            caption: 'Registering tools in a map and decoding json.RawMessage into typed structs.',
            code: `type Handler func(ctx context.Context, rawArgs json.RawMessage) (string, error)

type Tool struct {
    Def     provider.ToolDef
    Execute Handler
}

// Inside read_file handler:
type readFileArgs struct {
    Path      string \`json:"path"\`
    StartLine int    \`json:"start_line,omitempty"\`
    EndLine   int    \`json:"end_line,omitempty"\`
}

func handleReadFile(root string) Handler {
    return func(ctx context.Context, raw json.RawMessage) (string, error) {
        var args readFileArgs
        if err := json.Unmarshal(raw, &args); err != nil {
            return "", fmt.Errorf("invalid arguments: %w", err)
        }
        // Validate args.Path and read lines...
        return content, nil
    }
}`,
          },
          {
            type: 'prose',
            text: 'Look at that `handleReadFile(root string) Handler` closure! Returning a function that captures `root` lets every tool cleanly receive configuration (like the workspace root path) while keeping the `Handler` signature uniform in your `map[string]Tool` registry.',
          },
        ],
      },
      {
        id: 'read-only-toolset',
        title: '4.3 The read-only explorer toolset (`list_files`, `read_file`, `grep_search`)',
        blocks: [
          {
            type: 'prose',
            text: 'Before letting an agent edit files (Part 5), give it crisp read-only tools first. Notice why `read_file` should accept optional `start_line` and `end_line` and output **numbered lines** (`42: func Parse...`): when a model later wants to edit line 42, line numbers eliminate guesswork.',
          },
          {
            type: 'prose',
            text: 'And for `grep_search`, you can implement it in pure Go using `filepath.WalkDir` and `bufio.Scanner` (zero dependency on `ripgrep` being installed on the user’s machine!), capping matches (e.g., first 50 matches) so searching for `"err"` in a huge repo does not flood the context window.',
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-4-1',
        number: '4.1',
        title: 'Delete Part 2’s XML Parser & Build `internal/tools` Registry',
        artifact: 'internal/tools/registry.go',
        goal: 'Remove `naive_tool.go` / XML tag parsing completely, and create a `Registry` struct holding registered tools in a `map[string]Tool` (plus deterministic sorted `Definitions()` slice).',
        requirements: [
          'Implement `Register(tool Tool)` and `Definitions() []provider.ToolDef` (sort by tool name so API payloads stay deterministic and cache-friendly).',
          'Implement `Execute(ctx context.Context, name string, rawArgs json.RawMessage) string` that catches unknown tool names and handler errors, formatting them as `"tool error: ..."` strings instead of crashing.',
          'Guard against `nil` or empty `rawArgs` (treat empty as `{}`).',
        ],
        edgeCases: [
          'Unknown tool name `"hack_nasa"` returns `"tool error: unknown tool \\"hack_nasa\\""` so the model can recover.',
          'Malformed JSON arguments return `"tool error: invalid arguments: ..."` cleanly.',
        ],
        verifyCommand: 'go test -v ./internal/tools/...',
        hints: [
          'Sorting `Definitions()` alphabetically with `slices.SortFunc` ensures prompt caching works properly on Anthropic and OpenAI when tool lists don’t randomly shuffle map iteration order!',
        ],
      },
      {
        id: 'ex-4-2',
        number: '4.2',
        title: 'Implement `list_files`, `read_file`, and `grep_search`',
        artifact: 'internal/tools/read_tools.go',
        goal: 'Implement the three core read-only coding tools using pure Go standard library.',
        requirements: [
          '`list_files`: takes optional `subdir` and `max_depth`, walks with `filepath.WalkDir`, skips `.git` and `node_modules`, caps at e.g. 200 entries.',
          '`read_file`: takes `path` plus optional `start_line` / `end_line` (1-indexed), returns line-numbered output (`   12 | ...`).',
          '`grep_search`: takes `query` (plain substring or regex via `regexp.Compile`) and optional `glob`/`subdir`, skips binary files (check for `\\x00` bytes), caps at 50 matching lines.',
        ],
        edgeCases: [
          'Reading a 50,000-line file without `start_line`/`end_line` should cap at e.g. 300 lines with a note telling the model how to request more lines.',
          'Calling `grep_search` with invalid regex must return a clean tool error to the model, not panic.',
        ],
        verifyCommand: 'go test -v ./internal/tools/...',
        hints: [
          'Use `filepath.WalkDir` (faster than `filepath.Walk` because it avoids calling `os.Stat` on every entry). Return `filepath.SkipDir` when `d.IsDir() && d.Name() == ".git"`.',
        ],
      },
      {
        id: 'ex-4-3',
        number: '4.3',
        title: 'Build the Bounded `internal/agent` ReAct Loop',
        artifact: 'internal/agent/loop.go',
        goal: 'Implement `Run(ctx context.Context, client provider.Client, registry *tools.Registry, cfg Config, prompt string) error` supporting multi-turn tool execution up to `-max-steps` (default 15).',
        requirements: [
          'Exit cleanly when `len(resp.ToolCalls) == 0`.',
          'Return a clear error when `maxSteps` is exhausted so runaway loops stop.',
          'Log each tool invocation quietly to `os.Stderr` (e.g. `[step 2] read_file("main.go")`) so the user sees progress.',
        ],
        edgeCases: [
          'Handle a single response containing **multiple parallel tool calls** (`len(resp.ToolCalls) > 1`) by executing all of them and appending all tool result messages before the next `Complete` call.',
          'Check `ctx.Err()` at the top of every iteration.',
        ],
        verifyCommand: 'go run . -dir . -prompt "Find where Provider Client is defined and explain how it works"',
        hints: [
          'Run `anvil` on its own codebase! Watching your Go binary call `list_files`, `grep_search`, and `read_file` across 3–4 autonomous turns to explain its own architecture is the milestone where the agent clicks.',
        ],
      },
    ],
  },
  {
    id: 'part-5',
    number: 5,
    title: 'Sandboxing, Surgical Edits & Safe Shell Execution',
    subtitle:
      'Give the agent hands to write code and run tests—while preventing path-traversal escapes, full-file overwrites, runaway commands, and unapproved mutations.',
    readTimeMinutes: 45,
    artifactBuilt: '`internal/sandbox` path jail + `edit_file`, `write_file`, `run_command` tools + interactive `[y/N]` approval gate',
    refactorFate: 'Hardens Part 2/4’s naive `filepath.Join` into a security boundary kept in the final product.',
    goConcepts: ['filepath.Rel & EvalSymlinks', 'os/exec.CommandContext', 'bytes.Buffer & io.MultiWriter', 'bufio.Reader stdin prompt', 'atomic file writes'],
    agentConcepts: ['Workspace jailing', 'Search-and-replace diffs vs full rewrites', 'Human-in-the-loop approval modes'],
    sections: [
      {
        id: 'path-traversal-jail',
        title: '5.1 Why `filepath.Join` is NOT a sandbox',
        blocks: [
          {
            type: 'prose',
            text: 'In Part 2 we used `filepath.Join(root, userPath)`. Suppose `root` is `/home/user/myproject`, and a confused model—or a malicious prompt injection hidden inside a third-party `README.md`—asks to read `../../.ssh/id_rsa` or `/etc/passwd`.',
          },
          {
            type: 'prose',
            text: '`filepath.Join("/home/user/myproject", "../../.ssh/id_rsa")` happily resolves to `/home/user/.ssh/id_rsa`, completely outside your project! Even worse, if someone creates a symlink `leak -> /etc` inside the repo, naive lexical checks get bypassed.',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/sandbox/path.go',
            caption: 'Verifying containment using filepath.Rel after resolving symlinks.',
            code: `func ResolveSafePath(workspaceRoot, target string) (string, error) {
    if filepath.IsAbs(target) {
        return "", errors.New("absolute paths are not allowed; use relative path")
    }
    rootReal, err := filepath.EvalSymlinks(workspaceRoot)
    if err != nil {
        return "", fmt.Errorf("resolve root: %w", err)
    }

    joined := filepath.Join(rootReal, target)
    // Check lexical containment before disk checks (works for not-yet-created files too)
    rel, err := filepath.Rel(rootReal, joined)
    if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
        return "", fmt.Errorf("path %q escapes workspace root", target)
    }

    // If parent directory exists on disk, resolve symlinks on it too
    // to block symlink-escape tricks!
    return joined, nil
}`,
          },
          {
            type: 'callout',
            kind: 'pitfall',
            title: 'Don’t Use `strings.HasPrefix(path, root)` Alone!',
            body: [
              'Suppose `root` is `/tmp/app` and `joined` is `/tmp/app-secret/key`. `strings.HasPrefix("/tmp/app-secret/key", "/tmp/app")` returns `true` even though it is a sibling directory outside `root`!',
              'Using `filepath.Rel(rootReal, joined)` and rejecting `".."` or `"../..."` handles prefix collisions, Windows/Unix separators, and directory boundaries accurately.',
            ],
          },
        ],
      },
      {
        id: 'surgical-edit-vs-rewrite',
        title: '5.2 Surgical `edit_file` vs. dangerous full-file rewrites',
        blocks: [
          {
            type: 'prose',
            text: 'If you only give a coding agent `write_file(path, full_content)`, two bad things happen on a 400-line file: you burn 400 output tokens to change 3 lines, and the model occasionally gets lazy and outputs `// ... rest of code unchanged`, silently deleting half your file!',
          },
          {
            type: 'prose',
            text: 'Production coding harnesses instead make `edit_file(path, old_str, new_str)` the primary editing tool. Its rule is wonderfully strict: `old_str` must match **exactly once** in the file (`strings.Count(content, oldStr) == 1`). If it matches 0 times (stale line/typo) or 2+ times (ambiguous snippet), reject the edit and tell the model why so it supplies more surrounding context.',
          },
        ],
      },
      {
        id: 'safe-shell-execution',
        title: '5.3 Running shell commands with timeouts & output caps',
        blocks: [
          {
            type: 'prose',
            text: 'A coding harness cannot verify its fixes without running compilers and test suites (`go test ./...`, `npm test`). Go’s `os/exec.CommandContext` automatically kills the child process when a timeout context expires—crucial if a test hangs or runs a dev server:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/shell_snippet.go',
            caption: 'Executing a command inside workspaceRoot with combined stdout/stderr and timeout.',
            code: `cmdCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
defer cancel()

cmd := exec.CommandContext(cmdCtx, "sh", "-c", args.Command)
cmd.Dir = workspaceRoot

var out bytes.Buffer
cmd.Stdout = &out
cmd.Stderr = &out

err := cmd.Run()
exitCode := 0
if err != nil {
    var exitErr *exec.ExitError
    if errors.As(err, &exitErr) {
        exitCode = exitErr.ExitCode()
    } else {
        return "", fmt.Errorf("exec failed: %w", err)
    }
}
// Return exitCode + bounded out.String() back to the model!`,
          },
          {
            type: 'prose',
            text: 'Notice `errors.As(err, &exitErr)`: when `go test` fails because of a real bug in code, `cmd.Run()` returns an `*exec.ExitError` with exit code 1. That is **normal signal** for the agent to read the compiler error and fix it—not a fatal crash!',
          },
        ],
      },
      {
        id: 'approval-gates',
        title: '5.4 Human-in-the-loop approval gates',
        blocks: [
          {
            type: 'prose',
            text: 'Read-only tools (`list_files`, `read_file`, `grep_search`) are safe to run automatically. Mutating tools (`write_file`, `edit_file`, `run_command`) alter disk or execute arbitrary commands. Add an `-approve` policy flag (`ask` by default, `auto` for trusted sandboxes, `read-only` to disable writes) that prompts `[y/N]` on `os.Stdin` before executing mutating actions.',
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-5-1',
        number: '5.1',
        title: 'Implement `ResolveSafePath` & Path-Traversal Tests',
        artifact: 'internal/sandbox/path.go & path_test.go',
        goal: 'Create `ResolveSafePath(root, target string) (string, error)` that blocks absolute paths, `..` escapes, sibling-prefix tricks (`/tmp/app2`), and symlink escapes, and retrofit Part 4’s read tools to use it.',
        requirements: [
          'Reject absolute paths and paths escaping `root` via `filepath.Rel`.',
          'Resolve existing parent directories with `filepath.EvalSymlinks` so a symlink pointing to `/etc` cannot be traversed.',
          'Write tests including `../secret`, `/etc/passwd`, sibling directory prefix, and a real `os.Symlink` escape test using `t.TempDir()`.',
        ],
        edgeCases: [
          'Creating a brand-new file inside a non-existent subdirectory `sub/new.go` must still be allowed if `sub` stays inside `root`.',
        ],
        verifyCommand: 'go test -v ./internal/sandbox/...',
        hints: [
          'To handle paths whose leaf file doesn’t exist yet, walk up `filepath.Dir(...)` until you find an existing ancestor directory, call `EvalSymlinks` on that ancestor, and re-verify `filepath.Rel(rootReal, resolvedAncestor)`.',
        ],
      },
      {
        id: 'ex-5-2',
        number: '5.2',
        title: 'Implement `edit_file` and `write_file`',
        artifact: 'internal/tools/write_tools.go',
        goal: 'Give `anvil` surgical search-and-replace editing (`edit_file`) and new-file creation (`write_file`), rejecting ambiguous or missing matches cleanly.',
        requirements: [
          '`edit_file(path, old_str, new_str)`: enforce `old_str != ""` and `strings.Count(fileText, oldStr) == 1`. Return descriptive tool errors if count is 0 or > 1.',
          '`write_file(path, content)`: create missing parent directories with `os.MkdirAll(..., 0o755)` and write atomically (temp file + `os.Rename`).',
          'Return a concise confirmation message showing lines added/removed.',
        ],
        edgeCases: [
          'Calling `edit_file` where `old_str == new_str` should return a helpful no-op error.',
          'Preserve existing file permissions when updating an existing file.',
        ],
        verifyCommand: 'go test -v ./internal/tools/...',
        hints: [
          'Atomic write pattern: `os.CreateTemp(filepath.Dir(safePath), ".anvil-*")`, write bytes, `Close()`, `os.Rename(tmpName, safePath)`.',
        ],
      },
      {
        id: 'ex-5-3',
        number: '5.3',
        title: 'Build `run_command` with Timeout & Output Cap',
        artifact: 'internal/tools/shell.go',
        goal: 'Implement `run_command(command, timeout_seconds)` bounded inside `workspaceRoot` with output capped (e.g. 16 KB) and exit code reported clearly.',
        requirements: [
          'Default timeout 30s, clamp max timeout at e.g. 120s.',
          'Use `exec.CommandContext` with `cmd.Dir = workspaceRoot`.',
          'Combine `Stdout` and `Stderr`, truncate cleanly if massive, and include `exit_code: N` in the returned observation.',
        ],
        edgeCases: [
          'Run `sleep 10` with a 1-second timeout and verify it terminates promptly and reports a timeout observation to the model.',
          'Run a failing test command (`exit 2`) and confirm the harness returns `exit_code: 2` without crashing.',
        ],
        verifyCommand: 'go test -v ./internal/tools/...',
        hints: [
          'Check `errors.Is(cmdCtx.Err(), context.DeadlineExceeded)` after `cmd.Run()` fails so you can report `"command timed out after Xs"` clearly.',
        ],
      },
      {
        id: 'ex-5-4',
        number: '5.4',
        title: 'Add Interactive `[y/N]` Approval Gates',
        artifact: 'Approval middleware in internal/agent',
        goal: 'Protect mutating tools (`write_file`, `edit_file`, `run_command`) behind an `-approve` flag (`ask` | `auto` | `read-only`).',
        requirements: [
          'In `ask` mode, print the tool name and target path/command to `os.Stderr` and wait for `y`/`yes` on `os.Stdin` (defaulting to `No` on Enter).',
          'If the user declines, return `"tool error: user denied permission"` to the model so it can adjust or explain.',
          'In `read-only` mode, exclude mutating tools from `registry.Definitions()` altogether.',
        ],
        edgeCases: [
          'Note: if the initial prompt came from piped `os.Stdin`, `os.Stdin` is already at EOF! Reopen `/dev/tty` on Unix or disable interactive prompting cleanly when stdin is not a terminal.',
        ],
        verifyCommand: 'go run . -dir /tmp/test-repo -approve ask -prompt "Create a hello.go file and run go test"',
        hints: [
          'Tag each `Tool` struct with `Mutating bool` so the loop does not hardcode tool name lists in multiple places.',
        ],
      },
    ],
  },
];
