import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const ESC_POS_CUT_BYTES = Buffer.from([0x1b, 0x64, 0x03, 0x1d, 0x56, 0x42, 0x00]); // ESC d 3 + GS V 66 0
export const RAW_SPOOL_TIMEOUT_MS = 10_000;

/**
 * Validates that a raw buffer is a legitimate ESC/POS command sequence and NOT a raw PDF/PostScript dump.
 */
export function isValidEscPosBuffer(buf: Buffer): boolean {
  if (!buf || buf.byteLength < 2) return false;
  const header = buf.subarray(0, 5).toString('ascii');
  if (header.startsWith('%PDF') || header.startsWith('%!PS')) return false;
  // Must start with ESC (0x1B) or GS (0x1D) control byte
  return buf[0] === 0x1b || buf[0] === 0x1d;
}

/**
 * Sends a verified raw ESC/POS byte buffer directly to a Windows printer queue via winspool.drv.
 * Never used for PDF or graphical HTML documents.
 */
export function sendRawEscPosToPrinter(
  deviceName: string,
  payload: Buffer
): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const cleanPrinter = String(deviceName || '').trim();
    if (!cleanPrinter) {
      resolve({ success: false, error: 'No thermal printer configured for ESC/POS output.' });
      return;
    }
    if (!isValidEscPosBuffer(payload)) {
      resolve({
        success: false,
        error: 'Rejected non-ESC/POS raw payload for safety (must begin with ESC/GS command byte).',
      });
      return;
    }
    if (process.platform !== 'win32') {
      resolve({ success: false, error: 'Direct winspool.drv ESC/POS spooling is supported on Windows.' });
      return;
    }

    const tmpFile = path.join(
      os.tmpdir(),
      `bgs-escpos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.bin`
    );
    try {
      fs.writeFileSync(tmpFile, payload);
    } catch (err: any) {
      resolve({ success: false, error: err?.message || 'Failed to stage ESC/POS buffer.' });
      return;
    }

    const escapedPrinter = cleanPrinter.replace(/'/g, "''");
    const escapedFile = tmpFile.replace(/'/g, "''");
    const dllPath = path.join(os.tmpdir(), 'bgs-raw-spooler-v1.dll');
    const escapedDll = dllPath.replace(/'/g, "''");
    const psScript = `
$dll = '${escapedDll}'
if (Test-Path $dll) {
  [void][System.Reflection.Assembly]::LoadFrom($dll)
} else {
  $code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
  public static bool SendFile(string printerName, string filePath) {
    byte[] bytes = File.ReadAllBytes(filePath);
    IntPtr hPrinter = IntPtr.Zero;
    DOCINFOA di = new DOCINFOA { pDocName = "BGS Thermal Receipt", pDataType = "RAW" };
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) return false;
    bool ok = false;
    if (StartDocPrinter(hPrinter, 1, di)) {
      if (StartPagePrinter(hPrinter)) {
        IntPtr pBytes = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, pBytes, bytes.Length);
        int written = 0;
        ok = WritePrinter(hPrinter, pBytes, bytes.Length, out written);
        Marshal.FreeCoTaskMem(pBytes);
        EndPagePrinter(hPrinter);
      }
      EndDocPrinter(hPrinter);
    }
    ClosePrinter(hPrinter);
    return ok;
  }
}
"@
  try {
    Add-Type -TypeDefinition $code -Language CSharp -OutputAssembly $dll
    [void][System.Reflection.Assembly]::LoadFrom($dll)
  } catch {
    Add-Type -TypeDefinition $code -Language CSharp
  }
}
$ok = [RawPrinterHelper]::SendFile('${escapedPrinter}', '${escapedFile}')
if (-not $ok) { exit 2 }
`;

    let settled = false;
    const finish = (result: { success: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup warning
      }
      resolve(result);
    };

    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: RAW_SPOOL_TIMEOUT_MS },
      (err) => {
        if (err) {
          const timedOut = Boolean((err as any).killed) || /timed?\s*out/i.test(String(err.message || ''));
          finish({
            success: false,
            error: timedOut
              ? `Printer "${cleanPrinter}" appears offline or timed out (10s).`
              : `ESC/POS spool failed for "${cleanPrinter}": ${err.message}`,
          });
        } else {
          finish({ success: true });
        }
      }
    );

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore kill error
      }
      finish({
        success: false,
        error: `Printer "${cleanPrinter}" appears offline or timed out (10s).`,
      });
    }, RAW_SPOOL_TIMEOUT_MS);
  });
}

/** Sends a minimal feed + hardware auto-cut command (ESC d 3 + GS V 66 0) after a thermal driver job. */
export async function sendRawCutCommand(
  deviceName: string
): Promise<{ success: boolean; error?: string }> {
  return sendRawEscPosToPrinter(deviceName, ESC_POS_CUT_BYTES);
}
