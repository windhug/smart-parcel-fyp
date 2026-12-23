function Resolve-CameraPort([string]$RequestedPort) {
    $ports = @([IO.Ports.SerialPort]::GetPortNames())
    if ($RequestedPort -and $ports -contains $RequestedPort) { return $RequestedPort }
    if (!$RequestedPort) {
        $matchesFound = @(Get-CimInstance Win32_PnPEntity -Filter "Name LIKE '%(COM%)'" |
            ForEach-Object {
                if ($_.Name -match 'CH340.*\((COM\d+)\)' -and $ports -contains $Matches[1]) { $Matches[1] }
            } | Sort-Object -Unique)
        if ($matchesFound.Count -eq 1) { return $matchesFound[0] }
    }
    $list = if ($ports.Count) { $ports -join ', ' } else { 'none' }
    throw "Could not select the camera port. Available ports: $list. Reconnect the camera USB cable and choose Tools > Check USB and distance in Parcel Guardian."
}

function Open-CameraSerialPort([IO.Ports.SerialPort]$Serial) {
    try { $Serial.Open() }
    catch { throw "Could not open $($Serial.PortName). Close any serial monitor or scanner using this port and try again. System message: $($_.Exception.Message)" }
}
