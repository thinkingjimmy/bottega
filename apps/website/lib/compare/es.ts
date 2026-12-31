/**
 * [INPUT]: Uses the English compare baseline and CompareCatalog parity type
 * [OUTPUT]: Exports the Spanish comparison directory, product comparisons and T3 Code letter
 * [POS]: Spanish translation for /es/compare/ and /es/compare/[slug]/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CompareCatalog } from "./types.ts";

export const compareEs = {
  hub: {
    metaTitle: "Comparar Bottega vs T3 Code, Codex, Claude y Cursor",
    metaDescription:
      "Comparativas honestas de Bottega frente a T3 Code, Codex App, Claude Desktop y Cursor: soporte multi-Agente, editores visuales, Base local y cero telemetría.",
    title: "Cómo se compara Bottega",
    introduction:
      "Cada herramienta hace concesiones distintas. Aquí tienes una visión honesta de dónde destaca Bottega y cuándo otra opción puede encajarte mejor.",
    readComparison: "Ver comparativa",
    nextComparison: "Mostrar la siguiente comparativa",
  },
  ui: {
    allComparisons: "Todas las comparativas",
    updated: "Actualizado el 2026-12-31",
    methodology: "Basado en documentación pública y en las funciones disponibles hoy en Bottega.",
    sectionSummary: "Resumen rápido",
    sectionMatrix: "Comparativa de funciones",
    sectionDifferences: "Diferencias clave",
    chooseBottega: "Elige Bottega si",
    chooseOther: "Elige {name} si",
    dimension: "Capacidad",
    bottega: "Bottega",
    versus: "vs",
  },
  pages: {
    "t3-code": {
      competitor: "T3 Code",
      navLabel: "vs T3 Code",
      metaTitle: "Bottega vs T3 Code: Datos locales, editores y privacidad",
      metaDescription:
        "¿Buscas una alternativa a T3 Code? Compara Bottega vs T3 Code en editores visuales (Canvas, Docs, Diapositivas, Hojas), Base local, privacidad y telemetría.",
      cardSummary:
        "Bottega parte de la base abierta de T3 Code y añade editores visuales, Base local compartida y cero telemetría.",
      shortSummary: "Código, diferencias y vista previa de Markdown",
      title: "Bottega vs T3 Code",
      deck: "Bottega es una bifurcación independiente de T3 Code con editores visuales y datos locales compartidos, sin telemetría.",
      letter: {
        greeting: "A Theo, Julius y todas las personas que hacen posible T3 Code,",
        body: "Gracias por abrir el código de T3 Code. Creé Bottega para que quienes no programan también puedan usar las herramientas que utilizo a diario. Sin ustedes no lo habría conseguido.",
        closing: "Con gratitud,",
      },
      chooseBottega: [
        "Quieres cero telemetría: el código de analítica, trazas e informes de fallos está eliminado, no solo desactivado.",
        "Quieres Canvas, Docs, Diapositivas, Hojas y Base junto al Chat, más allá del código y los diffs.",
        "Quieres datos estructurados en Base guardados en disco y compartidos entre distintos Agentes.",
      ],
      chooseOther: [
        "Quieres las novedades de T3 Code el mismo día que salen (Bottega sincroniza el motor con un ligero margen).",
        "Solo trabajas editando repositorios de código y prefieres una interfaz enfocada únicamente en código y diffs.",
        "Prefieres usar directamente la distribución oficial del equipo de T3.",
      ],
      matrix: [
        {
          label: "Base compartida",
          bottega: "Fork del motor de orquestación y proveedores de T3 Code",
          other: "Proyecto upstream original",
        },
        {
          label: "CLI multi-Agente",
          bottega: "Codex, Claude Code, Kimi, OpenCode, ACP y más",
          other: "Codex, Claude Code, Cursor, OpenCode y más",
        },
        {
          label: "Diseño y experiencia",
          bottega: "Para el uso diario, con los ajustes del modelo en una sola columna",
          other: "Para desarrolladores, con los ajustes del modelo repartidos en varias columnas",
          designNote: "Comparar los selectores de modelos en los detalles de diseño",
        },
        {
          label: "Editores visuales junto al Chat",
          bottega: "Canvas, Docs, Diapositivas y Hojas integrados (Open Artifact)",
          other: "Código, diffs y vista previa Markdown",
        },
        {
          label: "Datos estructurados locales (Base)",
          bottega: "Base integrada con 6 vistas compartida entre Agentes",
          other: "No integrada",
        },
        {
          label: "Telemetría y analítica",
          bottega: "Cero código de seguimiento (eliminado en escritorio, web y móvil)",
          other: "Incluye analítica de producto, trazas de conexión e informes móviles",
          guide: {
            path: "/blog/disable-t3-code-telemetry/",
            label: "Leer la guía sobre telemetría de T3 Code y el fork sin rastreo",
          },
        },
        {
          label: "Velocidad de novedades upstream",
          bottega: "Sincroniza mejoras del motor T3 de forma regular",
          other: "Primero en recibir novedades de T3 Code",
        },
        {
          label: "Licencia",
          bottega: "Núcleo MIT; los editores incluidos conservan sus licencias",
          other: "Código abierto (MIT)",
        },
      ],
      differences: [
        {
          heading: "Cero telemetría eliminando el código, no con un interruptor",
          body: "La privacidad es una línea firme en Bottega. La analítica, las trazas de conexión y los informes móviles se eliminaron del código del producto y están vigilados por pruebas automáticas.",
        },
        {
          heading: "Más allá del código y los diffs",
          body: "T3 Code destaca en el trabajo sobre repositorios. Bottega mantiene ese motor y suma editores visuales (Canvas, Docs, Diapositivas, Hojas) junto con Base, una base local que cualquier Agente puede consultar.",
        },
        {
          heading: "Honestidad sobre el ritmo de lanzamientos",
          body: "Al mantener su propia interfaz, editores y garantías de privacidad sobre el motor de T3 Code, algunas novedades de código pueden llegar un poco después. Para flujos solo de código, T3 Code sigue siendo excelente.",
        },
      ],
    },
    "codex-app": {
      competitor: "Codex App",
      navLabel: "vs Codex App",
      metaTitle: "Bottega vs Codex App: Espacio local multi-agente",
      metaDescription:
        "¿Comparas Bottega con Codex App de OpenAI? Ejecuta la CLI oficial de Codex junto a Claude Code, Kimi Code y OpenCode, con Base local, Canvas y cero telemetría.",
      cardSummary:
        "Usa la CLI oficial de Codex con tu plan de OpenAI y cambia a Claude Code, Kimi u OpenCode sin salir de tu espacio de trabajo.",
      shortSummary: "Integración oficial de Codex de OpenAI",
      title: "Bottega vs Codex App",
      deck: "Codex App gira en torno al ecosistema Codex de OpenAI. Bottega te permite usar la CLI oficial de Codex con tu plan actual, junto a Claude Code, Kimi Code, OpenCode y editores visuales locales.",
      chooseBottega: [
        "Usas Codex junto con Claude Code, Kimi Code u OpenCode y quieres un solo espacio coherente.",
        "Quieres delegar entre Agentes en un mismo Chat: diseñar con Claude en Canvas, programar con Codex y revisar móvil con Kimi.",
        "Prefieres código abierto, datos locales en Base, editores Docs/Diapositivas/Hojas y cero telemetría.",
      ],
      chooseOther: [
        "Trabajas exclusivamente con Codex de OpenAI y nunca cambias a otros Agentes.",
        "Prefieres el cliente oficial de OpenAI y sus flujos integrados en la nube.",
        "No necesitas editores visuales (Canvas, Diapositivas, Hojas) ni una Base local.",
      ],
      matrix: [
        {
          label: "Soporte de Codex",
          bottega: "CLI oficial de Codex con tu cuenta, modelos y aprobaciones",
          other: "Integración oficial de OpenAI Codex",
        },
        {
          label: "Otros Agentes de IA",
          bottega: "Claude Code, Kimi Code, OpenCode, Cursor, Pi y ACP local",
          other: "Centrado en OpenAI Codex",
        },
        {
          label: "Relevo entre Agentes",
          bottega: "Asigna subtareas a distintos Agentes en un mismo Chat",
          other: "Ecosistema de un solo proveedor",
          guide: {
            path: "/blog/use-claude-code-and-codex-together/",
            label: "Leer cómo usar Claude Code y Codex juntos",
          },
        },
        {
          label: "Editores visuales junto al Chat",
          bottega: "Canvas, Docs, Diapositivas y Hojas integrados",
          other: "Centrado en código y diffs",
        },
        {
          label: "Datos estructurados locales",
          bottega: "Base integrada compartida entre Chats y Agentes",
          other: "No integrada",
        },
        {
          label: "Control remoto desde el móvil",
          bottega: "Bottega Connect en iOS y Android",
          other: "Opciones propias del proveedor",
        },
        {
          label: "Código abierto y telemetría",
          bottega: "Núcleo MIT, cero código de seguimiento",
          other: "Código cerrado",
        },
      ],
      differences: [
        {
          heading: "CLI oficial de Codex, sin atarte a un solo proveedor",
          body: "Bottega ejecuta la CLI oficial de Codex con tu sesión, modelos y reglas de aprobación. Cuando otro modelo encaja mejor para diseñar o revisar, cambias de Agente en la misma barra lateral.",
        },
        {
          heading: "Diseña, prueba y señala qué cambiar",
          body: "Además de diffs, Bottega coloca Canvas, simuladores iOS/Android y navegador integrado junto al Chat para hacer clic en un elemento y pedir cambios exactos a Codex.",
        },
        {
          heading: "Archivos locales, código abierto y cero seguimiento",
          body: "Tus Chats, carpetas de proyecto y tablas de Base se guardan como archivos locales en tu equipo, dentro de un núcleo MIT sin telemetría.",
        },
      ],
    },
    "claude-desktop": {
      competitor: "Claude Desktop",
      navLabel: "vs Claude Desktop",
      metaTitle: "Bottega vs Claude Desktop: Código y datos locales",
      metaDescription:
        "¿Buscas alternativa a Claude Desktop para programar en local? Compara Bottega vs Claude Desktop en multi-Agente, Base local, editores y privacidad.",
      cardSummary:
        "Usa tu suscripción local de Claude Code junto a Codex y OpenCode, con todos tus Chats y datos guardados en tu propia carpeta.",
      shortSummary: "Artifacts y chat",
      title: "Bottega vs Claude Desktop",
      deck: "Claude Desktop es la app oficial de Anthropic para Claude. Bottega está pensado para quienes quieren usar Claude Code junto a otros Agentes y guardar cada Chat, archivo y tabla de Base en su propio ordenador.",
      chooseBottega: [
        "Quieres usar Claude Code junto a Codex, Kimi Code y OpenCode en un mismo espacio.",
        "Quieres que Chats, adjuntos, documentos y tablas de Base sean archivos legibles en tu ordenador, no encerrados en una nube.",
        "Quieres controlar desde el móvil los Agentes que se ejecutan en tu ordenador, sin telemetría.",
      ],
      chooseOther: [
        "Solo usas Claude y prefieres la app oficial de Anthropic con historial en la nube.",
        "Depender de funciones alojadas por Anthropic sin instalar CLI locales.",
        "Buscas un asistente general en la nube en lugar de un espacio local orientado a proyectos.",
      ],
      matrix: [
        {
          label: "Soporte de Claude",
          bottega: "CLI local oficial de Claude Code con tu suscripción",
          other: "App oficial de Anthropic y Claude en la nube",
        },
        {
          label: "Otros Agentes de IA",
          bottega: "Codex, Kimi Code, OpenCode, Cursor, Pi y ACP local",
          other: "Solo Claude",
        },
        {
          label: "Dónde viven Chats y datos",
          bottega: "Archivos locales en tu carpeta; copia para respaldar",
          other: "Principalmente en la nube de Anthropic",
        },
        {
          label: "Editores visuales junto al Chat",
          bottega: "Canvas, Docs, Diapositivas, Hojas y Base local editables",
          other: "Vista previa de Artifacts en el chat",
        },
        {
          label: "Vista previa de apps y dispositivos",
          bottega: "Canvas, simuladores iOS/Android y navegador con notas",
          other: "No orientado a workspace de desarrollo",
          guide: {
            path: "/blog/claude-code-visual-ui-review/",
            label: "Leer la guía de revisión visual de UI y simuladores",
          },
        },
        {
          label: "Sincronización y control remoto",
          bottega: "Control remoto opcional desde el móvil, con Bottega Connect",
          other: "Sincronizado con tu cuenta de Anthropic",
        },
        {
          label: "Código abierto y telemetría",
          bottega: "Núcleo MIT, cero código de seguimiento",
          other: "Código cerrado",
        },
      ],
      differences: [
        {
          heading: "Tu trabajo se queda en tu carpeta, no en una sola nube",
          body: "En Bottega, Chats, documentos y tablas de Base viven en tu equipo. Si mañana pasas de Claude a Codex, tu historial y tus datos siguen contigo.",
        },
        {
          heading: "Pensado para crear apps, documentos y datos",
          body: "Bottega combina tu CLI local de Claude Code con pantallas editables en Canvas, Docs, Diapositivas, Hojas, Base y simuladores en la misma ventana.",
        },
        {
          heading: "Tu CLI oficial de Claude Code y tu plan, sin intermediarios",
          body: "Bottega ejecuta el Claude Code instalado en tu Mac. Puedes pasar tareas de un Agente a otro y controlarlos desde el teléfono.",
        },
      ],
    },
    cursor: {
      competitor: "Cursor",
      navLabel: "vs Cursor",
      metaTitle: "Bottega vs Cursor: Multi-agente sin suscripción extra",
      metaDescription:
        "¿Comparas Bottega con Cursor? Descubre en qué se diferencia un espacio open source con tus planes CLI de un IDE de código IA y cómo combinarlos.",
      cardSummary:
        "Cursor es un IDE de código con IA. Bottega es un espacio orientado a Agentes para dirigir varias CLI, editores visuales y datos locales — sin suscripción extra.",
      shortSummary: "Editor de código completo con IA",
      title: "Bottega vs Cursor",
      deck: "Cursor es un editor de código IA completo para escribir línea a línea. Bottega es un espacio orientado a Agentes para coordinar varias CLI en paralelo, editar resultados visuales y gestionar datos locales — muchos desarrolladores usan ambos.",
      chooseBottega: [
        "Quieres dirigir Codex, Claude Code, Kimi Code, OpenCode y Cursor Agent con los planes que ya pagas.",
        "Tu trabajo va más allá del código: quieres Canvas, Docs, Diapositivas, Hojas y Base local junto al Chat.",
        "Buscas un espacio de código abierto y sin telemetría que puedas controlar desde el móvil.",
      ],
      chooseOther: [
        "Quieres un IDE completo basado en VS Code con autocompletado Tab, depurador y extensiones.",
        "Prefieres una sola suscripción integrada en el editor en lugar de gestionar varias CLI.",
        "Pasas la mayor parte del día editando archivos de código manualmente.",
      ],
      matrix: [
        {
          label: "Categoría",
          bottega: "Espacio de trabajo orientado a Agentes (compatible con cualquier IDE)",
          other: "Editor de código IA / IDE completo (fork de VS Code)",
        },
        {
          label: "Precios y suscripciones",
          bottega: "App gratuita; usa tus cuentas de Agente o claves de API",
          other: "Planes de suscripción de Cursor y cobro por uso",
        },
        {
          label: "Edición en línea y Tab",
          bottega: "Enfocado en delegación a Agentes, diffs y revisión visual",
          other: "Autocompletado Tab y edición en línea líderes",
        },
        {
          label: "CLI multi-Agente",
          bottega: "Codex, Claude Code, Kimi, OpenCode, Cursor y ACP",
          other: "Agente y enrutador integrados en Cursor",
          guide: {
            path: "/blog/open-source-gui-claude-code-codex/",
            label: "Leer la guía de la interfaz de escritorio open source",
          },
        },
        {
          label: "Docs, Diapositivas, Hojas y Base",
          bottega: "Editores visuales y Base local estructurada integrados",
          other: "Enfocado en edición de código",
        },
        {
          label: "Control remoto móvil",
          bottega: "Bottega Connect en iOS y Android",
          other: "IDE de escritorio + agentes web en segundo plano",
        },
        {
          label: "Código abierto y telemetría",
          bottega: "Núcleo MIT, cero código de seguimiento",
          other: "Código cerrado",
        },
      ],
      differences: [
        {
          heading: "Compañero de tu IDE, no un reemplazo obligatorio",
          body: "No tienes que dejar Cursor para usar Bottega. Mantén Cursor para editar código a mano y usar Tab, y usa Bottega para coordinar varios Agentes sobre tus carpetas locales.",
        },
        {
          heading: "Sin recargos sobre tus suscripciones de IA",
          body: "Bottega es gratis y se conecta directamente a la CLI oficial de cada Agente con tu plan actual.",
        },
        {
          heading: "Hecho para revisión visual y entregables fuera del código",
          body: "Cuando un Agente diseña pantallas, redacta una especificación, crea una presentación o guarda registros en Base, Bottega te deja editarlo junto al Chat.",
        },
      ],
    },
  },
} satisfies CompareCatalog;
