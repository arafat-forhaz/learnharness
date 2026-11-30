import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { COURSE_PARTS, TOTAL_EXERCISES, TOTAL_READ_MINUTES } from './data/curriculum';
import { ArticleBlock } from './components/ArticleRenderer';
import { ExerciseCard, renderInlineProse } from './components/ExerciseCard';
import { LoopExplorer } from './components/LoopExplorer';
import { CodeBlock } from './components/CodeBlock';

type ActiveView = 'overview' | 'curriculum' | 'exercises' | 'architecture';
type ExerciseFilter = 'all' | 'remaining' | 'completed';

const STORAGE_PROGRESS_KEY = 'anvil_guide_completed_exercises_v1';
const STORAGE_PART_KEY = 'anvil_guide_active_part_v1';
const STORAGE_THEME_KEY = 'anvil_guide_theme_v1';

const FINAL_TREE_SNIPPET = `anvil/
├── go.mod                      # module example.com/anvil (0 external requires)
├── main.go                     # CLI flags, stdin, signal.NotifyContext, wiring
└── internal/
    ├── provider/
    │   ├── types.go            # Canonical Client interface, Message, ToolCall
    │   ├── sse.go              # Zero-dependency Server-Sent Events scanner
    │   ├── openai.go           # OpenAI / Ollama / Groq / vLLM adapter
    │   ├── anthropic.go        # Anthropic Messages adapter
    │   └── gemini.go           # Google Gemini generateContent adapter
    ├── tools/
    │   ├── registry.go         # Sorted ToolDef list + error-as-observation dispatch
    │   ├── read_tools.go       # list_files, read_file, grep_search
    │   ├── write_tools.go      # surgical edit_file + atomic write_file
    │   └── shell.go            # timeout-bounded run_command
    ├── sandbox/
    │   ├── path.go             # ResolveSafePath (blocks .. & symlink escapes)
    │   └── diff.go             # Unified diff preview for approval prompts
    ├── contextmgr/
    │   ├── truncate.go         # Head-tail line-aware tool output capping
    │   ├── compact.go          # Turn-pair safe summarization at 75% budget
    │   └── session.go          # JSONL session save & -resume loader
    ├── prompt/
    │   ├── system_base.txt     # Embedded via //go:embed
    │   ├── repomap.go          # .gitignore-aware workspace map
    │   └── builder.go          # Combines base prompt + AGENTS.md + repo map
    └── agent/
        ├── loop.go             # Bounded ReAct loop + [y/N] approval gate
        ├── trace.go            # Optional --trace JSONL transcript logger
        └── e2e_test.go         # ScriptedProvider deterministic test suite`;

