<p align="center"><img src="images/icone.png" width="96" alt=""></p>
<h1 align="center">ChorusLog</h1>
<p align="center"><b>Reconnaître les oiseaux dans vos enregistrements, sur votre propre ordinateur.</b><br>Une application de Benoît Van Hecke</p>

Vous laissez un enregistreur dehors une nuit, une semaine, un mois. ChorusLog écoute tout, propose les espèces entendues avec [BirdNET](https://birdnet.cornell.edu/), et vous aide à les vérifier.

Vos sons ne quittent pas votre ordinateur : pas de compte, pas d'envoi en ligne.

![Spectrogramme de dix secondes de chant : rossignol philomèle, pouillot véloce et fauvette à tête noire, proposés au-dessus avec leur indice de confiance](images/spectrogramme.png)

<sub>Dix secondes de printemps : ChorusLog propose un rossignol, un pouillot véloce et une fauvette à tête noire qui chantent ensemble. Le pourcentage est l'indice de confiance de BirdNET.</sub>

## Tout est analysé, puis vous réglez

ChorusLog analyse **l'enregistrement en entier**, du début à la fin, et garde les propositions dès 10 % de confiance. Vous choisissez ensuite **l'indice de confiance minimal** avec un curseur : bas pour chercher une espèce discrète, haut pour ne voir que les plus sûres. L'affichage change aussitôt, **sans refaire l'analyse**, et vous pouvez donner un seuil propre à une espèce.

## Une nuit de son en quelques minutes

Sur un Mac M1 de 2020, **une heure d'enregistrement est analysée en moins d'une minute**, et une nuit de 10 heures en 8 minutes environ. ChorusLog cherche de lui-même le réglage le plus rapide pour votre ordinateur, sans rien changer aux résultats. Une analyse interrompue reprend où elle s'était arrêtée.

## Vos fichiers d'origine restent intacts

L'analyse ne modifie pas vos WAV. ChorusLog travaille sur une **copie au format FLAC**, plus légère et sans perte de qualité : vous pouvez débrancher la carte SD et continuer à écouter et à vérifier.

## Ce que vous pouvez faire

- **Analyser** des fichiers, un dossier entier ou une carte SD (WAV, FLAC, MP3, M4A…), ou écouter en direct au micro.
- **Ne garder que les espèces plausibles**, selon le lieu et la période de l'année.
- **Vérifier à l'oreille**, avec le spectrogramme : confirmer, rejeter ou corriger chaque détection au clavier.
- **Voir qui chante, et quand**, d'un jour et d'une heure à l'autre.
- **Archiver** vos WAV en FLAC sur le disque de votre choix, avec vérification de chaque copie.
- **Exporter** vos observations (CSV), des extraits (MP3) et des graphiques.

![Détections par heure et par jour, une couleur par espèce](images/heures.png)

<sub>Données de démonstration. Plus le cercle est gros, plus l'espèce a été détectée.</sub>

## Obtenir ChorusLog

ChorusLog est en phase d'essai. Chaque personne qui participe aux essais reçoit **une copie personnalisée** : préparée à son nom, avec son propre code, et réglée à l'installation selon la configuration de son ordinateur. Merci de ne pas la transmettre.

### [Demander une copie](https://docs.google.com/forms/d/e/1FAIpQLSebUff1PF7ij_jpUe4aSJ7iKkuW9LdA3Cz-qzQHkf6SQb9smg/viewform)

Cinq questions courtes. Vous recevrez une réponse par courriel.

L'installation demande une connexion internet et quelques minutes, une seule fois. Les mises à jour sont ensuite automatiques : ChorusLog les trouve seul, un clic suffit pour les installer.

## Vos retours d'expérience

L'auteur est à l'écoute des utilisateurs, afin d'améliorer les fonctionnalités de ChorusLog : dites-lui ce qui vous gêne, ce qui vous manque et ce qui vous est utile.

## <img src="images/apple.svg" height="24" alt=""> ChorusLog pour Mac

**Disponible en essai.**

**Il vous faut** un Mac à puce Apple (M1 ou plus récent), avec macOS 14 ou plus récent, et 3 Go libres.

**Installer votre copie :**

1. Ouvrez le fichier reçu (`ChorusLog pour …dmg`) et saisissez votre code.
2. Glissez le dossier ChorusLog dans votre dossier Documents.
3. Dans ce dossier, double-cliquez sur `ChorusLog.command`. macOS refuse de l'ouvrir, car le programme n'est pas enregistré chez Apple.
4. Ouvrez Réglages Système > Confidentialité et sécurité, descendez tout en bas et cliquez sur « Ouvrir quand même ».
5. L'installation se fait, puis ChorusLog s'ouvre. Les fois suivantes, ouvrez `ChorusLog.app`.

**Vitesse :** l'analyse utilise la puce graphique. Sur un Mac M1 de 2020, une heure de son prend moins d'une minute.

| Place sur le disque | |
|---|---|
| Python et bibliothèques de calcul | 570 Mo |
| Modèles BirdNET, qui reconnaissent les espèces | 360 Mo |
| Préparation des modèles pour la puce graphique, qui double la vitesse | environ 1 Go |
| Marge pour l'installation et les premiers sons | environ 1 Go |
| **Total conseillé** | **3 Go** |

## <img src="images/windows.svg" height="24" alt=""> ChorusLog pour Windows

**En préparation : pas encore disponible.**

**Il vous faudra** Windows 10 ou 11, sur un PC à processeur Intel ou AMD (pas ARM).

**Ce qui changera par rapport au Mac :**

- L'analyse utilisera seulement le processeur, pas la carte graphique : elle sera plus lente.
- Le formatage des cartes SD restera à faire avec Windows.
- Les fichiers M4A demanderont un outil gratuit en plus, ffmpeg. WAV, FLAC et MP3 fonctionneront sans rien ajouter.

**Place sur le disque :** moins que sur Mac, car il n'y a pas de préparation pour la puce graphique.

## La place de vos enregistrements

La copie FLAC pèse environ la moitié du WAV. Une nuit de 10 heures en mono (48 kHz, 16 bits) fait 3,5 Go en WAV, donc un peu moins de 2 Go en FLAC. Vous pouvez ranger ces copies sur un disque externe, ou supprimer le son une fois l'analyse vérifiée : les observations restent.

## À savoir

- ChorusLog est conçu par Benoît Van Hecke. © 2026, tous droits réservés : merci de ne pas redistribuer l'application.
- Les identifications sont des **propositions** : elles peuvent être fausses et doivent être vérifiées.
- Les modèles BirdNET (Cornell Lab of Ornithology et Université technique de Chemnitz) sont sous licence [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr) : **usage non commercial**.
- Sortent de votre ordinateur seulement : la position et la date pour la météo, les communes recherchées, les fonds de carte et la recherche de mises à jour.
- Les autres fichiers de ce dépôt servent aux mises à jour. Ils sont chiffrés : le code de ChorusLog n'est pas public.

<sub>Apple, Mac et macOS sont des marques d'Apple Inc. ; Windows est une marque de Microsoft. ChorusLog n'est lié à aucune de ces sociétés.</sub>
