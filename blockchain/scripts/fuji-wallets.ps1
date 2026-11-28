[CmdletBinding()]
param(
    [ValidateSet('Prepare', 'Verify', 'LoadAdmin', 'CopyKey')]
    [string] $Action = 'Prepare',
    [ValidateSet('admin', 'seller', 'buyer', 'primaryArbiter', 'fallbackArbiter', 'secondBuyer', 'treasury')]
    [string] $Role
)

$ErrorActionPreference = 'Stop'
if (-not $env:LOCALAPPDATA -or $env:OS -ne 'Windows_NT') {
    throw 'Use a Windows user session for this wallet store.'
}

$blockchainPath = Split-Path -Parent $PSScriptRoot
$walletDirectory = Join-Path $env:LOCALAPPDATA 'WarrantyVault\fuji'
$walletPath = Join-Path $walletDirectory 'wallets.json'
$envPath = Join-Path $blockchainPath '.env'
$walletRoles = [ordered]@{
    admin = 'FUJI_ADMIN_ADDRESS'
    seller = 'FUJI_SELLER_ADDRESS'
    buyer = 'FUJI_BUYER_ADDRESS'
    primaryArbiter = 'FUJI_PRIMARY_ARBITER_ADDRESS'
    fallbackArbiter = 'FUJI_FALLBACK_ARBITER_ADDRESS'
    secondBuyer = 'FUJI_SECOND_BUYER_ADDRESS'
    treasury = 'FUJI_TREASURY_ADDRESS'
}

if ($Action -eq 'Prepare' -and -not (Test-Path -LiteralPath $walletPath)) {
    New-Item -Path $walletDirectory -ItemType Directory -Force | Out-Null
    $generatedJson = @'
const { join } = require("node:path");
const { Wallet } = require(join(process.argv[2], "node_modules", "ethers"));
console.log(JSON.stringify(process.argv.slice(3).map((role) => {
  const wallet = Wallet.createRandom();
  return { role, address: wallet.address, key: wallet.privateKey };
})));
'@ | node - $blockchainPath @($walletRoles.Keys)
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate Fuji demo wallets.' }
    $generated = $generatedJson | ConvertFrom-Json
    $entries = [ordered]@{}
    foreach ($item in $generated) {
        $secret = ConvertTo-SecureString -String $item.key -AsPlainText -Force
        $entries[$item.role] = @{ address = $item.address; protectedKey = (ConvertFrom-SecureString $secret) }
    }
    $protectedJson = @{ chainId = 43113; wallets = $entries } | ConvertTo-Json -Depth 5
    New-Item -ItemType File -Path $walletPath -Value $protectedJson | Out-Null
}

if (-not (Test-Path -LiteralPath $walletPath)) {
    throw 'Run this script with -Action Prepare to create the Fuji demo wallet store.'
}
$saved = Get-Content -LiteralPath $walletPath -Raw | ConvertFrom-Json
if ($saved.chainId -ne 43113) { throw 'The wallet store is not for Fuji.' }

if ($Action -eq 'Prepare' -and -not (Test-Path -LiteralPath $envPath)) {
    $lines = @('FUJI_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc')
    foreach ($walletRole in $walletRoles.Keys) {
        $lines += $walletRoles[$walletRole] + '=' + $saved.wallets.$walletRole.address
    }
    $lines += 'FUJI_PRIVATE_KEY='
    New-Item -ItemType File -Path $envPath -Value (($lines -join "`n") + "`n") | Out-Null
}

if ($Action -eq 'LoadAdmin' -or $Action -eq 'CopyKey') {
    if ($Action -eq 'LoadAdmin') { $Role = 'admin' }
    if (-not $Role) { throw 'Specify a Fuji demo role with -Role.' }
    $entry = $saved.wallets.$Role
    $secret = ConvertTo-SecureString -String $entry.protectedKey
    $key = [pscredential]::new($Role, $secret).GetNetworkCredential().Password
    if ($Action -eq 'LoadAdmin') {
        $env:FUJI_PRIVATE_KEY = $key
        Write-Output "Loaded the Fuji admin signer for this PowerShell session ($($entry.address))."
    } else {
        Set-Clipboard -Value $key
        Write-Output "Copied the Fuji $Role demo key for local wallet import ($($entry.address))."
    }
    return
}

$uniqueAddresses = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$publicAddresses = foreach ($walletRole in $walletRoles.Keys) {
    $entry = $saved.wallets.$walletRole
    if (-not $entry.address -or -not $uniqueAddresses.Add($entry.address)) {
        throw 'The Fuji wallet store must contain seven distinct addresses.'
    }
    if ($Action -eq 'Verify') {
        $secret = ConvertTo-SecureString -String $entry.protectedKey
        $key = [pscredential]::new($walletRole, $secret).GetNetworkCredential().Password
        $derived = $key | node -e 'const { readFileSync } = require("node:fs"); const { join } = require("node:path"); const { Wallet } = require(join(process.argv[1], "node_modules", "ethers")); try { console.log(new Wallet(readFileSync(0, "utf8").trim()).address); } catch { process.exitCode = 1; }' $blockchainPath
        if ($LASTEXITCODE -ne 0 -or $derived -cne $entry.address) { throw "Could not verify the Fuji $walletRole wallet." }
    }
    [pscustomobject]@{ Role = $walletRole; Address = $entry.address }
}
$publicAddresses | Format-Table -AutoSize
