$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot\..
$securePassword = $null
$passwordPointer = [IntPtr]::Zero
try {
    $env:ADMIN_NAME = Read-Host 'Nome do administrador técnico'
    $env:ADMIN_USERNAME = Read-Host 'Nome de usuário'
    $securePassword = Read-Host 'Senha (mínimo de 14 caracteres)' -AsSecureString
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    & npm.cmd run admin:create
    if ($LASTEXITCODE -ne 0) { throw 'Provisionamento não concluído. Consulte a mensagem acima.' }
} finally {
    if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
    Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:ADMIN_USERNAME -ErrorAction SilentlyContinue
    Remove-Item Env:ADMIN_NAME -ErrorAction SilentlyContinue
    if ($securePassword) { $securePassword.Dispose() }
    Pop-Location
}
