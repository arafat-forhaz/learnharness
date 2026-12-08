import type { CoursePart } from '../types/course';

export const PARTS_3_TO_5: CoursePart[] = [
  {
    id: 'part-3',
    number: 3,
    title: 'Model-Agnostic Architecture: The `Provider` Interface',
    subtitle:
      'Delete Part 1’s hardcoded caller. Design a canonical Go `interface` and thin wire adapters so one loop can drive OpenAI, Anthropic, Gemini, or local Ollama.',
    readTimeMinutes: 50,
    artifactBuilt: '`internal/provider` package with canonical types + OpenAI-compatible & Anthropic/Gemini adapters',
    refactorFate: 'Replaces Part 1’s hardcoded client; becomes the permanent model abstraction layer.',
    goConcepts: ['interfaces (implicit satisfaction)', 'json.RawMessage', 'internal/ packages', 'switch factory', 'httptest.NewServer'],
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
        title: '3.2 Go interfaces, `internal/` packages, and canonical types',
        blocks: [
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Implicit Interfaces & `internal/` Packages in Go',
            body: [
              'In Java or TypeScript, a class explicitly writes `implements Client`. In Go, interfaces are satisfied **implicitly**: any struct that defines a matching `Complete(ctx, req)` method automatically satisfies `provider.Client` without declaring it.',
              'Also notice the folder name `internal/provider`: Go’s compiler treats any directory named `internal` specially, allowing packages inside `example.com/anvil` to import `"example.com/anvil/internal/provider"` while blocking outside projects from depending on private internals.',
            ],
          },
          {
            type: 'prose',
            text: 'Here is how clean your canonical contract in `internal/provider/types.go` can look. Notice `json.RawMessage` for tool arguments and schemas: it holds raw unparsed JSON bytes (`[]byte`) so `provider` never needs to know what fields a tool expects:',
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

type ToolDef struct {
    Name        string
    Description string
    Parameters  json.RawMessage // JSON Schema object, e.g. {"type":"object",...}
}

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

type Usage struct {
    InputTokens  int
    OutputTokens int
    TotalTokens  int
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
            text: 'To wire CLI flags (`-provider openai`, `-provider anthropic`, `-provider ollama`) cleanly in **Exercise 3.1**, expose a factory function `NewClient(kind, baseURL, apiKey string) (Client, error)` using a Go `switch` statement:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/factory_snippet.go',
            caption: 'Selecting a concrete adapter behind the provider.Client interface.',
            code: `func NewClient(kind, baseURL, apiKey string) (Client, error) {
    switch strings.ToLower(strings.TrimSpace(kind)) {
    case "openai":
        if baseURL == "" {
            baseURL = "https://api.openai.com/v1"
        }
        return NewOpenAI(baseURL, apiKey), nil
    case "ollama":
        if baseURL == "" {
            baseURL = "http://localhost:11434/v1"
        }
        return NewOpenAI(baseURL, apiKey), nil // Reuses OpenAI-compatible wire format!
    case "anthropic":
        if baseURL == "" {
            baseURL = "https://api.anthropic.com"
        }
        return NewAnthropic(baseURL, apiKey), nil
    default:
        return nil, fmt.Errorf("unknown provider %q (supported: openai, ollama, anthropic, gemini)", kind)
    }
}`,
          },
        ],
      },
      {
        id: 'adapter-translation-snippets',
        title: '3.3 Translating OpenAI, Anthropic, and Gemini wire payloads',
        blocks: [
          {
            type: 'prose',
            text: 'Inside each adapter file (`openai.go`, `anthropic.go`, `gemini.go`), keep wire structs **lowercase (private)** so vendor field names never leak outside `internal/provider`. Here is the tricky part of **Exercise 3.2** (OpenAI `tool_calls`): notice how OpenAI sends `function.arguments` as a **JSON-encoded string**, whereas `provider.ToolCall.Args` stores raw JSON object bytes (`json.RawMessage`):',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/openai_translate_snippet.go',
            caption: 'OpenAI encodes function arguments as an escaped JSON string; convert to/from json.RawMessage.',
            code: `type openAIToolCall struct {
    ID       string \`json:"id"\`
    Type     string \`json:"type"\`
    Function struct {
        Name      string \`json:"name"\`
        Arguments string \`json:"arguments"\` // Escaped JSON string on OpenAI's wire!
    } \`json:"function"\`
}

// Outgoing (RoleAssistant with ToolCalls -> wire):
wireCall.Function.Arguments = string(tc.Args)

// Incoming (wire -> canonical provider.ToolCall):
rawArgs := json.RawMessage(wireCall.Function.Arguments)
if len(bytes.TrimSpace(rawArgs)) == 0 {
    rawArgs = json.RawMessage("{}")
}
calls = append(calls, ToolCall{
    ID:   wireCall.ID,
    Name: wireCall.Function.Name,
    Args: rawArgs,
})`,
          },
          {
            type: 'prose',
            text: 'For **Exercise 3.3**, if you choose **Anthropic Messages** (`POST /v1/messages`), remember two rules: (1) `content` is an array of typed blocks (`"text"`, `"tool_use"`, `"tool_result"`), and (2) consecutive `RoleTool` messages from parallel tool calls should be packed into a single `"user"` message containing multiple `"tool_result"` blocks:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/anthropic_translate_snippet.go',
            caption: 'Anthropic content blocks use raw JSON objects for input, and pack tool_result blocks inside user turns.',
            code: `type anthropicBlock struct {
    Type      string          \`json:"type"\`
    Text      string          \`json:"text,omitempty"\`
    ID        string          \`json:"id,omitempty"\`          // tool_use
    Name      string          \`json:"name,omitempty"\`        // tool_use
    Input     json.RawMessage \`json:"input,omitempty"\`       // tool_use (JSON object, NOT string)
    ToolUseID string          \`json:"tool_use_id,omitempty"\` // tool_result
    Content   string          \`json:"content,omitempty"\`     // tool_result
}

// Translating canonical []Message -> []anthropicMessage:
// Whenever consecutive RoleTool messages appear, merge them into one user turn:
for i := 0; i < len(req.Messages); i++ {
    m := req.Messages[i]
    if m.Role == RoleTool {
        var blocks []anthropicBlock
        for i < len(req.Messages) && req.Messages[i].Role == RoleTool {
            tm := req.Messages[i]
            blocks = append(blocks, anthropicBlock{
                Type:      "tool_result",
                ToolUseID: tm.ToolCallID,
                Content:   tm.Text,
            })
            i++
        }
        i-- // Step back once because outer for-loop increments i
        wireMsgs = append(wireMsgs, anthropicMsg{Role: "user", Content: blocks})
        continue
    }
    // Handle RoleUser and RoleAssistant...
}`,
          },
          {
            type: 'prose',
            text: 'Prefer **Google Gemini** instead (`POST /v1beta/models/{model}:generateContent`)? Here is the exact JSON shape Gemini expects for tool definitions, calls, and results:',
          },
          {
            type: 'code',
            language: 'json',
            filename: 'gemini_wire_shape.json',
            caption: 'Gemini uses systemInstruction, role: "model", functionCall.args, and functionResponse.',
            code: `{
  "systemInstruction": { "parts": [{ "text": "You are anvil..." }] },
  "contents": [
    { "role": "user", "parts": [{ "text": "Read go.mod" }] },
    { "role": "model", "parts": [{ "functionCall": { "name": "read_file", "args": { "path": "go.mod" } } }] },
    { "role": "user", "parts": [{ "functionResponse": { "name": "read_file", "response": { "output": "module example.com/anvil" } } }] }
  ],
  "tools": [{
    "functionDeclarations": [{ "name": "read_file", "description": "...", "parameters": { "type": "object" } }]
  }]
}`,
          },
        ],
      },
      {
        id: 'refactoring-part1',
        title: '3.4 Retiring Part 1’s caller & testing adapters with `httptest`',
        blocks: [
          {
            type: 'prose',
            text: 'Once `internal/provider` builds, delete Part 1’s temporary `llm_client.go` from `package main` and import `"example.com/anvil/internal/provider"` in `main.go`. Now how do you verify your adapters without spending money or requiring live API keys? Go’s `net/http/httptest` spins up a real local HTTP server inside your unit test:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/provider/adapters_test_snippet.go',
            caption: 'Verifying outgoing headers, request JSON, tool-call round-trips, and HTTP 429 error handling.',
            code: `func TestAnthropicAdapter(t *testing.T) {
    var capturedSystem string

    srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        if r.URL.Path != "/v1/messages" {
            t.Fatalf("unexpected path: %s", r.URL.Path)
        }
        if r.Header.Get("x-api-key") != "test-key" {
            t.Fatalf("missing x-api-key header")
        }

        // Decode outgoing body to assert adapter translated req.System properly
        var got struct {
            System string \`json:"system"\`
        }
        if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
            t.Fatalf("decode body: %v", err)
        }
        capturedSystem = got.System

        w.Header().Set("Content-Type", "application/json")
        fmt.Fprint(w, \`{"content":[{"type":"tool_use","id":"tu_1","name":"read_file","input":{"path":"go.mod"}}],"usage":{"input_tokens":10,"output_tokens":5}}\`)
    }))
    defer srv.Close()

    client := NewAnthropic(srv.URL, "test-key")
    resp, err := client.Complete(context.Background(), Request{
        Model:  "claude-sonnet-4-20250514",
        System: "Be concise",
        Messages: []Message{{Role: RoleUser, Text: "hi"}},
    })
    if err != nil {
        t.Fatalf("Complete failed: %v", err)
    }
    if capturedSystem != "Be concise" || len(resp.ToolCalls) != 1 {
        t.Fatalf("unexpected result: system=%q calls=%+v", capturedSystem, resp.ToolCalls)
    }
}`,
          },
          {
            type: 'prose',
            text: 'To test a `429` or `401` error in the same file, spin up a second `httptest.NewServer` that calls `w.WriteHeader(http.StatusTooManyRequests)` and writes `{"error":"rate limited"}`, then assert `err != nil && strings.Contains(err.Error(), "429")`.',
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
    readTimeMinutes: 50,
    artifactBuilt: '`internal/tools` registry + `internal/agent` ReAct loop with `list_files`, `read_file`, and `grep_search`',
    refactorFate: 'Deletes Part 2’s XML parser; becomes the permanent core execution loop of `anvil`.',
    goConcepts: ['map[string]Tool dispatch', 'slices.SortFunc', 'filepath.WalkDir', 'regexp & bufio.Scanner', 'json.Unmarshal into typed args'],
    agentConcepts: ['JSON Schema tool definitions', 'The ReAct agent loop', 'Tool error feedback', 'Max-steps safety bound'],
    sections: [
      {
        id: 'the-agent-loop-demystified',
        title: '4.1 Strip away the hype: an agent is a bounded `for` loop',
        blocks: [
          {
            type: 'prose',
            text: 'Once you have `provider.Client`, building the actual agent loop takes surprisingly little code. An agent is simply a `for` loop bounded by `maxSteps` that keeps calling `client.Complete(...)` as long as the model keeps requesting tools. Notice the `ctx.Err()` check at the top of each turn and logging tool calls to `os.Stderr`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/loop_sketch.go',
            caption: 'Bounded ReAct loop supporting parallel tool calls and cancellation checks.',
            code: `for step := 1; step <= cfg.MaxSteps; step++ {
    if err := ctx.Err(); err != nil {
        return err
    }

    resp, err := client.Complete(ctx, provider.Request{
        Model:    cfg.Model,
        System:   cfg.SystemPrompt,
        Messages: history,
        Tools:    registry.Definitions(),
    })
    if err != nil {
        return fmt.Errorf("step %d completion: %w", step, err)
    }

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

    // Execute EVERY requested tool (supports parallel tool calls!)
    for _, call := range resp.ToolCalls {
        fmt.Fprintf(os.Stderr, "[step %d] %s(%s)\\n", step, call.Name, string(call.Args))
        output := registry.Execute(ctx, call.Name, call.Args)
        history = append(history, provider.Message{
            Role:       provider.RoleTool,
            ToolCallID: call.ID,
            ToolName:   call.Name,
            Text:       output,
        })
    }
}
return fmt.Errorf("agent reached max steps (%d) without finishing", cfg.MaxSteps)`,
          },
          {
            type: 'callout',
            kind: 'architecture',
            title: 'Critical Rule: Never Crash the Loop on a Tool Error',
            body: [
              'Suppose the model calls `read_file` on `"config.yaml"`, which does not exist. Should `registry.Execute` return a Go error that aborts `anvil`?',
              '**No!** Return the error *to the model* as a string (`"tool error: file config.yaml does not exist"`). When the model sees that observation on the next step, it self-corrects—calling `list_files` to find `"config.yml"` instead. Reserve Go loop abort errors strictly for fatal failures like dead API keys or `ctx.Done()`.',
            ],
          },
        ],
      },
      {
        id: 'json-schema-registry',
        title: '4.2 JSON Schema definitions, deterministic maps, and `Registry` dispatch',
        blocks: [
          {
            type: 'prose',
            text: 'How does the model know what arguments `read_file` or `grep_search` takes? You send a **JSON Schema** alongside each tool name. You don’t need a third-party schema library—a clean `json.RawMessage` raw string literal works identically across OpenAI, Anthropic, Gemini, and Ollama:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/registry_snippet.go',
            caption: 'Registry map lookup, empty-args guard, and deterministic sorting of ToolDefs.',
            code: `type Handler func(ctx context.Context, rawArgs json.RawMessage) (string, error)

type Tool struct {
    Def      provider.ToolDef
    Mutating bool
    Execute  Handler
}

type Registry struct {
    tools map[string]Tool
}

func (r *Registry) Definitions() []provider.ToolDef {
    defs := make([]provider.ToolDef, 0, len(r.tools))
    for _, t := range r.tools {
        defs = append(defs, t.Def)
    }
    // Go randomizes map iteration order! Sort alphabetically so
    // prompt prefixes stay deterministic and cacheable.
    slices.SortFunc(defs, func(a, b provider.ToolDef) int {
        return strings.Compare(a.Name, b.Name)
    })
    return defs
}

func (r *Registry) Execute(ctx context.Context, name string, rawArgs json.RawMessage) string {
    t, ok := r.tools[name]
    if !ok {
        return fmt.Sprintf("tool error: unknown tool %q", name)
    }
    if len(bytes.TrimSpace(rawArgs)) == 0 {
        rawArgs = json.RawMessage("{}")
    }
    out, err := t.Execute(ctx, rawArgs)
    if err != nil {
        return fmt.Sprintf("tool error: %v", err)
    }
    return out
}`,
          },
          {
            type: 'prose',
            text: 'And here is how a single tool declares its JSON Schema and decodes `rawArgs` into a typed Go struct inside a closure capturing `root`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/schema_closure_snippet.go',
            caption: 'Defining a JSON Schema literal and decoding arguments inside a Handler closure.',
            code: `var readFileSchema = json.RawMessage(\`{
  "type": "object",
  "properties": {
    "path":       { "type": "string", "description": "Relative path to file" },
    "start_line": { "type": "integer", "description": "1-based start line (optional)" },
    "end_line":   { "type": "integer", "description": "1-based end line (optional)" }
  },
  "required": ["path"]
}\`)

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
        ],
      },
      {
        id: 'read-only-toolset',
        title: '4.3 Building `list_files`, `read_file`, and `grep_search` in pure Go',
        blocks: [
          {
            type: 'prose',
            text: 'Let’s look at the three core standard-library techniques needed for **Exercise 4.2** so you don’t get stuck on Go’s filesystem or slice indexing details:',
          },
          {
            type: 'prose',
            text: '**1. Walking directories with depth limits (`list_files`)**: Use `filepath.WalkDir`. Compute depth by counting path separators in `filepath.Rel(baseDir, path)`, and return `filepath.SkipDir` when hitting `.git`, `node_modules`, or exceeding `maxDepth`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'walkdir_snippet.go',
            caption: 'Fast directory walking with WalkDir, SkipDir, and entry count caps.',
            code: `err := filepath.WalkDir(startDir, func(p string, d fs.DirEntry, err error) error {
    if err != nil {
        return nil // Skip unreadable entry without aborting entire walk
    }
    rel, _ := filepath.Rel(startDir, p)
    if rel == "." {
        return nil
    }
    if d.IsDir() && (d.Name() == ".git" || d.Name() == "node_modules") {
        return filepath.SkipDir
    }
    depth := strings.Count(rel, string(filepath.Separator)) + 1
    if maxDepth > 0 && depth > maxDepth {
        if d.IsDir() {
            return filepath.SkipDir
        }
        return nil
    }
    entries = append(entries, rel)
    if len(entries) >= 200 {
        return fs.SkipAll // Stop walking immediately once cap is hit
    }
    return nil
})`,
          },
          {
            type: 'prose',
            text: '**2. Line-numbered slicing (`read_file`)**: Split content on `"\\n"`, clamp `start_line` and `end_line` carefully (converting 1-based user line numbers to 0-based Go slice indices!), and cap default reads at ~300 lines so a huge file doesn’t flood the prompt:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'read_lines_snippet.go',
            caption: 'Converting 1-based line ranges into safe Go slice bounds and formatting numbered lines.',
            code: `lines := strings.Split(string(data), "\\n")
start := max(1, args.StartLine)
end := args.EndLine
if end <= 0 {
    end = min(len(lines), start+299) // Default 300-line window
}
end = min(end, len(lines))
if start > len(lines) {
    return fmt.Sprintf("(file has %d lines; start_line %d is past EOF)", len(lines), start), nil
}

var b strings.Builder
for i := start - 1; i < end; i++ {
    fmt.Fprintf(&b, "%4d | %s\\n", i+1, lines[i])
}`,
          },
          {
            type: 'prose',
            text: '**3. Pure-Go code search (`grep_search`)**: Check the first 512 bytes of each file for a NUL byte (`bytes.IndexByte(head, 0) >= 0`) to skip binaries (compiled executables, images), compile the pattern with `regexp.Compile` (returning any syntax error cleanly as a tool error!), and scan lines with `bufio.Scanner`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'grep_binary_check_snippet.go',
            caption: 'Skipping binary files and scanning matching lines with regexp.Regexp.',
            code: `re, err := regexp.Compile(args.Query)
if err != nil {
    return "", fmt.Errorf("invalid regex %q: %w", args.Query, err)
}

// Inside each file:
f, err := os.Open(filePath)
if err != nil {
    return nil
}
defer f.Close()

// Sniff first 512 bytes for NUL byte to skip binary files
var sniff [512]byte
n, _ := f.Read(sniff[:])
if bytes.IndexByte(sniff[:n], 0) >= 0 {
    return nil // Binary file
}
f.Seek(0, io.SeekStart) // Rewind to start before scanning lines!

scanner := bufio.NewScanner(f)
for lineNum := 1; scanner.Scan(); lineNum++ {
    if re.MatchString(scanner.Text()) {
        matches = append(matches, fmt.Sprintf("%s:%d: %s", relPath, lineNum, scanner.Text()))
    }
}`,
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
    readTimeMinutes: 55,
    artifactBuilt: '`internal/sandbox` path jail + `edit_file`, `write_file`, `run_command` tools + interactive `[y/N]` approval gate',
    refactorFate: 'Hardens Part 2/4’s naive `filepath.Join` into a security boundary kept in the final product.',
    goConcepts: ['filepath.Rel & EvalSymlinks', 't.TempDir & os.Symlink', 'os.CreateTemp & os.Rename', 'os/exec.CommandContext', 'bufio.Reader stdin prompt'],
    agentConcepts: ['Workspace jailing', 'Search-and-replace diffs vs full rewrites', 'Human-in-the-loop approval modes'],
    sections: [
      {
        id: 'path-traversal-jail',
        title: '5.1 Why `filepath.Join` is NOT a sandbox (plus symlink-safe path checks)',
        blocks: [
          {
            type: 'prose',
            text: 'In Part 2 we used `filepath.Join(root, userPath)`. Suppose `root` is `/home/user/myproject`, and a confused model—or a malicious prompt injection hidden inside a third-party `README.md`—asks to read `../../.ssh/id_rsa` or `/etc/passwd`.',
          },
          {
            type: 'prose',
            text: '`filepath.Join("/home/user/myproject", "../../.ssh/id_rsa")` happily resolves to `/home/user/.ssh/id_rsa`, completely outside your project! Even worse, if someone creates a symlink `leak -> /etc` inside the repo, `EvalSymlinks` on a not-yet-created file returns `os.ErrNotExist`. So how do you handle **both** symlinks and creating brand-new files in `sub/new.go`? Walk up `filepath.Dir` to find the deepest existing ancestor:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/sandbox/path_snippet.go',
            caption: 'Checking lexical containment with filepath.Rel AND resolving symlinks on the deepest existing ancestor.',
            code: `func ResolveSafePath(workspaceRoot, target string) (string, error) {
    if filepath.IsAbs(target) {
        return "", errors.New("absolute paths are not allowed; use relative path")
    }
    rootReal, err := filepath.EvalSymlinks(workspaceRoot)
    if err != nil {
        return "", fmt.Errorf("resolve root: %w", err)
    }

    joined := filepath.Join(rootReal, target)
    if !isInside(rootReal, joined) {
        return "", fmt.Errorf("path %q escapes workspace root", target)
    }

    // Walk up until an existing ancestor directory/file is found, then EvalSymlinks it.
    probe := joined
    for {
        resolved, err := filepath.EvalSymlinks(probe)
        if err == nil {
            if !isInside(rootReal, resolved) {
                return "", fmt.Errorf("symlink %q escapes workspace root", target)
            }
            break
        }
        if !errors.Is(err, os.ErrNotExist) {
            return "", err
        }
        parent := filepath.Dir(probe)
        if parent == probe {
            break
        }
        probe = parent
    }
    return joined, nil
}

func isInside(root, candidate string) bool {
    rel, err := filepath.Rel(root, candidate)
    return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}`,
          },
          {
            type: 'callout',
            kind: 'pitfall',
            title: 'Don’t Use `strings.HasPrefix(path, root)` Alone!',
            body: [
              'Suppose `root` is `/tmp/app` and `joined` is `/tmp/app-secret/key`. `strings.HasPrefix("/tmp/app-secret/key", "/tmp/app")` returns `true` even though it is a sibling directory outside `root`!',
              'Using `filepath.Rel(rootReal, joined)` and rejecting `".."` or `"../..."` handles prefix collisions, separators, and directory boundaries accurately.',
            ],
          },
          {
            type: 'prose',
            text: 'For **Exercise 5.1**, Go’s `t.TempDir()` creates an isolated scratch directory that is automatically deleted when your test ends—perfect for testing `os.Symlink` escapes safely:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/sandbox/path_test_snippet.go',
            caption: 'Using t.TempDir() and os.Symlink to verify symlink escapes are blocked.',
            code: `root := t.TempDir()
outside := t.TempDir()
os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("topsecret"), 0o600)

// Create symlink root/escape -> outside
if err := os.Symlink(outside, filepath.Join(root, "escape")); err != nil {
    t.Skip("symlinks unsupported:", err)
}

if _, err := ResolveSafePath(root, "escape/secret.txt"); err == nil {
    t.Fatalf("expected symlink escape to be rejected")
}`,
          },
        ],
      },
      {
        id: 'surgical-edit-vs-rewrite',
        title: '5.2 Surgical `edit_file` & atomic `write_file`',
        blocks: [
          {
            type: 'prose',
            text: 'If you only give a coding agent `write_file(path, full_content)`, two bad things happen on a 400-line file: you burn 400 output tokens to change 3 lines, and the model occasionally gets lazy and outputs `// ... rest of code unchanged`, silently deleting half your file!',
          },
          {
            type: 'prose',
            text: 'Production coding harnesses instead make `edit_file(path, old_str, new_str)` the primary editing tool. Its rule is strict: `old_str` must match **exactly once** (`strings.Count(content, oldStr) == 1`). And when writing bytes back to disk in **Exercise 5.2**, write to a temporary file in the same directory and `os.Rename` it over the target—an **atomic write** so a crash mid-write never leaves a half-written file:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/write_atomic_snippet.go',
            caption: 'Exact-once replacement validation and atomic temp-file write preserving permissions.',
            code: `// 1. Validate edit_file uniqueness:
if args.OldStr == "" || args.OldStr == args.NewStr {
    return "", errors.New("old_str must be non-empty and different from new_str")
}
count := strings.Count(src, args.OldStr)
if count == 0 {
    return "", errors.New("old_str not found in file; read the file again for exact text")
}
if count > 1 {
    return "", fmt.Errorf("old_str matched %d times; include more surrounding lines to make it unique", count)
}
updated := strings.Replace(src, args.OldStr, args.NewStr, 1)

// 2. Atomic write helper (used by both edit_file and write_file):
func writeFileAtomic(safePath string, data []byte, perm fs.FileMode) error {
    if err := os.MkdirAll(filepath.Dir(safePath), 0o755); err != nil {
        return err
    }
    tmp, err := os.CreateTemp(filepath.Dir(safePath), ".anvil-tmp-*")
    if err != nil {
        return err
    }
    tmpName := tmp.Name()
    defer os.Remove(tmpName) // Cleaned up automatically if Rename isn't reached

    if _, err := tmp.Write(data); err != nil {
        tmp.Close()
        return err
    }
    if err := tmp.Chmod(perm); err != nil {
        tmp.Close()
        return err
    }
    if err := tmp.Close(); err != nil {
        return err
    }
    return os.Rename(tmpName, safePath)
}`,
          },
        ],
      },
      {
        id: 'safe-shell-execution',
        title: '5.3 Running shell commands with timeouts & bounded output',
        blocks: [
          {
            type: 'prose',
            text: 'A coding harness cannot verify its fixes without running compilers and test suites (`go test ./...`, `npm test`). Go’s `os/exec.CommandContext` automatically kills the child process when a timeout context expires—crucial if a test hangs or runs a dev server. Notice also how checking `errors.Is(cmdCtx.Err(), context.DeadlineExceeded)` distinguishes timeouts from normal test failures:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/shell_snippet.go',
            caption: 'Executing a command inside workspaceRoot with timeout detection and exit code extraction.',
            code: `timeout := 30 * time.Second
if args.TimeoutSeconds > 0 {
    timeout = min(time.Duration(args.TimeoutSeconds)*time.Second, 120*time.Second)
}
cmdCtx, cancel := context.WithTimeout(ctx, timeout)
defer cancel()

cmd := exec.CommandContext(cmdCtx, "sh", "-c", args.Command)
cmd.Dir = workspaceRoot

var out limitedBuffer // Or bytes.Buffer capped to e.g. 16 KB
out.limit = 16 * 1024
cmd.Stdout = &out
cmd.Stderr = &out

err := cmd.Run()
if errors.Is(cmdCtx.Err(), context.DeadlineExceeded) {
    return fmt.Sprintf("command timed out after %s\\n%s", timeout, out.String()), nil
}
exitCode := 0
if err != nil {
    var exitErr *exec.ExitError
    if errors.As(err, &exitErr) {
        exitCode = exitErr.ExitCode()
    } else {
        return "", fmt.Errorf("exec failed: %w", err)
    }
}
return fmt.Sprintf("exit_code: %d\\n%s", exitCode, out.String()), nil`,
          },
          {
            type: 'prose',
            text: 'Wonder how `limitedBuffer` avoids allocating 2 GB if a command loops `yes`? Implement a tiny 12-line `io.Writer` struct that appends up to `limit` bytes and silently discards the rest while returning `len(p), nil` so the child process doesn’t get `EPIPE`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/tools/limited_buffer_snippet.go',
            caption: 'A custom io.Writer in 12 lines of Go that caps captured command output in RAM.',
            code: `type limitedBuffer struct {
    buf       bytes.Buffer
    limit     int
    truncated bool
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
    remaining := l.limit - l.buf.Len()
    if remaining > 0 {
        n := min(len(p), remaining)
        l.buf.Write(p[:n])
    }
    if len(p) > remaining {
        l.truncated = true
    }
    return len(p), nil // Report all bytes consumed so child process doesn't error
}`,
          },
        ],
      },
      {
        id: 'approval-gates',
        title: '5.4 Human-in-the-loop `[y/N]` approval gates',
        blocks: [
          {
            type: 'prose',
            text: 'Read-only tools (`list_files`, `read_file`, `grep_search`) are safe to run automatically. Mutating tools (`write_file`, `edit_file`, `run_command`) alter disk or execute arbitrary commands. Tag each `Tool` with `Mutating: true` so in `read-only` mode you filter them out of `Definitions()`, and in `ask` mode you prompt the user on `os.Stderr`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'internal/agent/approve_snippet.go',
            caption: 'Prompting for interactive confirmation (opening /dev/tty if stdin was piped).',
            code: `func confirmTool(toolName string, rawArgs json.RawMessage) bool {
    fmt.Fprintf(os.Stderr, "\\nAllow %s %s? [y/N]: ", toolName, string(rawArgs))

    // If initial prompt came from a pipe (cat file | anvil), os.Stdin is at EOF.
    // Open /dev/tty so interactive confirmation still reads from the keyboard!
    in := os.Stdin
    if stat, err := os.Stdin.Stat(); err == nil && stat.Mode()&os.ModeCharDevice == 0 {
        if tty, err := os.Open("/dev/tty"); err == nil {
            defer tty.Close()
            in = tty
        } else {
            return false // Fail closed if no interactive terminal exists
        }
    }

    line, err := bufio.NewReader(in).ReadString('\\n')
    if err != nil {
        return false
    }
    ans := strings.ToLower(strings.TrimSpace(line))
    return ans == "y" || ans == "yes"
}`,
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
