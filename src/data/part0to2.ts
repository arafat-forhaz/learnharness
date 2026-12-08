import type { CoursePart } from '../types/course';

export const PARTS_0_TO_2: CoursePart[] = [
  {
    id: 'part-0',
    number: 0,
    title: 'Go from Zero & The Anatomy of a Coding Harness',
    subtitle:
      'Separate the stateless language model from the harness loop, learn your first Go primitives, and build the runnable CLI skeleton.',
    readTimeMinutes: 35,
    artifactBuilt: 'Runnable `anvil` CLI skeleton with flag parsing and workspace directory inspection',
    refactorFate: 'Kept as the permanent `cmd/anvil` entrypoint throughout the entire course.',
    goConcepts: ['go mod init', 'packages & imports', 'variables (:= vs var)', 'structs & slices', 'flag package', 'os.Stat & os.ReadDir', 'if err != nil'],
    agentConcepts: ['Stateless LLM vs. Harness', 'Workspace root', 'Tool loop overview'],
    sections: [
      {
        id: 'what-is-a-harness',
        title: '0.1 What is a coding harness, really?',
        blocks: [
          {
            type: 'prose',
            text: 'If you have never built an AI agent before, the terminology around them can make them sound like magic. In reality, a Large Language Model (LLM) on its own cannot read your files, cannot run `go test`, and cannot remember what happened five minutes ago. An LLM API is a **stateless function**: you send it a list of text messages over HTTPS, and it sends back the next block of text.',
          },
          {
            type: 'prose',
            text: 'Everything that turns that stateless text predictor into a coding assistant—like Claude Code, Codex CLI, OpenCode, or Aider—is the **coding harness**. The harness is ordinary software running on your machine. It owns five responsibilities:',
          },
          {
            type: 'list',
            ordered: true,
            items: [
              {
                title: 'Context Assembly',
                body: 'Gathering your prompt, system rules, project files, and conversation history into a single payload.',
              },
              {
                title: 'Model Communication',
                body: 'Translating that payload into whatever JSON format a specific provider (OpenAI, Anthropic, Gemini, or local Ollama) expects.',
              },
              {
                title: 'The Agent Loop',
                body: 'Checking whether the model asked to run a tool instead of giving a final answer, executing that tool, and looping back with the output.',
              },
              {
                title: 'Sandboxed Capabilities',
                body: 'Safely exposing disk reads, surgical file edits, and shell commands without letting a bad guess escape your project folder.',
              },
              {
                title: 'Human Control & Budgeting',
                body: 'Streaming tokens so you are not staring at a frozen terminal, asking approval before destructive writes, and compacting history before the context window overflows.',
              },
            ],
          },
          {
            type: 'callout',
            kind: 'architecture',
            title: 'What "Model-Agnostic" Means',
            body: [
              'Most tutorials lock you into one vendor SDK (`openai-go` or `@anthropic-ai/sdk`). When a new model drops next month, your harness breaks or needs a rewrite.',
              'In this course, we write zero vendor SDKs. Instead, our core agent loop talks to an internal Go `interface` that represents messages and tool calls canonically. Thin adapter files translate that canonical shape into raw JSON for any HTTP model endpoint—cloud or local.',
            ],
          },
        ],
      },
      {
        id: 'why-vanilla-go',
        title: '0.2 Why vanilla Go (zero third-party dependencies)?',
        blocks: [
          {
            type: 'prose',
            text: 'Go was practically designed for CLI harnesses. Unlike Python or Node.js, a vanilla Go program compiles down to a **single static binary** with sub-10ms startup time. More importantly, Go’s standard library already includes production-grade `net/http`, `encoding/json`, `os/exec`, `path/filepath`, `bufio`, and `testing`.',
          },
          {
            type: 'prose',
            text: 'By banning third-party packages (`go.mod` will contain zero `require` lines from start to finish), every single line of your harness will be code you wrote and understand. No hidden retry middleware, no opaque prompt builders, no dependency churn.',
          },
        ],
      },
      {
        id: 'go-crash-course',
        title: '0.3 Go crash course: functions, errors, and CLI entrypoints',
        blocks: [
          {
            type: 'prose',
            text: 'You do not need to read a 400-page Go textbook before writing code. Let’s cover the exact primitives you need for Part 0. First, look at how Go handles variables, slices, and explicit `(value, error)` returns:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'primer_basics.go',
            caption: 'Short snippet showing packages, short variable declarations, slices, and explicit error returns.',
            code: `package main // Every executable Go program starts in package main

import (
    "errors"
    "fmt"
)

// Functions declare parameter types AFTER names, and return types at the end.
// Returning (value, error) is Go's core pattern instead of try/catch exceptions.
func greetWorkspace(dir string) (string, error) {
    if dir == "" {
        return "", errors.New("workspace directory cannot be empty")
    }
    // ':=' declares and initializes a variable with inferred type (string)
    msg := fmt.Sprintf("anvil targeting: %s", dir)
    return msg, nil
}

func main() {
    // Slices are dynamic arrays: []string
    providers := []string{"openai", "anthropic", "gemini", "ollama"}

    out, err := greetWorkspace(".")
    if err != nil {
        // Handle errors immediately where they happen
        fmt.Println("error:", err)
        return
    }
    fmt.Println(out, "| supported:", len(providers))
}`,
          },
          {
            type: 'prose',
            text: 'In real CLI programs, calling `os.Exit(1)` deep inside helper functions is an anti-pattern because `os.Exit` terminates the process immediately and skips any `defer` cleanup functions. Instead, Go CLIs keep `main()` as a three-line wrapper around a `run() error` function and print errors to `os.Stderr`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'cli_entrypoint_snippet.go',
            caption: 'Idiomatic CLI pattern: main() handles exit codes while run() returns normal Go errors.',
            code: `package main

import (
    "fmt"
    "os"
)

func main() {
    if err := run(); err != nil {
        // Write errors to Stderr so Stdout stays clean for piped output
        fmt.Fprintln(os.Stderr, "anvil:", err)
        os.Exit(1)
    }
}

func run() error {
    // Any 'defer' calls placed inside run() are guaranteed to execute
    // before main() calls os.Exit(1).
    return nil
}`,
          },
          {
            type: 'callout',
            kind: 'go-corner',
            title: 'Upper-case vs. Lower-case Visibility',
            body: [
              'Go has no `public` or `private` keywords. If an identifier (function, struct, or field) starts with a **Capital Letter** like `Client` or `RunLoop`, other packages in your project can import and use it. If it starts with a **lowercase letter** like `parseFlags`, it is private to that package.',
              'Remember this rule—it becomes essential in Part 1 when `encoding/json` needs exported (capitalized) struct fields to serialize JSON!',
            ],
          },
        ],
      },
      {
        id: 'first-project-layout',
        title: '0.4 Flags, path checks (`os.Stat`), and directory reads (`os.ReadDir`)',
        blocks: [
          {
            type: 'prose',
            text: 'Create a directory named `anvil` anywhere on your machine and initialize a Go module. A Go module simply marks the root of your codebase so internal packages can import each other:',
          },
          {
            type: 'code',
            language: 'bash',
            caption: 'Initialize the module and verify your Go installation (Go 1.22+ recommended).',
            code: `mkdir anvil && cd anvil
go version
go mod init example.com/anvil`,
          },
          {
            type: 'prose',
            text: 'Notice that `example.com/anvil` does not need to be a real website; it is just a unique namespace prefix for your local imports. Next, look at how Go’s standard `flag` package parses command-line options and how `flag.Args()` reads leftover positional arguments (like `anvil "fix bug"` without typing `-prompt`):',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'flags_and_stat_snippet.go',
            caption: 'Parsing flags, normalizing paths with filepath.Abs, and validating a directory with os.Stat.',
            code: `dirFlag := flag.String("dir", ".", "target workspace directory")
promptFlag := flag.String("prompt", "", "task prompt for the agent")
versionFlag := flag.Bool("version", false, "print version and exit")
flag.Parse()

if *versionFlag {
    fmt.Println("anvil 0.1.0")
    return nil
}

// Optional: fall back to positional arguments if -prompt wasn't passed
prompt := *promptFlag
if prompt == "" && flag.NArg() > 0 {
    prompt = strings.Join(flag.Args(), " ")
}

absDir, err := filepath.Abs(*dirFlag)
if err != nil {
    return fmt.Errorf("resolve workspace dir: %w", err)
}

info, err := os.Stat(absDir)
if err != nil {
    return fmt.Errorf("stat workspace %q: %w", absDir, err)
}
if !info.IsDir() {
    return fmt.Errorf("workspace path %q is a file, expected directory", absDir)
}`,
          },
          {
            type: 'prose',
            text: 'Notice the asterisk in `*dirFlag`. `flag.String(...)` returns a **pointer** (`*string`) because `flag.Parse()` fills in the value later. Putting `*` in front dereferences the pointer to read the actual `string` inside. Also notice `%w` in `fmt.Errorf`: `%w` wraps the underlying error so callers can inspect it later with `errors.Is`.',
          },
          {
            type: 'prose',
            text: 'Finally, for **Exercise 0.3**, here is how `os.ReadDir` and Go’s `for ... range` loop inspect the top-level contents of a folder:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'readdir_snippet.go',
            caption: 'Iterating over directory entries with os.ReadDir and skipping .git.',
            code: `entries, err := os.ReadDir(absDir)
if err != nil {
    return fmt.Errorf("read directory: %w", err)
}

var files, dirs int
for _, entry := range entries {
    if entry.Name() == ".git" {
        continue // Skip to next iteration
    }
    if entry.IsDir() {
        dirs++
    } else {
        files++
    }
}
fmt.Printf("workspace=%s files=%d dirs=%d\\n", absDir, files, dirs)`,
          },
          {
            type: 'prose',
            text: 'In `for _, entry := range entries`, `range` yields two values per iteration: `(index, element)`. Because we don’t need the numeric index here, Go lets us discard it using the blank identifier `_` (otherwise Go’s compiler forbids unused variables!).',
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-0-1',
        number: '0.1',
        title: 'Initialize the `anvil` Go module',
        artifact: 'go.mod & minimal main.go',
        goal: 'Verify your Go toolchain works locally and create a clean module named `example.com/anvil` with a `main.go` that prints a clean startup line and exits with code 0.',
        requirements: [
          'Install Go 1.22 or newer (`go version` succeeds).',
          'Create `go.mod` via `go mod init example.com/anvil`.',
          'Create `main.go` in `package main` with a `run() error` helper called from `main()` (calling `os.Exit(1)` on error and printing to `os.Stderr`).',
        ],
        edgeCases: [
          'Verify `go.mod` contains zero third-party `require` dependencies.',
          'Check that errors are printed to `os.Stderr`, not `os.Stdout`, so piping output stays clean later.',
        ],
        verifyCommand: 'go run .',
        hints: [
          'Keep `main()` tiny: `if err := run(); err != nil { fmt.Fprintln(os.Stderr, err); os.Exit(1) }`. This pattern lets `run()` use normal `return err` everywhere and makes `defer` cleanup work reliably (since `os.Exit` skips `defer`).',
        ],
      },
      {
        id: 'ex-0-2',
        number: '0.2',
        title: 'CLI Flag Parser & Workspace Validation',
        artifact: 'Flag dispatcher in main.go',
        goal: 'Teach `anvil` to accept `-dir`, `-prompt`, and `-version` flags, resolve the workspace path to an absolute path, and fail clearly if the directory does not exist.',
        requirements: [
          'Define `-dir` (default `.`), `-prompt` (default `""`), and `-version` (bool, default `false`).',
          'If `-version` is true, print `"anvil 0.1.0"` and return `nil`.',
          'Resolve `-dir` with `filepath.Abs` and verify it exists and is actually a directory via `os.Stat(absDir)` and `info.IsDir()`.',
        ],
        edgeCases: [
          'Passing `-dir /nonexistent/path` must exit with non-zero status and a clear message.',
          'Passing `-dir main.go` (a file, not a directory) must be rejected.',
        ],
        verifyCommand: 'go run . -dir . && go run . -dir ./main.go',
        hints: [
          'Look up `os.Stat` in Go docs (`go doc os.Stat`). The returned `FileInfo` has an `.IsDir()` method.',
          'You can also support positional prompt arguments with `flag.Args()` if `-prompt` is empty.',
        ],
      },
      {
        id: 'ex-0-3',
        number: '0.3',
        title: 'Workspace Probe',
        artifact: 'probeWorkspace helper function',
        goal: 'Write a helper that scans the top-level entries of the validated workspace directory using `os.ReadDir`, counts files vs. subdirectories (skipping `.git`), and prints a tidy 1-line summary.',
        requirements: [
          'Use `os.ReadDir(absDir)` to list entries.',
          'Skip hidden `.git` directory entries so counts reflect project content.',
          'Print the resolved root path, file count, and directory count cleanly.',
        ],
        edgeCases: [
          'Test on an empty temporary directory (`mkdir /tmp/empty-test && go run . -dir /tmp/empty-test`).',
          'Ensure unreadable subdirectories do not crash the top-level listing.',
        ],
        verifyCommand: 'go run . -dir .',
        hints: [
          '`os.ReadDir` returns `[]os.DirEntry`, already sorted alphabetically by filename. Each entry has `entry.Name()` and `entry.IsDir()`.',
        ],
      },
    ],
  },
  {
    id: 'part-1',
    number: 1,
    title: 'Raw HTTP & Talking to Your First Model',
    subtitle:
      'Skip vendor SDKs. Learn Go structs, JSON tags, `net/http`, env config, and piped stdin to send a real prompt over HTTPS and parse the model’s reply and token counts.',
    readTimeMinutes: 45,
    artifactBuilt: 'Single-turn `ask` client talking to one OpenAI-compatible HTTP endpoint',
    refactorFate: 'Intentionally hardcoded to one endpoint—we will replace this direct caller with a `Provider` interface in Part 3.',
    goConcepts: ['struct & JSON tags', 'encoding/json', 'net/http Client', 'context.WithTimeout', 'defer resp.Body.Close()', 'os.Getenv & os.Stdin.Stat'],
    agentConcepts: ['LLM HTTP wire format', 'Auth headers', 'Token usage accounting', 'HTTP error payloads'],
    sections: [
      {
        id: 'no-sdk-magic',
        title: '1.1 There is no magic inside an LLM SDK',
        blocks: [
          {
            type: 'prose',
            text: 'Beginners often assume talking to GPT, Claude, Gemini, or Llama requires a heavy official SDK. In reality, those SDKs are mostly thin wrappers that turn structs into JSON, send an HTTP `POST` request, and turn the JSON response back into structs.',
          },
          {
            type: 'prose',
            text: 'If you understand the raw HTTP request, you understand every provider on earth. Let’s inspect what an OpenAI-compatible Chat Completions request looks like on the wire (this exact shape works for OpenAI, Groq, Together, OpenRouter, vLLM, and Ollama’s `/v1` endpoint):',
          },
          {
            type: 'code',
            language: 'json',
            filename: 'wire_request.json',
            caption: 'The entire HTTP POST body for a single-turn completion.',
            code: `{
  "model": "gpt-4o-mini",
  "messages": [
    { "role": "user", "content": "Explain what a Go struct tag is in 2 sentences." }
  ]
}`,
          },
          {
            type: 'callout',
            kind: 'temporary',
            title: 'Why We Hardcode One Provider Here (And Delete It Later)',
            body: [
              'In Part 1, you will put this concrete request/response struct directly inside your `anvil` codebase and read `ANVIL_BASE_URL` + `ANVIL_API_KEY` from environment variables.',
              'Why? Because wrestling with raw JSON serialization and HTTP error bodies on *one* real API gives you muscle memory for what actually crosses the network. In Part 3, once we compare Anthropic and Gemini side-by-side, we will delete this hardcoded caller and replace it with a clean `Provider` interface.',
            ],
          },
        ],
      },
      {
        id: 'structs-and-json',
        title: '1.2 Go structs, JSON tags, and your first unit test',
        blocks: [
          {
            type: 'prose',
            text: 'In Go, a `struct` is a typed collection of fields—similar to a record or class without inheritance. To convert a Go struct to JSON (marshaling) and JSON back to a Go struct (unmarshaling), you attach **struct tags** inside backticks next to each field:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'json_tags_snippet.go',
            caption: 'Field names must be Capitalized so encoding/json can see them; tags control the JSON key name.',
            code: `type ChatMessage struct {
    Role    string \`json:"role"\`
    Content string \`json:"content"\`
}

type ChatRequest struct {
    Model     string        \`json:"model"\`
    Messages  []ChatMessage \`json:"messages"\`
    // omitempty skips sending the field if it is 0 / empty
    MaxTokens int           \`json:"max_tokens,omitempty"\`
}

type Usage struct {
    PromptTokens     int \`json:"prompt_tokens"\`
    CompletionTokens int \`json:"completion_tokens"\`
    TotalTokens      int \`json:"total_tokens"\`
}`,
          },
          {
            type: 'callout',
            kind: 'pitfall',
            title: 'The #1 Silent Go JSON Bug',
            body: [
              'If you accidentally write `role string` (lowercase `r`) instead of `Role string`, `encoding/json` silently ignores the field! It will neither serialize it out nor populate it when parsing the response, and it will **not** return an error.',
              'Whenever your JSON output is unexpectedly `{}` or missing fields, check capitalization first.',
            ],
          },
          {
            type: 'prose',
            text: 'To test JSON marshaling and unmarshaling in **Exercise 1.1**, create a file ending in `_test.go` (for example `llm_client_test.go`). Go compiles `_test.go` files only when you run `go test`. Here is how a unit test verifies struct serialization without making any network call:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'json_roundtrip_test_snippet.go',
            caption: 'Testing json.Marshal and json.Unmarshal using Go raw string literals (backticks).',
            code: `func TestChatJSON(t *testing.T) {
    req := ChatRequest{
        Model:    "gpt-4o-mini",
        Messages: []ChatMessage{{Role: "user", Content: "hi"}},
    }
    data, err := json.Marshal(req)
    if err != nil {
        t.Fatalf("marshal failed: %v", err)
    }
    if strings.Contains(string(data), "max_tokens") {
        t.Fatalf("expected max_tokens to be omitted when 0, got %s", data)
    }

    sample := \`{"choices":[{"message":{"role":"assistant","content":"hello"}}],"usage":{"total_tokens":12}}\`
    var parsed ChatResponse
    if err := json.Unmarshal([]byte(sample), &parsed); err != nil {
        t.Fatalf("unmarshal failed: %v", err)
    }
    if len(parsed.Choices) != 1 || parsed.Usage.TotalTokens != 12 {
        t.Fatalf("unexpected parsed response: %+v", parsed)
    }
}`,
          },
        ],
      },
      {
        id: 'net-http-discipline',
        title: '1.3 Environment config & production-safe `net/http` calls',
        blocks: [
          {
            type: 'prose',
            text: 'Before making the HTTP call in **Exercise 1.2**, read configuration from environment variables using `os.Getenv` (which returns `""` if unset) and normalize the base URL so trailing slashes never produce `//chat/completions`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'env_config_snippet.go',
            caption: 'Reading env vars with defaults and checking whether a target URL is local (no API key needed).',
            code: `func envOrDefault(key, fallback string) string {
    if v := strings.TrimSpace(os.Getenv(key)); v != "" {
        return v
    }
    return fallback
}

func isLocalURL(rawURL string) bool {
    u, err := url.Parse(rawURL)
    if err != nil {
        return false
    }
    host := u.Hostname()
    return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

// Usage:
baseURL := strings.TrimRight(envOrDefault("ANVIL_BASE_URL", "http://localhost:11434/v1"), "/")
endpoint := baseURL + "/chat/completions"`,
          },
          {
            type: 'prose',
            text: 'A common mistake in Go tutorials is calling `http.Post(...)` directly. That uses `http.DefaultClient`, which has **no timeout**—meaning a stalled API server can hang your coding harness forever. Always construct an `http.Client` with a timeout, attach a `context.Context`, and close `resp.Body` with `defer`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'http_post_snippet.go',
            caption: 'Building an authenticated POST request with context cancellation and non-200 error inspection.',
            code: `payload, err := json.Marshal(reqBody)
if err != nil {
    return ChatResponse{}, fmt.Errorf("marshal request: %w", err)
}

req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
if err != nil {
    return ChatResponse{}, fmt.Errorf("build request: %w", err)
}
req.Header.Set("Content-Type", "application/json")
if apiKey != "" {
    req.Header.Set("Authorization", "Bearer "+apiKey)
}

client := &http.Client{Timeout: 60 * time.Second}
resp, err := client.Do(req)
if err != nil {
    return ChatResponse{}, fmt.Errorf("http do: %w", err)
}
defer resp.Body.Close() // Runs automatically when this function returns

rawBody, err := io.ReadAll(resp.Body)
if err != nil {
    return ChatResponse{}, fmt.Errorf("read body: %w", err)
}
if resp.StatusCode < 200 || resp.StatusCode >= 300 {
    return ChatResponse{}, fmt.Errorf("api status %d: %s", resp.StatusCode, string(rawBody))
}`,
          },
          {
            type: 'prose',
            text: 'Look closely at the status check: `http.Client.Do` only returns a Go `err` on network failures (DNS failure, connection refused, timeout). If the model API returns `401 Unauthorized` or `429 Rate Limit`, `err` is `nil`! Checking `resp.StatusCode` and printing `rawBody` saves hours of debugging.',
          },
        ],
      },
      {
        id: 'reading-responses-and-usage',
        title: '1.4 Decoding choices, Stdout vs. Stderr, and reading piped Stdin',
        blocks: [
          {
            type: 'prose',
            text: 'Most LLM APIs return more than just text—they return metadata telling you *why* generation stopped (`finish_reason`) and how many input/output tokens were billed (`usage`). Tracking token usage from Day 1 matters because coding harnesses easily run 15–30 turns per task.',
          },
          {
            type: 'code',
            language: 'json',
            filename: 'wire_response.json',
            caption: 'Typical OpenAI-compatible response shape. Note choices is an array.',
            code: `{
  "id": "chatcmpl-9xK2",
  "choices": [
    {
      "index": 0,
      "message": { "role": "assistant", "content": "A struct tag attaches metadata..." },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 21,
    "completion_tokens": 34,
    "total_tokens": 55
  }
}`,
          },
          {
            type: 'prose',
            text: 'Notice `choices` is a slice (`[]Choice`). Always verify `len(parsed.Choices) > 0` before accessing `parsed.Choices[0]`, otherwise a malformed or filtered response will crash your program with an index-out-of-range panic.',
          },
          {
            type: 'prose',
            text: 'For **Exercise 1.3** and **Exercise 1.4**, Unix CLI discipline matters: keep `os.Stdout` strictly for the model’s actual answer, write token counts to `os.Stderr`, and detect piped `os.Stdin` using `os.Stdin.Stat()` so running `anvil` interactively without a pipe never hangs:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'stdio_pipes_snippet.go',
            caption: 'Checking if os.Stdin is piped via ModeCharDevice and keeping diagnostics on os.Stderr.',
            code: `func readPipedStdin() (string, error) {
    stat, err := os.Stdin.Stat()
    if err != nil {
        return "", err
    }
    // ModeCharDevice is set when stdin is an interactive keyboard terminal.
    // When it is NOT set (== 0), input is being piped or redirected from a file.
    if stat.Mode()&os.ModeCharDevice != 0 {
        return "", nil
    }
    raw, err := io.ReadAll(os.Stdin)
    if err != nil {
        return "", fmt.Errorf("read stdin: %w", err)
    }
    return strings.TrimSpace(string(raw)), nil
}

// Later, after receiving resp:
fmt.Println(resp.Choices[0].Message.Content)
if *verboseFlag {
    fmt.Fprintf(os.Stderr, "tokens: in=%d out=%d total=%d\\n",
        resp.Usage.PromptTokens, resp.Usage.CompletionTokens, resp.Usage.TotalTokens)
}`,
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-1-1',
        number: '1.1',
        title: 'Define Wire Request & Response Structs',
        artifact: 'llm_client.go (temporary single-provider file)',
        goal: 'Model the OpenAI-compatible `/v1/chat/completions` request and response payloads in Go structs with proper JSON tags.',
        requirements: [
          'Define `ChatMessage`, `ChatRequest`, `ChatResponse`, `Choice`, and `Usage` structs.',
          'Include `PromptTokens`, `CompletionTokens`, and `TotalTokens` inside `Usage`.',
          'Write a small unit test that marshals a `ChatRequest` and unmarshals a sample JSON string into `ChatResponse`, asserting all fields populate.',
        ],
        edgeCases: [
          'Verify `omitempty` on optional fields like `MaxTokens` so zero values are omitted.',
          'Check that an empty `Choices` slice is caught cleanly by your helper.',
        ],
        verifyCommand: 'go test -v ./...',
        hints: [
          'Use Go raw string literals (backticks `` `...` ``) in your `_test.go` file to store sample API JSON cleanly without escaping double quotes.',
        ],
      },
      {
        id: 'ex-1-2',
        number: '1.2',
        title: 'Build the `http.Client` Completion Caller',
        artifact: 'askOnce(ctx, cfg, prompt) function',
        goal: 'Wire `anvil` to read `ANVIL_API_KEY`, `ANVIL_BASE_URL` (defaulting to OpenAI or local Ollama `http://localhost:11434/v1`), and `ANVIL_MODEL`, send a single prompt, and print the reply.',
        requirements: [
          'Use `http.NewRequestWithContext` and an `http.Client` with a 60s timeout.',
          'Allow empty `ANVIL_API_KEY` when targeting `localhost` / local Ollama, but fail early with a helpful message if calling a remote URL without a key.',
          'Return a descriptive error containing the HTTP status code and response body on non-2xx responses.',
        ],
        edgeCases: [
          'Test against a deliberately wrong URL or invalid API key and confirm the error prints cleanly without panicking.',
          'Verify trailing slashes in `ANVIL_BASE_URL` do not produce `//chat/completions` (`strings.TrimRight`).',
        ],
        verifyCommand: 'ANVIL_MODEL=qwen2.5-coder:7b go run . -prompt "Say hello in Go"',
        hints: [
          '`strings.TrimRight(baseURL, "/") + "/chat/completions"` protects against inconsistent env vars.',
          'If you do not have a paid API key yet, install Ollama locally or use any free OpenAI-compatible endpoint—or test with `httptest.NewServer`!',
        ],
      },
      {
        id: 'ex-1-3',
        number: '1.3',
        title: 'Report Token Usage to Stderr',
        artifact: 'Usage line in CLI output',
        goal: 'Print the model reply to `os.Stdout` and print a quiet token accounting line (`tokens: in=X out=Y total=Z`) to `os.Stderr` when `-verbose` is enabled.',
        requirements: [
          'Add a `-verbose` boolean flag to `main.go`.',
          'Keep `os.Stdout` strictly reserved for the model answer so `anvil -prompt "..." > out.txt` works cleanly.',
          'Write token counts to `os.Stderr` only when `-verbose` is true.',
        ],
        edgeCases: [
          'Handle providers that omit `usage` (all fields 0) gracefully without crashing.',
        ],
        verifyCommand: 'go run . -verbose -prompt "What is 2+2?"',
        hints: [
          'Use `fmt.Fprintf(os.Stderr, "tokens: in=%d out=%d total=%d\\n", ...)` so diagnostics never pollute piped stdout.',
        ],
      },
      {
        id: 'ex-1-4',
        number: '1.4',
        title: 'Accept Multi-Line Prompts via Stdin',
        artifact: 'Pipe-friendly input reader',
        goal: 'Allow users to pipe code or multi-line questions into `anvil` (`cat main.go | anvil -prompt "Review this"` or `echo "hi" | anvil`).',
        requirements: [
          'Detect if `os.Stdin` is a pipe vs. interactive terminal using `os.Stdin.Stat()` and `info.Mode() & os.ModeCharDevice == 0`.',
          'Read piped stdin via `io.ReadAll(os.Stdin)` and combine it cleanly with `-prompt` if both are present.',
          'Error cleanly if neither `-prompt` nor piped stdin was provided.',
        ],
        edgeCases: [
          'Running `go run .` interactively with no `-prompt` must NOT hang waiting forever on `os.Stdin`—the `ModeCharDevice` check prevents that.',
        ],
        verifyCommand: 'echo "Explain Go interfaces briefly" | go run .',
        hints: [
          'When `stat.Mode()&os.ModeCharDevice == 0`, stdin is redirected or piped from another command.',
        ],
      },
    ],
  },
  {
    id: 'part-2',
    number: 2,
    title: 'Naive Tool Parsing & Why Text Protocols Break',
    subtitle:
      'Give the model its first superpower—reading a local file—using a prompt-engineered XML tag parser, then deliberately break it with table-driven tests to see why JSON Tool Calling exists.',
    readTimeMinutes: 35,
    artifactBuilt: 'Prompt-driven `<read_file>` tag parser (`parseToolTag`) + 1-step file reader',
    refactorFate: 'Intentionally deleted in Part 4 and replaced by native JSON Schema tool calling.',
    goConcepts: ['strings.Cut & TrimSpace', 'raw string literals', 'os.ReadFile', 'testing.T', 'table-driven tests & t.Run'],
    agentConcepts: ['Prompt-based tool invocation', 'System prompt contracts', 'Fragility of unstructured text parsing'],
    sections: [
      {
        id: 'giving-model-eyes',
        title: '2.1 How do you let a text-only model read a file?',
        blocks: [
          {
            type: 'prose',
            text: 'Before modern APIs added native `tools` JSON schemas, early agents solved tool use with a clever trick: **teach the model a mini text syntax in the system prompt**. If the model wants to read a file, it outputs a specific tag instead of guessing the answer:',
          },
          {
            type: 'code',
            language: 'text',
            filename: 'system_prompt.txt',
            caption: 'A naive system prompt contract instructing the model to emit XML-like tags.',
            code: `You are a coding assistant working in a Go repository.
If you need to inspect a file before answering, reply ONLY with:
<read_file path="relative/path/to/file.go" />
Do not guess file contents. Wait for the file contents in the next message.`,
          },
          {
            type: 'prose',
            text: 'Your Go program inspects the model’s text reply. If it sees `<read_file path="..." />`, it reads that file from disk, appends the contents as a new `user` message (`File main.go contents:\n...`), and sends the conversation back to the model for the real answer.',
          },
        ],
      },
      {
        id: 'parsing-in-go',
        title: '2.2 String slicing with `strings.Cut` & table-driven tests',
        blocks: [
          {
            type: 'prose',
            text: 'Go’s `strings` package makes scanning text straightforward without regex overhead. `strings.Cut` splits a string around the first occurrence of a separator and returns `(before, after, found)`—one of the cleanest functions in Go’s standard library:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'naive_parser_snippet.go',
            caption: 'Using strings.Cut to extract the path attribute from <read_file path="..." />.',
            code: `func parseReadFileTag(reply string) (path string, ok bool) {
    // Look for the opening prefix
    _, after, found := strings.Cut(reply, \`<read_file path="\`)
    if !found {
        return "", false
    }
    // Slice up to the closing quote
    path, _, found = strings.Cut(after, \`"\`)
    if !found {
        return "", false
    }
    path = strings.TrimSpace(path)
    if path == "" {
        return "", false
    }
    return path, true
}`,
          },
          {
            type: 'prose',
            text: 'For **Exercise 2.2**, you will write a **table-driven test**—the gold standard testing pattern in Go. Instead of copying and pasting 8 separate `Test...` functions, define a slice of anonymous test-case structs and run each case with `t.Run`:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'table_test_snippet.go',
            caption: 'Idiomatic Go table-driven test structure using anonymous structs and t.Run.',
            code: `func TestParseReadFileTag(t *testing.T) {
    cases := []struct {
        name     string
        input    string
        wantPath string
        wantOK   bool
    }{
        {
            name:     "clean tag",
            input:    \`<read_file path="go.mod" />\`,
            wantPath: "go.mod",
            wantOK:   true,
        },
        {
            name:     "empty path rejected",
            input:    \`<read_file path="  " />\`,
            wantPath: "",
            wantOK:   false,
        },
        {
            name:     "plain prose",
            input:    "Here is the answer without calling tools.",
            wantPath: "",
            wantOK:   false,
        },
    }

    for _, tc := range cases {
        t.Run(tc.name, func(t *testing.T) {
            gotPath, gotOK := parseReadFileTag(tc.input)
            if gotOK != tc.wantOK || gotPath != tc.wantPath {
                t.Fatalf("got (%q, %v), want (%q, %v)", gotPath, gotOK, tc.wantPath, tc.wantOK)
            }
        })
    }
}`,
          },
        ],
      },
      {
        id: 'why-this-breaks',
        title: '2.3 Wiring the 2-turn read flow & watching text protocols break',
        blocks: [
          {
            type: 'prose',
            text: 'In **Exercise 2.3**, when `parseReadFileTag` returns `ok == true`, you read the file with `os.ReadFile`, append the assistant’s tag reply and the file contents (or error!) to your `messages` slice, and issue one follow-up call:',
          },
          {
            type: 'code',
            language: 'go',
            filename: 'two_turn_read_snippet.go',
            caption: 'Maintaining alternating assistant/user turns and returning disk errors as text observations.',
            code: `messages := []ChatMessage{
    {Role: "system", Content: systemPrompt},
    {Role: "user", Content: userPrompt},
}

reply, usage1, err := askMessages(ctx, cfg, messages)
if err != nil {
    return err
}

if path, ok := parseReadFileTag(reply); ok {
    fullPath := filepath.Join(absDir, path)
    data, readErr := os.ReadFile(fullPath)

    var observation string
    if readErr != nil {
        // Don't crash! Let the model see why the read failed.
        observation = fmt.Sprintf("Error reading %s: %v", path, readErr)
    } else {
        observation = fmt.Sprintf("Contents of %s:\\n%s", path, string(data))
    }

    messages = append(messages,
        ChatMessage{Role: "assistant", Content: reply},
        ChatMessage{Role: "user", Content: observation},
    )
    reply, _, err = askMessages(ctx, cfg, messages)
    if err != nil {
        return err
    }
}
fmt.Println(reply)`,
          },
          {
            type: 'prose',
            text: 'Now try breaking your own parser! What happens if the model tries to explain the syntax in Markdown (` ```xml\n<read_file path="example.go" />\n``` `) or uses single quotes (`path=\'go.mod\'`)? Your `strings.Cut` parser cannot distinguish **mentioning** a tag in prose from **invoking** a tool.',
          },
          {
            type: 'callout',
            kind: 'temporary',
            title: 'Lesson Learned — Why Part 4 Deletes This Parser',
            body: [
              'Every generation of early coding agents hit this exact wall. Fixing edge case after edge case in regex/XML text parsers is a losing battle.',
              'Modern LLM APIs solve this at the decoding/schema layer: the model emits structured `tool_calls` separated from prose `content` at the API boundary. Building this fragile parser first makes the architecture in Parts 3 and 4 click immediately.',
            ],
          },
        ],
      },
    ],
    exercises: [
      {
        id: 'ex-2-1',
        number: '2.1',
        title: 'Write the System Prompt & Tag Extractor',
        artifact: 'naive_tool.go',
        goal: 'Add a system message to your Part 1 request and implement `parseReadFileTag(reply string) (string, bool)` using `strings.Cut`.',
        requirements: [
          'Prepend a `role: "system"` message instructing the model how to emit `<read_file path="..." />`.',
          'Implement `parseReadFileTag` handling whitespace cleanly.',
          'Reject empty paths like `<read_file path="" />`.',
        ],
        edgeCases: [
          'Prose before or after the tag (e.g., `"Sure, let me check:\\n<read_file path=\\"go.mod\\" />"`).',
          'Plain answers with no tag must return `("", false)`.',
        ],
        verifyCommand: 'go test -v ./...',
        hints: [
          'Keep `parseReadFileTag` as a pure function (`string -> (string, bool)`) with no disk I/O so it is trivial to unit-test.',
        ],
      },
      {
        id: 'ex-2-2',
        number: '2.2',
        title: 'Write Adversarial Unit Tests That Expose Failure Modes',
        artifact: 'naive_tool_test.go',
        goal: 'Build a table-driven test suite covering valid tags, malformed tags, and at least two adversarial cases where naive text parsing gets tricked.',
        requirements: [
          'Use `[]struct{ name, input, wantPath string; wantOK bool }` with `t.Run`.',
          'Include a test where `<read_file path="x.go" />` appears inside a Markdown code block (` ```xml ... ``` `).',
          'Include a test with single quotes or swapped attribute order.',
        ],
        edgeCases: [
          'Observe which tests pass and which fail—document the limitation in a brief comment above the parser.',
        ],
        verifyCommand: 'go test -v -run TestParseReadFileTag ./...',
        hints: [
          'If you want to guard against code blocks temporarily, notice how messy tracking triple backticks gets—that discomfort is the point of this exercise.',
        ],
      },
      {
        id: 'ex-2-3',
        number: '2.3',
        title: 'Wire a 1-Step Read-and-Answer Flow',
        artifact: '2-turn read loop in anvil',
        goal: 'When the model replies with `<read_file path="..." />`, read the file relative to `-dir` via `os.ReadFile`, append the contents to `messages`, and call the model a second time for its final answer.',
        requirements: [
          'Join `-dir` and the requested relative path with `filepath.Join` (we will harden path traversal in Part 5!).',
          'If `os.ReadFile` fails (e.g. file not found), feed the error text back to the model as a user message instead of crashing.',
          'Make sure the final answer prints cleanly to `os.Stdout`.',
        ],
        edgeCases: [
          'Ask: `"What Go module name is in go.mod?"` and verify the model reads `go.mod` and reports `example.com/anvil`.',
          'Ask about a nonexistent file `"missing.txt"` and verify the model gracefully reports it does not exist.',
        ],
        verifyCommand: 'go run . -dir . -prompt "Read go.mod and tell me the module name"',
        hints: [
          'Append the model’s `<read_file .../>` reply as `{Role: "assistant", Content: reply}` first, then append `{Role: "user", Content: filePayload}` so the conversation remains valid alternating turns.',
        ],
      },
    ],
  },
];
