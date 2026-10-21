@echo off
title Prism - serveur local (laisser ouvert)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0serveur-prism.ps1"
if errorlevel 1 pause
