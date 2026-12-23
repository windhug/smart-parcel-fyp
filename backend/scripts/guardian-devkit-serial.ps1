param([Parameter(Mandatory=$true)][ValidatePattern('^COM[1-9][0-9]*$')][string]$Port,[switch]$TelemetryOnly,[switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.dll -TypeDefinition @'
using System;
using System.IO.Ports;
using System.Diagnostics;
using System.Collections.Generic;
using System.Threading;
public static class GuardianSerial {
  private static void CaptureCalibration(SerialPort port) {
    var clock = Stopwatch.StartNew();
    var ranges = new List<double>();
    long previous = -1, lastDoorCount = -1;
    while (clock.Elapsed.TotalSeconds < 25) {
      string line;
      try { line = port.ReadLine().TrimEnd('\r'); }
      catch (TimeoutException) { continue; }
      if (!line.StartsWith("PG1 ", StringComparison.Ordinal)) continue;
      var values = line.Split(' ');
      long seq, doorCount, echo;
      if (values.Length != 7 || !long.TryParse(values[1], out seq) ||
          !long.TryParse(values[2], out doorCount) || !long.TryParse(values[6], out echo)) {
        ranges.Clear();
        continue;
      }
      if (seq == previous) continue;
      if (seq != previous + 1 || doorCount != lastDoorCount) ranges.Clear();
      previous = seq;
      lastDoorCount = doorCount;
      double cm = echo * 0.0343 / 2;
      if (values[3] != "CLOSED" || values[4] == "PULSE" || cm < 2 || cm > 400) {
        ranges.Clear();
        continue;
      }
      ranges.Add(cm);
      Console.WriteLine("Closed sample {0}/12: {1:F2} cm", ranges.Count, cm);
      if (ranges.Count == 12) {
        ranges.Sort();
        Console.WriteLine("Closed range: {0:F2} to {1:F2} cm. No unlock command sent.", ranges[0], ranges[11]);
        return;
      }
    }
    throw new TimeoutException("No run of 12 valid closed-door readings. Check the door and ultrasonic telemetry.");
  }

  public static void Run(string name, bool telemetryOnly) {
    using (var port = new SerialPort(name, 115200)) {
      port.ReadTimeout = 250;
      port.WriteTimeout = 1000;
      port.Open();
      port.DiscardInBuffer();
      if (telemetryOnly) { CaptureCalibration(port); return; }
      var reader = new Thread(() => {
        for (;;) {
          try { Console.WriteLine(port.ReadLine().TrimEnd('\r')); }
          catch (TimeoutException) { }
          catch (Exception ex) { Console.Error.WriteLine(ex.Message); Environment.Exit(2); return; }
        }
      }) { IsBackground = true };
      reader.Start();
      port.Write("?");

      string line;
      while ((line = Console.ReadLine()) != null) {
        if (line == "probe") port.Write("?");
        else if (line == "pulse") port.Write("g");
        else if (line == "inspect") port.Write("PG_INSPECT\n");
        else if (line == "mute") port.Write("m");
        else throw new ArgumentException("Unsupported Guardian command.");
      }
    }
  }
}
'@
if (!$ValidateOnly) { [GuardianSerial]::Run($Port, $TelemetryOnly.IsPresent) }
