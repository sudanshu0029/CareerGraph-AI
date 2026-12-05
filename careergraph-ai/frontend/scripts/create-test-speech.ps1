# Generate a synthetic microphone fixture using Windows' installed speech voice.
# This does not record a microphone or play sound through the user's speakers.
$fixtureFolder = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\test-results'))
New-Item -ItemType Directory -Path $fixtureFolder -Force | Out-Null
$speechPath = Join-Path $fixtureFolder 'microphone-speech-source.wav'
$speechVoice = New-Object -ComObject SAPI.SpVoice
$speechStream = New-Object -ComObject SAPI.SpFileStream
try {
    $speechStream.Format.Type = 38
    $speechStream.Open($speechPath, 3, $false)
    $speechVoice.AudioOutputStream = $speechStream
    $speechVoice.Rate = -1
    [void]$speechVoice.Speak('Hello. Can you hear me?')
} finally {
    $speechStream.Close()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($speechVoice)
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($speechStream)
}
Write-Output 'Synthetic speech fixture created.'
$fixturePython = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..\.venv\Scripts\python.exe'))
@'
import pathlib
import sys
import wave
folder = pathlib.Path(sys.argv[1])
with wave.open(str(folder / 'microphone-speech-source.wav'), 'rb') as source:
    rate, width, channels = source.getframerate(), source.getsampwidth(), source.getnchannels()
    frames = source.readframes(source.getnframes())
assert channels == 1 and width == 2
with wave.open(str(folder / 'microphone-speech.wav'), 'wb') as output:
    output.setnchannels(channels)
    output.setsampwidth(width)
    output.setframerate(rate)
    output.writeframes(b'\x00' * int(rate * .8) * width + frames + b'\x00' * rate * width * 3)
print('Synthetic microphone fixture ready.')
'@ | & $fixturePython - $fixtureFolder
