# TP-Link VIGI

Pilotez vos caméras professionnelles **TP-Link VIGI** depuis Gladys, **en local** : images, détections en temps réel (mouvement, personne, véhicule, franchissement de ligne…), sirène, mode privé, LED et positions des caméras motorisées. Aucun compte cloud n'est nécessaire : l'intégration dialogue directement avec les caméras sur votre réseau.

## Avant de commencer

- Des caméras **VIGI** (gamme C, par exemple C340, C540V, C450) ou InSight, reliées au même réseau que Gladys.
- Une **adresse IP fixe** pour chaque caméra (bail DHCP réservé dans votre box ou votre routeur).
- Le **mot de passe du compte `admin`** de la caméra, celui de sa page web locale (`https://<ip-de-la-caméra>`). Utilisez le même mot de passe sur toutes vos caméras.
- Pour les détections : **ONVIF** activé sur la caméra (activé par défaut) et la détection voulue (mouvement, personne, véhicule…) activée dans les réglages de la caméra.
- Pour les images : le flux **RTSP** activé (port 554, activé par défaut).

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **TP-Link VIGI** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Dans l'onglet **Configuration** de l'intégration :

| Champ                             | Rôle                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Adresses des caméras              | Adresses IP des caméras, séparées par des virgules (`192.168.1.20, 192.168.1.21`). |
| Nom d'utilisateur                 | Compte local des caméras, `admin` sur les caméras VIGI.                            |
| Mot de passe                      | Mot de passe de ce compte.                                                         |
| Détections en temps réel (ONVIF)  | Reçoit les détections de mouvement, personne, véhicule… dès qu'elles ont lieu.     |
| Rafraîchissement de l'image (s)   | Intervalle d'envoi d'une image à Gladys (60 s par défaut, 0 = à la demande).       |
| Rafraîchissement des réglages (s) | Fréquence de lecture des interrupteurs des caméras (une minute minimum).           |

Enregistrez, puis cliquez sur **Tester les caméras** : le message indique les caméras joignables (nom, modèle) et la raison d'un échec pour les autres. Après plusieurs mots de passe refusés, la caméra bloque son compte quelques minutes : l'intégration attend alors 5 minutes avant de réessayer.

Ouvrez ensuite l'onglet **Découverte** et ajoutez les caméras trouvées.

## Appareils

Chaque caméra devient un appareil Gladys, avec les fonctionnalités qu'elle prend en charge :

- **Image** : image de la caméra, affichée dans le widget caméra du tableau de bord et envoyable par message.
- **Détection** : passe à 1 pendant une détection (mouvement, personne, véhicule…).
- **Détection de mouvement** : active ou désactive la détection de la caméra.
- **Alarme sur détection** : active ou désactive l'alarme sonore et lumineuse déclenchée par une détection.
- **Sirène** : déclenche l'alarme de la caméra à la main (la caméra l'arrête seule après quelques secondes).
- **LED d'état** et **Mode privé** (objectif masqué).
- **Position** (caméras motorisées) : rappelle une position enregistrée dans l'application VIGI.

Si une caméra ne répond plus, son badge passe à « injoignable » ; elle est recherchée de nouveau toutes les 5 minutes.

## Scènes et tableaux de bord

**Déclencheurs de scène** :

- **Détection VIGI** : une caméra a détecté quelque chose. Filtres : la caméra, les types de détection (mouvement, personne, véhicule, franchissement de ligne, intrusion, sabotage, rôdeur, son anormal, autre détection intelligente). Variables : `detection_type`, `camera_name`.
- **Caméra VIGI injoignable** et **Caméra VIGI de retour** : une caméra ne répond plus, ou répond de nouveau. Variable : `camera_name`.

**Actions de scène** :

- **Prendre une image VIGI** : capture une image fraîche ; enchaînez avec l'action « Envoyer une image de caméra » de Gladys pour la recevoir. Sortie : `captured` (vrai si l'image a été prise).
- **Déclencher la sirène VIGI** / **Arrêter la sirène VIGI**.
- **Aller à une position VIGI** : oriente une caméra motorisée vers une position enregistrée (numéro de la position).

**Widget « Caméras VIGI »** : la dernière image d'une caméra (choisie dans les réglages du widget, la première sinon), l'état de chaque caméra avec sa dernière détection, et des raccourcis « Nouvelle image », « Sirène » (avec confirmation) et « Arrêter la sirène ».

## Confidentialité

Tout reste sur votre réseau local : les images et le mot de passe ne quittent jamais votre installation. Le mot de passe n'est jamais écrit dans les logs.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-tp-link-vigi/issues).
