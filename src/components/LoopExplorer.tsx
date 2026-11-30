import { useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { CodeBlock } from './CodeBlock';

type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'ollama';

const PROVIDERS: { id: ProviderId; label: string; endpoint: string }[] = [
  { id: 'openai', label: 'OpenAI', endpoint: 'POST /v1/chat/completions' },
  { id: 'anthropic', label: 'Anthropic', endpoint: 'POST /v1/messages' },
  { id: 'gemini', label: 'Gemini', endpoint: 'POST /v1beta/models/...:generateContent' },
  { id: 'ollama', label: 'Ollama', endpoint: 'POST http://localhost:11434/api/chat' },
];

interface LoopStep {
  stepNumber: number;
  phase: string;
  actor: 'Harness (Go)' | 'Model API' | 'Tool Runtime';
  summary: string;
  goState: string;
  wirePayloads: Record<ProviderId, string>;
}

const LOOP_STEPS: LoopStep[] = [
  {
    stepNumber: 1,
    phase: 'Initialize Context & Send Prompt',
    actor: 'Harness (Go)',
    summary:
      'The Go loop wraps the system instructions, workspace tree, tool schemas, and user prompt into canonical provider.Message structs, then delegates translation to the chosen Provider adapter.',
    goState: `messages := []provider.Message{
  {Role: "system", Text: systemPrompt},
  {Role: "user",   Text: "Fix the nil panic in parser.go and run tests"},
}
resp, err := client.Complete(ctx, messages, registry.Schemas())`,
    wirePayloads: {
      openai: `{
  "model": "gpt-4.1",
  "messages": [
    {"role": "system", "content": "You are a coding harness..."},
    {"role": "user", "content": "Fix the nil panic in parser.go and run tests"}
  ],
  "tools": [{"type": "function", "function": {"name": "read_file", "parameters": {...}}}]
}`,
      anthropic: `{
  "model": "claude-sonnet-4-20250514",
  "max_tokens": 4096,
  "system": "You are a coding harness...",
  "messages": [
    {"role": "user", "content": "Fix the nil panic in parser.go and run tests"}
  ],
  "tools": [{"name": "read_file", "input_schema": {...}}]
}`,
      gemini: `{
  "systemInstruction": {"parts": [{"text": "You are a coding harness..."}]},
  "contents": [
    {"role": "user", "parts": [{"text": "Fix the nil panic in parser.go and run tests"}]}
  ],
  "tools": [{"functionDeclarations": [{"name": "read_file", "parameters": {...}}]}]
}`,
      ollama: `{
  "model": "qwen2.5-coder:14b",
  "stream": false,
  "messages": [
    {"role": "system", "content": "You are a coding harness..."},
    {"role": "user", "content": "Fix the nil panic in parser.go and run tests"}
  ],
  "tools": [{"type": "function", "function": {"name": "read_file", "parameters": {...}}}]
}`,
    },
  },
  {
    stepNumber: 2,
    phase: 'Model Requests a Tool Call',
    actor: 'Model API',
    summary:
      'The model does not execute code. It emits a structured JSON intent asking the harness to run read_file on parser.go. Each adapter normalizes that payload back into one canonical ToolCall.',
    goState: `// Normalized by adapter.Complete():
resp.ToolCalls == []provider.ToolCall{
  {
    ID:   "call_91a",
    Name: "read_file",
    Args: json.RawMessage(\`{"path":"parser.go"}\`),
  },
}`,
    wirePayloads: {
      openai: `{
  "choices": [{
    "finish_reason": "tool_calls",
    "message": {
      "role": "assistant",
      "tool_calls": [{
        "id": "call_91a",
        "type": "function",
        "function": {"name": "read_file", "arguments": "{\\"path\\":\\"parser.go\\"}"}
      }]
    }
  }]
}`,
      anthropic: `{
  "stop_reason": "tool_use",
  "content": [
    {
      "type": "tool_use",
      "id": "toolu_01X",
      "name": "read_file",
      "input": {"path": "parser.go"}
    }
  ]
}`,
      gemini: `{
  "candidates": [{
    "content": {
      "role": "model",
      "parts": [{
        "functionCall": {
          "name": "read_file",
          "args": {"path": "parser.go"}
        }
      }]
    }
  }]
}`,
      ollama: `{
  "message": {
    "role": "assistant",
    "content": "",
    "tool_calls": [{
      "function": {"name": "read_file", "arguments": {"path": "parser.go"}}
    }]
  },
  "done": true
}`,
    },
  },
  {
    stepNumber: 3,
    phase: 'Sandboxed Local Execution',
    actor: 'Tool Runtime',
    summary:
      'The Go harness checks ResolveSafePath(root, "parser.go") to block directory traversal, reads the file, truncates if oversized, and appends a tool-result message.',
    goState: `safePath, err := sandbox.ResolveSafePath(workspaceRoot, args.Path)
out, err := tools.Dispatch(ctx, call.Name, call.Args)
messages = append(messages,
  provider.AssistantToolCalls(resp.ToolCalls),
  provider.ToolResult(call.ID, call.Name, out),
)`,
    wirePayloads: {
      openai: `{
  "role": "tool",
  "tool_call_id": "call_91a",
  "content": "12: func Parse(cfg *Config) string {\\n13:   return cfg.Mode // nil panic!\\n14: }"
}`,
      anthropic: `{
  "role": "user",
  "content": [{
    "type": "tool_result",
    "tool_use_id": "toolu_01X",
    "content": "12: func Parse(cfg *Config) string {\\n13:   return cfg.Mode // nil panic!\\n14: }"
  }]
}`,
      gemini: `{
  "role": "user",
  "parts": [{
    "functionResponse": {
      "name": "read_file",
      "response": {"output": "12: func Parse(cfg *Config) string {\\n13:   return cfg.Mode..."}
    }
  }]
}`,
      ollama: `{
  "role": "tool",
  "content": "12: func Parse(cfg *Config) string {\\n13:   return cfg.Mode // nil panic!\\n14: }"
}`,
    },
  },
  {
    stepNumber: 4,
    phase: 'Edit File & Run Verification',
    actor: 'Tool Runtime',
    summary:
      'On iteration 2, the model proposes edit_file with an exact old_str -> new_str diff. After user approval (or auto-mode), it calls run_command("go test ./...") to verify the fix.',
    goState: `// Iteration 2 -> edit_file("parser.go", oldStr, newStr)
// Iteration 3 -> run_command("go test ./...")
// Output: "PASS ok example.com/pkg 0.14s"
// Harness feeds test stdout back to the model.`,
    wirePayloads: {
      openai: `{
  "role": "tool",
  "tool_call_id": "call_93c",
  "content": "exit_code=0\\nok  \\texample.com/pkg\\t0.142s"
}`,
      anthropic: `{
  "role": "user",
  "content": [{
    "type": "tool_result",
    "tool_use_id": "toolu_03Z",
    "content": "exit_code=0\\nok  \\texample.com/pkg\\t0.142s"
  }]
}`,
      gemini: `{
  "role": "user",
  "parts": [{
    "functionResponse": {
      "name": "run_command",
      "response": {"output": "exit_code=0\\nok  \\texample.com/pkg\\t0.142s"}
    }
  }]
}`,
      ollama: `{
  "role": "tool",
  "content": "exit_code=0\\nok  \\texample.com/pkg\\t0.142s"
}`,
    },
  },
  {
    stepNumber: 5,
    phase: 'Loop Exit & Final Summary',
    actor: 'Model API',
    summary:
      'When the model responds with plain text and zero ToolCalls, the harness exits the for-loop, reports token usage, and prints the verified explanation.',
    goState: `if len(resp.ToolCalls) == 0 {
  fmt.Println(resp.Text)
  break // Agent loop terminates cleanly
}`,
    wirePayloads: {
      openai: `{
  "choices": [{
    "finish_reason": "stop",
    "message": {
      "role": "assistant",
      "content": "Added a nil guard in Parse() in parser.go and verified go test ./... passes."
    }
  }]
}`,
      anthropic: `{
  "stop_reason": "end_turn",
  "content": [
    {"type": "text", "text": "Added a nil guard in Parse() in parser.go and verified go test ./... passes."}
  ]
}`,
      gemini: `{
  "candidates": [{
    "finishReason": "STOP",
    "content": {
      "role": "model",
      "parts": [{"text": "Added a nil guard in Parse() in parser.go and verified go test ./... passes."}]
    }
  }]
}`,
      ollama: `{
  "message": {
    "role": "assistant",
    "content": "Added a nil guard in Parse() in parser.go and verified go test ./... passes."
  },
  "done": true
}`,
    },
  },
];

export function LoopExplorer() {
  const [stepIdx, setStepIdx] = useState(0);
  const [provider, setProvider] = useState<ProviderId>('openai');

  const step = LOOP_STEPS[stepIdx];
  const activeProviderMeta = PROVIDERS.find((p) => p.id === provider)!;

  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-col gap-4 border-b border-slate-200 p-5 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
            Interactive Wire & Loop Explorer
          </p>
          <h3 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
            How one Go loop drives four completely different model APIs
          </h3>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950"
          role="tablist"
          aria-label="Select model provider wire format"
        >
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={provider === p.id}
              onClick={() => setProvider(p.id)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                provider === p.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Step selector strip */}
      <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40">
        {LOOP_STEPS.map((item, idx) => {
          const isCurrent = idx === stepIdx;
          return (
            <button
              key={item.stepNumber}
              type="button"
              onClick={() => setStepIdx(idx)}
              className={`flex flex-col items-start gap-0.5 border-r last:border-r-0 border-slate-200 px-3 py-3 text-left transition-colors dark:border-slate-800 ${
                isCurrent
                  ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 hover:bg-slate-100/60 dark:text-slate-400 dark:hover:bg-slate-900/40'
              }`}
            >
              <span className="font-mono text-[11px] font-medium tabular-nums text-sky-700 dark:text-sky-400">
                Step 0{item.stepNumber}
              </span>
              <span className="hidden text-xs font-medium sm:block truncate w-full">
                {item.phase}
              </span>
            </button>
          );
        })}
      </div>

      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums">
                Step {step.stepNumber} of {LOOP_STEPS.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>Active Component: {step.actor}</span>
            </div>
            <h4 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
              {step.phase}
            </h4>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              disabled={stepIdx === 0}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(LOOP_STEPS.length - 1, i + 1))}
              disabled={stepIdx === LOOP_STEPS.length - 1}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setStepIdx(0)}
              aria-label="Reset loop simulation"
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {step.summary}
        </p>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Canonical Go Loop (Unchanged Across All Models)
            </p>
            <CodeBlock code={step.goState} language="go" filename="internal/agent/loop.go" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Translated Wire JSON · {activeProviderMeta.endpoint}
            </p>
            <CodeBlock
              code={step.wirePayloads[provider]}
              language="json"
              filename={`adapter_${provider}.json`}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
