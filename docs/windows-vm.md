---
description: Control and validate the existing Windows ARM64 Fusion test VM without replacing its installed OpenPets or user data.
---

# Windows test VM

> Update 2026-11-15: SSH now works (`ssh winvm`). Current access, start/stop and toolchain notes live in `/Volumes/external/nightcity/info/windows-vm.md`.

## Machine and current access

This is an existing VMware Fusion VM, **not a Vagrant-managed Windows box**.
The host's registered Vagrant machines are Ubuntu guests; adding a Vagrantfile
would not supply Windows guest credentials or enable a guest command transport.

| Item | Verified value |
| --- | --- |
| Host | Alvins-Mac-mini |
| VM configuration | `/Volumes/external/vmware/Windows 11 64-bit Arm.vmwarevm/Windows 11 64-bit Arm.vmx` |
| Guest | Windows 11 Pro ARM64, build 26200 |
| Windows user | `tokoz` |
| Windows home | `C:\Users\tokoz` |
| Last observed guest IP | `172.16.63.131` |
| Host's VM-network address | `172.16.63.1` |

The guest is running and signed in. A user-launched PowerShell diagnostic
returned the operating-system and tool information to the host. That proves
outbound guest-to-host connectivity, **not ongoing command control**.

SSH, WinRM, SMB and RDP ports did not connect during inspection. No Windows guest
password was found by the exact `tokoz` login-keychain lookup. Do not treat a
prepared SSH script or generated key as a working connection.

## Two separate credentials

Fusion's encryption password unlocks operations on the VM container. It is saved
in the host login keychain under **VMware Fusion encryption**, with the VMX path
as its service. It permits VM status and IP discovery, but is not the Windows
account password.

For example, in Fish on the host:

```fish
set -l vm '/Volumes/external/vmware/Windows 11 64-bit Arm.vmwarevm/Windows 11 64-bit Arm.vmx'
set -l vmrun '/Applications/VMware Fusion.app/Contents/Library/vmrun'
set -l vm_password (security find-generic-password \
    -l 'VMware Fusion encryption' -s "$vm" -w \
    "$HOME/Library/Keychains/login.keychain-db")
"$vmrun" -vp "$vm_password" getGuestIPAddress "$vm"
set -e vm_password
```

Refresh the IP rather than assuming the last observed address is permanent.
Never store either password in this repository.

## CLI-only control bootstrap

The requested control path is CLI-only: no Fusion GUI automation and no repeated
manual copy/paste commands.

1. Obtain legitimate Windows guest credentials for `tokoz`.
2. Use `vmrun` with the VM encryption credential **and** separate `-gu`/`-gp`
   guest credentials to execute a read-only identity/elevation check.
3. Confirm the actual Windows token is elevated before provisioning OpenSSH.
   A signed-in desktop or successful guest login does not establish elevation.
4. Provision the native Windows OpenSSH Server, install the dedicated host public
   key, start its service, and verify the server's public host key before trusting
   an SSH connection.
5. Verify noninteractive PowerShell execution and a file-transfer round trip.
   Record the verified reconnect command here only after those checks pass.

`vmrun runProgramInGuest`, `runScriptInGuest` and host/guest file-copy operations
are available. Command execution does not require `-interactive`. Windows guest
authentication is still required; the VM encryption credential cannot replace it.
If the guest token is not elevated, stop and establish an authorized elevation
path rather than changing account credentials or weakening VM security.

A dedicated host key has been generated at `~/.ssh/openpets-windows-vm`; its
public-key fingerprint is
`SHA256:Cp56dnBfuIFnGMoK+Dv/AlDcj6d59hGsin85v9XPF4U`.
SSH provisioning has **not** run. Temporary bootstrap HTTP servers have been
stopped. No guest SSH service, firewall rule or authorized-key change is claimed.

The preferred next option is a separate, reproducible Windows ARM64 test VM with
CLI provisioning configured from its first boot. A maintained ARM64 VMware
Vagrant box or an automated Fusion image build must be established before
choosing the implementation. No replacement VM has been authorized or created,
and the existing VM remains untouched.

SSH command access would not, by itself, establish control of the signed-in
Windows desktop. Native window/input testing needs a separately verified
interactive-session launch and capture path; do not claim GUI evidence from a
noninteractive SSH session.

## Isolated build state

Node, pnpm and Git were absent from the guest's normal environment. A temporary
bootstrap extracted portable Node and pnpm plus a source snapshot into:

```text
C:\Users\tokoz\openpets-v5-validation-8f5a1352ba774be7be2e5743f3343fd1
```

The tools printed Node `v24.22.3` and pnpm `11.0.8`. The bootstrap then stopped
because its PowerShell process-status collection returned a blank exit code.
Dependency installation, typechecking, building and packaging **did not run**.
Fix and verify the status collector before resuming; this was not evidence of a
product build failure.

The transferred snapshot SHA-256 was
`4eb8f32e605a0525db7a2ef9eadbf8b40f792d27d6ba5234c991ede2482d744a`.
It includes that point-in-time working tree, not subsequent changes. Refresh the
snapshot or synchronize changed files before using it to validate a later tree.

Keep Windows source, dependencies, caches, package output and test profiles
separate from the macOS checkout and the guest's installed OpenPets. Do not mount
macOS `node_modules` into Windows, replace the installed application, or launch a
test build against its normal profile.

Actual packaged tests must use the packaged executable with a new explicit
`--user-data-dir` and isolated `OPENPETS_DISCOVERY_FILE`. Packaged capture mode is
disabled. Build success is not native runtime acceptance; see
[Testing and validation](/testing-and-validation#v5-play-acceptance).
