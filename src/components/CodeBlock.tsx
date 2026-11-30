import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  language: 'go' | 'bash' | 'json' | 'text' | 'diff';
  filename?: string;
  caption?: string;
}

const GO_KEYWORDS = new Set([
  'package', 'import', 'func', 'type', 'struct', 'interface', 'return',
  'if', 'else', 'for', 'range', 'switch', 'case', 'default', 'break',
  'continue', 'defer', 'go', 'select', 'chan', 'map', 'var', 'const',
  'nil', 'true', 'false', 'iota', 'make', 'len', 'cap', 'append', 'copy',
  'delete', 'close', 'new', 'error', 'any', 'string', 'int', 'int64',
  'bool', 'byte', 'rune',
]);

interface Token {
  text: string;
  kind: 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'diffAdd' | 'diffDel';
}

function tokenizeLine(line: string, language: CodeBlockProps['language']): Token[] {
  if (language === 'diff') {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      return [{ text: line, kind: 'diffAdd' }];
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
      return [{ text: line, kind: 'diffDel' }];
    }
    if (line.startsWith('@@')) {
      return [{ text: line, kind: 'keyword' }];
    }
    return [{ text: line, kind: 'plain' }];
  }

  if (language === 'text') {
    return [{ text: line, kind: 'plain' }];
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < line.length) {
    // Line comments
    if (
      (language === 'go' && line[i] === '/' && line[i + 1] === '/') ||
      (language === 'bash' && line[i] === '#' && (i === 0 || line[i - 1] === ' '))
    ) {
      tokens.push({ text: line.slice(i), kind: 'comment' });
      break;
    }

    // Double-quoted, single-quoted, or backtick strings
    if (line[i] === '"' || line[i] === '`' || (language === 'bash' && line[i] === "'")) {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (quote !== '`' && line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ text: line.slice(i, j), kind: 'string' });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i;
      while (j < line.length && /[0-9._]/.test(line[j])) {
        j++;
      }
      tokens.push({ text: line.slice(i, j), kind: 'number' });
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(line[i])) {
      let j = i;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) {
        j++;
      }
      const word = line.slice(i, j);
      if (language === 'go' && GO_KEYWORDS.has(word)) {
        tokens.push({ text: word, kind: 'keyword' });
      } else if (language === 'json' && (word === 'true' || word === 'false' || word === 'null')) {
        tokens.push({ text: word, kind: 'keyword' });
      } else if (language === 'go' && /^[A-Z][A-Za-z0-9]*$/.test(word)) {
        tokens.push({ text: word, kind: 'type' });
      } else {
        tokens.push({ text: word, kind: 'plain' });
      }
      i = j;
      continue;
    }

    // Default single character
    let j = i + 1;
    while (
      j < line.length &&
      !/[A-Za-z0-9_"`']/.test(line[j]) &&
      !(language === 'go' && line[j] === '/' && line[j + 1] === '/') &&
      !(language === 'bash' && line[j] === '#')
    ) {
      j++;
    }
    tokens.push({ text: line.slice(i, j), kind: 'plain' });
    i = j;
  }

  return tokens;
}

const TOKEN_CLASSES: Record<Token['kind'], string> = {
  plain: 'text-slate-100',
  keyword: 'text-sky-400 font-medium',
  string: 'text-emerald-300',
  comment: 'text-slate-400 italic',
  number: 'text-amber-300',
  type: 'text-indigo-300',
  diffAdd: 'text-emerald-300 bg-emerald-950/50 inline-block w-full',
  diffDel: 'text-rose-300 bg-rose-950/50 inline-block w-full',
};

export function CodeBlock({ code, language, filename, caption }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const lines = code.replace(/\n$/, '').split('\n');

  return (
    <figure className="my-6 overflow-hidden rounded-lg border border-slate-200 bg-slate-900 dark:border-slate-800">
      <div className="flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/70 px-4 py-2 text-xs text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-medium text-slate-300 truncate">
            {filename || language}
          </span>
          {filename && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-400">{language}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
          aria-label="Copy code snippet"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-4 text-[13.5px] leading-6 font-mono">
        <pre className="m-0">
          <code>
            {lines.map((line, lineIndex) => {
              const tokens = tokenizeLine(line, language);
              return (
                <div key={lineIndex} className="min-h-[1.5rem]">
                  {tokens.length === 0 ? (
                    '\n'
                  ) : (
                    tokens.map((tok, tokIndex) => (
                      <span key={tokIndex} className={TOKEN_CLASSES[tok.kind]}>
                        {tok.text}
                      </span>
                    ))
                  )}
                </div>
              );
            })}
          </code>
        </pre>
      </div>
      {caption && (
        <figcaption className="border-t border-slate-800 bg-slate-950/40 px-4 py-2 text-xs text-slate-400">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
