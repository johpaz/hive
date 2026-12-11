<#
  Empaqueta el build de Windows de Hive Agents como MSIX para la Microsoft Store.

  El MSIX sale SIN firmar a propósito: la Store lo firma con su propio
  certificado al publicar. Para instalarlo a mano hay que firmarlo aparte.

  Variables de entorno (valores de Partner Center → Identidad del producto):
    MSIX_IDENTITY_NAME            Package/Identity/Name
    MSIX_PUBLISHER                Package/Identity/Publisher  (p. ej. CN=XXXXXXXX-...)
    MSIX_PUBLISHER_DISPLAY_NAME   Package/Properties/PublisherDisplayName
    MSIX_DISPLAY_NAME             (opcional) Package/Properties/DisplayName: el nombre
                                  reservado en Partner Center. Por defecto "Hive Agents".
#>
param(
  [Parameter(Mandatory = $true)][string]$Version,          # semver: 1.2.6
  [string]$ReleaseDir = "$PSScriptRoot\..\src-tauri\target\release",
  [string]$OutDir = "$PSScriptRoot\..\src-tauri\target\release\bundle\msix"
)
$ErrorActionPreference = 'Stop'

foreach ($name in 'MSIX_IDENTITY_NAME', 'MSIX_PUBLISHER', 'MSIX_PUBLISHER_DISPLAY_NAME') {
  if (-not (Get-Item "env:$name" -ErrorAction SilentlyContinue).Value) {
    throw "Falta la variable de entorno $name (cópiala de Partner Center → Identidad del producto)."
  }
}

$displayName = if ($env:MSIX_DISPLAY_NAME) { $env:MSIX_DISPLAY_NAME } else { 'Hive Agents' }

# MSIX exige 4 componentes y la Store reserva el último (debe ser 0).
$core = ($Version -split '[-+]')[0]
$parts = @($core -split '\.')
while ($parts.Count -lt 3) { $parts += '0' }
$msixVersion = "$($parts[0]).$($parts[1]).$($parts[2]).0"

$src = Resolve-Path "$PSScriptRoot\..\src-tauri"
$release = Resolve-Path $ReleaseDir
$stage = Join-Path $env:RUNNER_TEMP "hive-msix-stage"
if (-not $env:RUNNER_TEMP) { $stage = Join-Path ([IO.Path]::GetTempPath()) "hive-msix-stage" }
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path "$stage\Assets" | Out-Null

# Ejecutable principal + sidecar del gateway (junto al .exe, como en el instalador NSIS).
Copy-Item "$release\hive-desktop.exe" $stage
$gateway = "$release\hive-gateway.exe"
if (-not (Test-Path $gateway)) {
  $gateway = "$src\binaries\hive-gateway-x86_64-pc-windows-msvc.exe"
}
if (-not (Test-Path $gateway)) { throw "No se encontró hive-gateway.exe (ni en target\release ni en binaries\)." }
Copy-Item $gateway "$stage\hive-gateway.exe"

# Cualquier DLL que el build deje junto al ejecutable.
Get-ChildItem $release -Filter *.dll -File -ErrorAction SilentlyContinue | Copy-Item -Destination $stage

foreach ($asset in 'Square44x44Logo.png', 'Square150x150Logo.png', 'StoreLogo.png') {
  Copy-Item "$src\icons\$asset" "$stage\Assets\$asset"
}

$manifest = Get-Content "$PSScriptRoot\AppxManifest.xml.template" -Raw -Encoding UTF8
$manifest = $manifest.
  Replace('{{IDENTITY_NAME}}', $env:MSIX_IDENTITY_NAME).
  Replace('{{PUBLISHER}}', $env:MSIX_PUBLISHER).
  Replace('{{PUBLISHER_DISPLAY_NAME}}', [Security.SecurityElement]::Escape($env:MSIX_PUBLISHER_DISPLAY_NAME)).
  Replace('{{DISPLAY_NAME}}', [Security.SecurityElement]::Escape($displayName)).
  Replace('{{VERSION}}', $msixVersion)
[xml]$null = $manifest   # falla aquí si el XML quedó mal formado (p. ej. un & sin escapar)
[IO.File]::WriteAllText("$stage\AppxManifest.xml", $manifest, (New-Object Text.UTF8Encoding $false))

$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" |
  Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $makeappx) { throw "makeappx.exe no está instalado (Windows SDK)." }

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$output = Join-Path (Resolve-Path $OutDir) "Hive.Agents_x64.msix"
if (Test-Path $output) { Remove-Item $output -Force }

& $makeappx.FullName pack /d $stage /p $output /o
if ($LASTEXITCODE -ne 0) { throw "makeappx falló con código $LASTEXITCODE" }

Write-Host "MSIX generado: $output (versión $msixVersion)"
