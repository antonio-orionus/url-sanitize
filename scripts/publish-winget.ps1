# Opens the pull request on microsoft/winget-pkgs that lists a published
# release (release.yml, publish-winget). Microsoft's wingetcreate copies the
# last listed version's manifests; this script updates what it leaves as is.
#
#   ./scripts/publish-winget.ps1 -Tag v2.4.17 -DryRun   # write and check only
#
# Submitting needs WINGET_CREATE_GITHUB_TOKEN. A dry run needs no token.
param(
  [Parameter(Mandatory)][string]$Tag,
  [string]$OutDir = (Join-Path ([IO.Path]::GetTempPath()) "url-sanitize-winget-$Tag"),
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if ($Tag -notmatch '^v\d+\.\d+\.\d+$') { throw "not a release tag: $Tag" }
if (Test-Path $OutDir) { throw "$OutDir already exists" }
$version = $Tag.Substring(1)
$id = 'AntonioOrionus.UrlSanitize'
$archive = 'url-sanitize-x86_64-pc-windows-msvc.zip'
$repo = 'https://github.com/antonio-orionus/url-sanitize'
$release = "$repo/releases/download/$Tag"
New-Item -ItemType Directory -Path $OutDir | Out-Null

# The pinned hash is the one the wingetcreate release publishes.
$exe = Join-Path $OutDir 'wingetcreate.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/microsoft/winget-create/releases/download/v1.28.1.0/wingetcreate.exe' -OutFile $exe
$sha = (Get-FileHash -Algorithm SHA256 $exe).Hash
if ($sha -ne '63D980BA79E97042395BD6EB5992C2DB9E01E9E7A8A22958A95C288F27310413') { throw "wingetcreate.exe isn't the pinned build: $sha" }

$manifests = Join-Path $OutDir 'manifests'
& $exe update $id --version $version --urls "$release/$archive" --out $manifests
if ($LASTEXITCODE -ne 0) { throw "wingetcreate update exited with $LASTEXITCODE" }

$installer = @(Get-ChildItem -Recurse -Path $manifests -Filter '*.installer.yaml')
$locale = @(Get-ChildItem -Recurse -Path $manifests -Filter '*.locale.en-US.yaml')
if ($installer.Count -ne 1 -or $locale.Count -ne 1) { throw "expected one installer and one en-US manifest, got $($installer.Count) and $($locale.Count)" }

# wingetcreate hashes the archive it downloads: it must be the released one.
$sums = Join-Path $OutDir 'SHA256SUMS'
Invoke-WebRequest -UseBasicParsing -Uri "$release/SHA256SUMS" -OutFile $sums
$line = Select-String -Path $sums -Pattern "^([0-9a-f]{64})\s+\*?$([regex]::Escape($archive))\s*$" | Select-Object -First 1
if (-not $line) { throw "SHA256SUMS lists no $archive" }
$want = $line.Matches[0].Groups[1].Value
$text = [IO.File]::ReadAllText($installer[0].FullName)
if ($text -notmatch "(?m)^\s*InstallerSha256:\s*$want\s*$") { throw "the installer hash isn't the one in SHA256SUMS" }

# The license and the links pinned to a tag must be this release's.
$cargo = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '../crates/url-sanitize/Cargo.toml'))
if ($cargo -notmatch '(?m)^license\s*=\s*"([^"]+)"') { throw 'crates/url-sanitize/Cargo.toml declares no license' }
$license = $Matches[1]
$page = [IO.File]::ReadAllText($locale[0].FullName)
$page = $page -replace '(?m)^License:[^\r\n]*', "License: $license"
$page = $page -replace "($([regex]::Escape($repo))/(?:blob|releases/tag)/)v\d+\.\d+\.\d+", "`${1}$Tag"
if ($page -notmatch '(?m)^ReleaseNotesUrl:') {
  $page = $page -replace '(?m)^(?=ManifestType:)', "ReleaseNotesUrl: $repo/releases/tag/$Tag`n"
}
foreach ($field in "License: $license", "ReleaseNotesUrl: $repo/releases/tag/$Tag") {
  if ($page -notmatch "(?m)^$([regex]::Escape($field))\s*$") { throw "the en-US manifest lacks '$field'" }
}
[IO.File]::WriteAllText($locale[0].FullName, $page)

$dir = $installer[0].DirectoryName
if ($DryRun) {
  Get-ChildItem $dir -Filter '*.yaml' | ForEach-Object { "--- $($_.Name)"; [IO.File]::ReadAllText($_.FullName) }
  return
}
& $exe submit --prtitle "New version: $id version $version" --no-open $dir
if ($LASTEXITCODE -ne 0) { throw "wingetcreate submit exited with $LASTEXITCODE" }
