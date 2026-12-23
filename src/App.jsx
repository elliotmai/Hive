import { Suspense, lazy } from 'react';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastProvider } from '@/context/ToastContext';
import { NetworkStatus } from '@/components/NetworkStatus';
import { KitchenTimerAlarm } from '@/components/KitchenTimerAlarm';
import { KitchenTimersProvider } from '@/context/KitchenTimers';
import { Hive } from '@/hive/Hive';

// Hive TV (/tv): the living-room screen, on its own, without Hive's home screen.
const TV = lazy(() => import('@/hive/TV').then((m) => ({ default: m.TV })));
// The what's-new card (and its 36 KB of release notes) loads after first paint.
const WhatsNew = lazy(() => import('@/components/WhatsNew').then((m) => ({ default: m.WhatsNew })));
const AskFrame = lazy(() => import('@/hive/AskFrame').then((m) => ({ default: m.AskFrame })));
const isAsk = () => /^\/ask\/?$/.test(window.location.pathname);
const isTv = () => /^\/tv\/?$/.test(window.location.pathname);

/**
 * Hive is the home screen; Fridge Board is one of its apps. On the fridge
 * tablet it still opens straight to the board (Hive settings → Open to).
 */
export default function App() {
  // Ask Hive alone in a frame, for apps in other repos (/ask?app=galaxyfarm).
  if (isAsk()) return <ThemeProvider><Suspense fallback={null}><AskFrame /></Suspense></ThemeProvider>;
  if (isTv()) return <ThemeProvider><ToastProvider><Suspense fallback={null}><TV /></Suspense></ToastProvider></ThemeProvider>;
  return (
    <ThemeProvider>
      <ToastProvider>
        <KitchenTimersProvider>
          <Hive />
          <KitchenTimerAlarm />
        </KitchenTimersProvider>
        <NetworkStatus />
        <Suspense fallback={null}><WhatsNew /></Suspense>
      </ToastProvider>
    </ThemeProvider>
  );
}
