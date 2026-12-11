import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface FormattedChatTextProps {
  text: string;
  isMine?: boolean;
}

type ParsedBlock =
  | { type: 'code'; language: string; content: string }
  | { type: 'heading'; level: number; content: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; content: string };

function renderInlineSegments(text: string, isMine: boolean): React.ReactNode[] {
  const tokenRegex = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          className={`px-1.5 py-0.5 rounded-md font-mono text-[11px] sm:text-xs break-all ${
            isMine
              ? 'bg-black/25 text-white border border-white/20'
              : 'bg-[#0b1020] text-[#7ae7ff] border border-[#283459]'
          }`}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-bold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length >= 2) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic opacity-95">
          {token.slice(1, -1)}
        </em>
      );
    } else {
      parts.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [text];
}

function parseChatBlocks(input: string): ParsedBlock[] {
  const normalized = input.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks: ParsedBlock[] = [];
  const codeFenceRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  const pushTextSection = (section: string) => {
    const lines = section.split('\n');
    let paraLines: string[] = [];
    let ulItems: string[] = [];
    let olItems: string[] = [];

    const flushPara = () => {
      if (paraLines.length > 0) {
        const content = paraLines.join('\n').trim();
        if (content) blocks.push({ type: 'paragraph', content });
        paraLines = [];
      }
    };
    const flushUl = () => {
      if (ulItems.length > 0) {
        blocks.push({ type: 'ul', items: ulItems });
        ulItems = [];
      }
    };
    const flushOl = () => {
      if (olItems.length > 0) {
        blocks.push({ type: 'ol', items: olItems });
        olItems = [];
      }
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        flushPara();
        flushUl();
        flushOl();
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        flushPara();
        flushUl();
        flushOl();
        blocks.push({
          type: 'heading',
          level: headingMatch[1].length,
          content: headingMatch[2].trim(),
        });
        continue;
      }

      const ulMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
      if (ulMatch) {
        flushPara();
        flushOl();
        ulItems.push(ulMatch[1].trim());
        continue;
      }

      const olMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
      if (olMatch) {
        flushPara();
        flushUl();
        olItems.push(olMatch[2].trim());
        continue;
      }

      flushUl();
      flushOl();
      paraLines.push(rawLine);
    }

    flushPara();
    flushUl();
    flushOl();
  };

  while ((match = codeFenceRegex.exec(normalized)) !== null) {
    if (match.index > cursor) {
      pushTextSection(normalized.slice(cursor, match.index));
    }
    blocks.push({
      type: 'code',
      language: (match[1] || 'code').trim(),
      content: (match[2] || '').replace(/\n$/, ''),
    });
    cursor = codeFenceRegex.lastIndex;
  }

  if (cursor < normalized.length) {
    pushTextSection(normalized.slice(cursor));
  }

  return blocks;
}

const CodeBlockBox: React.FC<{ language: string; content: string }> = ({
  language,
  content,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    try {
      navigator.clipboard?.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="my-1.5 rounded-xl overflow-hidden border border-[#2a3558] bg-[#070a14] max-w-full">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0e1428] border-b border-[#1e2745] text-[10px] font-mono text-[#9da4b8]">
        <span className="uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-[#00d2ff] hover:text-white transition-colors"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[11px] sm:text-xs leading-relaxed font-mono text-[#e2e8f8] whitespace-pre">
        <code>{content}</code>
      </pre>
    </div>
  );
};

export const FormattedChatText: React.FC<FormattedChatTextProps> = ({
  text,
  isMine = false,
}) => {
  const blocks = parseChatBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className="space-y-2 text-xs sm:text-[13.5px] leading-[1.65] break-words">
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <CodeBlockBox
              key={idx}
              language={block.language}
              content={block.content}
            />
          );
        }

        if (block.type === 'heading') {
          const sizeClass =
            block.level === 1
              ? 'text-sm sm:text-base'
              : block.level === 2
              ? 'text-[13px] sm:text-[14.5px]'
              : 'text-xs sm:text-[13.5px]';
          return (
            <h4
              key={idx}
              className={`font-display font-bold text-white tracking-tight pt-0.5 ${sizeClass}`}
            >
              {renderInlineSegments(block.content, isMine)}
            </h4>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={idx} className="space-y-1 pl-1">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${
                      isMine ? 'bg-white/90' : 'bg-[#00d2ff]'
                    }`}
                  />
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">
                    {renderInlineSegments(item, isMine)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={idx} className="space-y-1 pl-1">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span
                    className={`font-mono-numbers text-[11px] font-bold shrink-0 mt-0.5 ${
                      isMine ? 'text-white/90' : 'text-[#ff35bb]'
                    }`}
                  >
                    {i + 1}.
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap">
                    {renderInlineSegments(item, isMine)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap break-words">
            {renderInlineSegments(block.content, isMine)}
          </p>
        );
      })}
    </div>
  );
};
