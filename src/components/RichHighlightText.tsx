'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { DictionaryText } from './DictionaryText';

/**
 * Converte HTML colado do navegador (<strong>, <b>, <h1>-<h4>, <li>) em marcação leve (**negrito**, • bullets)
 * para preservar títulos, subtítulos e negritos ao colar no campo de grifos.
 */
export function extractFormattedClipboardText(e: React.ClipboardEvent<HTMLTextAreaElement>): string | null {
  const html = e.clipboardData?.getData('text/html');
  if (!html || !/<(strong|b|h[1-6]|li)\b/i.test(html)) return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent || '';
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'style' || tag === 'script') return '';
      if (tag === 'br') return '\n';

      const inner = Array.from(el.childNodes).map(walk).join('');
      const trimmed = inner.trim();
      if (!trimmed) return tag === 'p' || tag === 'div' ? '\n' : '';

      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        return `\n**${trimmed.replace(/^\*\*|\*\*$/g, '')}**\n`;
      }
      if (tag === 'strong' || tag === 'b') {
        const fw = el.style?.fontWeight;
        if (fw === 'normal' || fw === '400') return inner;
        return `**${trimmed}**`;
      }
      if (tag === 'li') {
        const cleanLi = trimmed.replace(/^[•\-*]\s*/, '');
        return `\n• ${cleanLi}`;
      }
      if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
        const fw = el.style?.fontWeight;
        const isBoldDiv = fw === 'bold' || fw === '700' || fw === '800' || el.className?.includes?.('font-bold');
        if (isBoldDiv && trimmed.length <= 100 && !trimmed.includes('\n')) {
          return `\n**${trimmed.replace(/^\*\*|\*\*$/g, '')}**\n`;
        }
        return `\n${inner}\n`;
      }
      return inner;
    };

    const result = walk(doc.body)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return result || null;
  } catch {
    return null;
  }
}

function renderInlineBold(line: string): React.ReactNode {
  // Suporta **negrito** explícito
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length > 1) {
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={idx} className="font-bold text-[var(--text-main)]">
            <DictionaryText text={part.slice(2, -2)} />
          </strong>
        );
      }
      return <DictionaryText key={idx} text={part} />;
    });
  }

  // Destaca automaticamente rótulos curtos antes de ":" (ex: "Vantagens:", "Atenção:", "Regra de ouro:")
  const colonMatch = line.match(/^([^:\n]{2,48}:)(\s+.+)$/);
  if (colonMatch) {
    return (
      <>
        <strong className="font-bold text-[var(--text-main)]">
          <DictionaryText text={colonMatch[1]} />
        </strong>
        <DictionaryText text={colonMatch[2]} />
      </>
    );
  }

  return <DictionaryText text={line} />;
}

/**
 * Renderiza texto de grifo preservando hierarquia visual:
 * - Títulos/subtítulos (linhas com #, **...**, ou linhas curtas isoladas sem ponto final) em negrito destacado
 * - Bullets (•, -, *) formatados com marcador visual
 * - Rótulos antes de ":" (ex: Vantagens:, Atenção:) em negrito
 * - Mantém DictionaryText ativo para termos do dicionário e artigos de lei
 */
export function RichHighlightText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  if (!text) return null;

  const lines = text.replace(/\r\n/g, '\n').split('\n');

  return (
    <>
    <div className={`space-y-1 leading-relaxed ${className}`}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1.5" />;
        }

        // Imagem embutida em Markdown: ![alt](data:image/...) ou https://...
        const imgMatch = line.match(/^!\[([^\]]*)\]\(((?:data:image\/[a-zA-Z0-9.+-]+;base64,[^)]+)|(?:https?:\/\/[^)]+))\)$/);
        if (imgMatch) {
          const altText = imgMatch[1] || 'Imagem do grifo';
          const imgSrc = imgMatch[2];
          return (
            <div key={idx} className="pt-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgSrc}
                alt={altText}
                onClick={() => setZoomSrc(imgSrc)}
                title="Clique para ampliar"
                className="max-h-72 w-auto rounded-xl border border-theme object-contain cursor-zoom-in hover:opacity-95 transition"
              />
            </div>
          );
        }

        // Heading Markdown (# / ## / ###)
        const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
          return (
            <p key={idx} className="font-bold text-[13.5px] text-[var(--text-main)] pt-0.5">
              <DictionaryText text={headingMatch[1].replace(/^\*\*|\*\*$/g, '')} />
            </p>
          );
        }

        // Linha inteira em **negrito**
        if (line.startsWith('**') && line.endsWith('**') && line.indexOf('**', 2) === line.length - 2) {
          return (
            <p key={idx} className="font-bold text-[13.5px] text-[var(--text-main)] pt-0.5">
              <DictionaryText text={line.slice(2, -2)} />
            </p>
          );
        }

        // Item de lista (•, -, *)
        const bulletMatch = line.match(/^(?:[•\-*]|\d+[.)])\s+(.+)$/);
        if (bulletMatch && !/^\d+\.\s+[A-ZÀ-Ú][^.:;!?]{2,65}$/.test(line)) {
          const isNumbered = /^\d+[.)]\s+/.test(line);
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="text-teal-500 font-bold shrink-0 mt-[1px]">
                {isNumbered ? line.match(/^\d+[.)]/)?.[0] : '•'}
              </span>
              <span className="min-w-0 flex-1">{renderInlineBold(bulletMatch[1])}</span>
            </div>
          );
        }

        // Detecção automática de título/subtítulo curto isolado (ex: "Estrutura Funcional", "3. Estrutura Funcional")
        const prevEmpty = idx === 0 || !lines[idx - 1].trim();
        const nextEmpty = idx < lines.length - 1 && !lines[idx + 1].trim();
        const looksLikeHeading =
          lines.length > 1 &&
          line.length <= 85 &&
          !line.includes(':') &&
          !/[.;,!?]$/.test(line) &&
          ((idx === 0 && (nextEmpty || lines.length >= 2)) || (prevEmpty && nextEmpty));

        if (looksLikeHeading) {
          return (
            <p key={idx} className="font-bold text-[13.5px] text-[var(--text-main)] pt-0.5">
              <DictionaryText text={line} />
            </p>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
    {zoomSrc && (
      <div
        className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={() => setZoomSrc(null)}
      >
        <button
          type="button"
          onClick={() => setZoomSrc(null)}
          className="absolute top-4 right-4 p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white"
          aria-label="Fechar imagem"
        >
          <X className="w-5 h-5" />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={zoomSrc}
          alt="Imagem ampliada"
          onClick={(e) => e.stopPropagation()}
          className="max-h-[90vh] max-w-[92vw] rounded-2xl shadow-2xl object-contain"
        />
      </div>
    )}
    </>
  );
}
