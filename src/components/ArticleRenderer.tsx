import { BookOpen, Compass, AlertTriangle, RefreshCw } from 'lucide-react';
import type { CalloutKind, ContentBlock } from '../types/course';
import { CodeBlock } from './CodeBlock';
import { renderInlineProse } from './ExerciseCard';

const CALLOUT_META: Record<
  CalloutKind,
  {
    label: string;
    icon: typeof BookOpen;
    containerClass: string;
    labelClass: string;
  }
> = {
  'go-corner': {
    label: 'Go Primer',
    icon: BookOpen,
    containerClass:
      'border-sky-200 bg-sky-50/50 dark:border-sky-900/60 dark:bg-sky-950/20',
    labelClass: 'text-sky-800 dark:text-sky-300',
  },
  architecture: {
    label: 'Harness Architecture',
    icon: Compass,
    containerClass:
      'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/80',
    labelClass: 'text-slate-800 dark:text-slate-200',
  },
  temporary: {
    label: 'Intentional Scaffold',
    icon: RefreshCw,
    containerClass:
      'border-amber-200 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/20',
    labelClass: 'text-amber-900 dark:text-amber-300',
  },
  pitfall: {
    label: 'Common Pitfall',
    icon: AlertTriangle,
    containerClass:
      'border-rose-200 bg-rose-50/50 dark:border-rose-900/60 dark:bg-rose-950/20',
    labelClass: 'text-rose-900 dark:text-rose-300',
  },
};

export function ArticleBlock({ block }: { block: ContentBlock }) {
  switch (block.type) {
    case 'prose':
      return (
        <p className="my-4 text-[16px] leading-[1.7] text-slate-700 dark:text-slate-300">
          {renderInlineProse(block.text)}
        </p>
      );

    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag
          className={`my-4 space-y-2.5 pl-5 text-[15.5px] leading-[1.65] text-slate-700 dark:text-slate-300 ${
            block.ordered ? 'list-decimal' : 'list-disc'
          }`}
        >
          {block.items.map((item, idx) => (
            <li key={idx}>
              {item.title && (
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {item.title}:{' '}
                </strong>
              )}
              {renderInlineProse(item.body)}
            </li>
          ))}
        </ListTag>
      );
    }

    case 'code':
      return (
        <CodeBlock
          code={block.code}
          language={block.language}
          filename={block.filename}
          caption={block.caption}
        />
      );

    case 'callout': {
      const meta = CALLOUT_META[block.kind];
      const Icon = meta.icon;
      return (
        <aside
          className={`my-6 rounded-lg border p-5 ${meta.containerClass}`}
        >
          <div className={`flex items-center gap-2 text-xs font-semibold ${meta.labelClass}`}>
            <Icon className="h-4 w-4 shrink-0" />
            <span>{meta.label}</span>
          </div>
          <h4 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
            {block.title}
          </h4>
          <div className="mt-2 space-y-2.5 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            {block.body.map((paragraph, idx) => (
              <p key={idx}>{renderInlineProse(paragraph)}</p>
            ))}
          </div>
        </aside>
      );
    }

    case 'table':
      return (
        <div className="my-6 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-100/80 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <tr>
                {block.headers.map((header, idx) => (
                  <th key={idx} className="px-4 py-3 whitespace-nowrap">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white dark:divide-slate-800 dark:bg-slate-950/40">
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-4 py-3 align-top text-slate-700 dark:text-slate-300"
                    >
                      {renderInlineProse(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {block.caption && (
            <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              {block.caption}
            </div>
          )}
        </div>
      );
  }
}
