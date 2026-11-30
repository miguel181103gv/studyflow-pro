import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { GlobalProvider } from '@/components/GlobalProvider';
import { PwaSupport } from '@/components/PwaSupport';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
});

export const metadata: Metadata = {
  title: 'StudyFlow — Plataforma Inteligente de Estudos',
  description:
    'Organize estudos para concursos, faculdade, escola, certificações ou projetos livres com ciclo de estudos, revisões espaçadas, flashcards e Gemini AI.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'StudyFlow',
  },
  icons: {
    icon: '/icon-studyflow.png',
    apple: '/icon-studyflow.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#0d9488',
  colorScheme: 'light dark',
};

const IOS12_POLYFILL_SCRIPT = `
(function(){
  if (typeof window !== 'undefined' && typeof globalThis === 'undefined') {
    window.globalThis = window;
  }
  if (typeof Object.fromEntries !== 'function') {
    Object.fromEntries = function(entries) {
      var obj = {};
      if (!entries) return obj;
      var arr = Array.from(entries);
      for (var i = 0; i < arr.length; i++) {
        obj[arr[i][0]] = arr[i][1];
      }
      return obj;
    };
  }
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function(search, replacement) {
      var target = String(this);
      if (search instanceof RegExp) return target.replace(search, replacement);
      return target.split(String(search)).join(String(replacement));
    };
  }
  if (!Array.prototype.at) {
    Array.prototype.at = function(n) {
      n = Math.trunc(n) || 0;
      if (n < 0) n += this.length;
      if (n < 0 || n >= this.length) return undefined;
      return this[n];
    };
  }
  if (typeof window !== 'undefined' && typeof window.queueMicrotask !== 'function') {
    window.queueMicrotask = function(cb) { Promise.resolve().then(cb); };
  }
  if (typeof window !== 'undefined' && typeof window.structuredClone !== 'function') {
    window.structuredClone = function(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
  }
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
    crypto.randomUUID = function() {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = (Math.random() * 16) | 0;
        var v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    };
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" data-theme="clean" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: IOS12_POLYFILL_SCRIPT }} />
      </head>
      <body className={`${jakarta.className} min-h-screen antialiased`}>
        <GlobalProvider>{children}<PwaSupport /></GlobalProvider>
      </body>
    </html>
  );
}