export default function App() {
  const [view, setView] = useState<ActiveView>('overview');
  const [activePartId, setActivePartId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_PART_KEY) || COURSE_PARTS[0].id;
    } catch {
      return COURSE_PARTS[0].id;
    }
  });
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROGRESS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore storage failure
    }
    return false;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [exerciseFilter, setExerciseFilter] = useState<ExerciseFilter>('all');

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(completedIds));
    } catch {
      // Ignore storage error
    }
  }, [completedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PART_KEY, activePartId);
    } catch {
      // Ignore storage error
    }
  }, [activePartId]);

  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);

  const activePartIndex = Math.max(
    0,
    COURSE_PARTS.findIndex((p) => p.id === activePartId)
  );
  const activePart = COURSE_PARTS[activePartIndex] || COURSE_PARTS[0];

  const toggleExercise = (id: string) => {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const openPart = (partId: string, anchorId?: string) => {
    setActivePartId(partId);
    setView('curriculum');
    setMobileMenuOpen(false);
    setSearchQuery('');
    if (anchorId) {
      requestAnimationFrame(() => {
        setTimeout(() => {
          document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
        }, 40);
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const navigateView = (nextView: ActiveView) => {
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Determine the next incomplete part for the single primary header CTA
  const resumePart = useMemo(() => {
    const firstIncomplete = COURSE_PARTS.find((part) =>
      part.exercises.some((ex) => !completedSet.has(ex.id))
    );
    return firstIncomplete || COURSE_PARTS[0];
  }, [completedSet]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: {
      partId: string;
      partNumber: number;
      title: string;
      kind: string;
      anchorId?: string;
    }[] = [];

    for (const part of COURSE_PARTS) {
      if (
        part.title.toLowerCase().includes(q) ||
        part.subtitle.toLowerCase().includes(q) ||
        part.goConcepts.some((c) => c.toLowerCase().includes(q)) ||
        part.agentConcepts.some((c) => c.toLowerCase().includes(q))
      ) {
        results.push({
          partId: part.id,
          partNumber: part.number,
          title: part.title,
          kind: 'Module',
        });
      }
      for (const sec of part.sections) {
        if (sec.title.toLowerCase().includes(q)) {
          results.push({
            partId: part.id,
            partNumber: part.number,
            title: sec.title,
            kind: 'Section',
            anchorId: sec.id,
          });
        }
      }
      for (const ex of part.exercises) {
        if (
          ex.title.toLowerCase().includes(q) ||
          ex.goal.toLowerCase().includes(q) ||
          ex.number.includes(q)
        ) {
          results.push({
            partId: part.id,
            partNumber: part.number,
            title: `Exercise ${ex.number}: ${ex.title}`,
            kind: 'Exercise',
            anchorId: `exercise-${ex.id}`,
          });
        }
      }
    }
    return results.slice(0, 10);
  }, [searchQuery]);

  const activePartCompletedCount = activePart.exercises.filter((ex) =>
    completedSet.has(ex.id)
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => navigateView('overview')}
            className="text-base font-bold tracking-tight text-slate-900 hover:text-sky-700 dark:text-slate-50 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            Anvil Guide
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400"
          >
            {(
              [
                ['overview', 'Overview'],
                ['curriculum', 'Curriculum'],
                ['exercises', 'Exercises'],
                ['architecture', 'Architecture'],
              ] as const
            ).map(([key, label]) => {
              const active = view === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigateView(key)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'border-sky-600 text-slate-900 dark:border-sky-400 dark:text-white'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300 dark:hover:text-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openPart(resumePart.id)}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              {completedIds.length === 0
                ? 'Start Part 0'
                : `Continue Part ${resumePart.number}`}
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Toolbar (below header, houses mobile menu, search, and theme switch) */}
      <div className="border-b border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
              aria-label="Open course navigation"
            >
              <Menu className="h-4 w-4" />
              <span>Menu & Parts</span>
            </button>

            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Go concepts, parts, or exercises..."
                aria-label="Search course content"
                className="w-full min-h-[38px] rounded-md border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              {searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {searchResults.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => openPart(item.partId, item.anchorId)}
                      className="flex w-full items-center justify-between gap-3 border-b last:border-b-0 border-slate-100 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/70"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Part {item.partNumber} · {item.kind}
                        </p>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              Progress: {completedIds.length}/{TOTAL_EXERCISES} exercises
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {darkMode ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-80 max-w-[85vw] flex-col overflow-y-auto border-r border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                Course Navigation
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              {(
                [
                  ['overview', 'Overview'],
                  ['curriculum', 'Curriculum'],
                  ['exercises', 'Exercises'],
                  ['architecture', 'Architecture'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigateView(key)}
                  className={`min-h-[40px] rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                    view === key
                      ? 'border-sky-600 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950/50 dark:text-sky-300'
                      : 'border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <p className="mt-6 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Modules (Parts 0–9)
            </p>
            <ul className="mt-2 space-y-1">
              {COURSE_PARTS.map((part) => {
                const done = part.exercises.filter((e) => completedSet.has(e.id)).length;
                const isSelected = view === 'curriculum' && activePart.id === part.id;
                return (
                  <li key={part.id}>
                    <button
                      type="button"
                      onClick={() => openPart(part.id)}
                      className={`flex w-full items-start justify-between gap-2 rounded-md px-3 py-2.5 text-left text-xs transition-colors ${
                        isSelected
                          ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
                      }`}
                    >
                      <span className="leading-snug">
                        Part {part.number}: {part.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                        {done}/{part.exercises.length}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1">
        {view === 'overview' && (
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
            {/* Hero Section */}
            <section className="max-w-3xl">
              <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                Hands-on systems curriculum · Pure standard-library Go
              </p>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.12] dark:text-slate-50">
                Build a model-agnostic coding harness from scratch.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-300">
                No agent frameworks, no vendor LLM SDKs, and no assumed Go experience. Across ten
                progressive modules, you will write every line of a working terminal coding agent
                named <code className="font-mono text-slate-900 dark:text-slate-100">anvil</code>{' '}
                using only Go’s standard library—guided by focused code snippets and verifiable
                exercises.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => openPart('part-0')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Start Part 0</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateView('architecture')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Explore Wire Architecture</span>
                </button>
              </div>
            </section>

            {/* Full-width 4-column Course Summary Strip */}
            <section className="mt-10 grid grid-cols-2 gap-4 border-y border-slate-200 py-6 sm:grid-cols-4 dark:border-slate-800">
              <div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  {COURSE_PARTS.length} Parts
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Zero to tested static binary
                </p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  {TOTAL_EXERCISES} Exercises
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Snippets & tests, never full spoilers
                </p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  0 Dependencies
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Pure vanilla Go standard library
                </p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  ~{Math.round(TOTAL_READ_MINUTES / 60)} Hours
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Self-paced reading + coding
                </p>
              </div>
            </section>

            {/* Full 10-Part Syllabus List */}
            <section className="mt-12">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-50">
                  Curriculum Index
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Every module outputs a working piece of the final harness
                </span>
              </div>

              <div className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
                {COURSE_PARTS.map((part) => {
                  const doneCount = part.exercises.filter((e) =>
                    completedSet.has(e.id)
                  ).length;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      onClick={() => openPart(part.id)}
                      className="flex w-full flex-col gap-3 p-5 text-left transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-900"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                            Part {String(part.number).padStart(2, '0')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{part.readTimeMinutes} min read</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {doneCount}/{part.exercises.length} exercises
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {part.title}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400">
                          {renderInlineProse(part.artifactBuilt)}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 shrink-0">
                        <span>Read module</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {view === 'curriculum' && (
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
            <div className="flex gap-10">
              {/* Desktop Left Sidebar */}
              <aside className="hidden lg:block w-64 shrink-0">
                <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Course Parts
                  </p>
                  <nav aria-label="Course parts" className="mt-2.5 space-y-1">
                    {COURSE_PARTS.map((part) => {
                      const isCurrent = part.id === activePart.id;
                      const done = part.exercises.filter((e) =>
                        completedSet.has(e.id)
                      ).length;
                      return (
                        <div key={part.id}>
                          <button
                            type="button"
                            onClick={() => openPart(part.id)}
                            className={`flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                              isCurrent
                                ? 'bg-sky-50 font-semibold text-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900'
                            }`}
                          >
                            <span className="leading-snug">
                              <span className="font-mono tabular-nums mr-1.5">
                                {part.number}.
                              </span>
                              {part.title}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                              {done}/{part.exercises.length}
                            </span>
                          </button>

                          {isCurrent && (
                            <ul className="mt-1 mb-2 ml-4 space-y-1 border-l border-slate-200 pl-3 dark:border-slate-800">
                              {part.sections.map((sec) => (
                                <li key={sec.id}>
                                  <a
                                    href={`#${sec.id}`}
                                    className="block py-1 text-[11.5px] leading-snug text-slate-600 hover:text-sky-700 dark:text-slate-400 dark:hover:text-sky-400"
                                  >
                                    {sec.title}
                                  </a>
                                </li>
                              ))}
                              <li>
                                <a
                                  href="#part-exercises"
                                  className="block py-1 text-[11.5px] font-medium text-sky-700 hover:underline dark:text-sky-400"
                                >
                                  Exercises ({part.exercises.length})
                                </a>
                              </li>
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </nav>
                </div>
              </aside>

              {/* Main Fullstack Open-style Reading Canvas */}
              <article className="min-w-0 flex-1 max-w-[74ch]">
                <header className="border-b border-slate-200 pb-6 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-sky-700 dark:text-sky-400 tabular-nums">
                      Part {String(activePart.number).padStart(2, '0')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activePart.readTimeMinutes} min read</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {activePartCompletedCount}/{activePart.exercises.length} exercises done
                    </span>
                  </div>

                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-slate-50">
                    {activePart.title}
                  </h1>
                  <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-300">
                    {renderInlineProse(activePart.subtitle)}
                  </p>

                  {/* Module Deliverable & Lifecycle Card */}
                  <div className="mt-6 grid gap-4 rounded-lg border border-slate-200 bg-white p-4 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/60">
                    <div>
                      <p className="font-semibold text-slate-500 dark:text-slate-400">
                        What You Build Here
                      </p>
                      <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                        {renderInlineProse(activePart.artifactBuilt)}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-500 dark:text-slate-400">
                        Role in Final Product
                      </p>
                      <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                        {renderInlineProse(activePart.refactorFate)}
                      </p>
                    </div>
                    <div className="sm:col-span-2 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Go concepts:{' '}
                      </span>
                      {activePart.goConcepts.join(' · ')}
                    </div>
                  </div>
                </header>

                {/* Sections */}
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {activePart.sections.map((section) => (
                    <section key={section.id} id={section.id} className="py-8 scroll-mt-20">
                      <h2 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
                        {renderInlineProse(section.title)}
                      </h2>
                      <div className="mt-4">
                        {section.blocks.map((block, bIdx) => (
                          <ArticleBlock key={bIdx} block={block} />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>

                {/* Exercises Section */}
                <section
                  id="part-exercises"
                  className="border-t border-slate-200 pt-8 scroll-mt-20 dark:border-slate-800"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
                        Part {activePart.number} Exercises
                      </h2>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                        Implement each task in your local <code className="font-mono">anvil</code>{' '}
                        repo and run the verification command before checking it off.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {activePartCompletedCount}/{activePart.exercises.length} completed
                    </span>
                  </div>

                  <div className="mt-6 space-y-5">
                    {activePart.exercises.map((exercise) => (
                      <ExerciseCard
                        key={exercise.id}
                        exercise={exercise}
                        completed={completedSet.has(exercise.id)}
                        onToggleComplete={toggleExercise}
                      />
                    ))}
                  </div>
                </section>

                {/* Bottom Previous / Next Module Navigation */}
                <nav
                  aria-label="Part navigation"
                  className="mt-12 flex flex-col gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
                >
                  {activePartIndex > 0 ? (
                    <button
                      type="button"
                      onClick={() => openPart(COURSE_PARTS[activePartIndex - 1].id)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0" />
                      <span>
                        Part {COURSE_PARTS[activePartIndex - 1].number}:{' '}
                        {COURSE_PARTS[activePartIndex - 1].title}
                      </span>
                    </button>
                  ) : (
                    <div />
                  )}

                  {activePartIndex < COURSE_PARTS.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => openPart(COURSE_PARTS[activePartIndex + 1].id)}
                      className="inline-flex min-h-[44px] items-center justify-end gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-right text-sm font-semibold text-white hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      <span>
                        Next: Part {COURSE_PARTS[activePartIndex + 1].number}
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigateView('exercises')}
                      className="inline-flex min-h-[44px] items-center justify-end gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                    >
                      <span>Review Full Exercise Checklist</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  )}
                </nav>
              </article>
            </div>
          </div>
        )}

        {view === 'exercises' && (
          <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-slate-50">
                  Hands-On Exercise Tracker
                </h1>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Progress is stored locally in your browser. Completed:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {completedIds.length}/{TOTAL_EXERCISES}
                  </span>
                </p>
              </div>

              <div
                className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900"
                role="tablist"
                aria-label="Filter exercises"
              >
                {(
                  [
                    ['all', 'All'],
                    ['remaining', 'Remaining'],
                    ['completed', 'Completed'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={exerciseFilter === key}
                    onClick={() => setExerciseFilter(key)}
                    className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      exerciseFilter === key
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8 space-y-8">
              {COURSE_PARTS.map((part) => {
                const filteredExercises = part.exercises.filter((ex) => {
                  const isDone = completedSet.has(ex.id);
                  if (exerciseFilter === 'remaining') return !isDone;
                  if (exerciseFilter === 'completed') return isDone;
                  return true;
                });

                if (filteredExercises.length === 0) return null;

                return (
                  <section key={part.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Part {part.number}: {part.title}
                      </h2>
                      <button
                        type="button"
                        onClick={() => openPart(part.id)}
                        className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400 whitespace-nowrap shrink-0"
                      >
                        Open guide
                      </button>
                    </div>

                    <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
                      {filteredExercises.map((ex) => {
                        const isDone = completedSet.has(ex.id);
                        return (
                          <div
                            key={ex.id}
                            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleExercise(ex.id)}
                                aria-label={`Toggle Exercise ${ex.number}`}
                                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:text-sky-600"
                              >
                                {isDone ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Circle className="h-5 w-5" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                  <span className="font-mono font-medium text-sky-700 dark:text-sky-400 tabular-nums">
                                    Exercise {ex.number}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{ex.artifact}</span>
                                </div>
                                <p className="mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                                  {ex.title}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => openPart(part.id, `exercise-${ex.id}`)}
                              className="inline-flex min-h-[38px] items-center gap-1 self-start rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:self-center dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                            >
                              <span>Inspect</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {view === 'architecture' && (
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-10">
            <div className="max-w-3xl">
              <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                System Blueprint
              </p>
              <h1 className="mt-1.5 text-2xl font-bold text-slate-900 sm:text-3xl dark:text-slate-50">
                Model-Agnostic Harness Architecture
              </h1>
              <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-300">
                Step through the 5 phases of a real coding task below to inspect how the Go agent
                loop remains completely untouched while thin adapters translate wire JSON for
                OpenAI, Anthropic, Gemini, and Ollama.
              </p>
            </div>

            <LoopExplorer />

            <section className="grid gap-8 lg:grid-cols-2 lg:items-start">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
                  Final <code className="font-mono">anvil</code> Repository Layout
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  By the end of Part 9, your codebase settles into six focused internal packages
                  under <code className="font-mono">example.com/anvil</code>—with zero third-party
                  dependencies in <code className="font-mono">go.mod</code>.
                </p>
                <CodeBlock
                  code={FINAL_TREE_SNIPPET}
                  language="text"
                  filename="Repository Structure (Part 9)"
                />
              </div>

              <div className="space-y-4">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
                  Intentional Scaffolds Along the Way
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Three pieces of code you write early on are intentionally refactored or deleted
                  later so you learn the problem before memorizing the abstraction:
                </p>
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="p-4">
                    <p className="font-mono text-xs font-medium text-amber-800 dark:text-amber-300">
                      Built in Part 1 → Replaced in Part 3
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Hardcoded Single-Endpoint HTTP Client
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Teaches raw <code className="font-mono">net/http</code>, timeouts, and JSON
                      tags directly before extracting the <code className="font-mono">provider.Client</code>{' '}
                      interface.
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="font-mono text-xs font-medium text-amber-800 dark:text-amber-300">
                      Built in Part 2 → Deleted in Part 4
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Prompt-Driven XML Tag Parser (&lt;read_file&gt;)
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Proves an LLM can trigger disk reads via prompt engineering—and demonstrates
                      how Markdown code fences break naive text parsing, motivating JSON Schema
                      tools.
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="font-mono text-xs font-medium text-amber-800 dark:text-amber-300">
                      Built in Part 2 → Hardened in Part 5
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Unchecked filepath.Join Disk Access
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Upgraded to <code className="font-mono">ResolveSafePath</code> with symlink
                      resolution and <code className="font-mono">filepath.Rel</code> containment
                      tests.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="mt-16 border-t border-slate-200 bg-white py-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:text-slate-400">
          <p>Anvil Guide — Vanilla Go Model-Agnostic Coding Harness Course</p>
          <p className="tabular-nums">
            10 Parts · {TOTAL_EXERCISES} Exercises · Standard-Library Go
          </p>
        </div>
      </footer>
    </div>
  );
}
