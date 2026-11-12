# Blocks or allows internet access for LM Studio using Windows Firewall.
# Connections inside this PC (127.0.0.1, where the local models are served) are not affected.
#
#   .\lmstudio-internet.ps1 block    normal use: models cannot reach the internet
#   .\lmstudio-internet.ps1 allow    temporarily, to download a model or update LM Studio
#   .\lmstudio-internet.ps1 status   show whether it is blocked
param(
    [Parameter(Mandatory)][ValidateSet('block', 'allow', 'status')][string]$Mode,
    [string[]]$Programs
)

$group = 'LM Studio offline'

if (-not $Programs) {
    $Programs = @(
        "$env:LOCALAPPDATA\Programs\LM Studio\LM Studio.exe",
        "$env:USERPROFILE\.lmstudio\bin\lms.exe"
    ) | Where-Object { Test-Path $_ }
}

if ($Mode -eq 'status') {
    $rules = Get-NetFirewallRule -Group $group -ErrorAction SilentlyContinue
    if ($rules | Where-Object Enabled -eq 'True') { 'LM Studio internet: BLOCKED' } else { 'LM Studio internet: ALLOWED' }
    return
}

# Changing firewall rules needs admin rights: re-run elevated, passing the paths resolved for this user.
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    $quoted = ($Programs | ForEach-Object { "'$_'" }) -join ','
    $command = "& '$PSCommandPath' -Mode $Mode -Programs $quoted; Start-Sleep 3"
    Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $command
    & $PSCommandPath -Mode status
    return
}

foreach ($program in $Programs) {
    $name = "$group - $(Split-Path $program -Leaf)"
    if (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $name -Group $group -Direction Outbound -Program $program -Action Block -Profile Any -Enabled False | Out-Null
    }
}

if ($Mode -eq 'block') {
    Enable-NetFirewallRule -Group $group
    'LM Studio internet: BLOCKED'
} else {
    Disable-NetFirewallRule -Group $group
    'LM Studio internet: ALLOWED'
}
