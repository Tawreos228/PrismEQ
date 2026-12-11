[CmdletBinding(DefaultParameterSetName = 'Hosted')]
param(
    [Parameter(Mandatory)]
    [string] $Version,

    [Parameter(Mandatory, ParameterSetName = 'Hosted')]
    [string] $ManifestEndpoint,

    [Parameter(Mandatory, ParameterSetName = 'Hosted')]
    [string] $ArtifactUrl,

    [Parameter(Mandatory, ParameterSetName = 'GitHub')]
    [string] $GitHubRepository,

    [Parameter(Mandatory)]
    [string] $PublicKeyPath,

    [string] $OutputDirectory,
    [string] $CargoTargetDirectory,
    [string] $WindowsPassphraseFile,
    [string] $NotesPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-LocalPath([string] $Path) {
    $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
}

function Confirm-HttpsUrl([string] $Value, [string] $Name) {
    $url = $null
    if (-not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref] $url) -or
        $url.Scheme -cne 'https' -or -not $url.Host -or $url.UserInfo -or $url.Fragment) {
        throw "$Name must be an absolute HTTPS URL without user info or a fragment."
    }
    $url.AbsoluteUri
}

function Read-MinisignEnvelope([string] $Value, [string] $Description, [int] $PacketLength) {
    try {
        $decoded = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Value))
        $lines = $decoded.TrimEnd() -split '\r?\n'
        if ($lines.Count -lt 2 -or -not $lines[0].StartsWith('untrusted comment: ')) {
            throw 'Invalid minisign envelope.'
        }
        $packet = [Convert]::FromBase64String($lines[1])
        if ($packet.Length -ne $PacketLength -or $packet[0] -ne 69 -or
            $packet[1] -notin @(68, 100)) {
            throw 'Invalid minisign packet.'
        }
        return [pscustomobject] @{
            KeyId = [BitConverter]::ToString($packet, 2, 8)
            TrustedComment = $(if ($lines.Count -gt 2) { $lines[2] } else { '' })
        }
    } catch {
        throw "$Description is not a valid Tauri updater signing envelope."
    }
}

function Confirm-ReleaseSignature([string] $Signature, [string] $KeyId, [string] $ReleaseVersion) {
    $envelope = Read-MinisignEnvelope $Signature 'The generated installer signature' 74
    if ($envelope.KeyId -cne $KeyId) {
        throw 'The signing key does not match the public key embedded in the installer.'
    }
    if (-not $envelope.TrustedComment.StartsWith('trusted comment: ') -or
        $envelope.TrustedComment.Split("`t") -cnotcontains "version:${ReleaseVersion}") {
        throw 'The installer signature does not declare this release version. Use a current Tauri CLI.'
    }
}

function Invoke-TauriBuild(
    [string] $NodePath, [string] $Cli, [string] $WorkingDirectory, [string] $Config,
    [string] $Target, [string] $TargetDirectory, [string] $PassphraseFile
) {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $NodePath
    # Quoted values are file paths. Windows paths cannot contain double quotes
    # and these two values identify files, so they cannot end in a backslash.
    $start.Arguments = "`"$Cli`" build --ci --target $Target --bundles nsis --config `"$Config`" -- --locked"
    $start.WorkingDirectory = $WorkingDirectory
    $start.UseShellExecute = $false
    $start.EnvironmentVariables['CARGO_TARGET_DIR'] = $TargetDirectory

    $securePassword = $null
    $process = $null
    try {
        if ($PassphraseFile -and [string]::IsNullOrEmpty($env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD)) {
            try {
                $encryptedPassword = [IO.File]::ReadAllText($PassphraseFile).Trim()
                $securePassword = ConvertTo-SecureString $encryptedPassword
            } catch {
                throw 'Could not unlock the Windows passphrase file with the current Windows user.'
            }
            $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($securePassword)
            try {
                $start.EnvironmentVariables['TAURI_SIGNING_PRIVATE_KEY_PASSWORD'] =
                    [Runtime.InteropServices.Marshal]::PtrToStringUni($passwordPointer)
            } finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($passwordPointer)
            }
        }
        $process = [Diagnostics.Process]::Start($start)
        $start.EnvironmentVariables.Remove('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) {
            throw "Tauri could not build the signed release (exit code $($process.ExitCode))."
        }
    } finally {
        $start.EnvironmentVariables.Remove('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
        if ($securePassword) { $securePassword.Dispose() }
        if ($process) { $process.Dispose() }
    }
}

if ($env:OS -ne 'Windows_NT') {
    throw 'This script builds the Windows x64 NSIS release and must run on Windows.'
}

$semver = '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$'
if ($Version -cnotmatch $semver) {
    throw 'Version must be a SemVer release number without a leading v.'
}

if ($PSCmdlet.ParameterSetName -eq 'GitHub') {
    if ($GitHubRepository -cnotmatch '^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9._-]+$' -or
        $GitHubRepository.EndsWith('/.') -or $GitHubRepository.EndsWith('/..')) {
        throw 'GitHubRepository must have the form owner/repository.'
    }
    $releases = "https://github.com/$GitHubRepository/releases"
    $ManifestEndpoint = "$releases/latest/download/latest.json"
}

