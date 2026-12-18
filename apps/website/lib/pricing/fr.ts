/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the French pricing page catalog
 * [POS]: French locale catalog for /fr/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingFr: PricingCatalog = {
  metaTitle: "Tarifs",
  metaDescription:
    "Utilisez Bottega gratuitement en local avec tous vos Agents, Apps, Base et éditeurs. Payez à l’année pour Bottega Connect uniquement lorsque d’autres appareils se connectent à vos ordinateurs.",
  hero: {
    title: "Gratuit sur votre ordinateur. Annuel pour relier vos appareils.",
    description:
      "Tous les Agents, Apps, Base et éditeurs sont gratuits sur votre ordinateur. Vous ne payez Bottega Connect que pour atteindre vos ordinateurs depuis votre téléphone ou un autre appareil.",
    note: "Essai gratuit de 7 jours pour 3 ordinateurs. Sans carte bancaire. Sans renouvellement automatique.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "L’espace de travail complet en local sur votre ordinateur, sans abonnement.",
      price: "$0",
      unit: "Gratuit en local à vie",
      features: [
        { text: "Tous les Agents, Apps, Base et éditeurs visuels", kind: "included" },
        { text: "Gardez vos abonnements Codex, Claude Code et autres Agents", kind: "included" },
        {
          text: "Fichiers de travail stockés sur votre ordinateur, zéro télémétrie",
          kind: "included",
        },
        { text: "Sans connexion inter-appareils Bottega Connect", kind: "excluded" },
      ],
      cta: "Télécharger l’app bureau",
      note: "Utilisable en local même sans compte",
    },
    {
      id: "basic",
      name: "Basic",
      summary:
        "Pour un ordinateur principal accessible depuis votre téléphone ou un autre appareil.",
      price: "$30",
      unit: "/ an · Payez une fois pour un an",
      features: [
        { text: "Tout ce qui est inclus dans Free", kind: "included" },
        { text: "1 emplacement ordinateur accessible à distance", kind: "highlight" },
        {
          text: "Nombre illimité de téléphones, tablettes et autres ordinateurs connectés pour l’utiliser",
          kind: "included",
        },
        {
          text: "Transférez votre emplacement vers un nouvel ordinateur à tout moment",
          kind: "included",
        },
        { text: "Sans prélèvement automatique ; rappel avant expiration", kind: "included" },
      ],
      cta: "Télécharger l’app bureau",
      note: "Connectez-vous sur ordinateur : 7 jours d’essai gratuit sans carte",
    },
    {
      id: "pro",
      name: "Pro",
      badge: "Multi-ordinateurs",
      summary:
        "Pour passer entre maison, bureau et machine de dev avec tous vos postes accessibles.",
      price: "$50",
      unit: "/ an · Payez une fois pour un an",
      features: [
        { text: "Tout ce qui est inclus dans Free", kind: "included" },
        { text: "3 emplacements ordinateur accessibles simultanément", kind: "highlight" },
        {
          text: "Accédez aux 3 ordinateurs depuis votre téléphone et transférez des tâches entre eux",
          kind: "included",
        },
        { text: "Réattribuez vos emplacements à tout moment", kind: "included" },
        {
          text: "Besoin de plus de 3 ordinateurs ? Écrivez à support@getbottega.app",
          kind: "included",
        },
      ],
      cta: "Télécharger l’app bureau",
      note: "Achat dans Bottega bureau ; acheté pendant l’essai, l’année démarre après",
    },
  ],
  billingBar: [
    "Paiement : carte bancaire, Apple Pay, Google Pay, plus Alipay et WeChat Pay en Chine continentale.",
    "Prix hors taxes. Commandes traitées par Waffo, notre revendeur officiel (Merchant of Record), qui envoie le reçu.",
  ],
  connect: {
    title: "Que signifie un « emplacement » ordinateur ?",
    description:
      "Connectez-vous au même compte Bottega sur chaque appareil. L’emplacement définit quels ordinateurs acceptent les connexions entrantes ; votre téléphone et un second ordinateur sans emplacement peuvent toujours se connecter pour les piloter.",
    switcherLabel: "Changer le schéma de formule Connect",
    basicTab: "Basic · 1 emplacement",
    proTab: "Pro · 3 emplacements",
    clientsHeading: "Appareils pilotes (aucun emplacement requis)",
    hostsHeadingBasic: "Ordinateurs avec emplacement (1 / 3)",
    hostsHeadingPro: "Ordinateurs avec emplacement (3 / 3 actifs)",
    arrowInLabel: "Appareils pilotes reliés via Bottega Connect",
    arrowSlot1Label: "Bottega Connect vers Mac Studio maison (Emplacement 1)",
    arrowSlot2Label: "Bottega Connect vers MacBook Pro bureau (Emplacement 2)",
    arrowSlot3Label: "Bottega Connect vers station Linux (Emplacement 3)",
    clientPhoneTitle: "Téléphone / iPad",
    clientPhoneNote: "Pilotez en 5G ou depuis un Wi‑Fi public",
    clientLaptopTitle: "Second ordinateur portable",
    clientLaptopNote: "Pilote votre ordinateur hôte sans consommer d’emplacement",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Même compte, lien automatique",
    hubCaption: "Sans VPN · Sans serveur dédié · Sur tout réseau",
    slot1Title: "Maison · Mac Studio",
    slot1Note: "Emplacement 1 · Reçoit les connexions, exécute les Agents en local",
    slot2EmptyTitle: "Emplacement 2 (libre)",
    slot2EmptyNote: "Passez à Pro pour rendre un 2e ordinateur joignable",
    slot3EmptyTitle: "Emplacement 3 (libre)",
    slot3EmptyNote: "Passez à Pro pour rendre un 3e ordinateur joignable",
    slot2ActiveTitle: "Bureau · MacBook Pro",
    slot2ActiveNote: "Emplacement 2 · Joignable à distance et relais entre postes",
    slot3ActiveTitle: "Labo · Station Linux",
    slot3ActiveNote: "Emplacement 3 · Joignable pour vos builds à distance",
    footBasic:
      "Basic (30 $/an) : 1 ordinateur principal accepte les connexions tandis que votre téléphone et votre second portable le pilotent.",
    footPro:
      "Pro (50 $/an) : vos 3 ordinateurs acceptent tous les connexions depuis votre téléphone et se passent le relais.",
    footTransfer: "Déplacez un emplacement vers un nouvel ordinateur dans Réglages",
    takeaways: [
      {
        title: "Même règle en Wi‑Fi domestique qu’en 5G",
        body: "Chaque connexion entre appareils passe par Bottega Connect et nécessite un essai gratuit ou une formule, sur tout réseau.",
      },
      {
        title: "En cas d’expiration, le local continue",
        body: "Aucun renouvellement automatique. Sans renouvellement, seul Connect se met en pause ; Bottega reste actif en local et connecté.",
      },
      {
        title: "L’emplacement suit votre compte, pas la machine",
        body: "Transférez-le sur un nouvel ordinateur quand vous changez de matériel. L’ancien reste connecté et peut toujours utiliser le nouveau.",
      },
    ],
  },
  faq: {
    title: "Questions fréquentes sur les tarifs",
    subtitle: "Toutes les réponses sont ouvertes d’emblée pour une lecture directe.",
    filterLabel: "Filtrer la FAQ par thème",
    allTab: "Toutes",
    groups: [
      {
        id: "plans",
        title: "Formules et ordinateurs",
        items: [
          {
            question: "Faut-il payer pour utiliser Bottega ?",
            answer:
              "Non. Utiliser Bottega sur votre propre ordinateur est gratuit, y compris tous les Agents, Apps, Base et éditeurs. Vous ne payez que pour connecter d’autres appareils à cet ordinateur.",
          },
          {
            question: "Quelle différence entre payer Bottega et payer mes Agents ?",
            answer:
              "Une formule Bottega Connect paie le service qui relie vos appareils. Les abonnements aux Agents comme Codex ou Claude Code sont séparés et réglés directement auprès de leurs fournisseurs.",
          },
          {
            question: "J’ai deux ordinateurs, quelle formule choisir ?",
            answer:
              "Si votre téléphone n’a besoin de se connecter qu’à l’un d’eux, Basic suffit. Le second ordinateur peut rester connecté et utiliser le premier. Si vos appareils doivent se connecter aux deux, choisissez Pro.",
          },
          {
            question: "Puis-je transférer ma formule sur un nouvel ordinateur ?",
            answer:
              "Oui. Attribuez l’emplacement de votre formule au nouvel ordinateur dans Bottega. L’ancien reste connecté et peut toujours utiliser le nouveau.",
          },
          {
            question: "Puis-je me connecter sur mon Wi‑Fi domestique sans formule ?",
            answer:
              "Non. Chaque connexion entre appareils nécessite un essai gratuit ou une formule, quel que soit le réseau.",
          },
          {
            question: "J’ai besoin de plus de 3 ordinateurs.",
            answer:
              "Écrivez à support@getbottega.app en indiquant combien d’ordinateurs il vous faut.",
          },
        ],
      },
      {
        id: "trial",
        title: "Essai et renouvellement",
        items: [
          {
            question: "Quand l’essai gratuit commence-t-il ?",
            answer:
              "Dès que vous vous connectez à votre compte Bottega sur un ordinateur. Il dure 7 jours, couvre 3 ordinateurs et ne demande aucune carte. Se connecter uniquement sur mobile ne lance pas l’essai.",
          },
          {
            question: "Que se passe-t-il à la fin de l’essai ?",
            answer:
              "Deux jours avant la fin, Bottega vous le rappelle sur ordinateur et mobile. Sans formule à la fin de l’essai, Connect se met en pause : aucun appareil ne peut joindre vos ordinateurs, quel que soit le réseau. Bottega continue de fonctionner normalement en local et vous restez connecté.",
          },
          {
            question: "Que se passe-t-il après l’achat d’une formule ?",
            answer:
              "Connect reprend automatiquement sans vous reconnecter. Si vous achetez pendant l’essai, votre année démarre à la fin de l’essai sans perdre un seul jour.",
          },
          {
            question: "Si j’utilise plusieurs ordinateurs pendant l’essai puis achète Basic ?",
            answer:
              "Vous choisissez quel ordinateur conserve l’emplacement. Les autres ordinateurs restent connectés et peuvent toujours l’utiliser.",
          },
          {
            question: "Serai-je débité automatiquement l’année prochaine ?",
            answer:
              "Non. Vous payez une fois pour un an. Bottega vous rappelle l’échéance. Sans renouvellement, Connect se met en pause jusqu’au prochain paiement.",
          },
        ],
      },
      {
        id: "payment",
        title: "Paiement",
        items: [
          {
            question: "Où acheter une formule ?",
            answer: "Dans Bottega sur votre ordinateur. L’app mobile ne vend pas de formules.",
          },
          {
            question: "Quels moyens de paiement sont acceptés ?",
            answer:
              "Carte bancaire, Apple Pay ou Google Pay. Les acheteurs en Chine continentale peuvent aussi utiliser Alipay et WeChat Pay.",
          },
          {
            question: "Les taxes sont-elles incluses ? Qui est le vendeur ?",
            answer:
              "Les prix sont hors taxes. La page de paiement ajoute les taxes selon votre pays ou région. Les commandes sont traitées par Waffo, notre revendeur en ligne et vendeur officiel (Merchant of Record). Le reçu est envoyé par Waffo.",
          },
          {
            question: "Puis-je obtenir un remboursement ?",
            answer:
              "Non. Les achats ne sont pas remboursables. Utilisez d’abord l’essai gratuit pour décider.",
            refundLinkLabel: "Voir la politique de remboursement",
          },
        ],
      },
    ],
    contactTitle: "D’autres questions ?",
    contactDescription:
      "Pour toute question sur les tarifs, plus de 3 ordinateurs ou un reçu, écrivez-nous directement.",
    contactCta: "Écrire à support@getbottega.app",
  },
};
