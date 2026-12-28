'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface JurisprudenciaRichTextProps {
  text: string;
  collapsedLines?: number;
}

function renderBoldLine(line: string, lineKey: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${lineKey}_${idx}`} className="font-bold text-[var(--text-main)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={`${lineKey}_${idx}`}>{part}</React.Fragment>;
  });
}

export function JurisprudenciaRichText({
  text,
  collapsedLines = 3,
}: JurisprudenciaRichTextProps) {
  const [expanded, setExpanded] = useState(false);
  const clean = (text || '').trim();
  if (!clean) return null;

  const lines = clean.split(/\r?\n/);
  const needsToggle = lines.length > collapsedLines || clean.length > 220;

  return (
    <div className="space-y-1.5">
      <div
        className={`text-xs leading-relaxed text-[var(--text-main)]/90 space-y-1 ${
          !expanded && needsToggle ? 'line-clamp-3' : ''
        }`}
      >
        {lines.map((line, idx) =>
          line.trim() === '' ? (
            <div key={`br_${idx}`} className="h-1" />
          ) : (
            <p key={`ln_${idx}`}>{renderBoldLine(line, `ln_${idx}`)}</p>
          )
        )}
      </div>
      {needsToggle && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Ver menos
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Ver mais
            </>
          )}
        </button>
      )}
    </div>
  );
}
