# Move the specified capture player to a physical UHD monitor and make it borderless.
param([Parameter(Mandatory)][int]$PlayerProcessId)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class MetroCaptureWindow {
    [StructLayout(LayoutKind.Explicit, Size = 220)]
    public struct DisplayMode {
        [FieldOffset(68)] public short Size;
        [FieldOffset(76)] public int X;
        [FieldOffset(80)] public int Y;
        [FieldOffset(172)] public int Width;
        [FieldOffset(176)] public int Height;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Rect {
        public int Left, Top, Right, Bottom;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool EnumDisplaySettings(string device, int index, ref DisplayMode mode);

    [DllImport("user32.dll")]
    public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

    [DllImport("user32.dll")]
    static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll")]
    static extern int SetWindowLong(IntPtr window, int index, int value);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetWindowPos(IntPtr window, IntPtr insertAfter, int x, int y, int width, int height, uint flags);

    [DllImport("user32.dll")]
    static extern bool GetClientRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr window, int command);

    public static void Place(IntPtr window, DisplayMode monitor) {
        const int styleIndex = -16;
        const int windowFrame = 0x00CF0000;
        const int popup = unchecked((int)0x80000000);
        const uint frameChangedAndShow = 0x0020 | 0x0040;
        ShowWindow(window, 9); // SW_RESTORE
        SetWindowLong(window, styleIndex, (GetWindowLong(window, styleIndex) & ~windowFrame) | popup);
        if (!SetWindowPos(window, IntPtr.Zero, monitor.X, monitor.Y, monitor.Width, monitor.Height, frameChangedAndShow))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        Rect client;
        if (!GetClientRect(window, out client) || client.Right != monitor.Width || client.Bottom != monitor.Height)
            throw new InvalidOperationException("Unity client area did not match the physical monitor mode.");
    }
}
"@

$previousDpi = [MetroCaptureWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
try {
    $monitorName = $null
    $screens = @([System.Windows.Forms.Screen]::AllScreens | Sort-Object -Property @{ Expression = { -not $_.Primary } })
    foreach ($screen in $screens) {
        $mode = New-Object 'MetroCaptureWindow+DisplayMode'
        $mode.Size = 220
        if ([MetroCaptureWindow]::EnumDisplaySettings($screen.DeviceName, -1, [ref]$mode) -and
            $mode.Width -eq 3840 -and $mode.Height -eq 2160) {
            $monitorName = $screen.DeviceName
            break
        }
    }
    if (!$monitorName) { throw 'No display is currently running at 3840 x 2160.' }
    $player = Get-Process -Id $PlayerProcessId
    if ($player.MainWindowHandle -eq [IntPtr]::Zero) {
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $PlayerProcessId" -ErrorAction SilentlyContinue
        foreach ($child in $children) {
            $candidate = Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue
            if ($candidate -and $candidate.MainWindowHandle -ne [IntPtr]::Zero) {
                $player = $candidate
                break
            }
        }
    }
    if ($player.MainWindowHandle -eq [IntPtr]::Zero) { throw 'The Unity player has no visible window yet.' }
    [MetroCaptureWindow]::Place($player.MainWindowHandle, $mode)
    Write-Output "Unity fullscreen client: $monitorName, $($mode.Width) x $($mode.Height) physical pixels"
} finally {
    if ($previousDpi -ne [IntPtr]::Zero) { [void][MetroCaptureWindow]::SetThreadDpiAwarenessContext($previousDpi) }
}
