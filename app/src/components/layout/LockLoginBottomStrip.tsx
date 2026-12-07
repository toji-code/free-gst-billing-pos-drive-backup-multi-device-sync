import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Wifi, WifiOff } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';

export const LockLoginBottomStrip: React.FC = () => {
  const { dbHealth } = useUIStore();
  const [visible, setVisible] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : false
  );
  const [appVersion, setAppVersion] = useState('1.0.10');

  const barHoveredRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(
    (delayMs = 600) => {
      clearHideTimer();
      if (barHoveredRef.current) return;
      hideTimerRef.current = window.setTimeout(() => {
        if (!barHoveredRef.current) {
          setVisible(false);
        }
      }, delayMs);
    },
    [clearHideTimer]
  );

  useEffect(() => {
    window.api?.getAppVersion?.().then((ver) => {
      if (ver) setAppVersion(String(ver).replace(/^v/i, ''));
    });

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const handleMouseMove = (e: MouseEvent) => {
      const distFromBottom = window.innerHeight - e.clientY;
      if (distFromBottom <= 14) {
        clearHideTimer();
        setVisible(true);
      } else if (distFromBottom > 42 && !barHoveredRef.current) {
        if (hideTimerRef.current === null) {
          scheduleHide(600);
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      clearHideTimer();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [clearHideTimer, scheduleHide]);

  return (
    <>
      {/* Bottom 14px hover trigger strip */}
      <div
        onMouseEnter={() => {
          clearHideTimer();
          setVisible(true);
        }}
        className="fixed bottom-0 left-0 right-0 h-[14px] z-[9600] bg-transparent pointer-events-auto"
      />
      <footer
        onMouseEnter={() => {
          barHoveredRef.current = true;
          clearHideTimer();
          setVisible(true);
        }}
        onMouseLeave={() => {
          barHoveredRef.current = false;
          scheduleHide(600);
        }}
        className={`fixed bottom-0 left-0 right-0 z-[9610] h-7 border-t border-slate-200/90 bg-white/95 backdrop-blur-md px-4 flex items-center justify-between text-[11px] text-slate-600 select-none shadow-[0_-4px_20px_rgba(15,23,42,0.06)] transition-all duration-300 ease-out ${
          visible
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <Database className="w-3 h-3 text-emerald-600" />
            <span className="font-medium text-slate-800">
              SQLite Database:{' '}
              <span className="text-emerald-600 font-semibold">
                {dbHealth ? `Online (${dbHealth.latencyMs}ms)` : 'WAL Mode Ready'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            {isOnline ? (
              <>
                <Wifi className="w-3 h-3 text-emerald-600" />
                <span className="text-slate-700 font-medium">Online • Sync Ready</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-slate-500" />
                <span>Offline-First (Local Storage)</span>
              </>
            )}
          </div>
          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700 leading-none">
            v{appVersion}
          </span>
        </div>
      </footer>
    </>
  );
};
