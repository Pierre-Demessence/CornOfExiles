# The graphics adapters the bench can start Chromium on.
# Prints the id of each adapter (a counter instance such as luid_0x00000000_0x0001A52F_phys_0, one per line), then a line
# `controllers` and the video controllers as JSON (name and Windows driver version). Read by bench.ts.
# The ids change at each boot.
$ErrorActionPreference = 'Stop'
(Get-Counter -ListSet 'GPU Adapter Memory').PathsWithInstances |
  ForEach-Object { if ($_ -match '\((luid_[^)]+)\)') { $Matches[1] } } |
  Sort-Object -Unique
'controllers'
Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion | ConvertTo-Json -Compress
