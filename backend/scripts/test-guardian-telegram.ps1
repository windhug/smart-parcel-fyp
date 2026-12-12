param([switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Net.Http
Add-Type -AssemblyName System.Security
[Windows.Forms.Application]::EnableVisualStyles()
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$folder = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\.guardian-local'))
if ($SelfTest) { $folder = Join-Path ([IO.Path]::GetTempPath()) ('pg-bot-check-' + [guid]::NewGuid().ToString('N')) }
$dest = Join-Path $folder 'telegram.dpapi'
$ui = [Windows.Forms.Form]::new()
$ui.Text = 'Parcel Guardian | Connect box bot'
$ui.Font = [Drawing.Font]::new('Segoe UI', 10)
$ui.ClientSize = [Drawing.Size]::new(550,315)
$ui.StartPosition = 'CenterScreen'
$ui.FormBorderStyle = 'FixedDialog'
$ui.MaximizeBox = $false
function New-TelegramControl($kind, $y, $h, $caption) {
    $control = New-Object "Windows.Forms.$kind"
    $control.SetBounds(20,$y,510,$h)
    $control.Text = $caption
    $ui.Controls.Add($control)
    return $control
}
$title = New-TelegramControl Label 16 31 '1. Check your bot'
$hint = New-TelegramControl Label 52 52 'Box owner only. Paste the token from BotFather. It will be checked directly with Telegram.'
$entry = New-TelegramControl TextBox 110 33 ''
$entry.UseSystemPasswordChar = $true
$action = New-TelegramControl Button 151 43 'Check bot'
$outcome = New-TelegramControl Label 207 99 'No message will be sent. You will see the bot name before saving.'
$step = @{ mode='check' }
function Get-VerifiedBot([string]$value) {
    if ($SelfTest) { return 'ExampleBot' }
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $http = [Net.Http.HttpClient]::new($handler)
    $http.Timeout = [TimeSpan]::FromSeconds(12)
    try {
        $uri = 'https://api.telegram.org/bot' + $value + '/getMe'
        $reply = $http.GetAsync($uri).GetAwaiter().GetResult()
        if (!$reply.IsSuccessStatusCode) {
            $number = [int]$reply.StatusCode
            if ($number -eq 401 -or $number -eq 404) { $outcome.Text = 'Telegram rejected the token. Copy the latest token from BotFather without the surrounding message.' }
            elseif ($number -eq 429) { $outcome.Text = 'Telegram needs a short break. Wait a minute and check again.' }
            else { $outcome.Text = "Telegram returned HTTP $number. Please try again later." }
            return
        }
        $body = $reply.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
        if ($body.ok -eq $true -and $body.result.is_bot -eq $true -and $body.result.username -match '^[A-Za-z0-9_]{4,32}$') {
            return [string]$body.result.username
        }
        $outcome.Text = 'Telegram did not return a bot name. Check your network and try again.'
    } catch {
        $outcome.Text = 'This PC could not reach Telegram. Check your connection. No token was saved.'
    } finally { $http.Dispose() }
}
function Invoke-TelegramSetup {
    if ($step.mode -eq 'done') { $ui.Close(); return }
    if ($step.mode -eq 'check') {
        $value = $entry.Text.Trim()
        if ($value -notmatch '^[0-9]+:[A-Za-z0-9_-]{20,}$') {
            $outcome.Text = 'Paste only the token, including the numbers, colon and letters. No spaces or other text.'
            return
        }
        $outcome.Text='Contacting Telegram...'
        $outcome.Refresh()
        $name = Get-VerifiedBot $value
        if (!$name) { return }
        $step.mode='save'
        $entry.ReadOnly=$true
        $title.Text = '2. Telegram verified @' + $name
        $hint.Text = 'Save this bot for Live Box? The token will be encrypted for your Windows account on this PC.'
        $action.Text = 'Save @' + $name
        $outcome.Text = 'Only save if this is your bot. Close the window to cancel.'
        return
    }
    $outcome.Text='Encrypting the token for your Windows account...'
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($entry.Text.Trim())
        try {
            $encrypted = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect(
                $bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser))
        } finally { [Array]::Clear($bytes,0,$bytes.Length) }
    } catch { if ($SelfTest) { $outcome.Text=$_.Exception.Message; return }; $outcome.Text='Windows could not encrypt this token. Check your Windows account.'; return }
    try {
        [void][IO.Directory]::CreateDirectory($folder)
        $tempFile = Join-Path $folder ([guid]::NewGuid().ToString('N') + '.tmp')
        [IO.File]::WriteAllText($tempFile, $encrypted)
        if ([IO.File]::Exists($dest)) { [IO.File]::Replace($tempFile, $dest, [NullString]::Value) }
        else { [IO.File]::Move($tempFile, $dest) }
    } catch { $outcome.Text='The bot was verified, but Windows could not save the encrypted file in the project folder.'; return }
    $step.mode='done'
    $entry.Clear()
    $title.Text='Bot saved'
    $hint.Text='Restart Live Box on this PC. Each Resident can then open Profile and choose Connect Telegram.'
    $action.Text='Close'
    $outcome.Text='No test message has been sent yet. Residents confirm their own connection on the website.'
}
$action.Add_Click({
    $action.Enabled=$false
    try { Invoke-TelegramSetup }
    catch { $outcome.Text='Local setup failed at step ' + $step.mode + ' (line ' + $_.InvocationInfo.ScriptLineNumber + ').' }
    finally { $action.Enabled=$true }
})
if ($SelfTest) {
    $ui.Opacity=0
    $ui.Add_Shown({
        $entry.Text='123456:fake_fixture_value_1234567890'
        $action.PerformClick()
        if ($step.mode -eq 'save') { $action.PerformClick() }
        $ui.Close()
    })
}
try {
    [void]$ui.ShowDialog()
    if ($SelfTest) {
        if ($step.mode -ne 'done') { throw $outcome.Text }
        $plain = [Security.Cryptography.ProtectedData]::Unprotect(
            [Convert]::FromBase64String([IO.File]::ReadAllText($dest)), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        try {
            if ([Text.Encoding]::UTF8.GetString($plain) -ne '123456:fake_fixture_value_1234567890') { throw 'Read-back failed' }
        } finally { [Array]::Clear($plain,0,$plain.Length) }
        Write-Output 'PASS: both setup buttons and Windows encryption read-back with fake bot'
    }
} finally {
    $entry.Clear()
    $ui.Dispose()
    if ($SelfTest -and [IO.File]::Exists($dest)) { [IO.File]::Delete($dest); [IO.Directory]::Delete($folder) }
}
