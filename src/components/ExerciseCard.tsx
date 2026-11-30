import { useState } from 'react';
import { CheckCircle2, Circle, ChevronDown, ChevronRight, Terminal } from 'lucide-react';
import type { Exercise } from '../types/course';
import { CodeBlock } from './CodeBlock';

export function renderInlineProse(text: string) {
  // Split on `code` and **bold** tokens safely into React nodes
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1.5 py-0.5 text-[0.875em] font-mono text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

interface ExerciseCardProps {
  exercise: Exercise;
  completed: boolean;
  onToggleComplete: (id: string) => void;
}

export function ExerciseCard({ exercise, completed, onToggleComplete }: ExerciseCardProps) {
  const [showHints, setShowHints] = useState(false);

  return (
    <article
      id={`exercise-${exercise.id}`}
      className={`rounded-lg border p-5 sm:p-6 transition-colors ${
        completed
          ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-900/70 dark:bg-emerald-950/20'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60'
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-medium text-sky-700 dark:text-sky-400 tabular-nums">
              Exercise {exercise.number}
            </span>
            <span aria-hidden="true">·</span>
            <span>Artifact: {exercise.artifact}</span>
            {completed && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  Completed
                </span>
              </>
            )}
          </div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {exercise.title}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => onToggleComplete(exercise.id)}
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
            completed
              ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-600'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
          aria-pressed={completed}
        >
          {completed ? (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Completed</span>
            </>
          ) : (
            <>
              <Circle className="h-4 w-4 shrink-0 text-slate-400" />
              <span>Mark Done</span>
            </>
          )}
        </button>
      </div>

      <p className="mt-4 text-[15.5px] leading-relaxed text-slate-700 dark:text-slate-300">
        {renderInlineProse(exercise.goal)}
      </p>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div>
          <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Requirements
          </h4>
          <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {exercise.requirements.map((req, index) => (
              <li key={index} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-600 dark:bg-sky-400" />
                <span>{renderInlineProse(req)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Edge Cases to Test
          </h4>
          <ul className="mt-2.5 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {exercise.edgeCases.map((edge, index) => (
              <li key={index} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-slate-500" />
                <span>{renderInlineProse(edge)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Terminal className="h-3.5 w-3.5 shrink-0" />
            <span>Verify locally before moving on</span>
          </div>

          <button
            type="button"
            onClick={() => setShowHints((prev) => !prev)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/50 transition-colors whitespace-nowrap shrink-0"
            aria-expanded={showHints}
          >
            {showHints ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
            <span>{showHints ? 'Hide Hints' : `Show Hints (${exercise.hints.length})`}</span>
          </button>
        </div>

        <div className="mt-2">
          <CodeBlock code={exercise.verifyCommand} language="bash" />
        </div>

        {showHints && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Implementation Hints (no full solution spoilers)
            </p>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {exercise.hints.map((hint, idx) => (
                <li key={idx}>{renderInlineProse(hint)}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </article>
  );
}
