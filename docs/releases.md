# Windows releases and updates

Ordinary Windows builds use `npm run tauri -- build --bundles nsis`. These installers can be shared manually. An installed copy built with the signed release script can check its embedded update feed and verify downloads against its embedded public key.

## Signing setup

Install the project's locked dependencies with `npm ci`. Use the Windows Rust MSVC toolchain and the `x86_64-pc-windows-msvc` target. Keep the Tauri updater key pair for the entire life of the feed because shipped copies trust that public key.

Generate a key pair once if the feed does not already have one. Use the Tauri prompt to choose a passphrase. Keep the encrypted private key outside the source tree and keep a recoverable backup of the key and passphrase.

```powershell
npm run tauri -- signer generate --write-keys 'C:\private\prismeq-updater.key'
$env:TAURI_SIGNING_PRIVATE_KEY = 'C:\private\prismeq-updater.key'
```

The script accepts `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the current process environment. Use your secret manager to populate it or save a Windows DPAPI-protected passphrase for local builds. DPAPI passphrase files can be opened by the Windows account on the machine that created them.

```powershell
Read-Host 'Updater key passphrase' -AsSecureString |
    ConvertFrom-SecureString |
    Set-Content -LiteralPath 'C:\private\prismeq-updater.dpapi'
```

## Build a signed release

```powershell
.\scripts\Build-SignedRelease.ps1 `
    -Version '1.0.1' `
    -GitHubRepository 'OWNER/REPOSITORY' `
    -PublicKeyPath 'C:\private\prismeq-updater.key.pub' `
    -WindowsPassphraseFile 'C:\private\prismeq-updater.dpapi'
```

A custom host uses explicit public HTTPS URLs. Replace `-GitHubRepository` with `-ManifestEndpoint 'https://updates.example.com/prismeq/latest.json'` and `-ArtifactUrl 'https://updates.example.com/prismeq/PrismEQ_1.0.1_x64-setup.exe'`.

The script builds one x64 NSIS installer from the locked Cargo dependencies. It sets the embedded app version, update endpoint and public key for this build. The updater checks that the version in the manifest matches the trusted comment in the installer's detached signature. The output folder defaults to `release/<version>`. Use `-OutputDirectory` to change it, `-CargoTargetDirectory` for a separate Cargo build cache or `-NotesPath` to include release notes from a UTF-8 file.

## Publish the feed

For GitHub, create a release for the tag `v<version>` and upload the three matching files from the same build.

- `PrismEQ_<version>_x64-setup.exe`
- `PrismEQ_<version>_x64-setup.exe.sig`
- `latest.json`

Publish it as the repository's latest stable release so the embedded `/releases/latest/download/latest.json` URL resolves to that manifest. Use an explicit hosted endpoint for alternate channels. On a custom host, upload the installer before replacing the feed manifest. Installer bytes must remain identical to those signed by the build.

Existing users install the first feed-enabled release manually. Test later releases from an earlier feed-enabled copy. Tauri's updater signature verifies update authenticity in Prism EQ. Windows Authenticode signing is configured separately.

[Tauri updater documentation](https://v2.tauri.app/plugin/updater/)
