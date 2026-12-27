/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Spanish pricing page catalog
 * [POS]: Spanish locale catalog for /es/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingEs: PricingCatalog = {
  metaTitle: "Precios de Bottega — App local gratis y Connect",
  metaDescription:
    "Usa Bottega gratis en local con Agentes, Apps, Base y editores. Paga Bottega Connect al año solo para conectar otros dispositivos a tus ordenadores.",
  hero: {
    title: "Gratis en tu ordenador. Planes anuales para conectar dispositivos.",
    line1Before: "Gratis",
    line1After: "en tu ordenador.",
    line2Before: "Planes anuales para conectar",
    line2After: "dispositivos.",
    zeroKeyLabel: "Gratis en local para siempre",
    duoButtonLabel: "Cambiar el plan Connect destacado entre Basic y Pro",
    description:
      "Todos los Agentes, Apps, Base y editores son gratis en tu ordenador. Solo pagas Bottega Connect cuando quieres acceder a tus ordenadores desde el móvil u otro dispositivo.",
    note: "Incluye prueba gratis de 7 días para 3 ordenadores. Sin tarjeta. Sin renovación automática.",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "Todo el espacio de trabajo de Bottega en tu ordenador, sin cuenta.",
      unit: "Gratis en local para siempre",
      features: [
        { text: "Todos los Agentes, Apps, Base y editores visuales", kind: "included" },
        { text: "Conserva tus suscripciones de Codex y Claude Code", kind: "included" },
        { text: "Archivos locales en tu disco, sin telemetría", kind: "included" },
        { text: "Sin Bottega Connect entre dispositivos", kind: "excluded" },
      ],
      cta: "Descargar app de escritorio",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "Accede a un ordenador principal desde tu móvil u otro dispositivo.",
      unit: "/ año · Pago único",
      features: [
        { text: "Todo lo incluido en Free", kind: "included" },
        { text: "Control remoto en 1 ordenador", kind: "highlight" },
        { text: "Móviles, tablets y portátiles ilimitados conectados", kind: "included" },
        {
          text: "Cámbialo a un ordenador nuevo cuando quieras · Sin cobro automático",
          kind: "included",
        },
      ],
      cta: "Descargar app de escritorio",
    },
    {
      id: "pro",
      name: "Pro",
      summary: "Mantén casa, oficina y servidor de desarrollo accesibles a la vez.",
      unit: "/ año · Pago único",
      features: [
        { text: "Todo lo incluido en Basic", kind: "included" },
        { text: "Control remoto en 3 ordenadores a la vez", kind: "highlight" },
        { text: "Pasa hilos entre casa, oficina y equipos de desarrollo", kind: "included" },
      ],
      cta: "Descargar app de escritorio",
    },
  ],
  whyWeCharge: {
    lead: "¿Por qué cobrar en un proyecto open source?",
    body: "Explicamos con transparencia el coste de infraestructura, el mantenimiento continuo y las alternativas gratuitas.",
    cta: "Leer por qué cobramos",
  },
  connect: {
    title: "¿Qué ordenadores cuenta un plan?",
    description:
      "Inicia sesión con la misma cuenta de Bottega en cada dispositivo. Solo cuentan los ordenadores con el control remoto activado; móviles, tablets y portátiles adicionales inician sesión y los usan gratis.",
    switcherLabel: "Cambiar el diagrama del plan Connect",
    basicTab: "Basic · 1 ordenador",
    proTab: "Pro · 3 ordenadores",
    clientsHeading: "Dispositivos de control (no cuentan)",
    hostsHeadingBasic: "Ordenadores con el control remoto activado (1 / 3)",
    hostsHeadingPro: "Ordenadores con el control remoto activado (3 / 3)",
    arrowInLabel: "Dispositivos de control conectados mediante Bottega Connect",
    arrowSlot1Label: "Bottega Connect hacia Mac Studio de casa (ordenador 1)",
    arrowSlot2Label: "Bottega Connect hacia MacBook Pro de oficina (ordenador 2)",
    arrowSlot3Label: "Bottega Connect hacia equipo Linux de desarrollo (ordenador 3)",
    clientPhoneTitle: "Móvil / Tablet",
    clientPhoneNote: "Inicia sesión en 5G o Wi‑Fi público para controlar",
    clientLaptopTitle: "Segundo portátil",
    clientLaptopNote: "Control remoto desactivado; usa tu otro ordenador",
    clientUnlimitedTitle: "+ Dispositivos ilimitados",
    clientUnlimitedNote: "Más móviles, tablets o portátiles · Sin límite",
    hubTitle: "Bottega Connect",
    hubSubtitle: "Misma cuenta, enlace automático",
    hubCaption: "Sin VPN · Sin servidor propio · Funciona en cualquier red",
    slot1Title: "Casa · Mac Studio",
    slot1Note: "Control remoto activado · Ejecuta Agentes en local",
    slot2EmptyTitle: "Ordenador 2 (no incluido en Basic)",
    slot2EmptyNote: "Sube a Pro para conectar también un 2.º ordenador",
    slot3EmptyTitle: "Ordenador 3 (no incluido en Basic)",
    slot3EmptyNote: "Sube a Pro para conectar también un 3.er ordenador",
    slot2ActiveTitle: "Oficina · MacBook Pro",
    slot2ActiveNote: "Control remoto activado · Acepta traspaso de tareas",
    slot3ActiveTitle: "Laboratorio · Equipo Linux",
    slot3ActiveNote: "Control remoto activado · Ejecuta compilaciones remotas",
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
              "Sí. Activa el control remoto en el nuevo ordenador. Si tu plan está completo, Bottega lo pasa desde el ordenador anterior en un solo paso. El ordenador anterior mantiene la sesión abierta y sigue pudiendo usar el nuevo.",
          },
          {
            question: "¿Puedo conectarme por el Wi‑Fi de casa sin un plan?",
            answer:
              "No. El control remoto requiere la prueba gratuita o un plan en cualquier red, también en el mismo Wi‑Fi.",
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
              "Empieza cuando el primer ordenador de tu cuenta activa el control remoto. Eso ocurre automáticamente la primera vez que inicias sesión con tu cuenta de Bottega en un ordenador. Dura 7 días, incluye 3 ordenadores y no pide tarjeta. Iniciar sesión solo en el móvil no activa la prueba.",
          },
          {
            question: "¿Qué ocurre cuando termina la prueba?",
            answer:
              "Dos días antes de que termine, Bottega te avisa en el ordenador y en el móvil. Si al acabar no has comprado un plan, el control remoto se pausa: ningún dispositivo podrá conectarse a tus ordenadores en ninguna red. Bottega sigue funcionando con normalidad en cada ordenador y mantiene tu sesión.",
          },
          {
            question: "¿Qué ocurre después de comprar un plan?",
            answer:
              "El control remoto se reanuda automáticamente sin volver a iniciar sesión. El año empieza en el momento del pago, también si compras durante la prueba.",
          },
          {
            question: "Si usé varios ordenadores en la prueba y luego compro Basic, ¿qué pasa?",
            answer:
              "Antes de pagar, eliges qué ordenador conserva el control remoto. Los demás ordenadores mantienen la sesión abierta y siguen pudiendo usarlo.",
          },
          {
            question: "¿Se me cobrará automáticamente el año que viene?",
            answer:
              "No. Los planes son de pago único por un año. Bottega te avisa antes del vencimiento. Si no renuevas, el control remoto se pausa hasta que lo hagas.",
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
              "Los precios no incluyen impuestos. En el pago se añade el impuesto según tu país o región. Waffo Pancake procesa el pago y es el vendedor oficial (seller of record) de la transacción; también envía el recibo.",
          },
          {
            question: "¿Puedo pedir un reembolso?",
            answer:
              "No. No hay reembolsos después de la compra, salvo cuando la ley lo exija. Usa primero la prueba gratuita para decidir.",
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
