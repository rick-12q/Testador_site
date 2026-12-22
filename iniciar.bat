@echo off
title SiteAudit Studio
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado. Baixe em https://nodejs.org e tente de novo.
  pause
  exit /b 1
)
echo Preparando. Na primeira vez pode levar alguns minutos.
call npm install --no-audit --no-fund
if errorlevel 1 goto erro
call npx playwright install chromium
if errorlevel 1 echo Chromium nao instalado. Vou usar o Chrome ou o Edge deste computador.
call npm run build
if errorlevel 1 goto erro
echo.
echo Deixe esta janela aberta enquanto usa o SiteAudit.
node server/index.js --open
if errorlevel 1 goto erro
exit /b 0
:erro
echo.
echo Algo deu errado. Copie o texto acima para pedir ajuda.
pause
exit /b 1
