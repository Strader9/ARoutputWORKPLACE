Set-Location $PSScriptRoot
$zig = "$PSScriptRoot/../anchor-lab/node_modules/@oven/zig-win32-x64/zig.exe"
if (!(Test-Path $zig)) { $zig = "zig" }
& $zig build-lib native/plane.c native/motion.c -target wasm32-freestanding -O ReleaseFast -fstrip -dynamic --export=input --export=output --export=mask --export=fit --export=delta --export=increment --export=reset_delta "-femit-bin=public/lib/vio.wasm"
if ($LASTEXITCODE) { throw "wasm build failed" }
