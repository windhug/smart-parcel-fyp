$ErrorActionPreference = 'Stop'
# Never run the backend suite against the user's parcel database.
$testFolder = Join-Path ([IO.Path]::GetTempPath()) ('parcel-guardian-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testFolder | Out-Null
$testDatabase = Join-Path $testFolder 'test.db'
[IO.File]::Create($testDatabase).Dispose()
$envKeys = 'DATABASE_URL','TELEGRAM_BOT_TOKEN','NODE_ENV','GUARDIAN_HARDWARE','GUARDIAN_DEVKIT_PORT','DOTENV_CONFIG_PATH'
$prior = @{}
foreach ($key in $envKeys) { $prior[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
$env:DATABASE_URL = 'file:' + $testDatabase.Replace('\','/')
$env:TELEGRAM_BOT_TOKEN = ''
$env:DOTENV_CONFIG_PATH = Join-Path $testFolder 'isolated.env'
$env:NODE_ENV = 'test'
$env:GUARDIAN_HARDWARE = '0'
$env:GUARDIAN_DEVKIT_PORT = ''
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
    & .\node_modules\.bin\prisma.cmd migrate deploy --config ./prisma7.config.ts
    if ($LASTEXITCODE) { throw 'Test database migration failed.' }
    & npm.cmd test
    if ($LASTEXITCODE) { throw 'Backend tests failed.' }
    & npm.cmd run typecheck
    if ($LASTEXITCODE) { throw 'Backend typecheck failed.' }
    $out = Join-Path $testFolder 'backend-dist'
    & .\node_modules\.bin\tsc.cmd -p tsconfig.json --outDir $out
    if ($LASTEXITCODE) { throw 'Backend compile failed.' }
    Write-Host "Isolated software-test artifacts: $testFolder"
} finally {
    Pop-Location
    foreach ($key in $envKeys) { [Environment]::SetEnvironmentVariable($key, $prior[$key], 'Process') }
}
