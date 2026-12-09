param(
    [switch]$Bundle,
    [switch]$Portable
)

$ErrorActionPreference = 'Stop'

function Import-VisualStudioBuildEnvironment {
    if (Get-Command link.exe -ErrorAction SilentlyContinue) {
        return
    }

    $candidates = @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat'),
        (Join-Path ${env:ProgramFiles} 'Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\2022\Enterprise\VC\Auxiliary\Build\vcvars64.bat')
    )

    $vcvars = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $vcvars) {
        $vsRoots = @(${env:ProgramFiles(x86)}, ${env:ProgramFiles}) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
        $vcvars = Get-ChildItem -LiteralPath $vsRoots -Recurse -Filter 'vcvars64.bat' -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty FullName
    }

    if (-not $vcvars) {
        throw 'MSVC linker not found. Install Visual Studio Build Tools with the C++ workload, or run this script from a Developer Command Prompt.'
    }

    Write-Host "Loading MSVC build environment from $vcvars" -ForegroundColor DarkGray
    $envDump = cmd.exe /c "`"$vcvars`" >nul 2>&1 && set"
    foreach ($line in $envDump) {
        if ($line -match '^([^=]+)=(.*)$') {
            $name = $Matches[1]
            if (-not $name.StartsWith('=')) {
                [Environment]::SetEnvironmentVariable($name, $Matches[2], 'Process')
            }
        }
    }

    if (-not (Get-Command link.exe -ErrorAction SilentlyContinue)) {
        throw 'MSVC environment loaded but link.exe is still unavailable.'
    }
}

function Set-CleanRustBuildFlags {
    $nativeDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
    $rootDir = Split-Path -Parent $nativeDir
    $cargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $env:USERPROFILE '.cargo' }
    $registryRoot = Join-Path $cargoHome 'registry\src'

    $remapArgs = @()
    if (Test-Path -LiteralPath $registryRoot) {
        foreach ($registry in Get-ChildItem -LiteralPath $registryRoot -Directory) {
            $remapArgs += "--remap-path-prefix=$($registry.FullName)=/cargo/registry/$($registry.Name)"
        }
    }
    $remapArgs += "--remap-path-prefix=$nativeDir=/workspace/native-desktop"
    $remapArgs += "--remap-path-prefix=$rootDir=/workspace"

    $existing = @($env:RUSTFLAGS -split '\s+' | Where-Object { $_ -and $_ -notmatch 'remap-path-prefix' })
    $env:RUSTFLAGS = ($existing + $remapArgs) -join ' '
    Write-Host 'Rust source paths are remapped to portable /workspace and /cargo/registry prefixes.' -ForegroundColor DarkGray
}

if (-not $Bundle -and -not $Portable) {
    throw 'Specify -Bundle or -Portable.'
}
if ($Bundle -and $Portable) {
    throw 'Choose only one of -Bundle or -Portable.'
}

Import-VisualStudioBuildEnvironment
Set-CleanRustBuildFlags

Set-Location (Join-Path $PSScriptRoot '..')

if ($Bundle) {
    npx --no-install tauri build
}
else {
    npx --no-install tauri build --no-bundle
    $nativeDir = (Get-Location).Path
    $parentDir = Split-Path -Path $nativeDir -Parent
    $built = Join-Path -Path $nativeDir -ChildPath 'src-tauri\target\release\neel-browser.exe'
    $portablePath = Join-Path -Path $parentDir -ChildPath 'NeelBrowser-Portable.exe'
    if (-not (Test-Path -LiteralPath $built)) {
        throw "Expected binary not found at $built"
    }
    Copy-Item -LiteralPath $built -Destination $portablePath -Force
    Write-Host "Portable executable: $portablePath" -ForegroundColor Green
}
