/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the French pricing page catalog
 * [POS]: French locale catalog for /fr/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingFr: PricingCatalog = {
  metaTitle: "Tarifs Bottega — App locale gratuite et Connect",
  metaDescription:
    "Utilisez Bottega gratuitement en local avec Agents, Apps, Base et éditeurs. Payez Bottega Connect à l’année uniquement pour connecter d’autres appareils.",
  hero: {
    title: "Gratuit sur votre ordinateur. Annuel pour relier vos appareils.",
    line1Before: "Gratuit",
    line1After: "sur votre ordinateur.",
    line2Before: "Annuel pour relier vos",
    line2After: "appareils.",
    zeroKeyLabel: "Gratuit en local à vie",
    duoButtonLabel: "Basculer la formule mise en avant entre Basic et Pro",
    description:
      "Tous les Agents, Apps, Base et éditeurs sont gratuits sur votre ordinateur. Vous ne payez Bottega Connect que pour atteindre vos ordinateurs depuis votre téléphone ou un autre appareil.",
    note: "Essai gratuit de 7 jours pour 3 ordinateurs. Sans carte bancaire. Sans renouvellement automatique.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "L’espace de travail complet en local sur votre ordinateur, sans compte.",
      unit: "Gratuit en local à vie",
      features: [
        { text: "Tous les Agents, Apps, Base et éditeurs visuels", kind: "included" },
        { text: "Gardez vos abonnements Codex et Claude Code", kind: "included" },
        { text: "Fichiers stockés sur votre disque, zéro télémétrie", kind: "included" },
        { text: "Sans connexion inter-appareils Bottega Connect", kind: "excluded" },
      ],
      cta: "Télécharger l’app bureau",
    },
    {
      id: "basic",
      name: "Basic",
      summary:
        "Pour un ordinateur principal accessible depuis votre téléphone ou un autre appareil.",
      unit: "/ an · Paiement unique",
      features: [
        { text: "Tout ce qui est inclus dans Free", kind: "included" },
        { text: "Contrôle à distance sur 1 ordinateur", kind: "highlight" },
        { text: "Téléphones, tablettes et portables illimités pour le piloter", kind: "included" },
        { text: "Changez d’ordinateur à tout moment · Sans renouvellement auto", kind: "included" },
      ],
      cta: "Télécharger l’app bureau",
    },
    {
      id: "pro",
      name: "Pro",
      summary: "Gardez maison, bureau et machine de dev joignables en même temps.",
      unit: "/ an · Paiement unique",
      features: [
        { text: "Tout ce qui est inclus dans Basic", kind: "included" },
        { text: "Contrôle à distance sur 3 ordinateurs à la fois", kind: "highlight" },
        { text: "Passez vos fils entre maison, bureau et machine de dev", kind: "included" },
      ],
      cta: "Télécharger l’app bureau",
    },
  ],
  whyWeCharge: {
    lead: "Pourquoi proposer une offre payante sur un outil open source ?",
    body: "Les coûts réels d’hébergement, le travail continu au-delà de T3 Code et les options gratuites si vous ne souhaitez pas payer.",
    cta: "Lire notre démarche",
  },
  connect: {
    title: "Quels ordinateurs une formule compte-t-elle ?",
    description:
      "Connectez-vous au même compte Bottega sur chaque appareil. Seuls les ordinateurs avec le contrôle à distance activé comptent dans votre formule ; téléphones, tablettes et autres portables s’y connectent gratuitement.",
    switcherLabel: "Changer le schéma de formule Connect",
    basicTab: "Basic · 1 ordinateur",
    proTab: "Pro · 3 ordinateurs",
    clientsHeading: "Appareils pilotes (non comptés)",
    hostsHeadingBasic: "Ordinateurs avec contrôle à distance activé (1 / 3)",
    hostsHeadingPro: "Ordinateurs avec contrôle à distance activé (3 / 3)",
    arrowInLabel: "Appareils pilotes reliés via Bottega Connect",
    arrowSlot1Label: "Bottega Connect vers Mac Studio maison (ordinateur 1)",
    arrowSlot2Label: "Bottega Connect vers MacBook Pro bureau (ordinateur 2)",
    arrowSlot3Label: "Bottega Connect vers station Linux (ordinateur 3)",
    clientPhoneTitle: "Téléphone / Tablette",
    clientPhoneNote: "Pilotez en 5G ou depuis un Wi‑Fi public",
    clientLaptopTitle: "Second ordinateur portable",
    clientLaptopNote: "Contrôle à distance désactivé ; pilote votre autre ordinateur",
    clientUnlimitedTitle: "+ Appareils illimités",
    clientUnlimitedNote: "Autres téléphones, tablettes ou portables · Sans limite",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Même compte, lien automatique",
    hubCaption: "Sans VPN · Sans serveur dédié · Sur tout réseau",
    slot1Title: "Maison · Mac Studio",
    slot1Note: "Contrôle à distance activé · Exécute les Agents en local",
    slot2EmptyTitle: "Ordinateur 2 (hors Basic)",
    slot2EmptyNote: "Passez à Pro pour rendre un 2e ordinateur joignable",
    slot3EmptyTitle: "Ordinateur 3 (hors Basic)",
    slot3EmptyNote: "Passez à Pro pour rendre un 3e ordinateur joignable",
    slot2ActiveTitle: "Bureau · MacBook Pro",
    slot2ActiveNote: "Contrôle à distance activé · Relais entre postes",
    slot3ActiveTitle: "Labo · Station Linux",
    slot3ActiveNote: "Contrôle à distance activé · Exécute vos builds à distance",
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
              "Oui. Activez le contrôle à distance sur le nouvel ordinateur. Si votre formule est complète, Bottega le transfère depuis l’ancien en une seule étape. L’ancien reste connecté et peut toujours utiliser le nouveau.",
          },
          {
            question: "Puis-je me connecter sur mon Wi‑Fi domestique sans formule ?",
            answer:
              "Non. Le contrôle à distance nécessite l’essai gratuit ou une formule sur tous les réseaux, y compris sur le même Wi‑Fi.",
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
              "Dès que le premier ordinateur de votre compte active le contrôle à distance. Cela se fait tout seul la première fois que vous vous connectez à votre compte Bottega sur un ordinateur. Il dure 7 jours, couvre 3 ordinateurs et ne demande aucune carte. Se connecter uniquement sur mobile ne lance pas l’essai.",
          },
          {
            question: "Que se passe-t-il à la fin de l’essai ?",
            answer:
              "Deux jours avant la fin, Bottega vous le rappelle sur ordinateur et mobile. Sans formule à la fin de l’essai, le contrôle à distance se met en pause : aucun appareil ne peut joindre vos ordinateurs, quel que soit le réseau. Bottega continue de fonctionner normalement en local et vous restez connecté.",
          },
          {
            question: "Que se passe-t-il après l’achat d’une formule ?",
            answer:
              "Le contrôle à distance reprend automatiquement sans vous reconnecter. Votre année commence au moment du paiement, même si vous achetez pendant l’essai.",
          },
          {
            question: "Si j’utilise plusieurs ordinateurs pendant l’essai puis achète Basic ?",
            answer:
              "Avant de payer, vous choisissez quel ordinateur conserve le contrôle à distance. Les autres ordinateurs restent connectés et peuvent toujours l’utiliser.",
          },
          {
            question: "Serai-je débité automatiquement l’année prochaine ?",
            answer:
              "Non. Vous payez une fois pour un an. Bottega vous rappelle l’échéance. Sans renouvellement, le contrôle à distance se met en pause jusqu’au prochain paiement.",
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
              "Les prix sont hors taxes. La page de paiement ajoute les taxes selon votre pays ou région. Les paiements sont traités par Waffo Pancake, qui est le vendeur officiel (seller of record) de la transaction. Le reçu est envoyé par Waffo Pancake.",
          },
          {
            question: "Puis-je obtenir un remboursement ?",
            answer:
              "Non. Aucun remboursement n’est accordé après l’achat, sauf lorsque la loi l’exige. Utilisez d’abord l’essai gratuit pour décider.",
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
