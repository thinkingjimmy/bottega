/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Spanish pricing page catalog
 * [POS]: Spanish locale catalog for /es/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingEs: PricingCatalog = {
  metaTitle: "Precios",
  metaDescription:
    "Usa Bottega gratis en tu ordenador con todos los Agentes, Apps, Base y editores. Paga al año por Bottega Connect solo cuando conectes otros dispositivos a tus ordenadores.",
  hero: {
    title: "Gratis en tu ordenador. Planes anuales para conectar dispositivos.",
    description:
      "Todos los Agentes, Apps, Base y editores son gratis en tu ordenador. Solo pagas Bottega Connect cuando quieres acceder a tus ordenadores desde el móvil u otro dispositivo.",
    note: "Incluye prueba gratis de 7 días para 3 ordenadores. Sin tarjeta. Sin renovación automática.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "Todo el espacio de trabajo de Bottega en tu ordenador, sin suscripción.",
      price: "$0",
      unit: "Gratis en local para siempre",
      features: [
        { text: "Todos los Agentes, Apps, Base y editores visuales", kind: "included" },
        {
          text: "Conserva tus suscripciones de Codex, Claude Code y otros Agentes",
          kind: "included",
        },
        { text: "Archivos de trabajo guardados en tu ordenador, sin telemetría", kind: "included" },
        { text: "No incluye conexión entre dispositivos con Bottega Connect", kind: "excluded" },
      ],
      cta: "Descargar app de escritorio",
      note: "Úsalo en local incluso sin iniciar sesión",
    },
    {
      id: "basic",
      name: "Basic",
      summary:
        "Para un ordenador principal al que quieras acceder desde tu móvil u otro dispositivo.",
      price: "$30",
      unit: "/ año · Pagas una vez, lo usas un año",
      features: [
        { text: "Todo lo incluido en Free", kind: "included" },
        { text: "1 cupo de ordenador disponible para conexiones remotas", kind: "highlight" },
        {
          text: "Móviles, tablets y otros ordenadores ilimitados para controlarlo",
          kind: "included",
        },
        { text: "Mueve el cupo a un ordenador nuevo cuando quieras", kind: "included" },
        { text: "Sin cobro automático; Bottega te avisa antes del vencimiento", kind: "included" },
      ],
      cta: "Descargar app de escritorio",
      note: "Inicia sesión en el ordenador: 7 días de prueba gratis sin tarjeta",
    },
    {
      id: "pro",
      name: "Pro",
      badge: "Varios equipos",
      summary: "Para alternar entre casa, oficina y servidor de desarrollo con todos accesibles.",
      price: "$50",
      unit: "/ año · Pagas una vez, lo usas un año",
      features: [
        { text: "Todo lo incluido en Free", kind: "included" },
        { text: "3 cupos de ordenador disponibles para conexiones remotas", kind: "highlight" },
        {
          text: "Conecta tu móvil a los 3 ordenadores y traspasa tareas entre ellos",
          kind: "included",
        },
        { text: "Reasigna tus cupos entre ordenadores en cualquier momento", kind: "included" },
        {
          text: "¿Necesitas más de 3 ordenadores? Escribe a support@getbottega.app",
          kind: "included",
        },
      ],
      cta: "Descargar app de escritorio",
      note: "Se compra en Bottega de escritorio; tu año empieza al acabar la prueba",
    },
  ],
  billingBar: [
    "Métodos de pago: tarjeta, Apple Pay, Google Pay, además de Alipay y WeChat Pay en China continental.",
    "Los precios no incluyen impuestos. Waffo procesa el pedido como distribuidor oficial (Merchant of Record) y envía el recibo.",
  ],
  connect: {
    title: "¿Qué significa un «cupo» de ordenador?",
    description:
      "Inicia sesión con la misma cuenta de Bottega en cada dispositivo. El cupo decide qué ordenadores aceptan conexiones entrantes; tu móvil y un segundo ordenador sin cupo siguen pudiendo iniciar sesión y usarlos.",
    switcherLabel: "Cambiar el diagrama del plan Connect",
    basicTab: "Basic · 1 cupo",
    proTab: "Pro · 3 cupos",
    clientsHeading: "Dispositivos de control (no consumen cupo)",
    hostsHeadingBasic: "Ordenadores con cupo Connect (1 / 3)",
    hostsHeadingPro: "Ordenadores con cupo Connect (3 / 3 activos)",
    arrowInLabel: "Dispositivos de control conectados mediante Bottega Connect",
    arrowSlot1Label: "Bottega Connect hacia Mac Studio de casa (Cupo 1)",
    arrowSlot2Label: "Bottega Connect hacia MacBook Pro de oficina (Cupo 2)",
    arrowSlot3Label: "Bottega Connect hacia equipo Linux de desarrollo (Cupo 3)",
    clientPhoneTitle: "Móvil / iPad",
    clientPhoneNote: "Inicia sesión en 5G o Wi‑Fi público para controlar",
    clientLaptopTitle: "Segundo portátil",
    clientLaptopNote: "Sin cupo también puede controlar el equipo principal",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Misma cuenta, enlace automático",
    hubCaption: "Sin VPN · Sin servidor propio · Funciona en cualquier red",
    slot1Title: "Casa · Mac Studio",
    slot1Note: "Cupo 1 · Acepta conexiones y ejecuta Agentes en local",
    slot2EmptyTitle: "Cupo 2 (libre)",
    slot2EmptyNote: "Sube a Pro para conectar también un 2.º ordenador",
    slot3EmptyTitle: "Cupo 3 (libre)",
    slot3EmptyNote: "Sube a Pro para conectar también un 3.er ordenador",
    slot2ActiveTitle: "Oficina · MacBook Pro",
    slot2ActiveNote: "Cupo 2 · Acepta conexiones y traspaso de tareas",
    slot3ActiveTitle: "Laboratorio · Equipo Linux",
    slot3ActiveNote: "Cupo 3 · Acepta conexiones para compilaciones remotas",
    footBasic:
      "Basic ($30/año): 1 ordenador principal acepta conexiones mientras tu móvil y segundo portátil lo controlan.",
    footPro:
      "Pro ($50/año): los 3 ordenadores aceptan conexiones desde tu móvil y pueden pasarse tareas entre sí.",
    footTransfer: "Mueve un cupo a un ordenador nuevo cuando quieras en Ajustes",
    takeaways: [
      {
        title: "Misma regla en Wi‑Fi de casa y en 5G",
        body: "Toda conexión entre dispositivos pasa por Bottega Connect y requiere una prueba gratuita o un plan en cualquier red.",
      },
      {
        title: "Al vencer, tu trabajo local no se detiene",
        body: "No hay renovación automática. Si no renuevas, solo se pausa Connect; Bottega sigue funcionando en local con tu sesión abierta.",
      },
      {
        title: "Los cupos van con tu cuenta, no con el equipo",
        body: "Pasa tu cupo a un ordenador nuevo cuando cambies de máquina. El anterior mantiene la sesión y sigue usando el nuevo.",
      },
    ],
  },
  faq: {
    title: "Preguntas frecuentes sobre precios",
    subtitle: "Todas las respuestas están desplegadas para que puedas leerlas de un vistazo.",
    filterLabel: "Filtrar FAQ por tema",
    allTab: "Todas",
    groups: [
      {
        id: "plans",
        title: "Planes y ordenadores",
        items: [
          {
            question: "¿Tengo que pagar para usar Bottega?",
            answer:
              "No. Usar Bottega en tu propio ordenador es gratis e incluye todos los Agentes, Apps, Base y editores. Solo pagas cuando quieres que otros dispositivos se conecten a ese ordenador.",
          },
          {
            question: "¿En qué se diferencia pagar a Bottega de pagar a mis Agentes?",
            answer:
              "Un plan de Bottega Connect paga el servicio que conecta tus dispositivos. Las suscripciones a Agentes como Codex o Claude Code van aparte y las sigues pagando directamente a sus proveedores.",
          },
          {
            question: "Tengo dos ordenadores, ¿qué plan debería elegir?",
            answer:
              "Si tu móvil solo necesita conectarse a uno de ellos, Basic es suficiente. El segundo ordenador puede seguir con la sesión abierta y usar el primero. Si tus dispositivos necesitan conectarse a ambos, elige Pro.",
          },
          {
            question: "¿Puedo cambiar mi plan a un ordenador nuevo?",
            answer:
              "Sí. En Bottega asignas el cupo del plan al nuevo ordenador. El ordenador anterior mantiene la sesión abierta y sigue pudiendo usar el nuevo.",
          },
          {
            question: "¿Puedo conectarme por el Wi‑Fi de casa sin un plan?",
            answer:
              "No. Cada conexión entre dispositivos requiere la prueba gratuita o un plan, en cualquier red.",
          },
          {
            question: "Necesito más de 3 ordenadores.",
            answer: "Escribe a support@getbottega.app y cuéntanos cuántos ordenadores necesitas.",
          },
        ],
      },
      {
        id: "trial",
        title: "Prueba y renovación",
        items: [
          {
            question: "¿Cuándo empieza la prueba gratuita?",
            answer:
              "Empieza en el momento en que inicias sesión con tu cuenta de Bottega en un ordenador. Dura 7 días, incluye 3 ordenadores y no pide tarjeta. Iniciar sesión solo en el móvil no activa la prueba.",
          },
          {
            question: "¿Qué ocurre cuando termina la prueba?",
            answer:
              "Dos días antes de que termine, Bottega te avisa en el ordenador y en el móvil. Si al acabar no has comprado un plan, Connect se pausa: ningún dispositivo podrá conectarse a tus ordenadores en ninguna red. Bottega sigue funcionando con normalidad en cada ordenador y mantiene tu sesión.",
          },
          {
            question: "¿Qué ocurre después de comprar un plan?",
            answer:
              "Connect se reanuda automáticamente sin volver a iniciar sesión. Si compras durante la prueba, el año empieza cuando la prueba termina para que no pierdas ningún día.",
          },
          {
            question: "Si usé varios ordenadores en la prueba y luego compro Basic, ¿qué pasa?",
            answer:
              "Eliges qué ordenador conserva el cupo. Los demás ordenadores mantienen la sesión abierta y siguen pudiendo usarlo.",
          },
          {
            question: "¿Se me cobrará automáticamente el año que viene?",
            answer:
              "No. Los planes son de pago único por un año. Bottega te avisa antes del vencimiento. Si no renuevas, Connect se pausa hasta que lo hagas.",
          },
        ],
      },
      {
        id: "payment",
        title: "Pago",
        items: [
          {
            question: "¿Dónde se compra un plan?",
            answer: "Dentro de Bottega en tu ordenador. La app móvil no vende planes.",
          },
          {
            question: "¿Cómo puedo pagar?",
            answer:
              "Tarjeta bancaria, Apple Pay o Google Pay. Los compradores de China continental también pueden pagar con Alipay y WeChat Pay.",
          },
          {
            question: "¿El precio incluye impuestos? ¿Quién es el vendedor?",
            answer:
              "Los precios no incluyen impuestos. En el pago se añade el impuesto según tu país o región. Waffo procesa el pedido como distribuidor online y vendedor oficial (Merchant of Record), y también envía el recibo.",
          },
          {
            question: "¿Puedo pedir un reembolso?",
            answer:
              "No. Las compras no son reembolsables. Usa primero la prueba gratuita para decidir.",
            refundLinkLabel: "Ver política de reembolso",
          },
        ],
      },
    ],
    contactTitle: "¿Tienes más preguntas?",
    contactDescription:
      "Escríbenos directamente si tienes dudas sobre precios, más de 3 ordenadores o recibos.",
    contactCta: "Escribir a support@getbottega.app",
  },
};