$ManifestEndpoint = Confirm-HttpsUrl $ManifestEndpoint 'ManifestEndpoint'
if ($ArtifactUrl) {
    $ArtifactUrl = Confirm-HttpsUrl $ArtifactUrl 'ArtifactUrl'
}

if ([string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) {
    throw 'Set the process environment variable TAURI_SIGNING_PRIVATE_KEY to the private key path or content.'
}

$publicKey = [IO.File]::ReadAllText((Resolve-LocalPath $PublicKeyPath)).Trim()
$publicKeyEnvelope = Read-MinisignEnvelope $publicKey 'The public key' 42
$notes = if ($NotesPath) { [IO.File]::ReadAllText((Resolve-LocalPath $NotesPath)) } else { '' }
if ($WindowsPassphraseFile) {
    $WindowsPassphraseFile = Resolve-LocalPath $WindowsPassphraseFile
}

$project = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $project 'src-tauri/tauri.conf.json'
$baseConfig = [IO.File]::ReadAllText($configPath) | ConvertFrom-Json
$node = (Get-Command -Name node.exe -CommandType Application | Select-Object -First 1).Source
$cli = Join-Path $project 'node_modules/@tauri-apps/cli/tauri.js'
if (-not [IO.File]::Exists($cli)) {
    throw 'The Tauri CLI is missing. Run npm ci in the project directory.'
}

if (-not $OutputDirectory) {
    $OutputDirectory = Join-Path $project "release/$Version"
}
if (-not $CargoTargetDirectory) {
    $CargoTargetDirectory = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else {
        Join-Path $project 'src-tauri/target'
    }
}

$output = Resolve-LocalPath $OutputDirectory
$cargoTarget = Resolve-LocalPath $CargoTargetDirectory
$target = 'x86_64-pc-windows-msvc'
$bundlePath = Join-Path $cargoTarget "$target/release/bundle/nsis"
$installerName = "$($baseConfig.productName)_${Version}_x64-setup.exe"
$signatureName = "$installerName.sig"
$manifestName = 'latest.json'
$installer = Join-Path $bundlePath $installerName
$signatureFile = Join-Path $bundlePath $signatureName

if (-not $ArtifactUrl) {
    $tag = [Uri]::EscapeDataString("v$Version")
    $asset = [Uri]::EscapeDataString($installerName)
    $ArtifactUrl = "$releases/download/$tag/$asset"
}

foreach ($name in @($installerName, $signatureName, $manifestName)) {
    if (Test-Path -LiteralPath (Join-Path $output $name)) {
        throw "The output already contains $name. Choose a new release output directory."
    }
}

$utf8 = [Text.UTF8Encoding]::new($false)
$overrideConfig = [ordered] @{
    version = $Version
    bundle = @{ createUpdaterArtifacts = $true }
    plugins = @{
        updater = @{
            pubkey = $publicKey
            endpoints = @($ManifestEndpoint)
            requireSignedVersion = $true
            windows = @{ installMode = 'passive' }
        }
    }
}
$tempConfig = Join-Path ([IO.Path]::GetTempPath()) "PrismEQ-release-$([Guid]::NewGuid().ToString('N')).json"
try {
    [IO.File]::WriteAllText($tempConfig, ($overrideConfig | ConvertTo-Json -Depth 8), $utf8)
    $started = [DateTime]::UtcNow
    Invoke-TauriBuild $node $cli $project $tempConfig $target $cargoTarget $WindowsPassphraseFile

    if (-not [IO.File]::Exists($installer) -or -not [IO.File]::Exists($signatureFile) -or
        [IO.File]::GetLastWriteTimeUtc($signatureFile) -lt $started.AddSeconds(-1)) {
        throw "Tauri did not generate a fresh NSIS installer and signature at '$bundlePath'."
    }
    $signature = [IO.File]::ReadAllText($signatureFile).Trim()
    Confirm-ReleaseSignature $signature $publicKeyEnvelope.KeyId $Version
    $manifest = [ordered] @{
        version = $Version
        notes = $notes
        pub_date = [DateTime]::UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", [Globalization.CultureInfo]::InvariantCulture)
        platforms = @{
            'windows-x86_64' = @{ url = $ArtifactUrl; signature = $signature }
        }
    }

    [void] [IO.Directory]::CreateDirectory($output)
    [IO.File]::Copy($installer, (Join-Path $output $installerName))
    [IO.File]::Copy($signatureFile, (Join-Path $output $signatureName))
    $manifestBytes = $utf8.GetBytes(($manifest | ConvertTo-Json -Depth 8))
    $manifestFile = [IO.File]::Open((Join-Path $output $manifestName), [IO.FileMode]::CreateNew)
    try {
        $manifestFile.Write($manifestBytes, 0, $manifestBytes.Length)
    } finally {
        $manifestFile.Dispose()
    }
    Write-Output "Signed release files: $output"
} finally {
    if ([IO.File]::Exists($tempConfig)) {
        [IO.File]::Delete($tempConfig)
    }
}
