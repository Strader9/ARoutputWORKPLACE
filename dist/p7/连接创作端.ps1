$Remote = Read-Host 'SSH 登录地址，格式为 用户名@服务器IP'
$SshPort = Read-Host 'SSH 端口，回车使用 22'
if (!$SshPort) { $SshPort = 22 }
if ($Remote -notmatch '^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$' -or $SshPort -notmatch '^\d+$') { throw '地址或端口格式错误' }
Write-Host '连接后在浏览器中打开 http://127.0.0.1:18870/ ，关闭此窗口即可断开。'
ssh.exe -N -o ExitOnForwardFailure=yes -p $SshPort -L 127.0.0.1:18870:127.0.0.1:8870 $Remote
