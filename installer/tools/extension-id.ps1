# Computes the Chromium unpacked-extension ID for a folder path.
# Chromium hashes the absolute Windows path (UTF-16LE), takes the first
# 32 hex characters of SHA-256 and maps hex digits 0-f to letters a-p.
param(
  [Parameter(Mandatory = $true)][string]$Path
)

$ErrorActionPreference = 'Stop'
$full = [System.IO.Path]::GetFullPath($Path)
if ($full.Length -gt 3) {
  $full = $full.TrimEnd('\', '/')
}
$bytes = [System.Text.Encoding]::Unicode.GetBytes($full)
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
  $hash = $sha.ComputeHash($bytes)
} finally {
  $sha.Dispose()
}
$hex = -join ($hash | ForEach-Object { $_.ToString('x2') })
$id = -join ($hex.Substring(0, 32).ToCharArray() | ForEach-Object {
  [char](97 + [Convert]::ToInt32([string]$_, 16))
})
[Console]::Out.Write($id)
