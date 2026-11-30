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
  if (typeof Object.hasOwn !== 'function') {
    Object.hasOwn = function(obj, prop) {
      return Object.prototype.hasOwnProperty.call(obj, prop);
    };
  }
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function(search, replacement) {
      var target = String(this);
      if (search instanceof RegExp) return target.replace(search, replacement);
      return target.split(String(search)).join(String(replacement));
    };
  }
  if (!String.prototype.matchAll) {
    String.prototype.matchAll = function(regexp) {
      var str = String(this);
      var flags = regexp instanceof RegExp ? regexp.flags : 'g';
      if (flags.indexOf('g') === -1) flags += 'g';
      var re = new RegExp(regexp instanceof RegExp ? regexp.source : regexp, flags);
      var matches = [];
      var m;
      while ((m = re.exec(str)) !== null) {
        matches.push(m);
        if (m[0] === '') re.lastIndex++;
      }
      return matches[Symbol.iterator]();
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
  if (!Array.prototype.findLast) {
    Array.prototype.findLast = function(predicate, thisArg) {
      for (var i = this.length - 1; i >= 0; i--) {
        if (predicate.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Array.prototype.flat) {
    Array.prototype.flat = function(depth) {
      var d = depth === undefined ? 1 : Number(depth);
      var flatten = function(arr, cur) {
        var res = [];
        for (var i = 0; i < arr.length; i++) {
          if (Array.isArray(arr[i]) && cur > 0) {
            res = res.concat(flatten(arr[i], cur - 1));
          } else {
            res.push(arr[i]);
          }
        }
        return res;
      };
      return flatten(this, d);
    };
  }
  if (!Array.prototype.flatMap) {
    Array.prototype.flatMap = function(cb, thisArg) {
      return this.map(cb, thisArg).flat(1);
    };
  }
  if (typeof Promise !== 'undefined' && typeof Promise.allSettled !== 'function') {
    Promise.allSettled = function(promises) {
      return Promise.all(Array.from(promises).map(function(p) {
        return Promise.resolve(p).then(
          function(value) { return { status: 'fulfilled', value: value }; },
          function(reason) { return { status: 'rejected', reason: reason }; }
        );
      }));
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
  if (typeof window !== 'undefined' && typeof window.ResizeObserver !== 'function') {
    window.ResizeObserver = function() {
      this.observe = function() {};
      this.unobserve = function() {};
      this.disconnect = function() {};
    };
  }
  if (typeof window !== 'undefined' && typeof window.AbortController === 'undefined') {
    window.AbortController = function() {
      this.signal = { aborted: false, addEventListener: function() {}, removeEventListener: function() {} };
      this.abort = function() { this.signal.aborted = true; };
    };
  }
  if (typeof window !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && /OS 1[0-3]_/.test(navigator.userAgent)) {
    window.addEventListener('error', function(ev) {
      try {
        var box = document.getElementById('sf-ios-err');
        if (!box) {
          box = document.createElement('div');
          box.id = 'sf-ios-err';
          box.style.cssText = 'position:fixed;bottom:8px;left:8px;right:8px;z-index:99999;background:#7f1d1d;color:#fff;font-size:11px;padding:8px 12px;border-radius:10px;font-family:monospace;word-break:break-word;';
          document.body && document.body.appendChild(box);
        }
        box.textContent = 'iOS JS: ' + (ev.message || 'Erro') + (ev.filename ? ' (' + ev.filename.split('/').pop() + ':' + ev.lineno + ')' : '');
      } catch (e) {}
    });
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
