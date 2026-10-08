# Installe (ou reinstalle) le raccourci Bureau "Secretariat particulier".
#
# Le raccourci cree par la tache 15 avait ete pose a la main (commande
# PowerShell lancee directement, jamais rejouable telle quelle) : si le
# raccourci est supprime, ou si ce depot est deplace, rien ne permettait de
# le recreer sans redecouvrir cette commande. Ce script la remplace par une
# version reproductible et deplacable : il se base uniquement sur son propre
# emplacement ($PSScriptRoot), jamais sur un chemin ecrit en dur, pour
# retrouver la racine du depot ou qu'elle se trouve sur ce poste.
#
# Usage : depuis ce dossier (ou n'importe ou), en PowerShell :
#   powershell -ExecutionPolicy Bypass -File installer-raccourci.ps1
#
# Idempotent : relance sans risque, recree le raccourci a l'identique s'il
# existe deja.

$ErrorActionPreference = 'Stop'

# Racine du depot : le dossier qui contient ce script lui-meme, jamais un
# chemin fixe. Fonctionne donc encore si le depot entier est deplace ou
# clone ailleurs.
$racineDepot = $PSScriptRoot
$cible = Join-Path $racineDepot 'demarrer.cmd'
$vbs = Join-Path $racineDepot 'outils\lancer-sans-fenetre.vbs'

if (-not (Test-Path $cible)) {
    Write-Error "Fichier introuvable : $cible (demarrer.cmd doit se trouver a la racine du depot, a cote de ce script)."
    exit 1
}
if (-not (Test-Path $vbs)) {
    Write-Error "Fichier introuvable : $vbs (outils\lancer-sans-fenetre.vbs doit accompagner ce script)."
    exit 1
}

$bureau = [Environment]::GetFolderPath('Desktop')
$raccourci = Join-Path $bureau 'Secretariat particulier.lnk'

# Le raccourci ne vise pas demarrer.cmd directement, il passe par wscript.exe.
# Deux raisons, et la premiere seule suffirait :
#
# 1. Windows refuse d'epingler a la barre des taches un raccourci dont la cible
#    est un .cmd : le menu contextuel ne propose tout simplement pas l'option
#    (verifie en listant les verbes du raccourci, l'epinglage n'y figurait pas).
#    Vise un executable, il devient epinglable comme n'importe quelle
#    application.
# 2. wscript.exe n'a pas de console, et le script qu'il lance demarre a son tour
#    demarrer.cmd avec un style de fenetre masque : plus de fenetre noire au
#    lancement. Le tableau de bord s'ouvre dans le navigateur, qui est la vraie
#    interface ; la console n'apportait que du bruit. En cas de probleme, le
#    journal reste lisible dans data\history\serveur.log.
$wsh = New-Object -ComObject WScript.Shell
$lnk = $wsh.CreateShortcut($raccourci)
$lnk.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$lnk.Arguments = '"{0}" "{1}" "{2}"' -f $vbs, $racineDepot, $cible
$lnk.WorkingDirectory = $racineDepot
# Sans icone propre, Windows afficherait celle de wscript.exe. Celle-ci est
# produite par npm run icone et versionnee : un poste qui clone le depot la
# trouve deja prete.
$icone = Join-Path $racineDepot 'web\secretariat.ico'
if (Test-Path $icone) { $lnk.IconLocation = "$icone,0" } else { $lnk.IconLocation = $cible }
$lnk.Description = 'Secretariat particulier : demarre le serveur local et ouvre le tableau de bord.'
$lnk.Save()

if (-not (Test-Path $raccourci)) {
    Write-Error "Echec : le raccourci n'a pas ete cree ($raccourci)."
    exit 1
}

# Relecture pour confirmer que la cible, les arguments et le repertoire de
# travail sont bien ceux attendus, jamais suppose sur la seule foi de Save().
$verif = $wsh.CreateShortcut($raccourci)
$attendue = Join-Path $env:SystemRoot 'System32\wscript.exe'
if ($verif.TargetPath -ne $attendue -or $verif.WorkingDirectory -ne $racineDepot) {
    Write-Error "Raccourci cree mais incorrect. Cible lue : $($verif.TargetPath) ; repertoire lu : $($verif.WorkingDirectory)"
    exit 1
}
if ($verif.Arguments -notlike "*$cible*") {
    Write-Error "Raccourci cree mais ses arguments ne designent pas demarrer.cmd : $($verif.Arguments)"
    exit 1
}

Write-Host "Raccourci installe : $raccourci"
Write-Host "  Cible                 : $($verif.TargetPath)"
Write-Host "  Arguments             : $($verif.Arguments)"
Write-Host "  Repertoire de travail : $($verif.WorkingDirectory)"
Write-Host ''
Write-Host "Pour l'epingler a la barre des taches : clic droit sur le raccourci,"
Write-Host "puis « Epingler a la barre des taches ». Windows interdit de le faire"
Write-Host 'par programme depuis Windows 10, ce geste reste donc manuel.'
