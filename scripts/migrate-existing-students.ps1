# One-time: imports every email from src/auth/allowedEmails.ts into Firestore.
# Usage: .\scripts\migrate-existing-students.ps1 -Plan yearly
param([string]$Plan = "yearly")

$file = Join-Path $PSScriptRoot "..\src\auth\allowedEmails.ts"
$emails = [regex]::Matches((Get-Content $file -Raw), '[\w.+-]+@[\w-]+(\.[\w-]+)+') |
  ForEach-Object { $_.Value.ToLower() } | Sort-Object -Unique

Write-Host "Found $($emails.Count) emails - importing with plan '$Plan'"
foreach ($e in $emails) {
  & "$PSScriptRoot\student-access.ps1" -Email $e -Plan $Plan
}