function Read-CameraLine {
    param([System.IO.Ports.SerialPort]$Serial)

    # Read one byte at a time so the JPEG body after its header is not consumed.
    $line = [System.Text.StringBuilder]::new()
    for ($index = 0; $index -lt 512; $index++) {
        $value = $Serial.ReadByte()
        if ($value -eq 10) {
            return $line.ToString().TrimEnd("`r")
        }
        [void]$line.Append([char]$value)
    }
    throw 'Camera serial response exceeded 512 bytes without a newline.'
}

function Read-CameraFrame {
    param([System.IO.Ports.SerialPort]$Serial)

    $Serial.Write('C')
    $diagnostics = [System.Collections.Generic.List[string]]::new()
    $deadline = [System.Diagnostics.Stopwatch]::StartNew()
    $header = $null

    while ($deadline.Elapsed.TotalSeconds -lt 25) {
        try {
            $line = Read-CameraLine $Serial
        } catch [System.TimeoutException] {
            continue
        }

        if ($line -match '^JPEG (\d+) (\d+) (\d+)$') {
            $header = $Matches
            break
        }
        $diagnostics.Add($line)
        if ($line -match '^CAMERA_INIT_FAILED:') {
            throw ($diagnostics -join ' | ')
        }
        if ($line -match '^CAPTURE_FAILED:') {
            throw ($diagnostics -join ' | ')
        }
    }

    if ($null -eq $header) {
        throw 'No JPEG header received within 25 seconds.'
    }

    $width = [int]$header[1]
    $height = [int]$header[2]
    $length = [int]$header[3]
    if ($length -lt 4 -or $length -gt 500000) {
        throw "Invalid JPEG size reported: $length."
    }

    $jpeg = [byte[]]::new($length)
    $received = 0
    $transferDeadline = [System.Diagnostics.Stopwatch]::StartNew()
    $transferLimitSeconds = [Math]::Max(15, ($length / 8000) + 10)
    while ($received -lt $length) {
        if ($transferDeadline.Elapsed.TotalSeconds -gt $transferLimitSeconds) {
            throw 'JPEG transfer timed out.'
        }
        try {
            $count = $Serial.Read($jpeg, $received, $length - $received)
            $received += $count
        } catch [System.TimeoutException] {
            continue
        }
    }

    if ($jpeg[0] -ne 0xff -or $jpeg[1] -ne 0xd8 -or
        $jpeg[$length - 2] -ne 0xff -or $jpeg[$length - 1] -ne 0xd9) {
        throw 'Received data is missing JPEG start or end markers.'
    }

    return [pscustomobject]@{
        Width = $width
        Height = $height
        Bytes = $jpeg
    }
}

function Wait-CameraReady {
    param([System.IO.Ports.SerialPort]$Serial)

    $ready = $false
    $readyDeadline = [System.Diagnostics.Stopwatch]::StartNew()
    $nextProbeMs = 0
    while ($readyDeadline.Elapsed.TotalSeconds -lt 20) {
        if ($readyDeadline.ElapsedMilliseconds -ge $nextProbeMs) {
            $Serial.Write('?')
            $nextProbeMs = $readyDeadline.ElapsedMilliseconds + 1500
        }
        try {
            $line = Read-CameraLine $Serial
        } catch [System.TimeoutException] {
            continue
        }
        if ($line -match '^CAMERA_INIT_FAILED:') { throw $line }
        if ($line -eq 'SERIAL_CAMERA_READY') {
            $ready = $true
            break
        }
    }
    if (!$ready) { throw "The serial camera sketch did not respond on $($Serial.PortName)." }
}
