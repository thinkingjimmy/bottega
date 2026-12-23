/**
 * [INPUT]: Uses the English compare baseline and CompareCatalog parity type
 * [OUTPUT]: Exports the French comparison hub and four competitor comparison pages
 * [POS]: French translation for /fr/compare/ and /fr/compare/[slug]/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CompareCatalog } from "./types.ts";

export const compareFr = {
  hub: {
    metaTitle: "Comparer Bottega : T3 Code, Codex, Claude & Cursor",
    metaDescription:
      "Comparaisons honnêtes de Bottega face à T3 Code, Codex App, Claude Desktop et Cursor : multi-agents, éditeurs visuels, données locales Base et confidentialité.",
    eyebrow: "Comparer",
    title: "Bottega face aux autres outils.",
    introduction:
      "Chaque outil fait des choix différents. Voici où Bottega excelle — et où un autre outil peut mieux vous convenir.",
    readComparison: "Lire la comparaison",
    overviewTitle: "En un coup d’œil",
    overviewColumns: ["Outil", "Multi-Agent", "Éditeurs & Base", "Télémétrie", "Open source"],
    overviewRows: [
      {
        name: "Bottega",
        multiAgent: "Codex, Claude, Kimi, OpenCode et ACP",
        editors: "Canvas, Docs, Diapos, Tableur et Base",
        telemetry: "Aucune (code supprimé)",
        openSource: "Cœur MIT",
      },
      {
        name: "T3 Code",
        multiAgent: "Espace CLI multi-fournisseurs",
        editors: "Centré code et diffs",
        telemetry: "Analytique et traces incluses",
        openSource: "Open source",
      },
      {
        name: "Codex App",
        multiAgent: "Centré Codex / OpenAI",
        editors: "Centré code et fils",
        telemetry: "Gérée par l’éditeur",
        openSource: "Propriétaire",
      },
      {
        name: "Claude Desktop",
        multiAgent: "Centré Claude",
        editors: "Chat et aperçu Artifacts",
        telemetry: "Gérée par l’éditeur",
        openSource: "Propriétaire",
      },
      {
        name: "Cursor",
        multiAgent: "IDE avec modèles intégrés",
        editors: "IDE de code complet",
        telemetry: "Gérée par l’éditeur",
        openSource: "Propriétaire",
      },
    ],
    ctaTitle: "Essayez Bottega avec vos abonnements actuels.",
    ctaBody:
      "Téléchargez la version Mac Apple Silicon et utilisez Codex, Claude Code, Kimi Code et OpenCode dans un seul espace local.",
  },
  ui: {
    breadcrumb: "Comparer",
    sidebarLabel: "Comparer",
    allComparisons: "Toutes les comparaisons",
    onThisPage: "Sur cette page",
    updated: "Mis à jour le 2026-11-29",
    methodology: "Basé sur la documentation publique et les fonctions livrées dans Bottega.",
    sectionSummary: "En résumé",
    sectionDesign: "Design et expérience",
    designExperienceBody:
      "Bottega partage le moteur de T3 Code, mais conçoit ses propres interfaces sur ordinateur et mobile. Retrouvez certains de ces choix, avec comparaisons à l’appui, dans les notes de design.",
    readDesignNotes: "Lire les notes de design",
    sectionMatrix: "Tableau comparatif",
    sectionDifferences: "Différences clés",
    sectionFaq: "Questions fréquentes",
    chooseBottega: "Choisissez Bottega si",
    chooseOther: "Choisissez {name} si",
    dimension: "Critère",
    bottega: "Bottega",
    ctaTitle: "Prêt à essayer Bottega ?",
    ctaBody: "Gardez vos comptes et abonnements d’Agent actuels. Tous vos fichiers restent locaux.",
    exploreAgents: "Découvrir Agents",
    exploreBase: "Découvrir Base",
  },
  pages: {
    "t3-code": {
      competitor: "T3 Code",
      navLabel: "vs T3 Code",
      metaTitle: "Bottega vs T3 Code : Données locales et éditeurs",
      metaDescription:
        "Vous cherchez une alternative à T3 Code ? Comparez Bottega et T3 Code sur les éditeurs visuels (Canvas, Docs, Diapos, Tableur), Base locale et zéro télémétrie.",
      tag: "Fork amont · Éditeurs, Base et zéro télémétrie",
      cardSummary:
        "Bottega reprend le socle ouvert de T3 Code et y ajoute des éditeurs visuels, une Base locale partagée et zéro télémétrie.",
      title: "Bottega vs T3 Code",
      deck: "Bottega est un fork de T3 Code. Si vous aimez le moteur de code multi-agents de T3 Code mais voulez des éditeurs visuels, des données locales structurées et zéro télémétrie, voici ce qui change.",
      chooseBottega: [
        "Vous voulez zéro télémétrie : le code d’analytique, de traces et de rapports de crash est supprimé, pas simplement désactivé.",
        "Vous voulez Canvas, Docs, Diapositives, Tableur et Base à côté du Chat, au-delà du code et des diffs.",
        "Vous voulez des données structurées dans Base qui restent locales et accessibles à tous vos Agents.",
      ],
      chooseOther: [
        "Vous voulez les nouveautés T3 Code le jour même de leur sortie (Bottega synchronise le moteur avec un léger décalage).",
        "Vous travaillez uniquement dans des dépôts de code et préférez une interface dédiée au code et aux diffs.",
        "Vous souhaitez utiliser directement la distribution officielle de l’équipe T3.",
      ],
      matrix: [
        {
          label: "Socle commun",
          bottega: "Fork du moteur d’orchestration et des fournisseurs T3 Code",
          other: "Projet amont d’origine",
        },
        {
          label: "CLI multi-Agents",
          bottega: "Codex, Claude Code, Kimi, OpenCode, ACP et plus",
          other: "Codex, Claude Code, Cursor, OpenCode et plus",
        },
        {
          label: "Éditeurs visuels à côté du Chat",
          bottega: "Canvas, Docs, Diapos et Tableur intégrés (Open Artifact)",
          other: "Code, diffs et aperçu Markdown",
        },
        {
          label: "Données structurées locales (Base)",
          bottega: "Base intégrée avec 6 vues partagée entre Agents",
          other: "Non intégrée",
        },
        {
          label: "Télémétrie et analytique",
          bottega: "Zéro code de suivi (supprimé sur bureau, web et mobile)",
          other: "Inclut analytique produit, traces de connexion et rapports mobiles",
        },
        {
          label: "Rythme des mises à jour amont",
          bottega: "Synchronisation régulière du moteur T3",
          other: "Première à livrer les nouveautés T3 Code",
        },
        {
          label: "Licence",
          bottega: "Cœur MIT ; les éditeurs intégrés gardent leurs licences",
          other: "Open source (MIT)",
        },
      ],
      differences: [
        {
          heading: "Zéro télémétrie par suppression, pas par simple option",
          body: "La confidentialité est une ligne rouge dans Bottega. L’analytique, les traces de connexion et les rapports de crash mobiles sont retirés du code produit et vérifiés par des tests automatiques.",
        },
        {
          heading: "Aller au-delà du code et des diffs",
          body: "T3 Code excelle sur les dépôts de code. Bottega conserve ce moteur et y ajoute des éditeurs visuels (Canvas, Docs, Diapos, Tableur) ainsi que Base, une base locale lisible par chaque Agent.",
        },
        {
          heading: "Transparence sur la cadence de sortie",
          body: "Bottega suit le moteur amont de T3 Code tout en maintenant son interface, ses éditeurs et ses garanties de confidentialité. Pour du code pur uniquement, T3 Code reste un excellent choix.",
        },
      ],
      faq: [
        {
          question: "Bottega repose-t-il sur T3 Code ?",
          answer:
            "Oui. Bottega est un fork open source de T3 Code. Nous le créditons sur notre page Remerciements et synchronisons régulièrement les correctifs du moteur.",
        },
        {
          question: "Mes comptes CLI existants fonctionneront-ils dans Bottega ?",
          answer:
            "Oui. Comme T3 Code, Bottega exécute vos CLI locales (Codex, Claude Code, OpenCode, etc.) avec vos propres comptes ou clés API.",
        },
        {
          question: "Bottega modifie-t-il mon installation T3 Code ?",
          answer:
            "Non. Bottega utilise son propre dossier (~/.bottega) et des réglages séparés : vous pouvez l’essayer sans toucher à T3 Code.",
        },
      ],
    },
    "codex-app": {
      competitor: "Codex App",
      navLabel: "vs Codex App",
      metaTitle: "Bottega vs Codex App : Espace multi-agents local",
      metaDescription:
        "Vous comparez Bottega et Codex App d’OpenAI ? Lancez la CLI officielle Codex à côté de Claude Code, Kimi Code et OpenCode, avec Base locale et zéro télémétrie.",
      tag: "Multi-Agent · CLI Codex + Claude, Kimi et OpenCode",
      cardSummary:
        "Utilisez la CLI officielle Codex avec votre abonnement OpenAI — et passez à Claude Code, Kimi ou OpenCode sans changer d’espace.",
      title: "Bottega vs Codex App",
      deck: "Codex App est pensé autour de l’écosystème OpenAI. Bottega exécute la CLI officielle Codex avec votre abonnement actuel, aux côtés de Claude Code, Kimi Code, OpenCode et d’éditeurs visuels locaux.",
      chooseBottega: [
        "Vous utilisez Codex avec Claude Code, Kimi Code ou OpenCode et voulez un seul espace unifié.",
        "Vous voulez enchaîner les Agents dans un même Chat : design avec Claude sur Canvas, code avec Codex, revue mobile avec Kimi.",
        "Vous voulez un espace open source avec Base locale, éditeurs Docs/Diapos/Tableur et zéro télémétrie.",
      ],
      chooseOther: [
        "Vous utilisez exclusivement OpenAI Codex et ne changez jamais d’Agent.",
        "Vous préférez le client officiel d’OpenAI et ses workflows cloud natifs.",
        "Vous n’avez pas besoin d’éditeurs visuels (Canvas, Diapos, Tableur) ni d’une Base locale.",
      ],
      matrix: [
        {
          label: "Support Codex",
          bottega: "CLI Codex officielle avec votre compte, modèles et approbations",
          other: "Intégration Codex officielle d’OpenAI",
        },
        {
          label: "Autres Agents IA",
          bottega: "Claude Code, Kimi Code, OpenCode, Cursor, Pi et ACP local",
          other: "Centré sur OpenAI Codex",
        },
        {
          label: "Passage de relais entre Agents",
          bottega: "Déléguez des sous-tâches à différents Agents dans un même Chat",
          other: "Écosystème mono-fournisseur",
        },
        {
          label: "Éditeurs visuels à côté du Chat",
          bottega: "Canvas, Docs, Diapositives et Tableur intégrés",
          other: "Centré code et diffs",
        },
        {
          label: "Données structurées locales",
          bottega: "Base intégrée partagée entre Chats et Agents",
          other: "Non intégrée",
        },
        {
          label: "Contrôle mobile à distance",
          bottega: "Bottega Connect sur iOS et Android",
          other: "Options propres à l’éditeur",
        },
        {
          label: "Open source et télémétrie",
          bottega: "Cœur MIT, zéro code de suivi",
          other: "Code fermé",
        },
      ],
      differences: [
        {
          heading: "La CLI Codex officielle, sans enfermement fournisseur",
          body: "Bottega lance directement la CLI officielle Codex avec vos modèles et règles d’approbation. Quand un autre modèle convient mieux au design ou à la revue, vous basculez dans la même barre latérale.",
        },
        {
          heading: "Concevez, testez et pointez ce qu’il faut changer",
          body: "En plus des diffs, Bottega affiche Canvas, simulateurs iOS/Android et navigateur intégré à côté du Chat pour montrer exactement à Codex quoi modifier.",
        },
        {
          heading: "Fichiers locaux, code ouvert, zéro suivi",
          body: "Vos Chats, dossiers de projet et tables Base restent des fichiers locaux sur votre ordinateur, dans un logiciel au cœur MIT sans aucune télémétrie.",
        },
      ],
      faq: [
        {
          question: "Puis-je utiliser mon abonnement OpenAI / Codex actuel ?",
          answer:
            "Oui. Connectez-vous avec la CLI officielle Codex et Bottega utilise votre abonnement directement, sans surcoût.",
        },
        {
          question: "Codex et Claude Code peuvent-ils travailler sur le même projet ?",
          answer:
            "Oui. Tous les Agents partagent le même dossier projet et les mêmes tables Base, et peuvent se relayer dans une même conversation.",
        },
        {
          question: "Bottega respecte-t-il les règles d’approbation de Codex ?",
          answer:
            "Oui. Bottega s’appuie sur les modes d’approbation natifs de Codex, manuels ou automatisés.",
        },
      ],
    },
    "claude-desktop": {
      competitor: "Claude Desktop",
      navLabel: "vs Claude Desktop",
      metaTitle: "Bottega vs Claude Desktop : Code et données locales",
      metaDescription:
        "Alternative à Claude Desktop pour coder en local ? Comparez Bottega et Claude Desktop sur le multi-agents, les données locales Base et les éditeurs.",
      tag: "Local-first · Claude Code + Codex, Base et contrôle mobile",
      cardSummary:
        "Utilisez votre abonnement Claude Code en local avec Codex et OpenCode, tous vos Chats et données rangés dans votre dossier.",
      title: "Bottega vs Claude Desktop",
      deck: "Claude Desktop est l’application officielle d’Anthropic pour Claude. Bottega s’adresse à celles et ceux qui veulent associer Claude Code à d’autres Agents tout en gardant chaque Chat, fichier et table Base sur leur ordinateur.",
      chooseBottega: [
        "Vous voulez exécuter Claude Code aux côtés de Codex, Kimi Code et OpenCode dans un seul espace.",
        "Vous voulez des Chats, pièces jointes, documents et tables Base enregistrés localement dans un dossier lisible.",
        "Vous voulez piloter vos Agents depuis votre téléphone, sans télémétrie.",
      ],
      chooseOther: [
        "Vous n’utilisez que Claude et préférez l’application officielle d’Anthropic avec historique cloud.",
        "Vous comptez sur les fonctions hébergées d’Anthropic sans installer de CLI locale.",
        "Vous cherchez un assistant cloud grand public plutôt qu’un espace local orienté projets.",
      ],
      matrix: [
        {
          label: "Support Claude",
          bottega: "CLI officielle Claude Code en local avec votre abonnement",
          other: "Application officielle Anthropic et Claude cloud",
        },
        {
          label: "Autres Agents IA",
          bottega: "Codex, Kimi Code, OpenCode, Cursor, Pi et ACP local",
          other: "Claude uniquement",
        },
        {
          label: "Stockage des Chats et données",
          bottega: "Fichiers locaux dans votre dossier ; copiez pour sauvegarder",
          other: "Principalement dans le cloud d’Anthropic",
        },
        {
          label: "Éditeurs visuels à côté du Chat",
          bottega: "Canvas, Docs, Diapos, Tableur et Base locale modifiables",
          other: "Aperçu Artifacts dans le chat",
        },
        {
          label: "Aperçu d’apps et simulateurs",
          bottega: "Canvas, simulateurs iOS/Android et navigateur intégré",
          other: "Non conçu comme espace de développement multi-écrans",
        },
        {
          label: "Synchronisation et contrôle",
          bottega: "Contrôle à distance facultatif depuis votre téléphone, avec Bottega Connect",
          other: "Synchronisé via votre compte Anthropic",
        },
        {
          label: "Open source et télémétrie",
          bottega: "Cœur MIT, zéro code de suivi",
          other: "Code fermé",
        },
      ],
      differences: [
        {
          heading: "Votre travail reste dans votre dossier, pas dans un cloud",
          body: "Avec Bottega, Chats, documents et tables Base vivent sur votre ordinateur. Passer de Claude à Codex demain ne vous fait rien perdre.",
        },
        {
          heading: "Conçu pour livrer des apps, documents et données",
          body: "Bottega associe votre CLI Claude Code locale à des écrans Canvas modifiables, Docs, Diapos, Tableur, Base et simulateurs dans une même fenêtre.",
        },
        {
          heading: "Votre CLI Claude Code et votre abonnement, sans intermédiaire",
          body: "Bottega exécute le Claude Code installé sur votre Mac. Vous pouvez passer le relais entre Agents et les piloter depuis votre téléphone.",
        },
      ],
      faq: [
        {
          question: "Puis-je utiliser mon abonnement Claude existant ?",
          answer:
            "Oui. Connectez-vous via la CLI officielle Claude Code sur votre ordinateur : Bottega réutilise directement votre abonnement.",
        },
        {
          question: "Mes messages Claude transitent-ils par les serveurs de Bottega ?",
          answer:
            "Claude Code communique directement avec Anthropic depuis votre ordinateur. Bottega n’a aucune télémétrie. Si vous utilisez Bottega Connect, la connexion entre vos appareils est protégée en transit. Le chiffrement de bout en bout sera bientôt disponible.",
        },
        {
          question: "Un autre Agent peut-il lire les données créées par Claude dans Base ?",
          answer:
            "Oui. Les tables Base appartiennent à votre dossier projet local : Codex, Kimi ou OpenCode peuvent les consulter et les mettre à jour.",
        },
      ],
    },
    cursor: {
      competitor: "Cursor",
      navLabel: "vs Cursor",
      metaTitle: "Bottega vs Cursor : Multi-agents, sans surcoût",
      metaDescription:
        "Comparez Bottega et Cursor : la différence entre un IDE IA et un espace open source multi-agents avec vos propres abonnements CLI.",
      tag: "Agent-first · Vos propres abonnements CLI, pas un autre IDE",
      cardSummary:
        "Cursor est un IDE de code IA. Bottega est un espace orienté Agents pour vos CLI, éditeurs visuels et données locales — sans abonnement en plus.",
      title: "Bottega vs Cursor",
      deck: "Cursor est un éditeur de code IA complet pour coder ligne par ligne. Bottega est un espace orienté Agents pour piloter plusieurs CLI en parallèle, éditer des visuels et gérer vos données locales — beaucoup de développeurs utilisent les deux.",
      chooseBottega: [
        "Vous voulez piloter Codex, Claude Code, Kimi Code, OpenCode et Cursor Agent avec vos abonnements existants.",
        "Votre travail dépasse le code : vous voulez aussi Canvas, Docs, Diapos, Tableur et Base locale à côté du Chat.",
        "Vous voulez un espace open source sans télémétrie que vous pouvez piloter depuis votre téléphone.",
      ],
      chooseOther: [
        "Vous voulez un IDE complet basé sur VS Code avec complétion Tab, débogueur et extensions.",
        "Vous préférez un seul abonnement intégré dans l’éditeur plutôt que plusieurs CLI.",
        "Vous passez l’essentiel de votre temps à éditer le code à la main plutôt qu’à orchestrer des Agents.",
      ],
      matrix: [
        {
          label: "Catégorie",
          bottega: "Espace de travail orienté Agents (complémentaire de tout IDE)",
          other: "Éditeur de code IA / IDE complet (fork de VS Code)",
        },
        {
          label: "Tarification",
          bottega: "App gratuite ; utilisez vos abonnements ou clés API actuels",
          other: "Abonnements Cursor et facturation à l’usage",
        },
        {
          label: "Édition en ligne et Tab",
          bottega: "Centré délégation aux Agents, diffs et revue visuelle",
          other: "Complétion Tab et édition en ligne de référence",
        },
        {
          label: "CLI multi-Agents",
          bottega: "Codex, Claude Code, Kimi, OpenCode, Cursor et ACP",
          other: "Agent et routeur intégrés à Cursor",
        },
        {
          label: "Docs, Diapos, Tableur et Base",
          bottega: "Éditeurs visuels et Base structurée locale intégrés",
          other: "Centré édition de code",
        },
        {
          label: "Contrôle mobile",
          bottega: "Bottega Connect sur iOS et Android",
          other: "IDE de bureau + agents web en arrière-plan",
        },
        {
          label: "Open source et télémétrie",
          bottega: "Cœur MIT, zéro code de suivi",
          other: "Code fermé",
        },
      ],
      differences: [
        {
          heading: "Un compagnon d’IDE, pas un remplaçant forcé",
          body: "Inutile de quitter Cursor pour adopter Bottega. Gardez Cursor pour l’édition manuelle et la complétion Tab, et utilisez Bottega pour orchestrer plusieurs Agents sur vos dossiers locaux.",
        },
        {
          heading: "Aucune marge sur vos abonnements IA",
          body: "Bottega est gratuit et parle directement aux CLI officielles de chaque Agent avec votre abonnement actuel.",
        },
        {
          heading: "Taillé pour la revue visuelle et les livrables hors code",
          body: "Quand un Agent dessine des écrans, rédige une spec, crée une présentation ou remplit Base, Bottega vous permet de tout éditer à côté du Chat.",
        },
      ],
      faq: [
        {
          question: "Puis-je utiliser Bottega en parallèle de Cursor ?",
          answer:
            "Oui. Bottega travaille directement sur vos dossiers locaux : orchestrez vos Agents dans Bottega et ouvrez le même dossier dans Cursor dès que vous voulez éditer le code à la main.",
        },
        {
          question: "Bottega prend-il en charge l’agent CLI de Cursor ?",
          answer:
            "Oui. Vous pouvez ajouter Cursor dans Réglages › Fournisseurs aux côtés de Codex, Claude Code, OpenCode et ACP.",
        },
        {
          question: "Bottega remplace-t-il VS Code ou la complétion Tab de Cursor ?",
          answer:
            "Non. Bottega est un espace orienté Agents, pas un éditeur de code ligne par ligne. Les deux se complètent très bien.",
        },
      ],
    },
  },
} satisfies CompareCatalog;
