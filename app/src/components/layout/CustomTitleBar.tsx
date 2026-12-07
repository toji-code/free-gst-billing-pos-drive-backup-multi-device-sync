import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Minus, RefreshCw, Square, X } from 'lucide-react';

type UpdateState = 'idle' | 'checking' | 'uptodate' | 'available' | 'downloading' | 'launching' | 'error';

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string;
  assetName?: string;
}

interface CustomTitleBarProps {
  forceVisible?: boolean;
  lockOrLoginMode?: boolean;
}

export const CustomTitleBar: React.FC<CustomTitleBarProps> = ({
  forceVisible = false,
  lockOrLoginMode = false,
}) => {
  const [visible, setVisible] = useState(!lockOrLoginMode);
  const [isFullScreen, setIsFullScreen] = useState(true);
  const [currentVersion, setCurrentVersion] = useState('1.0.10');
  const [updateState, setUpdateState] = useState<UpdateState>('idle');
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);
  const [statusError, setStatusError] = useState('');

  const barHoveredRef = useRef(false);
  const busyRef = useRef(false);
  const visibleRef = useRef(!lockOrLoginMode);
  const isFullScreenRef = useRef(true);
  const lockOrLoginModeRef = useRef(lockOrLoginMode);
  const lastTaskbarRevealMsRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    lockOrLoginModeRef.current = lockOrLoginMode;
    if (lockOrLoginMode && !barHoveredRef.current && !busyRef.current) {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setVisible(false);
    }
  }, [lockOrLoginMode]);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    isFullScreenRef.current = isFullScreen;
  }, [isFullScreen]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(
    (delayMs: number) => {
      clearHideTimer();
      if (barHoveredRef.current || busyRef.current) return;
      hideTimerRef.current = window.setTimeout(() => {
        if (!barHoveredRef.current && !busyRef.current) {
          setVisible(false);
        }
      }, delayMs);
    },
    [clearHideTimer]
  );

  useEffect(() => {
    busyRef.current = updateState === 'checking' || updateState === 'downloading';
    if (busyRef.current) {
      clearHideTimer();
      setVisible(true);
    } else if (!barHoveredRef.current) {
      scheduleHide(lockOrLoginModeRef.current ? 600 : 1800);
    }
  }, [updateState, clearHideTimer, scheduleHide]);

  useEffect(() => {
    let mounted = true;

    window.api?.getAppVersion?.().then((ver) => {
      if (mounted && ver) setCurrentVersion(String(ver).replace(/^v/i, ''));
    });

    window.api?.windowIsFullScreen?.().then((fs) => {
      if (mounted) setIsFullScreen(Boolean(fs));
    });

    const unsubWinState = window.api?.onWindowStateChanged?.((st) => {
      if (mounted) setIsFullScreen(Boolean(st?.isFullScreen));
    });

    const unsubProgress = window.api?.onUpdateProgress?.((prog) => {
      if (!mounted) return;
      if (prog.status === 'downloading') {
        setUpdateState('downloading');
        setDownloadPct(prog.percent || 0);
      } else if (prog.status === 'launching') {
        setUpdateState('launching');
        setDownloadPct(100);
      } else if (prog.status === 'fallback' || prog.status === 'error') {
        setUpdateState('error');
        setStatusError(prog.message || 'Opened releases page in browser.');
      }
    });

    // Keep visible briefly on app workspace startup; hide immediately in full-bleed lock/login mode
    if (!lockOrLoginModeRef.current) {
      scheduleHide(3000);
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (e.clientY <= 14) {
        clearHideTimer();
        setVisible(true);
      } else {
        if (window.innerHeight - e.clientY <= 10 && isFullScreenRef.current) {
          const now = Date.now();
          if (now - lastTaskbarRevealMsRef.current > 600) {
            lastTaskbarRevealMsRef.current = now;
            void window.api?.window?.revealTaskbar?.();
          }
        }
        if (visibleRef.current && e.clientY > 40 && !barHoveredRef.current && !busyRef.current) {
          if (hideTimerRef.current === null) {
            scheduleHide(lockOrLoginModeRef.current ? 600 : 1800);
          }
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });

    return () => {
      mounted = false;
      clearHideTimer();
      window.removeEventListener('mousemove', handleMouseMove);
      unsubWinState?.();
      unsubProgress?.();
    };
  }, [clearHideTimer, scheduleHide]);

  const handleBarMouseEnter = () => {
    barHoveredRef.current = true;
    clearHideTimer();
    setVisible(true);
  };

  const handleBarMouseLeave = () => {
    barHoveredRef.current = false;
    scheduleHide(lockOrLoginModeRef.current ? 600 : 1800);
  };

  const handleCheckOrInstallUpdate = async () => {
    if (updateState === 'checking' || updateState === 'downloading') return;

    if (updateState === 'available' && updateInfo) {
      setUpdateState('downloading');
      setDownloadPct(0);
      setStatusError('');
      try {
        const res = await window.api?.installUpdate?.({
          downloadUrl: updateInfo.downloadUrl,
          releaseUrl: updateInfo.releaseUrl,
          assetName: updateInfo.assetName,
        });
        if (res?.success) {
          setUpdateState('launching');
        } else {
          setUpdateState('error');
          setStatusError(res?.error || 'Check browser for installer');
        }
      } catch (err: any) {
        setUpdateState('error');
        setStatusError(err?.message || 'Install failed');
      }
      return;
    }

    setUpdateState('checking');
    setStatusError('');
    try {
      const res = await window.api?.checkForUpdates?.();
      if (!res) {
        setUpdateState('error');
        setStatusError('Updater unavailable');
        return;
      }
      if (res.currentVersion) setCurrentVersion(res.currentVersion);
      if (!res.success) {
        setUpdateState('error');
        setStatusError(res.error || 'Offline');
        return;
      }
      setUpdateInfo({
        currentVersion: res.currentVersion,
        latestVersion: res.latestVersion,
        hasUpdate: res.hasUpdate,
        releaseUrl: res.releaseUrl,
        downloadUrl: res.downloadUrl,
        assetName: res.assetName,
      });
      setUpdateState(res.hasUpdate ? 'available' : 'uptodate');
    } catch (err: any) {
      setUpdateState('error');
      setStatusError(err?.message || 'Check failed');
    }
  };

  const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
  const dragRegionStyle = (!isFullScreen ? { WebkitAppRegion: 'drag' } : undefined) as
    | React.CSSProperties
    | undefined;

  const isBarVisible = lockOrLoginMode ? visible : forceVisible || visible;

  return (
    <>
      {/* Dedicated top 14px hover zone for reliable hover-reveal even above full-screen overlays */}
      <div
        onMouseEnter={() => {
          clearHideTimer();
          setVisible(true);
        }}
        className="fixed top-0 left-0 right-0 h-[14px] z-[9998] bg-transparent pointer-events-auto"
      />
      <div
        onMouseEnter={handleBarMouseEnter}
        onMouseLeave={handleBarMouseLeave}
        className={`fixed top-0 left-0 right-0 z-[9999] h-[34px] bg-slate-900/95 backdrop-blur-md text-slate-100 border-b border-slate-700/70 shadow-lg flex items-center justify-between pl-3 pr-0 select-none transition-all duration-300 ease-out ${
          isBarVisible ? 'translate-y-0 opacity-100 pointer-events-auto' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
      {/* Left: Brand Icon + App Name + Version Pill + Compact Check Updates Button */}
      <div className="flex items-center gap-2.5 min-w-0" style={noDragStyle}>
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="./icon.png"
            alt="BGS Logo"
            className="w-[18px] h-[18px] object-contain shrink-0"
            draggable={false}
          />
          <span className="text-[11px] font-bold tracking-wider text-white whitespace-nowrap">
            BGS-BILLING-GST-SOFTWARE
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300 leading-none">
            v{currentVersion}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCheckOrInstallUpdate}
          disabled={updateState === 'checking' || updateState === 'downloading'}
          title={statusError || 'Check GitHub Releases for app updates'}
          className={`inline-flex items-center gap-1.5 h-[22px] px-2.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
            updateState === 'available'
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
              : updateState === 'uptodate'
                ? 'bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 hover:bg-emerald-900/60'
                : updateState === 'error'
                  ? 'bg-amber-950/70 border border-amber-700/60 text-amber-200 hover:bg-amber-900/60'
                  : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200'
          }`}
        >
          {updateState === 'checking' && (
            <>
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>Checking...</span>
            </>
          )}
          {updateState === 'downloading' && (
            <>
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>Downloading {downloadPct}%...</span>
            </>
          )}
          {updateState === 'launching' && (
            <>
              <Check className="w-3 h-3 text-emerald-300" />
              <span>Launching Installer...</span>
            </>
          )}
          {updateState === 'available' && updateInfo && (
            <>
              <Download className="w-3 h-3" />
              <span>Update Available (v{updateInfo.latestVersion}) — Install</span>
            </>
          )}
          {updateState === 'uptodate' && (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Up to Date (v{currentVersion})</span>
            </>
          )}
          {updateState === 'error' && (
            <>
              <RefreshCw className="w-3 h-3" />
              <span>{statusError ? 'Retry Update Check' : 'Check Updates'}</span>
            </>
          )}
          {updateState === 'idle' && (
            <>
              <RefreshCw className="w-3 h-3" />
              <span>Check Updates</span>
            </>
          )}
        </button>
      </div>

      {/* Center spacer (draggable when not in full screen) */}
      <div className="flex-1 h-full" style={dragRegionStyle} />

      {/* Right: Native-style Window Controls */}
      <div className="flex items-center h-full shrink-0" style={noDragStyle}>
        <button
          type="button"
          onClick={() => void window.api?.windowMinimize?.()}
          title="Minimize"
          aria-label="Minimize window"
          className="h-full w-11 inline-flex items-center justify-center text-slate-300 hover:bg-slate-700/80 hover:text-white transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.api?.windowToggleMaximize?.()}
          title={isFullScreen ? 'Restore / Exit Full Screen' : 'Enter Full Screen'}
          aria-label={isFullScreen ? 'Restore or exit full screen' : 'Enter full screen'}
          className="h-full w-11 inline-flex items-center justify-center text-slate-300 hover:bg-slate-700/80 hover:text-white transition-colors"
        >
          {isFullScreen ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onClick={() => void window.api?.windowClose?.()}
          title="Close"
          aria-label="Close window"
          className="h-full w-11 inline-flex items-center justify-center text-slate-300 hover:bg-red-600 hover:text-white transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    </>
  );
};
