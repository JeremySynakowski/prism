@echo off
title Outil PO - serveur local (laisser ouvert)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0serveur-outil-PO.ps1"
if errorlevel 1 pause
