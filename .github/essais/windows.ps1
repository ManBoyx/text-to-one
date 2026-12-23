# Installe Text to One en silencieux, le lance, le désinstalle, puis essaie la version zip.
param(
  [Parameter(Mandatory)][string]$Version,
  [Parameter(Mandatory)][string]$Dossier,
  [Parameter(Mandatory)][string]$Captures
)
$ErrorActionPreference = 'Stop'
$Dossier = (Resolve-Path $Dossier).Path
$Captures = (New-Item -ItemType Directory -Force $Captures).FullName
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

function Capturer([string]$Nom) {
  try {
    $zone = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $zone.Width, $zone.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen($zone.Location, [System.Drawing.Point]::Empty, $zone.Size)
    $image.Save((Join-Path $Captures "$Nom.png"))
  } catch { Write-Host "Capture impossible : $_" }
}

function Essayer([string]$Nom, [string]$Programme) {
  $env:TTO_USER_DATA = Join-Path $env:RUNNER_TEMP "donnees-$Nom"
  $processus = Start-Process $Programme -PassThru
  $titre = ''
  for ($i = 0; $i -lt 60 -and -not $titre -and -not $processus.HasExited; $i++) {
    Start-Sleep 1
    $processus.Refresh()
    $titre = $processus.MainWindowTitle
  }
  Start-Sleep 8
  Capturer $Nom
  if ($processus.HasExited) { throw "$Nom : le programme s'est arrêté (code $($processus.ExitCode))" }
  if ($titre -ne 'Text to One') { throw "$Nom : fenêtre absente ou titre inattendu « $titre »" }
  Write-Host "OK : $Nom, fenêtre « $titre » ouverte et programme toujours actif"
  Get-Process | Where-Object Path -eq $Programme | Stop-Process -Force
  Start-Sleep 3
}

function Lire-Installation {
  Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Text to One*' }
}

# Installateur
$installateur = Start-Process (Join-Path $Dossier "Text-to-One-Installation-$Version.exe") -ArgumentList '/S' -Wait -PassThru
if ($installateur.ExitCode -ne 0) { throw "L'installateur a rendu le code $($installateur.ExitCode)" }
$entree = Lire-Installation
if (-not $entree) { throw "Aucune entrée dans les applications installées" }
$entree | Format-List DisplayName, DisplayVersion, Publisher, UninstallString, QuietUninstallString
if ($entree.DisplayVersion -ne $Version) { throw "Version installée inattendue : $($entree.DisplayVersion)" }
if ($entree.UninstallString -notmatch '^"([^"]+)"') { throw 'Commande de désinstallation illisible' }
$desinstallateur = $Matches[1]
$programme = Join-Path (Split-Path $desinstallateur) 'Text to One.exe'
Essayer 'installateur' $programme

# Désinstallation : le programme se recopie ailleurs puis rend la main, il faut attendre la fin.
Start-Process $desinstallateur -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 60 -and ((Test-Path $programme) -or (Lire-Installation)); $i++) { Start-Sleep 1 }
if (Test-Path $programme) { throw 'Le programme est encore là après la désinstallation' }
if (Lire-Installation) { throw "L'entrée est encore là dans les applications installées" }
Write-Host 'OK : désinstallation complète'

# Zip
$portable = Join-Path $env:RUNNER_TEMP 'portable'
Expand-Archive (Join-Path $Dossier "Text-to-One-$Version-Windows.zip") $portable
Essayer 'zip' (Join-Path $portable 'Text to One.exe')
