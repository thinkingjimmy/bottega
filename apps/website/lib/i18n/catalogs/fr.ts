/**
 * [INPUT]: Uses the English baseline and CatalogShape parity type
 * [OUTPUT]: Exports the complete French website catalog, including the download and footer copy
 * [POS]: French translation of every visitor-visible website string
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CatalogShape } from "../catalog-shape.ts";
import type { en } from "./en.ts";

export const fr = {
  meta: {
    siteTitle: "Bottega — Espace local IA pour Claude Code & Codex",
    siteDescription:
      "Utilisez Codex, Claude Code, Kimi Code et OpenCode dans un seul espace de bureau. Gardez vos abonnements, créez des apps et conservez vos données en local.",
    socialImageAlt:
      "Bottega, un espace de travail de bureau pour Codex, Claude Code, Kimi Code et OpenCode",
  },
  language: { label: "Langue", selected: "Sélectionné" },
  theme: {
    label: "Apparence",
    auto: "Système",
    light: "clair",
    dark: "sombre",
  },
  nav: {
    menu: "Menu",
    features: "Fonctions",
    pricing: "Tarifs",
    designNotes: "Détails de conception",
    designNotesCopy: "Les détails des commandes que vous utilisez au quotidien.",
    compare: "Qu’est-ce qui distingue Bottega ?",
    compareShort: "Comparer",
    artwork: {
      ask: "Votre question",
      effort: "Effort",
      high: "Élevé",
      speed: "Vitesse",
      fast: "Rapide",
    },
    blog: "Blog",
    changelog: "Nouveautés",
  },
  designNotes: {
    metaDescription:
      "Comparez Bottega et T3 Code pour les modèles, la réserve et les images, puis Bottega et Codex pour retrouver un message dans un long fil.",
    introduction:
      "Des comparaisons côte à côte pour montrer les choix derrière chaque détail de Bottega.",
    hero: {
      line1Before: "Les détails",
      line1After: "du quotidien",
      line2Before: "pensés",
      line2After: "pour tomber juste",
      sliderLabel: "Changer le niveau de raisonnement",
      coversLabel: "Déplier ou empiler les deux couvertures",
      filterLabel: "Filtrer les détails par zone",
    },
    categories: {
      all: "Tout",
      composer: { label: "Saisie et réglages", short: "Saisie" },
      reading: { label: "Fils et lecture", short: "Fils" },
    },
    modelPicker: {
      label: "Sélecteur de modèle",
      title: "Trois réglages dans une colonne.",
      rationale:
        "Dans T3 Code, vous allez à droite pour régler l’effort de raisonnement, puis à gauche pour choisir la vitesse. Dans Bottega, il suffit de descendre.",
      original: "En zigzag",
      bottega: "De haut en bas",
      description:
        "La ligne blanche suit le regard. Elle zigzague dans T3 Code. Dans Bottega, elle descend du fournisseur au modèle, puis au raisonnement et à la vitesse.",
    },
    promptStash: {
      label: "Réserve de prompts",
      title: "Gardez votre brouillon de côté.",
      rationale:
        "Posez une question sans perdre votre brouillon. Dans Bottega, le bouton Réserve se trouve dans la zone de saisie et se masque dès que vous écrivez.",
      original: "Toujours visible",
      bottega: "Masqué à la saisie",
      demo: {
        placeholder: "Posez votre question…",
        t3InputLabel: "Zone de saisie T3 Code",
        bottegaInputLabel: "Zone de saisie Bottega",
        stash: "Réserve",
        openStash: "Prompts mis de côté : {count}. Ouvrir la réserve.",
        closeStash: "Fermer la réserve",
        stashedPrompts: "Prompts mis de côté",
        restorePrompt: "Restaurer le prompt mis de côté : {prompt}",
        deletePrompt: "Supprimer le prompt mis de côté",
        sendPrompt: "Envoyer",
        reset: "Réinitialiser",
        justNow: "à l’instant",
        samples: [
          {
            text: "Rédiger le journal des changements de cette semaine sur les raccourcis",
            time: "il y a 3 min",
          },
          {
            text: "Vérifier si la barre mobile compresse les boutons sur les petits écrans",
            time: "il y a 18 min",
          },
        ],
      },
    },
    imageStack: {
      label: "Pile d’images",
      title: "Voyez la couverture en entier.",
      rationale:
        "La mosaïque coupe une partie du compas. Bottega superpose les couvertures pour afficher la première en entier.",
      original: "Images recadrées",
      bottega: "Image entière",
      demo: {
        question: "Quelle couverture pour cet article ?",
        tools: "Instruments de dessin et compas",
        paper: "Papier, pinceau et encrier",
        expand: "Déplier 2",
        collapse: "Réduire",
        expandImages: "Déplier 2 images",
        collapseImages: "Réduire les images",
        preview: "Aperçu de « {image} »",
        close: "Fermer l’aperçu",
        previous: "Image précédente",
        next: "Image suivante",
      },
    },
    threadDirectory: {
      label: "Sommaire du fil",
      title: "Repliez les jours passés dans les longs fils.",
      rationale:
        "Dans Codex, un fil sur plusieurs jours aligne chaque échange en une longue suite de traits anonymes difficiles à parcourir. Dans Bottega, les jours précédents se regroupent par date dans le sommaire tandis que les questions du jour restent détaillées.",
      demo: {
        marks: "{count} traits",
        turns: "{count} échanges",
        today: "Aujourd’hui",
        back: "Retour au sommaire",
      },
      messages: {
        illustrate: [
          "Dessine deux illustrations",
          "La première montre un compas et une règle, la seconde du papier et un pinceau.",
        ],
        background: [
          "Un fond ivoire pour les deux",
          "Les deux illustrations ont maintenant un fond blanc chaud.",
        ],
        compass: [
          "Décale le compas vers la gauche",
          "Je l’ai rapproché du centre pour libérer de la place à droite.",
        ],
        simplify: ["Simplifie la seconde", "Je n’ai gardé que le papier, le pinceau et l’encrier."],
        landscape: ["Exporte les deux en paysage", "J’ai exporté les deux images au format 16∶9."],
        compare: [
          "Place les images côte à côte",
          "Les instruments de dessin sont à gauche, le papier et le pinceau à droite.",
        ],
        thumbnail: [
          "Laquelle se lit mieux en petit ?",
          "La seconde. Le papier blanc ressort sur le bureau noir.",
        ],
        coverAnswer: "La première. Le compas et la règle évoquent le travail à la main.",
        title: [
          "Essaie le titre en haut à gauche",
          "Il reste assez de place pour le titre sur une ligne.",
        ],
        choice: [
          "La première, sans texte",
          "J’ai gardé le compas et la règle, et placé le titre hors de l’image.",
        ],
        mobile: [
          "Remontre-moi la version mobile",
          "La couverture apparaît en entier et le titre tient sur une ligne.",
        ],
        share: [
          "Même image pour le partage",
          "L’aperçu du lien reprend la couverture de l’article.",
        ],
        publish: [
          "Ajoute l’article à l’accueil",
          "L’article apparaît en tête de page avec la couverture choisie mercredi.",
        ],
      },
    },
    controls: {
      play: "Lire la comparaison",
      pause: "Mettre la comparaison en pause",
      resume: "Reprendre la comparaison",
      replay: "Revoir",
      enlarge: "Agrandir la comparaison",
      close: "Fermer la comparaison",
      seek: "Position de lecture",
    },
    teaser: {
      topic: "Ordinateur · Choix du modèle",
      title: "Pourquoi passer de trois colonnes à une seule ?",
      description:
        "Comparez les deux interfaces pour voir comment j’ai réorganisé la liste des modèles, l’effort de raisonnement et la vitesse de réponse.",
      link: "Voir les détails de conception",
    },
  },
  download: {
    short: "Télécharger",
    viewRelease: "Voir la version",
    releaseNotes: "Notes de version et installation",
    action: {
      mac: "Télécharger pour macOS",
      windows: "Télécharger pour Windows",
      linux: "Télécharger pour Linux",
    },
    menuLabel: "Choisir une plateforme",
    platforms: {
      mac: "Mac — Apple Silicon",
      windows: "Windows — x64",
      linux: "Linux — AppImage",
    },
  },
  downloadSection: {
    title: "Démarrez avec vos Agents habituels.",
    highlightPhrase: "Agents habituels.",
    description: "Gardez vos abonnements. Vos fichiers restent en local.",
    platformNote: {
      mac: "Gratuit pour Mac Apple Silicon",
      windows: "Gratuit pour Windows (x64)",
      linux: "Gratuit pour Linux (x64)",
    },
    note: "Cœur MIT · Zéro télémétrie",
    github: "Voir sur GitHub",
  },
  footer: {
    navigation: "Navigation du pied de page",
    groups: {
      product: "Produit",
      compare: "Comparer",
      resources: "Ressources",
      support: "Support et contact",
    },
    links: {
      pricing: "Tarifs",
      compare: "Toutes les comparaisons",
      blog: "Blog",
      designNotes: "Détails de conception",
      changelog: "Nouveautés",
      privacy: "Confidentialité",
      terms: "Conditions",
      thanks: "Remerciements",
      github: "GitHub",
      issues: "Signaler un problème",
      status: "État des services",
      releases: "Toutes les versions",
    },
  },
  common: { readMore: "En savoir plus" },
  home: {
    hero: {
      title: ["Pas besoin de savoir coder", "pour créer d’excellents produits."],
      codeWord: "coder",
      buildWord: "créer",
      description:
        "Utilisez les Agents IA auxquels vous êtes déjà abonné. Concentrez-vous sur les vrais écrans et l’expérience ; l’IA écrit le code.",
      designDetailsCta: "Explorer les détails",
      codeWidgetLabel: "Basculer la carte de code entre syntaxe et terminal",
      previewToggleLabel: "Basculer l’aperçu entre Tout-en-un et Partout",
      phoneTime: "9:36",
      chatChip: "Partout",
      artifactChip: "Tout-en-un",
    },
    workflow: {
      title: ["Planifiez, concevez, validez.", "Tout au même endroit"],
      highlightPhrase: "même endroit",
      vesselWidgetLabel: "Passer à l’étape suivante du flux",
      lede: "Fini les allers-retours entre documents, outils de design, simulateurs, issues et PR. Vos specs, écrans, captures, revues de code et données vivent au même endroit pour que votre IA garde tout le contexte sans rien perdre.",
      featureCta: "Découvrir All-in-one",
      showcase: {
        ariaLabel: "Six étapes de création produit",
        steps: {
          docs: {
            title: "Rédiger les specs",
            description:
              "Écrivez les exigences et règles métier à côté du Chat. Surlignez une ligne pour l’ajuster ; chaque document reste dans le projet pour l’IA.",
            chatTitle: "Spec hors ligne v1.2",
            ask: "Reprends les notes terrain de la semaine dernière et rédige la spec du téléchargement hors ligne avec les règles de repli et les limites.",
            trace1: "Lecture du backlog Project Base (3 retours)",
            trace2: "Spec produit Weekend Atlas v1.2 rédigée",
            artifact: "Spec produit v1.2",
            reply:
              "La spec est prête avec les règles hors ligne et le tableau de limites. On peut passer au design dès que vous voulez.",
          },
          canvas: {
            title: "Dessiner écrans et flux",
            description:
              "L’IA lit votre spec et dispose les écrans clés sur Canvas. Cliquez n’importe où pour laisser un commentaire avant d’écrire le code.",
            chatTitle: "Design de l’app mobile",
            ask: "Suis la spec v1.2 et dessine les écrans Explore, Trail et Saved sur Canvas.",
            trace1: "Lecture des règles hors ligne dans prd-v1.2.md",
            trace2: "3 écrans générés sur Canvas",
            artifact: "Weekend Atlas · App screens",
            reply:
              "Les trois écrans sont sur Canvas avec l’état hors ligne dans Saved. Posez une note où vous voulez ajuster.",
          },
          device: {
            title: "Aperçu sur iPhone",
            description:
              "Un simulateur iPhone tourne en direct à côté du Chat. Testez les gestes dès la compilation et demandez à l’IA de corriger sur-le-champ.",
            chatTitle: "Aperçu iPhone 18 Pro",
            ask: "Lance les trois écrans Canvas sur iPhone 18 Pro pour tester l’enregistrement hors ligne et le tiroir inférieur.",
            trace1: "Lecture de prd-v1.2.md et des 3 écrans Canvas",
            trace2: "iPhone 18 Pro · iOS 26 démarré",
            artifact: "iPhone 18 Pro · iOS 26",
            reply:
              "L’app tourne sur iPhone 18 Pro. J’ai aussi corrigé le chevauchement du tiroir pour tester les gestes tout de suite.",
          },
          review: {
            title: "Valider avant sortie",
            description:
              "Lancez /review-ui avant de publier pour parcourir flux principal, reprise hors ligne et états vides dans une carte interactive clair/sombre.",
            chatTitle: "Validation Weekend Atlas",
            ask: "/review-ui Parcours le flux principal, la reprise hors ligne et Saved vide selon la spec, puis génère la carte.",
            trace1: "Lecture de la checklist prd-v1.2.md",
            trace2: "5 écrans iOS capturés en clair et sombre",
            artifact: "Weekend Atlas · UI Review",
            reply:
              "3 écrans principaux et 2 cas limites vérifiés en clair et sombre, avec les points non testés bien séparés.",
          },
          data: {
            title: "Présentations et données",
            description:
              "Gardez retours et suivi dans des tables Base locales partagées entre Agents, et générez vos supports de revue en quelques minutes.",
          },
          pr: {
            title: "Issues et revues de PR",
            description:
              "Lancez un fil depuis une Issue, suivez les checks CI et commentaires dans le Chat, puis fusionnez la PR dès que tout passe.",
            chatTitle: "Traiter #148 alerte cellulaire",
            ask: "Ajoute la confirmation cellulaire au-delà de 30 Mo selon l’Issue #148, puis ouvre une PR.",
            trace1: "Issue GitHub #148 lue et liée à la conversation",
            trace2: "Branche feat/offline-prompt poussée et PR #242 ouverte",
            reply:
              "PR #242 ouverte. Tous les checks CI passent, avec 2 retours de revue à traiter :",
          },
        },
        docsPanel: {
          docName: "Weekend Atlas v1.2 · Spec",
          tabLabel: "Onglet 1",
          editing: "Édition",
          youAvatar: "V",
          heading: "Téléchargement hors ligne et mode dégradé",
          intro:
            "Avant de partir, le randonneur enregistre cartes, dénivelé et photos. Sans réseau, la fiche affiche le cache local avec un bandeau Réessayer plutôt qu’un écran blanc.",
          fieldsHeading: "Limites clés",
          colField: "Champ",
          colType: "Type",
          colNote: "Règle",
          row1Note: "Plafond par défaut de 5 sentiers",
          row2Note: "Confirmation cellulaire au-delà de 30 Mo",
          checklistHeading: "Vérifications avant sortie",
          checks: [
            "En mode avion, le dénivelé et les photos en cache s’ouvrent sans erreur.",
            "Un onglet Saved vide affiche un bouton clair vers Explore.",
            "Tout pack au-dessus de 30 Mo demande confirmation sur réseau mobile.",
          ],
        },
        reviewPanel: {
          subtitle: "Weekend Atlas · Validation hors ligne",
          offlineBypass: "Hors ligne · Repli sur cache",
          exploreState: "Accueil · Sentiers proches",
          trailState: "Fiche · Enregistrer hors ligne",
          savedState: "Enregistrés · Pack hors ligne",
          edgeOpen: "Ouvrir",
          decisionLine1: "Réseau",
          decisionLine2: "actif ?",
          edgeOnline: "En ligne",
          edgeSave: "Sauver",
          branchesButton: "Cas limites",
        },
        dataPanel: {
          baseTitle: "Project Base · Suivi Weekend Atlas",
          localDb: "SQLite local",
          views: ["Tableau", "Kanban", "Graphe", "Galerie", "Carte"],
          colItem: "Spec / Retour",
          colStatus: "Statut",
          colBundle: "Pack",
          colAgent: "Agent",
          rows: [
            { item: "Cache sentier hors ligne", status: "Validé", size: "14,2 Mo" },
            { item: "Alerte cellulaire 30 Mo", status: "En cours", size: "32,8 Mo" },
            { item: "État vide dans Saved", status: "Validé", size: "—" },
            { item: "Repli dénivelé hors ligne", status: "Validé", size: "8,6 Mo" },
            { item: "Plafond 5 sentiers", status: "À revoir", size: "64,0 Mo" },
          ],
          summaryLeft: "12 éléments · 9 validés · Partagé entre Agents",
          summaryRight: "Total 119,6 Mo",
          chartTitle: "Base · Vue graphe",
          chartVerified: "Validés",
          chartBuilding: "En cours",
          chartPending: "À revoir",
          chartTrend: "Validations sur 7 jours",
          sheetTitle: "Taille packs.sheet",
          sheetColA: "A Sentier",
          sheetColB: "B Tuiles",
          sheetColC: "C Taille",
          slidesTitle: "Weekend Atlas v1.2 · Revue",
          addSlide: "+ Diapo",
          viewMenu: "Vue",
          slide1Thumb: "v1.2 hors ligne",
          slide2Title: "Repli hors ligne",
          slide2Sub: "Cache et bandeau",
          slide3Title: "Validation 5 états",
          slide3Sub: "Preuves clair/sombre",
          slideBody:
            "Des sentiers lisibles même sans réseau : specs, maquettes Canvas et 5 captures réelles synchronisées dans le support.",
          slideMetrics: ["3 flux clés", "2 cas limites", "0 bloquant"],
        },
        prPanel: {
          filesChanged: "4 fichiers",
          checksPassed: "Tous les checks sont passés",
          unresolvedReviews: "2 revues non résolues",
          openDetails: "Ouvrir les détails",
          cardAction: "Traiter les avis",
          squashMerge: "Squash et fusion",
          checkout: "Récupérer",
          updatedAgo: "mis à jour il y a 4 min",
          tabSummary: "Résumé",
          tabGuide: "Guide",
          tabCode: "Code",
          reviewersLabel: "Relecteurs",
          approved: "Approuvée",
          labelsLabel: "Libellés",
          descriptionLabel: "Description",
          description:
            "Affiche une confirmation sur réseau mobile avant de mettre en cache un pack de plus de 30 Mo. Ferme {issue}.",
          commentsHeading: "Commentaires (2)",
          hiddenCount: "1 masqué",
          commentAgo: "il y a 3 min",
          fixAction: "Corriger",
          addToChat: "Ajouter à la discussion",
          commentBody:
            "Le passage du cellulaire au Wi-Fi laisse la confirmation ouverte ; réinitialisez-la lors du changement réseau.",
        },
      },
      stages: {
        design: {
          title: "Concevoir",
          note: "Canvas",
          body: "Explorez la mise en page et les parcours sur Canvas, commentez visuellement et validez avant de coder.",
        },
        preview: {
          title: "Tester en direct",
          note: "Appareil & Navigateur",
          body: "Lancez vos aperçus iOS, Android et web à côté du Chat et cliquez sur n’importe quel élément pour demander un ajustement.",
        },
        verify: {
          title: "Valider l’UI",
          note: "/review-ui",
          body: "Parcourez automatiquement les flux réels et cas limites pour produire une carte UI Journey hors ligne et des preuves honnêtes.",
        },
        docs: {
          title: "Docs & slides",
          note: "Open Artifact",
          body: "Rédigez documents, présentations et tableurs à côté du Chat, puis modifiez-les directement vous-même.",
        },
        base: {
          title: "Données partagées",
          note: "Base",
          body: "Centralisez vos tables locales dans Base pour les partager entre tous vos Agents sans rien enfermer dans un fil.",
        },
      },
      build: {
        eyebrow: "Créer des apps",
        title: "Concevez. Testez. Pointez quoi changer.",
        body: "Dessinez les écrans sur Canvas, lancez l’app dans un simulateur à côté du Chat, puis cliquez sur un élément pour demander une modification.",
        cases: {
          canvas: {
            name: "Canvas",
            description: "Un écran par plan de travail",
          },
          device: {
            name: "Appareil",
            description: "Tester sur iOS et Android",
          },
          browser: {
            name: "Navigateur",
            description: "Cliquez pour laisser une note",
          },
        },
      },
      docs: {
        eyebrow: "Documents et données",
        title: "Pas que du code : docs et données.",
        body: "Demandez à un Agent un document, une présentation ou un tableau, puis éditez-le à côté du Chat. Base garde vos données partagées. Éditeurs de l’équipe {project}.",
        formats: {
          docs: {
            name: "Documents",
            description: "Notes et plans",
          },
          slides: {
            name: "Diapositives",
            description: "Présentations",
          },
          sheets: {
            name: "Tableur",
            description: "Tableaux et suivis",
          },
          base: {
            name: "Base",
            description: "Données partagées",
          },
        },
      },
    },
    agents: {
      title: "Pilotez votre ordinateur depuis votre téléphone.",
      subtitle: "Avec les Agents que vous payez déjà.",
      phoneAnchor: "votre téléphone.",
      highlightPhrase: "votre téléphone.",
      phoneWidgetLabel: "Changer la scène de contrôle à distance sur téléphone",
      agentsWidgetLabel: "Mettre en avant un Agent dans la grille des abonnements pris en charge",
      lede: "Depuis votre téléphone, lancez des tâches, suivez leur progression et approuvez les modifications. Vos Agents s’exécutent sur votre ordinateur, où restent aussi vos fichiers.",
      featureCta: "Découvrir le contrôle à distance",
      showcase: {
        ariaLabel: "Contrôle à distance et multi-Agents",
        plansReelDescription:
          "Animation de l’espace de travail Bottega ouvrant le sélecteur de modèle du Composer, passant de Codex GPT-6.2-Sol à Claude Opus 5 en pleine conversation, zoomant sur la ligne de changement de modèle et la suite du fil avant de revenir à la vue complète.",
        replayPlans: "Rejouer le changement de modèle",
        steps: {
          remote: {
            title: "Piloter votre PC au téléphone",
            description:
              "Envoyez une tâche, suivez les fichiers modifiés et approuvez une commande à distance. Bottega Connect relaie le trafic sans stockage centralisé de vos chats ni de vos fichiers.",
          },
          sync: {
            title: "Canvas et simulateurs sur mobile",
            description:
              "Consultez et commentez votre Canvas de bureau sur téléphone, ou pilotez au toucher les simulateurs iOS et Android lancés sur votre ordinateur — chaque action se synchronise aussitôt.",
            canvasHint: "Canvas · vue dédiée et commentaires synchronisés",
            deviceHint: "Simulateurs · flux en direct et contrôle tactile",
          },
          plans: {
            title: "Garder vos abonnements d’Agent",
            description:
              "Branchez directement vos CLI Codex, Claude Code, Kimi Code, OpenCode ou ACP déjà connectées sur votre ordinateur, sans payer deux fois.",
            blogLink: "Pourquoi plusieurs abonnements IA",
          },
          handoff: {
            title: "Relais multi-Agents",
            description:
              "Claude conçoit dans Canvas, puis confie le code à Codex et la revue mobile à Kimi. Tout revient dans le même Chat.",
          },
        },
        bridgePanel: {
          threadTitle: "Cartes hors ligne",
          prompt: "Ajoute le bandeau hors ligne et lance les tests sur mon Mac.",
          phoneIntro: "Prêt à modifier le bandeau et lancer la suite de tests hors ligne en local.",
          approvalEyebrow: "Approbation requise",
          approvalHeading: "Exécuter la commande",
          commandLabel: "Commande",
          allowOnce: "Autoriser une fois",
          allowed: "✓ Autorisé",
          allowSession: "Autoriser la session",
          decline: "Refuser",
          desktopApprovalTitle: "Approbation de commande",
          approve: "Approuver",
          phoneRunning: "Exécution de pnpm test:offline…",
          desktopRunning: "Exécution locale sur MacBook Pro…",
          workedFor: "Exécuté pendant 1 min 18 s",
          edited: "Modifié",
          ran: "Exécuté",
          testsPassed: "14 réussis",
          phoneReply:
            "Bandeau hors ligne avec dénivelé en cache ajouté. Les 14 tests hors ligne sont passés sur votre Mac.",
          desktopReply:
            "Bandeau hors ligne avec dénivelé en cache et barre de relance ajouté. Les 14 tests hors ligne sont passés en local sur votre Mac.",
        },
        syncPanel: {
          canvasTab: "Revue Canvas",
          deviceTab: "Simulateur tactile",
          mobileBoard2: "Trail · 2 / 3",
          mobileBoard3: "Saved · 3 / 3",
          commentTitle: "Note #1",
          commentSynced: "Synchronisée sur Mac",
          commentText: "Ajouter un indice de relance hors ligne en haut",
          pcCommentSource: "Note Canvas mobile · Saved",
        },
        bento: {
          remoteTitle: "Pilotez votre ordinateur au téléphone.",
          remoteDescription:
            "Approuvez des commandes, commentez Canvas et testez vos simulateurs loin du bureau. Bottega Connect relaie le trafic sans stockage centralisé de vos chats ni fichiers.",
          scenesAriaLabel: "Scènes de contrôle à distance",
          scenes: {
            approval: {
              title: "Approuver les commandes",
              shortTitle: "Approuver",
              description: "Valider l’exécution et suivre les fichiers sur Mac",
            },
            canvas: {
              title: "Revue Canvas",
              shortTitle: "Canvas",
              description: "Épingler des notes sur les écrans depuis mobile",
            },
            device: {
              title: "Simulateur tactile",
              shortTitle: "Simulateur",
              description: "Piloter les simulateurs iOS et Android en direct",
            },
          },
          plansSubtitle:
            "Utilisez les abonnements IA que vous payez déjà, sans jamais payer deux fois.",
          plansGridLabel: "16 offres IA prises en charge",
        },
      },
    },
    trust: {
      title: ["Open source, fichiers locaux", "et zéro télémétrie"],
      headline: {
        line1: "Open source, fichiers locaux",
        line2Before: "et ",
        line2Highlight: "zéro télémétrie",
        switchLabel: "Changer l’onglet de vérification",
      },
      lede: "Le code propre à Bottega est sous licence MIT, sans analytique, suivi ni rapport de plantage. Chaque Agent se connecte directement avec votre propre compte.",
      github: "Voir sur GitHub",
      points: [
        {
          title: "Cœur sous licence MIT.",
          body: "Inspectez chaque fichier, vérifiez les dépendances, ou forkez et compilez votre propre version bureau.",
        },
        {
          title: "Votre dossier local.",
          body: "Chats, Projets, Base, Apps et Skills restent sous forme de fichiers lisibles sur votre ordinateur.",
        },
        {
          title: "Zéro télémétrie.",
          body: "Aucune analytique, aucun suivi ni rapport de plantage. Les journaux restent locaux sauf export volontaire.",
        },
      ],
      console: {
        tablistLabel: "Vérifier Bottega en local",
        tabs: [
          {
            badge: "MIT",
            title: "Cœur sous licence MIT",
            shortTitle: "Code MIT",
            body: "Modifiez le code source.\nCréez votre propre version.",
            commands: [
              {
                cmd: "gh repo fork thinkingjimmy/bottega --clone && head -1 bottega/LICENSE",
                out: "✓ MIT License (code source ouvert à l’audit)",
                tone: "ok",
              },
              {
                cmd: "cd bottega && pnpm install && vp run dist:desktop:dmg",
                out: "→ Installateur bureau généré dans release/",
                tone: "text",
              },
              {
                cmd: "shasum -a 256 release/Bottega-*.dmg",
                out: "→ Compilez et vérifiez chaque version indépendamment",
                tone: "muted",
              },
            ],
          },
          {
            badge: "~/.bottega",
            title: "Stockage local",
            shortTitle: "En local",
            body: "Vos discussions et vos projets\nrestent sur votre ordinateur.",
            commands: [
              {
                cmd: "ls -lh ~/.bottega/userdata/state.sqlite",
                out: "✓ Fichier SQLite local pour vos fils et l’état de l’app",
                tone: "ok",
              },
              {
                cmd: 'sqlite3 -readonly ~/.bottega/userdata/state.sqlite ".tables"',
                out: "→ Inspection en lecture seule via SQLite standard, sans cloud",
                tone: "text",
              },
              {
                cmd: 'sqlite3 -readonly ./.bottega/data.db ".tables"',
                out: "→ À exécuter à la racine d’un projet pour inspecter sa base Base locale",
                tone: "muted",
              },
            ],
          },
          {
            badge: "0 bytes",
            title: "Zéro télémétrie",
            shortTitle: "Sans suivi",
            body: "Aucun suivi ni rapport de panne.\nVos journaux restent chez vous.",
            commands: [
              {
                cmd: "pnpm why posthog-js @sentry/browser mixpanel-browser",
                out: "✓ Aucun paquet d’analytique ni de suivi trouvé",
                tone: "ok",
              },
              {
                cmd: 'rg -n "telemetry|analytics|sentry" apps/server apps/web',
                out: "→ 0 point de terminaison de télémétrie produit",
                tone: "text",
              },
              {
                cmd: "ls ~/.bottega/logs",
                out: "→ Journaux locaux uniquement, jamais envoyés d’office",
                tone: "muted",
              },
            ],
          },
        ],
      },
      showcase: {
        ariaLabel: "Vérification open source et zéro télémétrie",
        cardTitle: "Auditer et compiler les sources",
        copyCommands: "Copier les commandes",
        copyManually: "Sélectionnez et copiez ces commandes.",
        copied: "Copié",
        steps: {
          source: {
            title: "Open source, zéro télémétrie",
            description:
              "Le code propre à Bottega est sous licence MIT et sans suivi : votre usage n’atteint jamais nos serveurs, et les journaux restent locaux sauf export vers votre propre collecteur. Auditez les sources ou compilez votre version.",
            note: "Les éditeurs intégrés (Canvas, Slides et Design System) gardent leurs licences : consultez-les avant toute distribution ou hébergement commercial.",
          },
          relay: {
            title: "Connect transfère uniquement",
            description:
              "Lorsque vous pilotez votre ordinateur depuis votre téléphone via Bottega Connect, les échanges passent en direct par un tunnel sans stockage centralisé de vos chats ni de vos fichiers. Coupez-le à tout moment pour rester 100 % local.",
          },
        },
        terminal: {
          cloned: "Bottega cloné dans ./Bottega",
          installed: "Dépendances installées",
          noTracking: "Aucun paquet d’analyse ni de suivi",
        },
      },
    },
    apps: {
      eyebrow: "Apps · Dock · Widgets",
      title: ["Créez des Apps nativement IA.", "Gardez-les à un clic."],
      lede: "Décrivez une App et Bottega la construit — les données, l’interface, les autorisations. Épinglez-la dans Bottega Dock, à côté du reste de votre Mac, et laissez les widgets surveiller vos forfaits IA pendant que vous travaillez.",
      cells: [
        {
          title: "Apps",
          tag: "décrire → construire → modifier",
          body: "Dites ce qu’il vous faut ; obtenez une App fonctionnelle avec ses propres données et son interface. Modifiez-la de la même façon : en discutant.",
        },
        {
          title: "Bottega Dock",
          tag: "à la place ou à côté",
          body: "Une barre en bas de l’écran pour vos Apps, le Finder, les Téléchargements et la Corbeille. Le Dock système reste toujours à un clic.",
        },
        {
          title: "Widgets",
          tag: "en direct · masquables en partage",
          body: "Les limites IA et l’utilisation du jour, directement dans le Dock. Les anneaux passent à l’orange quand un forfait s’épuise.",
        },
      ],
      build: {
        eyebrow: "Apps",
        title: "Décrivez-la. Bottega la construit.",
        body: "Un coach sportif IA, un suivi de dépenses IA, ou quelque chose d’entièrement à vous. Bottega transforme l’idée en App fonctionnelle, des données à l’interface. Quatre Apps sont fournies :",
      },
      dock: {
        eyebrow: "Dock",
        title: "Vos Apps, dans leur propre Dock.",
        body: "Bottega Dock est un plugin pour les Mac avec puce Apple sous macOS 26.x ou 27.x. Ouvrez vos Apps Bottega depuis leur propre barre. Le mode coexistence conserve le Dock de macOS. Le remplacement exige une installation vérifiée et votre confirmation finale. La validation sur un Mac physique sous macOS 26, le remplacement avec un paquet signé, la récupération après déconnexion ou redémarrage et les changements d’écran restent distincts.",
        points: [
          "Un clic ouvre n’importe quelle App Bottega",
          "Le mode coexistence conserve le Dock de macOS",
          "Finder, Téléchargements et apps Mac à côté",
        ],
      },
      widgets: {
        eyebrow: "Widgets",
        title: "Des widgets que vous créez vous-même.",
        body: "Le Dock accueille aussi des widgets, et vous les créez comme des Apps : décrivez-en un, votre Agent le construit. Commencez par Limites IA — ce qu’il reste du forfait de chaque Agent — ou demandez-en un qui suit un budget ou les séances de la semaine.",
        cases: [
          "Codex, Claude et Kimi, côte à côte",
          "Jetons et coût estimé du jour",
          "Le total du mois dans Suivi des dépenses",
          "Jours d’affilée, depuis le Journal d’entraînement",
        ],
      },
    },
    faq: {
      title: "FAQ",
      widgetLabel: "Passer à la question fréquente suivante",
      lede: "Une autre question ? L’équipe de Bottega lit chaque issue.",
      issues: "Poser une question sur GitHub",
      items: [
        {
          question: "Bottega est-il gratuit ?",
          answer:
            "Oui. Utiliser Bottega sur votre ordinateur est gratuit, et l’app fonctionne avec vos abonnements d’Agent actuels. Le code propre à Bottega est sous licence MIT ; les composants intégrés gardent leurs licences. Le contrôle à distance depuis vos autres appareils, via Bottega Connect, comprend un essai gratuit de 7 jours, puis nécessite une formule.",
          pricingLinkLabel: "Voir les formules et les tarifs",
        },
        {
          question: "Avec quels Agents fonctionne-t-il ?",
          answer:
            "Dans Réglages › Fournisseurs, vous pouvez ajouter Codex, Claude Code, OpenCode, Cursor, Grok, Antigravity, Kiro, Pi, Muse Code et fx. Retrouvez aussi Kimi Code, Devin et d’autres dans l’ACP Registry, ou connectez des Agents locaux comme Hermes Agent et DeepSeek Harness via ACP.",
        },
        {
          question: "Faut-il des clés API ou un nouvel abonnement ?",
          answer:
            "Non. Utilisez vos comptes ou abonnements actuels : selon l’Agent, il suffit de vous connecter ou de saisir votre clé API.",
        },
        {
          question: "Où sont stockées mes données ?",
          answer:
            "Sur votre ordinateur. L’état de l’app et les fils vivent dans ~/.bottega/userdata, tandis que chaque projet conserve sa base Base dans .bottega/data.db à côté de vos fichiers, dans des formats locaux standard.",
        },
        {
          question: "Quelqu’un peut-il lire mes Chats pendant le contrôle à distance ?",
          answer:
            "Bottega Connect protège vos Chats en transit. Le fournisseur du tunnel peut accéder à leur contenu pendant le transfert. Avec le chiffrement de bout en bout, votre appareil chiffrera vos Chats avant l’envoi. Le fournisseur du tunnel ne verra que des données chiffrées.",
        },
        {
          question: "Quelles plateformes sont prises en charge ?",
          answer:
            "Bottega propose des installateurs de bureau pour Mac avec puce Apple, Windows (x64) et Linux (x64). Avec le contrôle à distance activé, vous pouvez aussi utiliser Bottega sur iOS et Android. Consultez les nouveautés pour les notes de version et de mise à jour.",
        },
        {
          question: "Puis-je publier ma propre version ?",
          answer:
            "Oui. Forkez le dépôt, adaptez-le et compilez-le en trois commandes. Le code propre à Bottega est sous licence MIT, tandis que les composants intégrés gardent leurs propres licences. Les éditeurs Canvas, Slides et Design System relèvent de la BaoCut Community License : toute redistribution commerciale, intégration dans un logiciel commercial ou hébergement commercial exige une licence écrite des titulaires des droits.",
        },
      ],
    },
  },
  blog: {
    metaTitle: "Développer Bottega",
    metaDescription:
      "Comment je travaille avec des agents de programmation, de la première esquisse à la dernière revue de code.",
    eyebrow: "Blog",
    title: "Développer Bottega",
    introduction:
      "Comment je travaille avec des agents de programmation, de la première esquisse à la dernière revue de code.",
    readPost: "Lire l’article",
    leadSectionLabel: "Article à la une",
    morePostsLabel: "Autres articles",
    outlineLabel: "Dans cet article",
    pinnedLabel: "Épinglé",
    topicNavLabel: "Thèmes du blog",
    allTopics: "Tout",
    updatedLabel: "Mis à jour le {date}",
    topics: {
      workflow: {
        label: "Workflow",
        metaTitle: "Workflow Bottega — Développement multi-agents",
        metaDescription:
          "Workflows concrets avec plusieurs agents dans Bottega : spécifications, vérification d’interface et revues multi-modèles.",
        pageTitle: "Workflow Bottega — Page {page}",
        pageDescription:
          "Page {page} sur {total} de Workflow Bottega — pratiques de développement et revue multi-agents.",
      },
      philosophy: {
        label: "Produit & Vision",
        metaTitle: "Produit & Vision Bottega — Philosophie locale",
        metaDescription:
          "Pourquoi Bottega repose sur T3 Code sans télémétrie, pourquoi le tout-en-un et comment nous pensons la tarification.",
        pageTitle: "Produit & Vision Bottega — Page {page}",
        pageDescription:
          "Page {page} sur {total} de Produit & Vision Bottega — philosophie locale, choix produit et tarification.",
      },
    },
    authorCard: {
      eyebrow: "Écrit par",
      role: "Créateur de Bottega",
      bio: "Construit un espace de travail IA local, cœur open source et zéro télémétrie produit.",
      githubLabel: "GitHub",
      xLabel: "@thinkingjimmy",
    },
    related: {
      heading: "Pour aller plus loin",
      allPosts: "Tous les articles",
    },
    pagination: {
      label: "Pagination du blog",
      previous: "Précédent",
      next: "Suivant",
      pageIndicator: "Page {page} sur {total}",
      pageLabel: "Page {page}",
      pageTitle: "Développer Bottega — Page {page}",
      pageDescription:
        "Page {page} sur {total} — Comment je travaille avec des agents de programmation, de la première esquisse à la dernière revue de code.",
    },
  },
  changelog: {
    metaTitle: "Nouveautés Bottega — Versions et jalons produit",
    metaDescription:
      "Les jalons produit de Bottega — le moment où chaque fonction a atteint sa première forme cohérente.",
    eyebrow: "Nouveautés",
    updated: "Dernière mise à jour le {date}.",
    shipped: "{n} versions",
    since: "depuis le {date}.",
    latest: "Dernière version",
    archive: "Toutes les versions",
    first: "Première version",
    more: "Afficher les {n} autres changements",
    moreOne: "Afficher 1 autre changement",
    less: "Afficher moins",
    collapse: "Réduire",
    back: "Retour en haut",
    calendar: {
      label: "Versions par jour",
      firstPush: "Premier push",
      empty: "Aucune version",
      one: "1 version",
      many: "{n} versions",
      future: "À venir",
    },
    image: {
      expand: "Agrandir l’image",
      pause: "Mettre l’animation en pause",
      play: "Lire l’animation",
      close: "Fermer",
      zoom: "Zoom avant",
      fit: "Ajuster l’image",
    },
    summaries: {
      "v0.2.9": "Conversations groupées et sélecteur de modèle",
      "v0.2.8": "Cartes d’action et accusés de réception",
      "v0.2.7": "Correctif de démarrage après la mise à jour v0.2.6",
      "v0.2.6": "Transfert de projets et piles d’images",
      "v0.2.5": "Bifurcation de conversations et mode diffusion",
      "v0.2.4": "Pull requests dans le chat et colonnes réglables",
      "v0.2.3": "Affichage multicolonne et chats latéraux dans Base",
      "v0.2.2": "Space sur mobile et création de maquettes dans le chat",
      "v0.2.1": "Reconnexion à Connect et recherche dans les archives",
      "v0.2.0": "Reprendre une conversation sur un autre ordinateur",
      "v0.1.9": "Recherche et organisation des créations dans Space",
      "v0.1.8": "Synthèses de colonnes et fenêtres de conversation",
      "v0.1.7": "Outils de tableau sur mobile et barre de conception compacte",
      "v0.1.6": "Configuration des agents et transfert de brouillons",
      "v0.1.5": "Ajout de pièces jointes depuis un aperçu et serveurs MCP",
      "v0.1.4": "Onglets en haut de l’espace de travail et connexion automatique",
      "v0.1.3": "Aperçu des autorisations et changement de branche",
      "v0.1.2": "Raccourcis de chat et annotation d’images",
      "v0.1.1": "Première version",
    },
    sections: {
      "v0.2.9": {
        "0": "Conversations",
        "4": "Documents et fichiers",
        "11": "Modèles et outils",
        "16": "Notifications et autres améliorations",
      },
      "v0.2.8": {
        "0": "Chats et projets",
        "5": "Autres améliorations",
        "10": "Mobile",
        "13": "Connexions et mises à jour",
      },
    },
  },
  notFound: {
    message: "Cette page est introuvable.",
    home: "Retour à l’accueil",
  },
  privacy: {
    metaTitle: "Confidentialité",
    metaDescription:
      "Bottega ne collecte pas de données d’utilisation. Ce qui reste sur votre ordinateur, ce qui en sort, et pourquoi.",
    eyebrow: "Confidentialité",
    title: "Votre travail{icon} reste le vôtre.",
    introduction:
      "Bottega ne collecte aucune donnée sur votre utilisation. Le code qui enverrait ces données n’existe pas dans le produit : il n’y a donc rien à désactiver.",
    updated: "Dernière mise à jour : 2027-01-01",
    sections: [
      {
        title: "Ce que nous ne collectons pas",
        paragraphs: [
          "Bottega n’a ni analyse produit, ni rapport de plantage, ni suivi d’utilisation, sur ordinateur, sur le web ou sur téléphone.",
        ],
        items: [
          "Aucun enregistrement de ce que vous faites, des fonctions utilisées ou des modèles choisis.",
          "Aucun rapport de plantage ou d’erreur.",
          "Aucun identifiant d’analyse : rien ne relie ce que vous faites dans l’app à vous, à votre compte, à votre appareil ou à votre ordinateur. Bottega Connect a besoin d’identifiants de compte et d’ordinateur pour fonctionner ; la section Bottega Connect ci-dessous les énumère.",
        ],
      },
      {
        title: "Où reste votre travail",
        paragraphs: [
          "Vos conversations, votre code, vos données, vos documents et vos Apps sont des fichiers sur votre ordinateur, dans vos dossiers de projet et dans le dossier personnel de Bottega. Vous pouvez les ouvrir sans Bottega.",
        ],
        items: [
          "Les journaux et l’historique d’utilisation sont des fichiers locaux. Bottega ne les envoie nulle part.",
        ],
      },
      {
        title: "Ce qui quitte votre ordinateur",
        paragraphs: [
          "Certaines fonctions ont besoin du réseau. Chaque requête ci-dessous sert cette fonction et rien d’autre.",
        ],
        items: [
          "L’ordinateur connecté conserve vos conversations et vos fichiers. Son propriétaire ou son administrateur peut y avoir accès. Sur une machine partagée ou de démonstration, utilisez des exemples et demandez à l’administrateur de supprimer les copies. La connexion peut passer par le relais Bottega.",
          "L’agent fonctionne sur cet ordinateur. Pour exécuter vos tâches, les services d’IA peuvent recevoir vos messages, pièces jointes (photos ou notes vocales comprises), fichiers utiles du projet et résultats des outils. Le service ou la passerelle peut confier le traitement à un autre fournisseur. Les titres et noms de branches peuvent utiliser un service différent.",
          "Sur iOS et Android, vérifiez les destinataires avant le partage. Pour retirer votre accord sur cet appareil, ouvrez Réglages → À propos → Révoquer le partage avec l’IA. Les tâches en cours et les envois antérieurs restent inchangés. Dans Réglages → Voix, choisissez la dictée sur l’appareil ou les voix système. La dictée en ligne peut envoyer les enregistrements et le vocabulaire du projet. La lecture en ligne envoie le texte lu.",
          "La conservation et l’entraînement varient selon le fournisseur. Consultez sa politique avant de partager des données confidentielles. Nous exigeons de nos partenaires une protection équivalente à celle de cette politique. Pour supprimer les copies auprès d’un service que vous avez configuré, utilisez ses commandes ou contactez-le.",
          "Installateurs et connexion d’agents : lorsque vous cliquez sur Installer pour Claude Code, Codex ou Antigravity CLI, Bottega exécute le script d’installation officiel de ce fournisseur (claude.ai, chatgpt.com ou antigravity.google) sur l’ordinateur sélectionné. Tout code de connexion ou clé API saisi est envoyé au CLI de cet ordinateur via votre connexion active (en passant par le relais Bottega lorsque vous utilisez Bottega Connect) et n’est jamais stocké ni journalisé par Bottega.",
          "Mises à jour : l’application demande à GitHub la dernière version, avec sa propre version et sa plateforme.",
          "Lorsque vous ouvrez un lien d’installation d’une App ou vérifiez les mises à jour, Bottega consulte les informations de version dans le dépôt GitHub officiel. Après votre confirmation, Bottega télécharge le paquet et le vérifie. Ces requêtes ne s’exécutent jamais en arrière-plan et ne contiennent ni historique de navigation, ni noms de projets, ni comptes, ni chemins locaux.",
          "Listes de modèles et tarifs : des fichiers publics des fournisseurs et de GitHub.",
          "Icônes de liens : pour un lien vers un site public, l’application demande l’icône au service d’icônes de Google, avec le nom de ce site. Les adresses locales et privées ne sont jamais envoyées.",
          "Catalogue officiel de modèles : lorsque vous ouvrez Espace → Modèles avec un cache vide, affichez des icônes ou aperçus non encore mis en cache, cliquez sur Actualiser, prévisualisez, installez ou mettez à jour un modèle officiel, ou lorsqu’un agent demande l’installation d’un modèle dans le chat (Bottega télécharge le paquet depuis GitHub pour effectuer l’analyse de sécurité statique avant d’afficher la carte de confirmation, même si vous refusez ensuite), Bottega récupère des fichiers de modèle en lecture seule depuis GitHub (openartifactsai/open-artifacts-templates). Le comptage d’installations est désactivé, open-artifacts.ai n’est jamais contacté et vos contenus ne sont envoyés qu’au fournisseur d’IA que vous choisissez lors de la création.",
          "Retours des agents : quand vous demandez à un agent de signaler un problème avec Bottega, il vous montre le rapport dans une carte. Depuis la carte, vous l’ouvrez comme une nouvelle issue GitHub et vous l’envoyez vous-même, avec votre compte GitHub. Le rapport ne contient aucun texte de message, et d’autres personnes peuvent lire l’issue. Vous pouvez désactiver cette fonction dans les réglages.",
          "Cartes : une vue carte dans Base demande à OpenFreeMap la zone affichée à l’écran.",
          "Export de traces : uniquement vers une adresse que vous saisissez vous-même dans les réglages.",
          "Politique gérée : lorsqu’un administrateur déploie un fichier de politique distante signée, l’application récupère ce document en HTTPS au démarrage. Aucune donnée sur l’utilisateur n’est envoyée.",
        ],
      },
      {
        title: "Analytique du site web",
        paragraphs: [
          "La promesse zéro télémétrie s’applique au produit Bottega lui-même. Le site marketing public (www.getbottega.app) utilise Google Analytics pour mesurer les visites et le trafic.",
        ],
        items: [
          "Google Analytics s’exécute uniquement sur les pages marketing publiques, jamais dans les applications Bottega de bureau, web ou mobiles.",
          "La page de retour de connexion ordinateur (www.getbottega.app/auth/desktop/) n’intègre pas Google Analytics afin que les paramètres de retour de connexion n’atteignent jamais un script tiers.",
          "La page vers laquelle le paiement vous ramène (www.getbottega.app/purchase/done/) ne charge pas Google Analytics et n’envoie aucun référent : l’identifiant d’achat présent dans son adresse n’atteint donc jamais de script tiers.",
          "Les pages d’installation d’Apps officielles (www.getbottega.app/apps/install/...) ne chargent pas Google Analytics et n’envoient aucun référent ; l’application Bottega vérifie chaque paquet de manière indépendante.",
        ],
      },
      {
        title: "Bottega Connect",
        paragraphs: [
          "Bottega Connect est facultatif. Il permet à votre téléphone d’atteindre votre ordinateur. Quand vous vous connectez, Clerk traite vos informations de connexion, dont votre adresse e-mail. Le relais Bottega conserve les identifiants de compte et d’appareil, les noms d’ordinateurs et d’appareils et les jetons de notification. Sur ordinateur, l’application vérifie aussi que la page de retour statique www.getbottega.app/auth/desktop/ est joignable (sans envoyer de données de compte) afin que votre navigateur affiche une page de confirmation et renvoie la connexion localement.",
          "Si vous activez les notifications ou les activités en direct sur iOS, le relais envoie au service de notifications push d’Apple (APNs) un jeton et le contenu à afficher. Il peut inclure les noms de projets, de conversations et de modèles. Vous pouvez limiter les aperçus des notifications et les activités en direct dans les réglages iOS.",
          "Le relais conserve les données d’activité pour synchroniser les appareils. Le nettoyage périodique peut supprimer les activités terminées ou en échec après 30 minutes, et les autres après 24 heures sans mise à jour.",
          "Vos appareils se connectent directement si possible ou passent par un tunnel vers votre ordinateur. Les journaux de fonctionnement du relais indiquent le taux d’erreur et la durée des requêtes sans vous identifier.",
          "Lorsque vous déconnectez un appareil de votre compte, le relais enregistre l’identifiant du compte, l’empreinte de la clé de l’appareil, l’identifiant de session, la version de la révocation et la réponse de chaque ordinateur concerné. Le relais retire chaque ordinateur de la liste en attente dès qu’il confirme la déconnexion. Pour empêcher la réactivation de la session, il conserve les identifiants du compte et de la session, l’empreinte de la clé et la version jusqu’à la suppression du compte. Chaque ordinateur recherche les demandes manquées toutes les 15 minutes et applique une révocation dès sa réception.",
          "Pour éviter les doublons, le relais synchronise les alertes de connexion que vous avez lues et les appareils que vous avez confirmés. Il utilise les identifiants du compte, de la clé de l’appareil, de la session, de l’ordinateur et de l’événement, ainsi que l’heure de l’événement. Ces données ne contiennent ni texte d’alerte, ni nom d’appareil, ni adresse IP. Les accusés de lecture et les confirmations expirent 30 jours après l’événement. La suppression du compte efface ces données. La confirmation vaut uniquement pour cette session. Chaque ordinateur garde le contrôle des accès.",
          "Après l’essai gratuit, le contrôle à distance nécessite une formule Bottega Connect. Les formules sont gérées par le service de facturation de Bottega, et les paiements sont traités par Waffo Pancake. Le service de facturation n’enregistre aucune activité : il indique seulement combien de vos ordinateurs peuvent avoir le contrôle à distance activé.",
        ],
        items: [
          "État de la formule : le relais Bottega demande l’état de votre formule au service de facturation de Bottega. Chaque demande contient l’identifiant de votre compte et, lorsqu’elle concerne un ordinateur, l’identifiant de cet ordinateur dans votre compte. Aucune demande ne contient le contenu de votre travail.",
          "Quand le relais pose la question : lorsque vous vous connectez, ouvrez la page Connect ou revenez dans l’app ; lorsqu’un ordinateur démarre, se connecte à votre compte, prend la place d’un autre ordinateur ou redemande son tunnel ; à l’heure que le relais a indiquée à un ordinateur pour sa prochaine vérification ; lorsque le premier ordinateur de votre compte active le contrôle à distance (cette demande contient aussi l’heure de l’activation) ; lorsqu’un de vos appareils affiche la liste de vos ordinateurs ou se connecte à l’un d’eux ; lorsqu’un ordinateur envoie l’activité des agents à vos téléphones ; et environ toutes les cinq minutes, pour chaque compte auquel un ordinateur est connecté. Les demandes faites toutes les cinq minutes ne contiennent que des identifiants de compte.",
          "Quand un ordinateur vérifie sa propre formule : un ordinateur demande sa formule au relais aux moments indiqués ci-dessus, et aussi lorsque le relais lui demande de vérifier, lorsqu’il perd sa connexion au réseau du relais et lorsque vous y lancez la commande « bottega connect status ». Chaque demande contient les deux mêmes identifiants et rien d’autre. Si une demande reste sans réponse, l’ordinateur la refait une minute plus tard.",
          "Achat : lorsque vous cliquez sur Acheter et payez dans votre navigateur, le service de facturation et Waffo Pancake reçoivent l’identifiant de votre compte, votre e-mail, la formule choisie, votre langue, les identifiants de l’ordinateur depuis lequel vous achetez et de celui que vous avez choisi de conserver, ainsi que la version de votre formule que l’app a vue en dernier. L’e-mail préremplit la page de paiement ; le service de facturation ne le conserve pas.",
          "Prix, vérification du paiement et commandes : lorsque l’écran de connexion de la page Connect s’ouvre, l’app demande les prix, et cette demande ne contient rien sur un compte. Lorsque vous revenez de la page de paiement, le relais demande au service de facturation le résultat de l’achat, avec l’identifiant de votre compte et l’identifiant de l’achat. Lorsque vous ouvrez vos commandes, le lien contient l’identifiant de votre compte et votre langue, mais pas votre e-mail.",
          "Informations de paiement : vos informations de paiement et votre adresse de facturation ne sont transmises qu’à Waffo Pancake, qui les traite selon sa propre politique de confidentialité.",
          "Notifications de paiement : lorsque Waffo Pancake informe le service de facturation d’un paiement, sa notification contient certaines données de l’acheteur : l’e-mail, le moyen de paiement, le réseau de la carte et ses quatre derniers chiffres, et le pays de l’adresse de facturation. Le service de facturation ne les conserve pas.",
          "Ce que le relais conserve sur votre formule : la dernière réponse du service de facturation pour votre compte, que le relais utilise pendant une minute au plus, et le moment où votre compte a activé le contrôle à distance pour la première fois. Lorsque vous commencez un achat sur un ordinateur, le relais conserve pendant 30 minutes l’identifiant de votre compte, l’identifiant de cet ordinateur et l’heure ; un nettoyage, lancé toutes les cinq minutes, supprime les données plus anciennes. Lorsqu’un ordinateur doit vérifier de nouveau sa formule, le relais conserve l’identifiant de votre compte, l’identifiant de cet ordinateur, l’heure à partir de laquelle il doit vérifier et l’heure à laquelle le relais l’a prévenu pour la dernière fois, jusqu’à ce que l’ordinateur ait vérifié. Lorsque la vérification faite toutes les cinq minutes manque de temps, le relais conserve l’identifiant du compte auquel elle s’est arrêtée, jusqu’à son prochain passage.",
          "Ce que le service de facturation conserve : l’identifiant de votre compte, le début et la fin de votre essai, les identifiants de commande, la date et l’heure des paiements, la devise et les montants, les montants remboursés, les devis de vos achats, la formule ainsi que le début et la fin de chaque période payée, et les identifiants des ordinateurs que vous avez choisi de conserver.",
          "Suppression du compte : même après avoir désinstallé l’application, vous pouvez demander la suppression de votre compte Bottega Connect et des données associées. Écrivez à support@getbottega.app depuis l’adresse de votre compte. Nous pourrons vous demander de confirmer votre identité. Sur iOS et Android, ouvrez Réglages → Connect → Gérer ou supprimer le compte → Sécurité → Supprimer le compte. Les fichiers restent sur votre ordinateur.",
          "Lorsque vous supprimez votre compte, le service de facturation supprime la fiche de votre compte, vos devis et les identifiants de vos ordinateurs. Il conserve les commandes, les périodes payées, les remboursements et les événements de paiement, car ce sont des justificatifs d’encaissement, et y remplace l’identifiant de votre compte par un marqueur qui ne permet pas de le retrouver. Le relais supprime ses propres données sur votre compte, puis prévient le service de facturation avec l’identifiant de votre compte. D’ici là, le relais ne conserve que l’identifiant de votre compte.",
          "Une question ou une correction : écrivez à privacy@getbottega.app ou ouvrez une issue dans le dépôt Bottega sur GitHub.",
          "Toute modification de cette page y apparaît avec une nouvelle date.",
        ],
      },
    ],
  },
  terms: {
    metaTitle: "Conditions d’utilisation",
    metaDescription:
      "Règles d’utilisation, licences, facturation, politique sans remboursement et responsabilités de Bottega et Bottega Connect.",
    eyebrow: "Conditions d’utilisation",
    title: "Des règles claires{icon} pour utiliser Bottega.",
    introduction:
      "Les présentes conditions régissent votre utilisation du site Bottega, des applications de bureau, web et mobiles, ainsi que des services hébergés tels que Bottega Connect. En téléchargeant, en accédant à ou en utilisant Bottega, vous acceptez ces conditions.",
    updated: "Dernière mise à jour : 2026-12-22",
    privacyNote: "Découvrez comment Bottega traite vos données et ce qui quitte votre ordinateur.",
    privacyLink: "Politique de confidentialité",
    pricingLink: "Formules et tarifs",
    sections: [
      {
        title: "Champ d’application et acceptation",
        paragraphs: [
          "Bottega fournit un logiciel d’espace de travail local-first ainsi que des services hébergés facultatifs, dont Bottega Connect pour l’accès à distance entre vos appareils.",
        ],
        items: [
          "En téléchargeant, en accédant à ou en utilisant Bottega, ou en créant un compte Bottega Connect, vous acceptez les présentes conditions et confirmez disposer de la capacité juridique pour les conclure.",
          "Si vous utilisez Bottega au nom d’une entreprise ou d’une organisation, vous déclarez avoir l’autorité nécessaire pour engager cette organisation.",
          "Certains forfaits payants ou fonctions facultatives peuvent afficher des conditions supplémentaires lors du paiement ou dans l’application ; celles-ci s’appliquent conjointement avec cette page.",
        ],
      },
      {
        title: "Règles d’utilisation et comptes",
        paragraphs: [
          "Vous êtes responsable de la configuration de Bottega, de la sécurité de vos identifiants et de l’usage des agents IA ou services de relais connectés.",
        ],
        items: [
          "Sécurité du compte et des appareils : protégez vos identifiants Bottega Connect, ordinateurs et appareils associés, jetons d’appairage et clés API tierces, et révoquez immédiatement tout accès en cas de compromission.",
          "Usage acceptable : n’utilisez pas Bottega ou Bottega Connect à des fins illégales, pour diffuser des logiciels malveillants, accéder sans autorisation à des systèmes tiers ou nuire à autrui.",
          "Intégrité des services hébergés : n’attaquez pas, ne surchargez pas, ne revendez pas sans autorisation et ne contournez pas les limites d’appareils, de tunnels ou de connexions de Bottega Connect et de son infrastructure de relais.",
          "Fournisseurs d’IA tiers : Bottega se connecte aux agents IA et services externes que vous choisissez et installez (comme Codex, Claude Code, OpenCode, Cursor ou Kimi Code). Leur utilisation relève de leurs propres conditions, tarifs et limites.",
        ],
      },
      {
        title: "Licences logicielles et vos contenus",
        paragraphs: [
          "Vos fichiers sont stockés localement sur vos appareils (tandis que les requêtes et le code envoyés aux agents IA sont traités par les fournisseurs que vous choisissez), et les composants intégrés demeurent soumis à leurs licences respectives.",
        ],
        items: [
          "Vos contenus vous appartiennent : vous conservez tous les droits et la propriété sur vos conversations, code, fichiers, données Base, documents et Apps. Bottega ne revendique aucun droit de propriété sur votre travail.",
          "Licences des composants : le code propre à Bottega est distribué sous licence MIT, tandis que les composants intégrés conservent leurs propres licences. En particulier, les éditeurs Canvas, Slides et Design System relèvent de la BaoCut Community License et nécessitent une autorisation écrite distincte de leurs titulaires de droits pour toute redistribution commerciale, intégration dans un logiciel commercial ou hébergement commercial.",
          "Marque et site web : le nom Bottega, le logo et le design du site ne peuvent pas être utilisés pour suggérer un parrainage officiel ni induire les utilisateurs en erreur sur l’origine d’une distribution modifiée.",
        ],
      },
      {
        title: "Formules payantes et paiement",
        paragraphs: [
          "L’utilisation de Bottega sur votre propre ordinateur est gratuite. Le contrôle à distance de vos ordinateurs depuis vos autres appareils, via Bottega Connect, nécessite une formule après l’essai gratuit.",
        ],
        items: [
          "Essai gratuit : chaque compte a droit à un essai gratuit de 7 jours. Il commence lorsque le premier ordinateur du compte active le contrôle à distance. Pendant l’essai, jusqu’à 3 ordinateurs peuvent avoir le contrôle à distance activé. Aucune carte n’est demandée.",
          "Formules : Basic permet d’activer le contrôle à distance sur 1 ordinateur. Pro permet de l’activer sur 3 ordinateurs en même temps. Les téléphones, les tablettes et les ordinateurs qui servent seulement à en contrôler d’autres ne sont pas comptés. Les prix en vigueur figurent sur la page des tarifs.",
          "Achat unique : une formule est un achat unique, valable un an à compter du moment du paiement. Elle ne se renouvelle pas d’elle-même, et aucun autre paiement n’est prélevé sans un nouvel achat de votre part. Si vous achetez de nouveau avant la fin de l’année, la nouvelle année s’ajoute à la suite de la période en cours.",
          "Fin d’une formule : à la fin de l’essai ou de l’année, le contrôle à distance est mis en pause sur tous vos ordinateurs jusqu’à un nouvel achat. Vos ordinateurs restent connectés à votre compte, et l’utilisation locale de Bottega sur chaque ordinateur n’est pas affectée.",
          "Paiement et vendeur : les paiements sont traités par Waffo Pancake, qui est le vendeur officiel (seller of record) de la transaction. La formule, les taxes applicables et le total sont affichés avant que vous confirmiez le paiement. Waffo Pancake envoie votre reçu et traite vos informations de paiement selon ses propres conditions.",
          "Évolution des formules et des prix : nous pouvons modifier le contenu d’une formule ou son prix pour les achats futurs. Une modification ne touche pas une année que vous avez déjà payée.",
        ],
      },
      {
        title: "Remboursements",
        paragraphs: [
          "Aucun remboursement n’est accordé après l’achat, sauf lorsque la loi l’exige. Utilisez l’essai gratuit pour décider avant d’acheter.",
        ],
        items: [
          "Pas de remboursement : une fois le paiement traité, nous n’accordons ni remboursement total ou partiel, ni crédit pour le temps non utilisé, ni échange.",
          "Lorsque la loi exige un remboursement : rien dans ces conditions ne limite un droit auquel la loi ne vous permet pas de renoncer. Ces remboursements sont traités par Waffo Pancake, vendeur officiel de la transaction.",
          "Les remboursements et les contestations de paiement mettent fin à l’accès : lorsqu’une commande est remboursée en totalité, ou qu’une contestation de paiement (chargeback) est ouverte à son sujet, l’accès que cette commande donnait prend fin. Un remboursement partiel ne modifie pas votre accès.",
          "Vérifiez avant d’acheter : vérifiez la formule et le total sur la page de paiement. Pour toute question sur une commande, écrivez à support@getbottega.app.",
        ],
      },
      {
        title: "Manquement de l’utilisateur et résiliation du service",
        paragraphs: [
          "Toute violation des présentes conditions ou tout abus des services hébergés entraîne des mesures d’application directes et engage votre responsabilité pour les dommages causés.",
        ],
        items: [
          "Suspension et résiliation : si vous enfreignez ces conditions, abusez de Bottega Connect ou de son infrastructure de relais, tentez de contourner les limites techniques ou de facturation ou manquez au paiement des frais dus, nous pouvons limiter, suspendre ou résilier votre compte et vos accès hébergés, avec ou sans préavis et sans remboursement.",
          "Responsabilité en cas de manquement : vous êtes responsable des pertes, réclamations, obligations ou frais raisonnables résultant de votre violation de ces conditions, d’un usage illégal du service, d’une atteinte aux droits de tiers ou des actions exécutées via vos comptes, appareils ou agents connectés.",
          "Fichiers locaux préservés : la suspension ou la résiliation d’un compte hébergé coupe l’accès à Bottega Connect et aux services hébergés associés, mais ne supprime aucun fichier stocké localement sur votre ordinateur.",
        ],
      },
      {
        title: "Exclusions de garantie et limitation de responsabilité",
        paragraphs: [
          "Le logiciel Bottega et les services hébergés (y compris les fonctions bêta et Bottega Connect) sont fournis « en l’état » et « selon disponibilité », sans garantie d’aucune sorte, expresse ou implicite.",
        ],
        items: [
          "Risque d’exécution locale : Bottega exécute des agents de code, des terminaux et des outils sur votre ordinateur avec les privilèges de votre compte système ; il ne s’agit pas d’un bac à sable. Vous êtes seul responsable de la vérification des commandes, de vos sauvegardes et de toute modification apportée à vos fichiers, systèmes ou services externes.",
          "Sorties de l’IA et disponibilité : les modèles d’IA peuvent produire des résultats inexacts, incomplets ou risqués, et les fournisseurs tiers ou infrastructures de tunnel peuvent subir des pannes. Bottega ne garantit ni l’exactitude des sorties ni une disponibilité ininterrompue.",
          "Interfaces personnalisées et extensions : le chargement d’interfaces personnalisées, de serveurs MCP tiers ou de skills externes se fait à vos propres risques.",
          "Limitation de responsabilité : dans toute la mesure permise par la loi applicable, Bottega ainsi que ses mainteneurs et contributeurs ne sauraient être tenus responsables des dommages indirects, accessoires, spéciaux, consécutifs ou punitifs, ni des pertes de données, de profits ou d’activité. La responsabilité totale cumulée pour toute réclamation liée à Bottega ne dépassera pas le montant que vous avez effectivement payé à Bottega pour le service payant au cours des 12 mois précédant la réclamation (ou zéro si vous n’avez utilisé que des fonctions gratuites).",
        ],
      },
      {
        title: "Modifications des conditions et contact",
        paragraphs: [
          "Nous pouvons faire évoluer les fonctionnalités de Bottega, modifier ou interrompre des services hébergés ou bêta, et mettre à jour ces conditions au fil du temps.",
        ],
        items: [
          "Mises à jour : les conditions révisées prennent effet dès leur publication sur cette page avec une nouvelle date. Continuer à utiliser Bottega après leur prise d’effet vaut acceptation des conditions mises à jour.",
          "Divisibilité : si une disposition des présentes conditions est jugée inapplicable en vertu de la loi applicable, les autres dispositions restent pleinement en vigueur.",
          "Contact : pour toute question relative à votre compte, à la facturation ou à ces conditions, écrivez à support@getbottega.app ; pour les questions générales sur le produit, vous pouvez aussi ouvrir une issue dans le dépôt Bottega sur GitHub.",
        ],
      },
    ],
  },
  purchaseDone: {
    metaTitle: "Achat Bottega Connect",
    metaDescription: "Revenez dans Bottega après le paiement d’une formule Bottega Connect.",
    states: {
      paid: {
        title: "Paiement reçu",
        body: "Revenez dans Bottega. Le contrôle à distance reprend tout seul en quelques minutes. Si vous avez gardé un autre ordinateur, ouvrez Bottega dessus pour qu'il reprenne tout de suite.",
      },
      recorded: {
        title: "Cet achat est enregistré",
        body: "Revenez dans Bottega pour voir votre formule.",
      },
      "link-expired": {
        title: "Ce lien de paiement a expiré",
        body: "Ouvrez de nouveau les formules dans Bottega pour en obtenir un nouveau.",
      },
      "not-allowed": {
        title: "Cet achat n’est pas disponible pour votre compte pour le moment",
      },
      unavailable: {
        title: "La page de paiement n’a pas pu s’ouvrir",
        body: "Réessayez dans un instant.",
      },
      unknown: {
        title: "Revenez dans Bottega pour voir votre formule",
      },
    },
    backToBottega: "Revenir à Bottega",
    closeAfter: "Une fois dans Bottega, vous pouvez fermer cette page.",
    opening: "Ouverture de Bottega…",
    ifNotOpened: "Si Bottega ne s’ouvre pas, revenez-y vous-même. Votre formule s’y met à jour.",
  },
  appInstall: {
    metaTitle: "Installer une App dans Bottega",
    metaDescription: "Ouvrez Bottega Desktop pour vérifier et installer une App officielle.",
    title: "Ouvrir dans Bottega pour installer",
    description:
      "Bottega Desktop ouvrira un écran de confirmation pour vérifier le dépôt officiel, la version, les sites autorisés et le stockage isolé avant l’installation.",
    versionLabel: "Version demandée : v{version}",
    openBottega: "Ouvrir Bottega",
    copyLink: "Copier le lien d’installation",
    copiedLink: "Lien copié",
    verificationNote:
      "Ce lien n’accorde aucun accès aux sites web. Après votre confirmation, Bottega télécharge l’App et ne l’installe que si son empreinte SHA-256 correspond à celle affichée.",
    confirm: "Vérifiez et confirmez l’installation dans Bottega sur ordinateur.",
    send: "Envoyez le lien à votre ordinateur.",
    path: "Dans Bottega sur ordinateur, collez-le dans Apps → Installer depuis un lien.",
    missing: "Vous n’avez pas encore Bottega Desktop ?",
    before: "Avant l’installation",
    mobile: "Installez l’app sur votre ordinateur",
    paste: "Si Bottega ne s’ouvre pas, collez le lien dans Apps → Installer depuis un lien.",
    copyManually: "Sélectionnez et copiez ce lien.",
    opening: "Ouverture de Bottega…",
    downloadBottega: "Télécharger Bottega",
  },
  thanks: {
    metaTitle: "Remerciements",
    metaDescription:
      "Les projets open source derrière Bottega — un grand merci à T3 Code et Open Artifact.",
    eyebrow: "Remerciements",
    title: "Construit avec gratitude.",
    home: {
      title: ["Merci à", "l’open source."],
      description:
        "Merci à celles et ceux qui développent et maintiennent les outils au cœur de Bottega.",
      link: "Découvrir les projets",
      projectLink: "Voir les crédits du projet",
      reset: "Bottega · Revenir aux remerciements",
    },
    introduction:
      "Merci à toutes celles et ceux qui partagent leur code, rédigent la documentation ou corrigent un bug. Deux projets ont particulièrement marqué Bottega.",
    librariesTitle: "L’open source dans Bottega",
    libraries: {
      t3code: "L’espace de travail open source à l’origine de Bottega.",
      "open-artifact":
        "Fournit les éditeurs de dessins, documents, diapositives et feuilles de calcul.",
      react: "Affiche le chat et l’espace de travail.",
      tanstack: "Organise les lignes et les colonnes dans Base.",
      nodejs: "Fait tourner le serveur local de Bottega.",
      tiptap: "Permet de rédiger les messages du chat.",
      echarts: "Transforme les données de Base en graphiques.",
      playwright: "Permet aux Agents d’interagir avec les aperçus web.",
      electron: "Fait fonctionner l’application de bureau.",
      lucide: "Fournit les icônes de Base.",
      effect: "Coordonne les tâches du serveur.",
      sqlite: "Stocke les données du projet sur votre ordinateur.",
      zustand: "Conserve vos brouillons quand vous changez de fil.",
      expo: "Sert de base à l’application mobile de Bottega.",
      pdfjs: "Affiche les PDF dans l’espace de travail.",
      maplibre: "Affiche les lieux sur les cartes de Base.",
      tailwind: "Définit le style de l’application web et de Base.",
    },
    visitRepo: "Voir sur GitHub",
    projects: {
      t3code: {
        role: "Socle amont · Licence MIT",
        summary:
          "Bottega est un fork de T3 Code. Son architecture bureau, web et mobile, son moteur d’orchestration et son runtime multi-fournisseurs constituent les fondations de Bottega.",
        contributors: "Theo, Julius",
        note: "Merci à {contributors} et à tous les contributeurs de T3 Code d’avoir construit un espace rapide et ouvert pour les agents de code.",
      },
      "open-artifact": {
        role: "Éditeurs visuels · Canvas, Docs, Diapositives et Tableur",
        summary:
          "Open Artifact fournit les éditeurs intégrés de Bottega, permettant de consulter et modifier designs Canvas, documents, diapositives, tableaux et systèmes de design à côté du Chat.",
        contributors: "JimLiu",
        note: "Merci à {contributors} et à l’équipe Open Artifact pour des éditeurs qui font dépasser le simple texte aux créations des Agents.",
      },
    },
    closingTitle: "Et à toute la communauté open source",
    closingBody:
      "Merci aux équipes des CLI d’Agents, aux mainteneurs open source et aux premiers utilisateurs dont les retours font avancer Bottega.",
    licensesLink: "Voir les licences complètes des composants sur GitHub",
  },
  features: {
    sidebarLabel: "Fonctions",
    onThisPage: "Sur cette page",
    sidebarNavigation: "Documentation des fonctions",
    "why-all-in-one": {
      metaTitle: "Espace tout-en-un pour Claude Code & Codex — De la spec au lancement",
      metaDescription:
        "Utilisez Claude Code, Codex, OpenCode et Kimi Code dans un espace local avec Docs, Design Canvas, Simulateur, Tableur et Base, de la spec à la mise en ligne.",
      label: "All-in-one",
      menuCopy: "Du premier brouillon à la mise en ligne.",
      deck: "Docs, Tableau blanc, Design, Simulateur, Tableur et Motion s’ouvrent juste à côté du chat.",
    },
    "remote-control": {
      metaTitle: "Piloter Claude Code & Codex depuis mobile — Agents locaux",
      metaDescription:
        "Contrôlez Claude Code, Codex, OpenCode et Kimi Code sur votre ordinateur depuis iOS, Android ou smartphone pliable : approuvez les commandes tout en gardant vos fichiers en local.",
      label: "Contrôle à distance",
      menuCopy: "Suivez le travail du Mac depuis votre téléphone ou tablette.",
      title: "Essayez le contrôle à distance avec le bilan de juin",
      headline: ["En", "déplacement,", "modifiez vos", "fichiers Mac"],
      deck: "Votre Agent a préparé les diapos de demain sur le Mac du bureau.",
      connect:
        "Avec Bottega Connect, relisez-les et demandez des modifications sur votre téléphone.",
      mobileDeck:
        "Avec Bottega Connect, relisez les diapos du Mac et demandez des modifications sur votre téléphone.",
      choose: "Choisir un appareil",
      phone: "Téléphone",
      foldable: "Pliable",
      fold: "Plier",
      unfold: "Déplier",
      rotate: "Pivoter l’iPad",
      skip: "Passer",
      slides: "Bilan de juin",
      open: "Ouvrir les diapositives de juin",
      expand: "Agrandir les diapos",
      restore: "Revenir à l’espace de travail",
      close: "Fermer les diapos",
      previous: "Diapositive précédente",
      next: "Diapositive suivante",
      thumbnails: "Miniatures des diapositives",
      cover: ["Bilan", "de juin"],
      growth: "Équipe croissance",
      report: "Rapport mensuel",
      signups: "Inscriptions en juin",
      gain: "25 % de plus",
      priorities: "Priorités de juillet",
      list: [
        "Simplifier l’inscription.",
        "Tester le courriel de bienvenue.",
        "Interroger cinq clients.",
      ],
      tasks: [
        "Lancement",
        "Accueil",
        "Inscriptions",
        "Test d’e-mail",
        "Fidélisation",
        "Croissance",
      ],
      request: "Prépare les diapos pour la réunion de demain.",
      created: "Artifact créé",
      summary: "1 280 inscriptions en juin, contre 1 024 en mai.",
      edit: "Ajoute la hausse en % par rapport à mai.",
      send: "Envoyer la demande de modification",
      updating: "Mise à jour en cours…",
      updated: "La diapo 2 indique une hausse de 25 %.",
      search: "Rechercher",
      space: "Espace",
      projects: "Projets",
      ask: "Demander",
      away: ["Loin du bureau,", "le travail continue"],
      awayCopy:
        "Lancez des tâches sur votre Mac depuis votre téléphone. Bottega vous prévient dès que chacune se termine.",
      date: "Lundi 30 juin",
      ago: "Il y a {count} min",
      privacy: "Vos fichiers restent sur votre Mac",
      local:
        "Quand vous demandez des modifications sur votre téléphone, votre Agent édite l’original sur votre Mac. Vos diapos et vos conversations y sont enregistrées.",
      relay:
        "Bottega Connect relie vos appareils directement quand c’est possible. Si un relais est nécessaire, il transmet les données en temps réel sans enregistrer vos fichiers ni vos conversations.",
      disclosure: "Ce que le relais peut voir",
      transport:
        "Le trafic est chiffré en transit. Le fournisseur du relais peut lire ce qu’il transmet. Le chiffrement de bout en bout n’est pas encore disponible.",
      provider:
        "Le fournisseur d’IA choisi reçoit ce que votre Agent envoie. Les tâches restent sur votre Mac. Leur délégation à un autre ordinateur demande une autorisation distincte.",
      policy: "Lire la politique de confidentialité",
    },
    allInOneArticle: {
      ui: {
        cancel: "Annuler",
        download: "Télécharger",
        saveTrail: "Enregistrer Pine Loop",
        useCellular: "Utiliser les données mobiles ?",
        dataWarning: "Pine Loop nécessite {size} Mo. Votre limite est de {limit} Mo.",
        overLimit: "Limite de {limit} Mo dépassée",
        savedOffline: "Disponible hors ligne",
        resetSimulator: "Réinitialiser le simulateur",
        fileList: "Afficher les fichiers",
        filesChanged: "2 fichiers modifiés",
        threads: [
          "Cartes hors ligne",
          "Design de l’app",
          "Enregistrer un sentier",
          "Espace requis",
          "Vidéo de lancement",
        ],
        toggleChat: "Afficher ou masquer la discussion",
        hideChat: "Masquer la discussion",
        tryExample: "Essayer un exemple",
        example: "Exemple",
        cancelExample: "Annuler l’exemple",
        add: "Ajouter",
        ask: "Demander à l’Agent",
        expand: "Agrandir {name}",
        collapse: "Réduire {name}",
        requirements: "Accès hors ligne",
        flow: "Étapes de sauvegarde",
        cellLimit: "Limite des données mobiles en Mo",
        restore: "Restaurer le brouillon",
        offline: "En cas de déconnexion",
        checks: ["Ouvrir Pine Loop en mode avion", "Reprendre un téléchargement"],
        retryMode: ["Réessayer", "Réessai auto"],
        retryResult: ["Mettre en pause.", "Reprendre en ligne."],
        stickyNote: "Note adhésive",
        keepMap: "Garder la dernière carte.",
        zoomOut: "Zoom arrière",
        zoomIn: "Zoom avant",
        zoomCanvas: "Zoom sur le canevas",
        closeCanvas: "Fermer le canevas",
        resetCanvas: "Réinitialiser le canevas",
        appScreens: "Écrans de l’app",
        screens: ["Explorer", "Sentier", "Favoris"],
        next: ["Ouvrir Pine Loop", "Enregistrer", "Recommencer"],
        closePrototype: "Fermer le prototype",
        editComment: "Modifier le commentaire",
        addComment: "Ajouter un commentaire",
        note: "Note",
        saveNote: "Enregistrer",
        comment: "Garder la carte visible pendant le nouvel essai.",
        trailStyles: "Styles des sentiers",
        worked: "Durée de 6 min 12 s",
        tryBookmark: "Tester le signet dans le simulateur.",
        defaultRule:
          "Garder la carte et le dénivelé visibles. Permettre un nouvel essai sans quitter le sentier.",
        play: "Lire",
        pause: "Pause",
        replay: "Relire",
        start: "Aller au début",
        end: "Aller à la fin",
        speed: "Vitesse de lecture",
        repeat: "Lecture en boucle",
        playhead: "Tête de lecture",
        shots: ["Ouvrir sur Pine Loop", "Tracer le parcours", "Afficher le sentier enregistré"],
        ending: ["Carte enregistrée.", "En route !"],
        resetEstimates: "Réinitialiser les estimations",
        files: ["Tous", "Sans photos"],
        parts: ["Carte", "Dénivelé", "Photos"],
        networks: ["Tout", "Wi-Fi", "Mobile"],
        funnel: ["Ouverture", "Enregistrement", "Chargement", "Terminé"],
        connection: "Vitesse de connexion",
        reportFiles: ["Téléchargements", "Taille des sentiers", "Durée", "Sauvegardes"],
        reportLinks: [
          "Modifier les estimations",
          "Comparer les totaux",
          "Modifier les tailles",
          "Voir la durée",
        ],
        withPhotos: "Avec photos",
        noPhotosTime: "Sans photos, vous gagnez environ {time} à cette vitesse.",
        over: "Sur 5 sentiers, {count} dépassent la limite de {limit} Mo.",
        within: "Les cinq sentiers respectent la limite de {limit} Mo.",
        drop: "Entre « {from} » et « {to} », {count} sessions ont pris fin.",
        initial: "Le sentier a été consulté au début de {count} sessions.",
        ruleExample: ["Fixe le seuil à 25 Mo.", "J’ai mis à jour le document et le rapport."],
        retryExample: ["Réessaie à la reconnexion.", "Le téléchargement reprend automatiquement."],
        screenExample: ["Agrandis les favoris.", "Vous pouvez y laisser une note."],
        colorExample: [
          "Utilise Creek comme couleur principale.",
          "J’ai modifié les boutons et le dernier plan.",
        ],
        limitExample: [
          "Où vérifies-tu la limite ?",
          "La fonction shouldAsk compare la taille à la limite du document.",
        ],
        sizeExample: [
          "Affiche les totaux sans photos.",
          "Le rapport inclut la carte et le dénivelé.",
        ],
        sheetExample: ["Réduis les photos à 4 Mo.", "J’ai actualisé D2 et le total."],
        speedExample: [
          "Affiche Pine Loop à 1 Mbit/s.",
          "Le graphique compare les durées avec et sans photos.",
        ],
        networkExample: [
          "Affiche les sessions mobiles.",
          "Le graphique affiche uniquement les sessions mobiles.",
        ],
        filmExample: ["Termine par « {title} »", "J’ai changé le dernier titre."],
      },
      example:
        " Essayez chaque étape en direct avec Weekend Atlas, une appli de randonnée hors ligne.",
      first: "Planifier, ",
      draft: "concevoir",
      to: "créer et lancer ",
      app: " au même endroit",
      start: "Retour au départ",
      steps: ["Préparer", "Concevoir", "Développer", "Analyser", "Publier"],
      titles: [
        "Définissez le spec et le parcours utilisateur avec l’IA",
        "Testez le prototype produit avant de coder",
        "Une fois développé, testez dans le Simulateur",
        "Validez les chiffres produit avant le lancement",
        "Terminez par une vidéo de lancement montée par l’IA",
      ],
      plan: [
        "Dans {docs}, modifiez les règles de téléchargement avec votre Agent comme dans Word.",
        "Sur le {board}, dessinez le parcours en cas de coupure.",
      ],
      design: [
        "Reliez les écrans dans {design} pour créer un prototype interactif.",
        "Centralisez les couleurs et les boutons dans {styles}, le guide de style du projet.",
      ],
      develop: [
        "Demandez la sauvegarde hors ligne à votre Agent, puis testez-la directement dans le {simulator} à côté du chat.",
        "Touchez le signet sur le téléphone virtuel pour vérifier l’alerte de données et le flux hors ligne.",
      ],
      analyze: [
        "Comme dans Excel, calculez la taille de chaque itinéraire dans {sheets}.",
        "Avec {data}, filtrez et explorez les résultats sous forme de graphiques.",
      ],
      launch: [
        "Demandez un montage dans {motion}, l’éditeur vidéo de Bottega.",
        "Allez à une scène depuis le chat ou déplacez la tête de lecture pour voir une image.",
      ],
      tools: [
        "Docs",
        "Tableau blanc",
        "Design",
        "Design System",
        "Modifications",
        "Simulateur",
        "Feuilles",
        "Données",
        "Motion",
      ],
      planning: ["Rédiger le cahier des charges", "Dessiner le parcours"],
      reports: [
        "Comparer les tailles",
        "Revoir les estimations",
        "Estimer la durée",
        "Repérer les abandons",
      ],
      shortReports: ["Tailles", "Calculs", "Débit", "Abandons"],
      base: "Base est une base de données où vos Agents partagent le même tableau d’itinéraires.",
      play: [
        "Tester le prototype",
        "Enregistrez Pine Loop et retrouvez-le dans Saved avant d’écrire du code.",
      ],
      color: [
        "Essayer Creek",
        "Essayer Pine",
        "La couleur change ici sur les boutons et dans la dernière scène de la vidéo.",
      ],
      code: [
        "Vérifier la règle",
        "Les ajouts sont en vert. Cette ligne reprend la limite du document.",
      ],
      save: [
        "Tester le simulateur",
        "Lire l’alerte",
        "Réessayer",
        "Touchez le signet pour tester la limite de {limit} Mo du document.",
        "Avec {size} Mo, le fichier dépasse la limite de {limit} Mo.",
        "Pine Loop est enregistré. Modifiez la limite et réessayez.",
      ],
      limit: [
        "Modifier le brouillon",
        "Pine Loop pèse {size} Mo. À {trial} Mo, le simulateur enregistrera sans demander.",
        "Passez sous {size} Mo pour voir l’alerte du simulateur.",
      ],
      retry: [
        "Reprise automatique",
        "Reprise manuelle",
        "Modifiez cette étape pour reprendre dès le retour du réseau.",
        "Gardez la carte visible et laissez le choix de reprendre.",
      ],
      sizes: [
        "Sans photos",
        "Avec photos",
        "Quels parcours restent sous {limit} Mo avec la carte et le dénivelé ?",
        "Remettez les photos pour voir qui dépasse le seuil.",
      ],
      sheet: [
        "Essayer {size} Mo en D2",
        "Modifiez la taille des photos. Le total en E2 et le graphique changent ensemble.",
      ],
      speed: [
        "Essayer {rate} Mbit/s",
        "À {rate} Mbit/s, comptez {time}. Déplacez le curseur pour comparer.",
      ],
      network: [
        "Voir le réseau mobile",
        "Comparer au Wi-Fi",
        "À quelle étape les randonneurs abandonnent-ils le plus ?",
        "Comparez les sauvegardes selon le type de connexion.",
      ],
      film: [
        "Aller à 0:06",
        "Revenir au début",
        "Cliquez sur une durée dans le chat. Pine Loop est-il dans Saved ?",
        "Revenez au début et lancez la vidéo entière.",
      ],
      end: [
        "Que créerez-vous ensuite ?",
        "Créez un brouillon dans Open Artifact et affinez-le avec votre Agent.",
      ],
    },
  },
  demo: {
    chrome: {
      newThread: "Nouvelle conversation",
      apps: "Apps",
      settings: "Réglages",
      usage: "Utilisation",
      noProject: "Aucun projet",
      working: "En cours",
      needsInput: "Réponse",
      done: "Terminé",
      settled: "Clos",
      ledger: "Registre",
      analysis: "Analyse",
      date: "Date",
      amount: "Montant",
      category: "Catégorie",
      note: "Note",
      sum: "Somme",
      ready: "Prête",
      appTab: "App",
      dataTab: "Données",
      askAnything: "Demandez ce que vous voulez",
      approveForMe: "Approuver pour moi",
      currentAgent: "Agent actuel : {name}",
      currentModel: "Modèle actuel : {name}",
      recommended: "Recommandé",
      anotherApproach: "Aucune de ces réponses ; indiquez une autre approche à l’Agent",
      workedFor: "A travaillé {duration}",
      ageNow: "maint.",
      ageMinutes: "{count} min",
      ageHours: "{count} h",
      ageDays: "{count} j",
      device: "MacBook Pro",
    },
    sidebarFooter: {
      ringAriaLabel: "Utilisation {agent} : {left} % restants",
      usageDialogLabel: "Détails d’utilisation des Agents",
      usageListLabel: "Utilisation des Agents",
      updatedJustNow: "Mis à jour à l’instant",
      leftPercent: "{left} % restants",
      close: "Fermer",
      window5h: "Fenêtre de 5 heures",
      window7d: "Fenêtre de 7 jours",
      windowSession: "Fenêtre de session",
      windowWeekly: "Quota hebdomadaire",
      resetsIn: "Réinitialisation dans {duration}",
      paceUnder: "Rythme modéré",
      paceOn: "Dans le rythme",
      paceAhead: "Rythme soutenu",
      settingsTitle: "Réglages de l’espace",
      appearance: "Apparence",
      light: "Clair",
      dark: "Sombre",
      sidebarQuota: "Quotas latéraux",
      agentRings: "Anneaux d’Agent",
      approvals: "Approbations",
      privacy: "Confidentialité locale",
      privacyValue: "Zéro télémétrie · 100 % local",
      shortDurations: {
        codex5h: "3 h 18",
        codex7d: "4 j 12 h",
        antigravity5h: "2 h 40",
        antigravityWeekly: "5 j",
        claudeSession: "1 h 52",
        claudeWeekly: "3 j 6 h",
      },
      durations: {
        codex5h: "3 h 18 min",
        codex7d: "4 j 12 h",
        antigravity5h: "2 h 40 min",
        antigravityWeekly: "5 j",
        claudeSession: "1 h 52 min",
        claudeWeekly: "3 j 6 h",
      },
    },
    model: {
      search: "Rechercher des modèles...",
      noModels: "Aucun modèle trouvé",
      favorites: "Favoris",
      showMore: "Afficher plus",
      showLess: "Afficher moins",
      speed: "Vitesse de réponse",
      model: "Modèle",
      effort: "Raisonnement",
      switchFollowUpAsk: "Continue avec Opus 5 et affine l’espacement et le contraste des cartes.",
      switchFollowUpReply:
        "Fil repris sans perte de contexte : hiérarchie des cartes resserrée et contraste du badge hors ligne renforcé.",
      efforts: {
        low: "Léger",
        medium: "Moyen",
        high: "Élevé",
        xhigh: "Très élevé",
        max: "Max",
        ultra: "Ultra",
      },
    },
    apps: {
      items: [
        {
          name: "Canvas de conception",
          description: "Transformez vos idées en canvas visuel modifiable",
        },
        {
          name: "Kanban de développement",
          description: "Planifiez tâches, avancement et points à traiter",
        },
        {
          name: "Suivi des dépenses",
          description: "Suivez vos dépenses par catégorie et dans le temps",
        },
        {
          name: "Journal d’entraînement",
          description: "Suivez vos séances et les muscles sollicités",
        },
      ],
    },
    baseViews: [
      {
        name: "Vue tableau",
        tab: "Tableau",
        blurb: "Colonnes typées, tris, filtres et somme sur chacune",
      },
      {
        name: "Vue graphique",
        tab: "Graphique",
        blurb: "Répartition par catégorie et dépenses par jour",
      },
      { name: "Vue galerie", tab: "Galerie", blurb: "La colonne des pièces jointes en miniatures" },
      { name: "Vue carte", tab: "Carte", blurb: "La colonne de position sous forme de repères" },
    ],
    ledger: {
      categories: ["Transport", "Équipement", "Courses", "Santé", "Restaurant"],
      notes: [
        "Didi, trajet aéroport",
        "Apple Store",
        "Hema Fresh",
        "Salle de sport, trimestre",
        "Ramen Ikkousha",
        "Train à grande vitesse",
        "Marché du quartier",
        "Déjeuner d’équipe",
        "Express aéroport",
        "Courses du week-end",
        "Bras d’écran",
        "Deux cafés",
        "Pharmacie",
        "Recharge métro",
        "Clavier mécanique",
        "Hema Fresh",
        "Nouilles tardives",
        "Dentiste",
      ],
      categoryShare: "Répartition par catégorie",
      dailySpend: "Dépenses quotidiennes",
      topExpenses: "Dépenses les plus élevées",
      receipt: "Reçu",
      location: "Position",
      where: "Lieu",
      label: "Libellé",
    },
    kanban: {
      tabs: ["Tâches", "Constats", "Tout"],
      lanes: ["En cours", "Revue", "Terminé"],
      task: "Tâche",
      source: "Source",
      doc: "Document",
      titles: [
        "Déplacer le panneau de réglages sous Agents",
        "Couvrir l’import CLI avec des tests d’intégration",
        "Auditer la mise à jour automatique",
        "Expliquer la négociation ACP dans la documentation",
        "Renommer /settings/backends sans casser les favoris",
        "Réduire l’onboarding à 42 mots",
        "Définir le protocole d’installation",
        "Séparer l’identité publiée de la source",
        "Livrer les notes de version 0.2.0",
      ],
    },
    canvas: {
      live: "Actuel",
      focus: "Focus",
      directions: "Directions",
      compare: "Comparer",
      browse: "Parcourir",
      element: "Élément",
      region: "Région",
      desktop: "Bureau",
      tablet: "Tablette",
      mobile: "Mobile",
      fit: "Ajuster",
      anchors: "Repères",
      selectedCount: "{count} sélectionnés",
      stale: "obsolète",
      clear: "Effacer",
      addToChat: "Ajouter au Chat",
    },
    fitness: {
      trainingRecord: "Fitness Log · Journal d’entraînement",
      title: "La couverture, pas le coaching",
      subtitle:
        "Compte uniquement les séries terminées. Enregistrez et corrigez via le Chat d’utilisation ou la table de données.",
      revision: "Révision",
      createPlan: "Créer un plan d’entraînement",
      coverage: "Couverture",
      heatmap: "Carte thermique musculaire",
      body: "Corps",
      male: "Homme",
      timeRange: "Période",
      last30Days: "30 derniers jours",
      front: "Face",
      back: "Dos",
      intensity: "Intensité de couverture",
      offlineCatalog: "Catalogue hors ligne · 1324 exercices",
      exerciseCatalog: "Catalogue d’exercices",
      clearFilters: "Effacer les filtres",
      search: "Rechercher",
      searchHint: "Nom, alias, muscle ou équipement",
      bodyPart: "Partie du corps",
      muscleRegion: "Région musculaire",
      equipment: "Équipement",
      all: "Tout",
      exercises: "1324 exercices",
      showing: "Affichage 1–24",
      groups: ["Pectoraux", "Haut des jambes", "Dos", "Épaules", "Bras"],
    },
    widgets: {
      limits: "Limites IA",
      usage: "Utilisation IA",
      spend: "Dépenses du mois",
      streak: "Série d’entraînements",
      leftInWindow: "Reste dans la fenêtre",
      today: "Aujourd’hui",
      tokens: "jetons",
      estimatedCost: "≈ {cost} de coût estimé",
      inMonth: "en septembre",
      month: "Septembre",
      streakUnit: "jours d’affilée",
      days: "jours",
    },
    artifact: {
      title: "Site de Bottega · Page d’accueil",
      viewCanvas: "Voir le Canvas",
      closeCanvas: "Fermer le Canvas",
      viewDesign: "Voir le concept",
      artboard: "Plan de travail",
      page: "Page {number}",
      askAgent: "Demander à l’Agent",
      zoom: "Zoom du Canvas",
      play: "Tester",
      stop: "Arrêter",
      feedback:
        "Sur le Canvas, choisissez un concept, commentez-le et envoyez votre retour à l’Agent.",
      boards: {
        desktop: {
          title: "Accueil sur ordinateur",
          description: "Placez l’espace de travail et le téléphone au premier plan.",
        },
        mobile: {
          title: "Accueil sur mobile",
          description: "Présentez le produit dans une seule colonne lisible.",
        },
        dark: {
          title: "Accueil en mode sombre",
          description: "Reprenez la palette sombre et le fond de l’écran de prise en main.",
        },
      },
    },
    heroArtifact: {
      title: "Weekend Atlas · App screens",
      viewDesign: "Voir l’écran",
      feedback: "Commentez un écran et choisissez Envoyer à l’Agent pour le revoir.",
      boards: {
        explore: {
          title: "Explore",
          description:
            "Recherche de sentiers à proximité avec filtres rapides et cartes de parcours.",
        },
        trail: {
          title: "Trail",
          description: "Carte topographique, distance, durée, dénivelé et bouton Start walk.",
        },
        saved: {
          title: "Saved",
          description: "Sentiers enregistrés, filtrables entre parcourus et à essayer.",
        },
      },
    },
    chats: {
      mobileAppDesign: {
        title: "Concevoir l’app mobile",
        ask: "Conçois l’app Weekend Atlas pour iPhone : Explore, Trail et Saved.",
        trace: [
          "Examen des notes de sentiers et de la palette de Weekend Atlas",
          "Création des écrans Explore, Trail et Saved sur Canvas",
        ],
        reply:
          "Les trois écrans sont dans Canvas. Cliquez sur Tester pour passer d’Explore à un sentier.",
        status: "Ajustement des écrans de l’app",
      },
      websiteDesign: {
        title: "Concevoir le site de Bottega",
        ask: "Place l’aperçu du produit en haut de la page d’accueil et rends le bouton de téléchargement facile à repérer.",
        trace: [
          "Examen du site et de l’identité de l’app",
          "Création de trois versions de l’accueil sur Canvas",
        ],
        reply:
          "Les versions de l’accueil sont prêtes dans Canvas. Cliquez sur Tester pour changer de thème.",
        status: "Ajustement de la page d’accueil",
      },
      settingsPanel: {
        title: "Déplacer le panneau de réglages",
        ask: "Place les réglages backend sous Agents sans casser les liens profonds.",
        trace: ["Lecture de 9 fichiers dans components/settings", "12 appels trouvés"],
        reply: "Trois méthodes, qui ne diffèrent que par le sort des liens déjà enregistrés.",
        bullets: [
          "Les 12 appels sont mécaniques dans tous les cas.",
          "Les deux liens profonds et l’entrée de command palette ne le sont pas.",
          "La vraie question est donc la promesse faite aux anciens liens.",
        ],
        question: {
          eyebrow: "Main Agent · Stratégie de routes",
          text: "Les anciennes routes sont dans des favoris. Comment les déplacer ?",
          options: [
            {
              label: "Garder des redirections",
              description:
                "Les anciens chemins rejoignent les nouveaux ; favoris et palette continuent d’arriver.",
            },
            {
              label: "Renommer sans transition",
              description:
                "Arbre plus propre, mais tous les liens enregistrés cessent de fonctionner.",
            },
            {
              label: "Livrer les deux une version",
              description: "Deux routes maintenant, suppression des anciennes en 0.3.0.",
            },
          ],
        },
      },
      changelog: {
        title: "Rédiger les nouveautés",
        ask: "Résume les fusions de la semaine pour la page des nouveautés.",
        trace: ["Lecture de 24 messages de commit", "Modification de docs/changelog/README.md"],
        reply: "Six entrées. La semaine forme un récit, pas une liste de fusions.",
        bullets: [
          "Six entrées, plus récentes d’abord, une ligne chacune.",
          "Les deux refactorings internes sont réunis : personne hors du dépôt ne les a ressentis.",
          "Dates absolues, jamais relatives : ces notes seront lues des mois plus tard.",
        ],
      },
      importTests: {
        title: "Couvrir l’import CLI",
        ask: "Ajoute des tests d’intégration pour l’import des sessions CLI existantes.",
        trace: ["Lecture du module d’import", "Exécution de 48 tests"],
        reply: "Tout est vert, et un chemin auparavant non testé est maintenant couvert.",
        bullets: [
          "48 tests passent, dont les quatre nouveaux.",
          "Un fichier de session incorrect fait échouer l’import, pas l’App.",
          "Les fixtures vivent près du module pour être immédiatement trouvées.",
        ],
      },
      onboarding: {
        title: "Raccourcir l’onboarding",
        ask: "Le premier écran ressemble à un manuel. Garde seulement ce qui précède le premier Chat.",
        trace: ["Lecture de 4 écrans d’onboarding", "Modification d’onboarding.ts dans 5 langues"],
        reply: "Tout ce que j’ai retiré était déjà exprimé par l’interface.",
        bullets: [
          "De 140 mots à 42.",
          "L’explication des autorisations se trouve maintenant là où elles sont choisies.",
          "Les cinq langues ont été réécrites, sans traduction automatique depuis l’anglais.",
        ],
      },
      updatePath: {
        title: "Auditer le parcours de mise à jour",
        ask: "Suis la mise à jour automatique et trouve où un téléchargement partiel peut bloquer quelqu’un.",
        trace: ["Traçage de 3 états de mise à jour", "Exécution de la suite updater"],
        reply: "Une vraie faille, précisément celle rencontrée avec une connexion instable.",
        bullets: [
          "Une installation interrompue laisse le bouton sur Installation indéfiniment.",
          "Tout le reste récupère au redémarrage ; le téléchargement reprend depuis son ledger.",
          "Correction proposée : traiter l’absence du processus installer comme un échec, pas une attente.",
        ],
        status: "Lecture de electron/main/updater.ts",
      },
      settingsRoutes: {
        title: "Renommer les routes de réglages",
        ask: "Renomme /settings/backends en /settings/agents sans casser les favoris.",
        trace: ["12 appels trouvés", "12 fichiers modifiés"],
        reply: "Tout est renommé et aucun favori ne s’en aperçoit.",
        bullets: [
          "12 appels renommés sans recherche-remplacement.",
          "L’ancienne route redirige, favoris et palette arrivent toujours.",
          "Tests de routes au vert.",
        ],
      },
      iconGrid: {
        title: "Comparer les deux grilles d’icônes",
        ask: "Les icônes de la barre semblent décalées d’un pixel par rapport au Composer. Quelle grille est fausse ?",
        trace: ["Mesure de 14 emplacements", "Lecture de sidebar-row.tsx"],
        reply: "Aucune. Le décalage apparent est un pixel d’air volontaire.",
        bullets: [
          "Aucune grille n’est fausse : les deux emplacements font 16px.",
          "La barre place une marque de 14px ; l’icône du Composer remplit l’emplacement.",
          "Vous voyez l’emplacement, pas l’icône.",
        ],
      },
      acp: {
        title: "Expliquer la négociation ACP",
        ask: "Décris ce qui se passe entre le lancement d’une CLI et l’arrivée du premier token.",
        trace: ["Lecture du module de session ACP", "Traçage de 6 messages"],
        reply: "Trois allers-retours avant le premier token. Tout le reste suit un seul flux.",
        bullets: [
          "initialize — le client annonce ce qu’il sait afficher.",
          "session/new — la CLI ouvre une session dans votre répertoire.",
          "session/prompt — la suite est diffusée sur le même canal.",
        ],
      },
    },
    handoff: {
      chatTitle: "Unifier la barre de nav",
      userLabel: "Vous",
      request:
        "Peux-tu simplifier la navigation pour qu’elle soit facile à utiliser sur ordinateur et sur mobile ?",
      reply:
        "J’ai préparé une mise en page plus simple dans Canvas. Je confie la réalisation à Codex et la vérification sur mobile à Kimi.",
      groupLabel: "{count} sous-agents",
      completed: "{count} terminés",
      reel: {
        replay: "Revoir le relais",
        description:
          "Bottega confie le travail à Codex et à Kimi, puis ouvre la conversation de Codex dans la troisième colonne.",
      },
      inspector: {
        parent: "Chat d’origine",
        completed: "Terminé",
        close: "Fermer les détails du sous-agent",
      },
      tasks: {
        codex: {
          title: "Implémenter la navigation",
          summary: "Design Canvas mis en œuvre",
          intro:
            "Je vais suivre le design Canvas pour la navigation sur ordinateur et vérifier la navigation au clavier.",
          report:
            "J’ai implémenté la navigation dans React. Les états sélectionné, survolé et actif au clavier suivent le design. Toutes les entrées sont accessibles au clavier.",
        },
        kimi: {
          title: "Vérifier la mise en page sur mobile",
          summary: "Menu compact vérifié",
          intro:
            "Je vais vérifier le menu compact, les zones tactiles et les libellés sur les écrans étroits.",
          report:
            "Le menu tient sur 320 px. Un libellé long passe sur deux lignes, alors j’ai proposé un nom plus court.",
        },
      },
    },
    build: {
      canvas: {
        chatTitle: "Concevoir l’app mobile",
        request: "Conçois l’app Weekend Atlas pour iPhone : Explore, Trail et Saved.",
        reply:
          "Les trois écrans sont dans Canvas. Cliquez sur Play pour passer d’Explore à un sentier.",
        link: "Voir le canvas",
        feedback: "Commentez un écran et choisissez Envoyer à l’Agent pour le revoir.",
        author: "Vous",
        comment: "Ajoute une photo sur chaque carte et indique la durée de la marche.",
        send: "Envoyer à l’Agent",
      },
      device: {
        chatTitle: "Compiler l’app iOS",
        request: "Compile l’app à partir du Canvas et lance-la sur l’iPhone.",
        reply:
          "Weekend Atlas tourne sur l’iPhone 18 Pro. J’ai parcouru Explore, Trail et Saved et corrigé deux points :",
        fixes: [
          "Le panneau ne masque plus le parcours.",
          "Les noms de sentier longs passent à la ligne au lieu d’être coupés.",
        ],
      },
      browser: {
        chatTitle: "Page d’accueil",
        request: "Lance la page d’accueil et ouvre-la dans le navigateur.",
        reply:
          "Elle tourne sur {url} dans le panneau du navigateur. Cliquez n’importe où sur la page et dites-moi quoi changer.",
        note: "Reprends le vert foncé de l’app et agrandis ce bouton.",
        tools: ["Sélection", "Zone", "Dessin", "Gomme"],
        attach: "Joindre",
      },
    },
    docs: {
      docs: {
        chatTitle: "Lancement du pilote",
        request: "Rédige le plan de lancement du pilote des sentiers.",
        reply:
          "Le plan est dans Documents : les six premiers sentiers, ce qu’il faut vérifier avant le pilote et comment recueillir les retours.",
        link: "Ouvrir le document",
      },
      slides: {
        chatTitle: "Présentation du pilote",
        request: "Transforme le plan en une courte présentation pour vendredi.",
        reply:
          "Trois diapositives : le principe, comment trouver un parcours et les six premiers sentiers.",
        link: "Ouvrir la présentation",
      },
      sheets: {
        chatTitle: "Suivi du pilote",
        request: "Suis les sentiers du pilote dans un tableur.",
        reply:
          "Six sentiers avec distance, terrain et photos. Les totaux sont en ligne 8 et deux sentiers sont encore prévus.",
        link: "Ouvrir le tableur",
      },
      base: {
        chatTitle: "Dépenses d’août",
        request: "Ajoute ces reçus au {table}.",
        reply:
          "J’ai ajouté 16 lignes au {table} dans Base. Le total est de {sum}, et n’importe quel Agent pourra les relire.",
        link: "Ouvrir la table",
      },
    },
    baseVisual: {
      schemaLabel:
        "Un reçu envoyé dans un Chat, et la ligne que Base en tire dans la colonne voisine",
      chatLedger: "Dépenses",
      askReceipt: "Enregistre ce reçu.",
      replyReceipt: "Enregistré — {row}.",
      typesLabel: "Types de colonne",
      columnTypes: [
        "Texte",
        "Nombre",
        "Date",
        "Sélection",
        "Case à cocher",
        "URL",
        "Localisation",
        "Pièce jointe",
        "Formule",
        "Relation",
      ],
      schemaCaption:
        "Base est la troisième colonne du Chat, pas une fenêtre à part. Les noms d’outils sont ceux du produit : base_describe lit les colonnes et la révision courante, base_insert_rows écrit la ligne sous un identifiant fourni par l’appelant. Ce registre utilise quatre des dix types de colonne ci-dessous.",
      viewsLabel:
        "Une même Base qui passe de sa vue tableau à liste, kanban, carte, graphique et galerie",
      viewNames: ["Tableau", "Liste", "Kanban", "Carte", "Graphique", "Galerie"],
      viewsCaption:
        "Six types de vue, pas un de plus : table, list, kanban, map, chart, gallery. Rien sous la barre d’onglets n’est une copie : chaque vue lit les mêmes dix-huit lignes, plus un filtre, un tri et un peu de configuration. Le kanban groupe par la colonne de sélection, la carte s’appuie sur la colonne de position, la galerie sur la colonne de pièce jointe.",
      chatsLabel:
        "Trois images d’un même espace de travail : un Chat qui enregistre un reçu, la Base de Project où la ligne atterrit, et un second Chat qui y relit le total du mois",
      chatMonthly: "Dépenses du mois",
      askMonthly: "Combien ai-je dépensé le mois dernier ?",
      replyMonthly: "{count} entrées, {sum} au total.",
      baseOwner: "Une même Base de Project",
      noteFile: "Donnez le reçu —\nl’Agent écrit la ligne",
      noteStore: "La ligne atterrit dans Base,\npas dans ce Chat",
      noteReuse: "Reposez la question depuis un autre Chat",
      noteSame: "et le total est relu\ndans ces mêmes lignes",
      chatsCaption:
        "Trois images du même espace de travail, de haut en bas. Hors écriture manuscrite, tout est le texte du produit : la ligne citée dans la première réponse est la première ligne de la Base en dessous, et le total de la dernière réponse est la ligne de synthèse de cette Base — le second Chat ne reçoit pas la réponse, il la lit.",
    },
  },
} satisfies CatalogShape<typeof en>;
