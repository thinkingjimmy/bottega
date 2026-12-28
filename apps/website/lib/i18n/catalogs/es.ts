/**
 * [INPUT]: Uses the English baseline and CatalogShape parity type
 * [OUTPUT]: Exports the complete Spanish website catalog, including interactive design comparisons
 * [POS]: Spanish translation of every visitor-visible website string
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CatalogShape } from "../catalog-shape.ts";
import type { en } from "./en.ts";

export const es = {
  meta: {
    siteTitle: "Bottega — Espacio de trabajo para agentes de IA",
    siteDescription:
      "Usa Codex, Claude Code, Kimi Code y OpenCode en un solo espacio de escritorio. Conserva tus suscripciones, crea apps y guarda tus datos en local.",
    socialImageAlt:
      "Bottega, un espacio de trabajo de escritorio para Codex, Claude Code, Kimi Code y OpenCode",
  },
  language: { label: "Idioma", selected: "Seleccionado" },
  theme: {
    toggle: "Tema actual {current}. Cambiar a {next}.",
    auto: "sistema ({system})",
    light: "claro",
    dark: "oscuro",
  },
  nav: {
    menu: "Menú del sitio",
    features: "Funciones",
    pricing: "Precios",
    designNotes: "Detalles de diseño",
    designNotesCopy: "Mira de cerca los controles que usas a diario.",
    compare: "¿En qué se diferencia Bottega?",
    artwork: {
      ask: "Pregunta algo",
      effort: "Esfuerzo",
      high: "Alto",
      speed: "Velocidad",
      fast: "Rápido",
    },
    blog: "Blog",
    changelog: "Novedades",
  },
  designNotes: {
    metaDescription:
      "Compara Bottega y T3 Code al elegir modelos, usar el stash y ver imágenes, y Bottega y Codex al buscar mensajes en conversaciones largas.",
    introduction:
      "Comparativas cara a cara que muestran las decisiones detrás de cada detalle de Bottega.",
    hero: {
      line1Before: "Los detalles",
      line1After: "de cada día",
      line2Before: "diseñados",
      line2After: "para sentirse bien",
      sliderLabel: "Cambiar el nivel de razonamiento",
      coversLabel: "Desplegar o apilar las dos portadas",
      filterLabel: "Filtrar los detalles por área",
      scrollLeft: "Ver categorías anteriores",
      scrollRight: "Ver más categorías",
      cards: {
        effort: "Razonamiento",
        high: "Alto",
        shortQuestion: "¿Qué portada?",
        shortFollowup: "Título arriba",
      },
    },
    categories: {
      all: "Todo",
      composer: "Entrada y controles",
      reading: "Hilos y lectura",
    },
    modelPicker: {
      title: "Tres ajustes en una sola columna",
      rationale:
        "En T3 Code, miro a la derecha para ajustar el razonamiento y vuelvo a la izquierda para elegir la velocidad. En Bottega, puse el modelo, el razonamiento y la velocidad en una columna para recorrerla de arriba abajo.",
      motion:
        "El control deslizante cambia de color al ajustar el esfuerzo de razonamiento. Con la opción rápida, unas líneas de luz recorren la barra. Con la ultrarrápida, la luz también se acelera.",
      description:
        "La línea blanca muestra el recorrido de la mirada. En T3 Code va en zigzag. En Bottega baja del proveedor al modelo, al esfuerzo de razonamiento y a la velocidad.",
    },
    promptStash: {
      title: "El botón de stash, dentro del cuadro de mensaje",
      intro:
        "Me gusta mucho la función de stash. Si voy por la mitad de un prompt y quiero preguntar otra cosa antes, pulso ⌘S (Ctrl+S en Windows y Linux) para apartar el borrador y vaciar el cuadro. Después hago clic en Stash, o vuelvo a pulsar ⌘S con el cuadro vacío, para recuperarlo.",
      rationale:
        "Pero el diseño de T3 Code no me convencía: la pestaña que sobresale por encima del cuadro llama demasiado la atención y distrae al escribir. Pensándolo por pertenencia de los datos, los borradores guardados son parte del propio cuadro de mensaje, así que metí el botón de Stash dentro. Y para molestar aún menos, desaparece en cuanto empiezo a escribir.",
      caption:
        "Abre Stash o escribe en ambos cuadros para comparar. En T3 Code la pestaña sigue arriba; en Bottega el botón vive dentro y se oculta al escribir. Pulsa ⌘S (Ctrl+S en Windows y Linux) para guardar lo que escribas.",
      demo: {
        placeholder: "Pregunta lo que quieras…",
        t3InputLabel: "Cuadro de mensaje de T3 Code",
        bottegaInputLabel: "Cuadro de mensaje de Bottega",
        stash: "Stash",
        openStash: "Prompts en el stash: {count}. Abrir stash.",
        closeStash: "Cerrar stash",
        stashedPrompts: "Prompts en el stash",
        restorePrompt: "Restaurar prompt del stash: {prompt}",
        deletePrompt: "Eliminar el prompt del stash",
        sendPrompt: "Enviar",
        reset: "Restablecer",
        justNow: "ahora",
        samples: [
          {
            text: "Redactar el registro de cambios de esta semana sobre los atajos",
            time: "hace 3 min",
          },
          {
            text: "Comprobar si la barra inferior móvil aprieta los botones en pantallas estrechas",
            time: "hace 18 min",
          },
        ],
      },
    },
    imageStack: {
      title: "Dos imágenes en un mensaje",
      rationale:
        "T3 Code muestra las dos portadas una al lado de la otra y recorta parte del compás. En Bottega las apilé para ver la primera entera justo encima de mi pregunta.",
      caption:
        "Pulsa la primera portada. T3 Code abre la vista previa. Bottega despliega las dos para que elijas cuál ampliar.",
      demo: {
        question: "¿Qué portada elegirías para el artículo?",
        tools: "Instrumentos de dibujo y compás",
        paper: "Papel, pincel y tintero",
        expand: "Expandir 2",
        collapse: "Contraer",
        expandImages: "Expandir 2 imágenes",
        collapseImages: "Contraer imágenes",
        preview: "Vista previa de «{image}»",
        close: "Cerrar vista previa",
        previous: "Imagen anterior",
        next: "Imagen siguiente",
      },
    },
    threadDirectory: {
      title: "Después de ocho días de chat, ¿dónde está mi pregunta del miércoles?",
      rationale:
        "Recuerdo que elegí la portada el miércoles, pero no en qué turno. En Codex, cada turno añade una raya al índice. En Bottega, cada día anterior ocupa una sola raya y las preguntas de hoy conservan una cada una.",
      caption:
        "Pasa el cursor sobre una raya para ver las preguntas y haz clic en una para volver a ese turno.",
      touchCaption: "Toca una raya y luego una pregunta para volver a ese turno.",
      demo: {
        marks: "{count} rayas",
        turns: "{count} turnos",
        today: "Hoy",
        back: "Volver al índice",
      },
      messages: {
        illustrate: [
          "Dibuja dos portadas para el artículo",
          "Una lleva un compás y una regla. La otra, papel y un pincel.",
        ],
        background: [
          "Usa un fondo marfil en ambas",
          "Las dos ilustraciones tienen ahora un fondo blanco cálido.",
        ],
        compass: [
          "Mueve el compás a la izquierda",
          "Lo acerqué al centro para dejar más espacio a la derecha.",
        ],
        simplify: ["Simplifica la segunda", "Solo dejé el papel, el pincel y el tintero."],
        landscape: ["Exporta ambas en horizontal", "Las dos imágenes están en formato 16∶9."],
        compare: [
          "Pon las dos imágenes juntas",
          "A la izquierda están los instrumentos de dibujo y a la derecha el papel y el pincel.",
        ],
        thumbnail: [
          "¿Cuál se ve mejor en pequeño?",
          "La segunda. El papel blanco destaca sobre la mesa negra.",
        ],
        coverAnswer: "La primera. El compás y la regla me recuerdan al trabajo a mano.",
        title: [
          "El título, arriba a la izquierda",
          "En ese espacio cabe el título en una sola línea.",
        ],
        choice: [
          "La primera, sin texto",
          "Dejé el compás y la regla en la portada y puse el título fuera de la imagen.",
        ],
        mobile: [
          "Muéstrame otra vez la versión móvil",
          "Se ve la portada completa y el título cabe en una línea.",
        ],
        share: [
          "Usa la misma imagen al compartir",
          "La vista previa del enlace ya usa la misma portada del artículo.",
        ],
        publish: [
          "Pon el artículo en la página de inicio",
          "El artículo aparece primero, con la portada que elegimos el miércoles.",
        ],
      },
    },
    controls: {
      play: "Reproducir la comparación",
      pause: "Pausar la comparación",
      resume: "Continuar la comparación",
      replay: "Repetir",
    },
    teaser: {
      topic: "Escritorio · Selección de modelo",
      title: "¿Por qué pasé de tres columnas a una?",
      description:
        "Compara ambas interfaces y descubre cómo reorganicé la lista de modelos, el esfuerzo de razonamiento y la velocidad de respuesta.",
      link: "Ver los detalles de diseño",
    },
  },
  download: {
    short: "Descargar",
    viewRelease: "Ver versión",
    releaseNotes: "Notas de versión e instalación",
    action: {
      mac: "Descargar para macOS",
      windows: "Descargar para Windows",
      linux: "Descargar para Linux",
    },
    menuLabel: "Elegir plataforma",
    platforms: {
      mac: "Mac — Apple Silicon",
      windows: "Windows — x64",
      linux: "Linux — AppImage",
    },
  },
  downloadSection: {
    title: "Empieza con los Agentes que ya usas.",
    description:
      "Descarga gratuita para Mac con chip de Apple. Conserva tus suscripciones y archivos locales, sin telemetría.",
    note: "Núcleo MIT · Mac Apple Silicon · Cero telemetría",
    github: "Ver en GitHub",
  },
  footer: {
    navigation: "Navegación del pie de página",
    tagline: "Un solo espacio local para tus Agentes de IA, tus datos y tus editores visuales.",
    contact: "Soporte y contacto",
    groups: {
      product: "Producto",
      compare: "Comparar",
      resources: "Recursos",
    },
    links: {
      pricing: "Precios",
      compare: "Todas las comparativas",
      blog: "Blog",
      designNotes: "Detalles de diseño",
      changelog: "Novedades",
      privacy: "Privacidad",
      terms: "Términos",
      thanks: "Agradecimientos",
      github: "GitHub",
      issues: "Issues",
      download: "Descargar",
    },
  },
  common: { readMore: "Más información" },
  home: {
    hero: {
      title: ["No necesitas saber programar", "para crear grandes productos."],
      codeWord: "programar",
      line2Split: ["para crear", "grandes productos."],
      description:
        "Usa los Agentes de IA a los que ya estás suscrito. Tú te enfocas en las pantallas reales y la experiencia; la IA escribe el código.",
      designDetailsCta: "Explorar detalles",
      codeWidgetLabel: "Cambiar la tarjeta de código entre sintaxis y terminal",
      duoWidgetLabel: "Cambiar la vista previa entre Todo en uno y En cualquier lugar",
      phoneTime: "9:36",
      chatChip: "En cualquier lugar",
      artifactChip: "Todo en uno",
    },
    workflow: {
      title: ["Planifica, diseña y valida.", "Todo en un mismo lugar."],
      highlightPhrase: "un mismo lugar.",
      vesselWidgetLabel: "Avanzar a la siguiente etapa del flujo",
      lede: "Deja de saltar entre documentos, herramientas de diseño, simuladores, issues y PRs. Tus especificaciones, pantallas, capturas, revisiones de código y datos viven juntos para que la IA mantenga todo el contexto sin perder el hilo.",
      featureCta: "Explorar All-in-one",
      showcase: {
        ariaLabel: "Seis etapas de desarrollo de producto",
        steps: {
          docs: {
            title: "Escribir especificaciones",
            description:
              "Redacta requisitos y reglas de campos junto al Chat. Subraya cualquier línea para ajustarla; todo queda en el proyecto para la IA.",
            chatTitle: "Spec sin conexión v1.2",
            ask: "Toma las notas de prueba de la semana pasada y redacta la spec de descarga sin conexión con reglas de respaldo y límites.",
            trace1: "Leído el backlog de Project Base (3 notas)",
            trace2: "Spec de producto Weekend Atlas v1.2 creada",
            artifact: "Spec de producto v1.2",
            reply:
              "Spec lista con las reglas sin conexión y la tabla de límites. Cuando quieras pasamos al diseño.",
          },
          canvas: {
            title: "Diseñar pantallas y flujos",
            description:
              "La IA lee tu spec y dibuja las pantallas clave en Canvas. Haz clic en cualquier punto para dejar comentarios antes de programar.",
            chatTitle: "Diseño de la app móvil",
            ask: "Sigue la spec v1.2 y coloca Explore, Trail y Saved en Canvas.",
            trace1: "Leídas las reglas offline de prd-v1.2.md",
            trace2: "Generadas 3 pantallas en Canvas",
            artifact: "Weekend Atlas · App screens",
            reply:
              "Las tres pantallas están en Canvas con el estado sin conexión en Saved. Deja una nota donde quieras ajustar.",
          },
          device: {
            title: "Vista previa en iPhone",
            description:
              "Un simulador de iPhone corre en vivo junto al Chat. Prueba gestos apenas compila y pide a la IA corregir detalles al instante.",
            chatTitle: "Vista previa iPhone 18 Pro",
            ask: "Ejecuta las tres pantallas de Canvas en iPhone 18 Pro para probar el guardado sin conexión y la hoja inferior.",
            trace1: "Leído prd-v1.2.md y los 3 tableros de Canvas",
            trace2: "Iniciado iPhone 18 Pro · iOS 26",
            artifact: "iPhone 18 Pro · iOS 26",
            reply:
              "Ya corre en iPhone 18 Pro. También corregí el solape de la hoja inferior para que pruebes los gestos ahora mismo.",
          },
          review: {
            title: "Validar antes de lanzar",
            description:
              "Ejecuta /review-ui antes de publicar para recorrer el flujo principal, reintentos sin red y estados vacíos en un mapa claro y oscuro.",
            chatTitle: "Validación Weekend Atlas",
            ask: "/review-ui Recorre el flujo principal, el reintento sin red y Saved vacío según la spec y genera el mapa.",
            trace1: "Leída la lista de salida en prd-v1.2.md",
            trace2: "Capturadas 5 pantallas iOS en claro y oscuro",
            artifact: "Weekend Atlas · UI Review",
            reply:
              "Verifiqué 3 pantallas principales y 2 estados límite en modo claro y oscuro, separando lo pendiente.",
          },
          data: {
            title: "Presentaciones y datos",
            description:
              "Guarda notas y estado en tablas locales de Base que cualquier Agente puede leer, y arma presentaciones en minutos.",
          },
          pr: {
            title: "Issues y revisión de PR",
            description:
              "Abre un hilo directo desde un Issue, sigue el estado de CI y comentarios en el Chat y fusiona el PR cuando todo pase.",
            chatTitle: "Resolver #148 aviso móvil",
            ask: "Añade la confirmación en datos móviles sobre 30 MB del Issue #148 y abre el PR.",
            trace1: "Leído Issue #148 de GitHub y vinculado al hilo",
            trace2: "Subido feat/offline-prompt y abierto PR #242",
            reply:
              "PR #242 abierto. Todos los checks de CI pasan y quedan 2 comentarios por atender:",
          },
        },
        docsPanel: {
          docName: "Weekend Atlas v1.2 · Spec",
          tabLabel: "Pestaña 1",
          editing: "Editando",
          youAvatar: "T",
          heading: "Descarga sin conexión y respaldo",
          intro:
            "Antes de salir, el usuario guarda mapas, elevación y fotos en el teléfono. Sin señal, el detalle muestra la caché local con un aviso para reintentar en lugar de una pantalla en blanco.",
          fieldsHeading: "Límites clave",
          colField: "Campo",
          colType: "Tipo",
          colNote: "Regla",
          row1Note: "Límite inicial de 5 rutas guardadas",
          row2Note: "Confirmar en datos móviles si pasa de 30 MB",
          checklistHeading: "Revisión antes de lanzar",
          checks: [
            "En modo avión, la elevación y las fotos guardadas abren sin fallos.",
            "Cuando Saved está vacío, muestra un botón claro de vuelta a Explore.",
            "Descargas mayores a 30 MB piden confirmación en red móvil.",
          ],
        },
        reviewPanel: {
          subtitle: "Weekend Atlas · Revisión sin conexión",
          offlineBypass: "Sin señal · Caché local",
          exploreState: "Inicio · Rutas cercanas",
          trailState: "Detalle · Guardar offline",
          savedState: "Guardadas · Paquete offline",
          edgeOpen: "Abrir ruta",
          decisionLine1: "¿Con",
          decisionLine2: "señal?",
          edgeOnline: "En línea",
          edgeSave: "Guardar",
          branchesButton: "Casos límite",
        },
        dataPanel: {
          baseTitle: "Project Base · Backlog Weekend Atlas",
          localDb: "SQLite local",
          views: ["Tabla", "Tablero", "Gráfico", "Galería", "Mapa"],
          colItem: "Spec / Comentario",
          colStatus: "Estado",
          colBundle: "Paquete",
          colAgent: "Agente",
          rows: [
            { item: "Caché de rutas offline", status: "Validado", size: "14.2 MB" },
            { item: "Aviso móvil de 30 MB", status: "En curso", size: "32.8 MB" },
            { item: "Guía en Saved vacío", status: "Validado", size: "—" },
            { item: "Respaldo de elevación", status: "Validado", size: "8.6 MB" },
            { item: "Límite de 5 rutas", status: "Revisar", size: "64.0 MB" },
          ],
          summaryLeft: "12 ítems · 9 validados · Compartido entre Agentes",
          summaryRight: "Total 119.6 MB",
          chartTitle: "Base · Vista gráfico",
          chartVerified: "Validados",
          chartBuilding: "En curso",
          chartPending: "Revisar",
          chartTrend: "Validaciones últimos 7 días",
          sheetTitle: "Cálculo paquetes.sheet",
          sheetColA: "A Ruta",
          sheetColB: "B Mosaicos",
          sheetColC: "C Peso",
          slidesTitle: "Weekend Atlas v1.2 · Presentación",
          addSlide: "+ Diapositiva",
          viewMenu: "Vista",
          slide1Thumb: "v1.2 offline",
          slide2Title: "Respaldo sin red",
          slide2Sub: "Caché y reintento",
          slide3Title: "Revisión de 5 estados",
          slide3Sub: "Pruebas claro/oscuro",
          slideBody:
            "Rutas que funcionan sin señal: specs, pantallas de Canvas y 5 capturas reales sincronizadas directo en la presentación.",
          slideMetrics: ["3 flujos", "2 estados límite", "0 bloqueos"],
        },
        prPanel: {
          filesChanged: "4 archivos",
          checksPassed: "Todos los checks pasaron",
          unresolvedReviews: "2 revisiones sin resolver",
          openDetails: "Abrir detalles",
          cardAction: "Atender revisiones",
          squashMerge: "Squash y fusionar",
          checkout: "Hacer checkout",
          updatedAgo: "actualizado hace 4 min",
          tabSummary: "Resumen",
          tabGuide: "Guía",
          tabCode: "Código",
          reviewersLabel: "Revisores",
          approved: "Aprobada",
          labelsLabel: "Etiquetas",
          descriptionLabel: "Descripción",
          description:
            "Muestra un aviso de confirmación antes de guardar paquetes mayores de 30 MB en datos móviles. Cierra {issue}.",
          commentsHeading: "Comentarios (2)",
          hiddenCount: "1 oculto",
          commentAgo: "hace 3 min",
          fixAction: "Corregir",
          addToChat: "Añadir al chat",
          commentBody:
            "Al volver de red móvil a Wi-Fi el estado de confirmación queda activo; reinícialo cuando cambie la conexión.",
        },
      },
      stages: {
        design: {
          title: "Diseñar",
          note: "Canvas",
          body: "Revisa diseños y flujos completos en Canvas, deja comentarios visuales y confirma antes de escribir código.",
        },
        preview: {
          title: "Probar en vivo",
          note: "Dispositivo y Navegador",
          body: "Ejecuta vistas previas en iOS, Android y web junto al Chat, y haz clic en cualquier elemento para pedir cambios.",
        },
        verify: {
          title: "Validar UI",
          note: "/review-ui",
          body: "Recorre automáticamente flujos reales y casos límite para generar un mapa UI Journey sin conexión y pruebas honestas.",
        },
        docs: {
          title: "Docs y slides",
          note: "Open Artifact",
          body: "Crea documentos, presentaciones y hojas de cálculo junto al Chat, y edítalos directamente en cualquier momento.",
        },
        base: {
          title: "Datos compartidos",
          note: "Base",
          body: "Guarda tablas locales estructuradas en Base para que cualquier Agente las reutilice sin empezar de cero.",
        },
      },
      build: {
        eyebrow: "Crear apps",
        title: "Diseña. Ejecuta. Señala qué cambiar.",
        body: "Diseña las pantallas en Canvas, ejecuta la app en un simulador junto al Chat y haz clic en cualquier elemento para pedir cambios.",
        cases: {
          canvas: {
            name: "Canvas",
            description: "Una mesa por pantalla",
          },
          device: {
            name: "Dispositivo",
            description: "Prueba en iOS y Android",
          },
          browser: {
            name: "Navegador",
            description: "Haz clic y deja una nota",
          },
        },
      },
      reviewUi: {
        eyebrow: "Review UI",
        title: "Recorre la app real. Valida en un mapa.",
        body: "Escribe {command} y tu Agente recorre el navegador o simulador real por la ruta principal y los casos límite, capturando modo claro/oscuro en un mapa UI Journey sin conexión con evidencia honesta.",
        themeSwitchLabel: "Apariencia del visor",
        themeLight: "Vista clara",
        themeDark: "Vista oscura",
        cases: {
          journey: {
            name: "Mapa del recorrido",
            description: "Capturas reales del flujo principal",
          },
          branch: {
            name: "Ramas límite",
            description: "Sin conexión, reintentos y vacíos",
          },
          evidence: {
            name: "Evidencia honesta",
            description: "Separa verificado de no probado",
          },
        },
      },
      docs: {
        eyebrow: "Documentos y datos",
        title: "No solo código. Docs, presentaciones y datos.",
        body: "Pide a cualquier Agente un documento, una presentación o una hoja de cálculo y edítalo junto al Chat. Base guarda los datos compartidos. Editores del equipo {project}.",
        formats: {
          docs: {
            name: "Documentos",
            description: "Notas y planes",
          },
          slides: {
            name: "Diapositivas",
            description: "Presentaciones",
          },
          sheets: {
            name: "Hojas de cálculo",
            description: "Tablas y seguimientos",
          },
          base: {
            name: "Base",
            description: "Datos compartidos",
          },
        },
      },
    },
    agents: {
      title: [
        "Da órdenes desde tu teléfono. Ejecuta en tu ordenador.",
        "Con los Agentes que ya pagas.",
      ],
      lede: "Inicia tareas, sigue el avance en directo y aprueba cambios desde tu teléfono. Cada Agente se ejecuta en local en tu ordenador con las suscripciones que ya pagas, y los archivos del proyecto permanecen siempre en tu equipo.",
      featureCta: "Explorar Control remoto",
      showcase: {
        ariaLabel: "Control remoto y capacidades multi-Agente",
        plansReelDescription:
          "Animación del espacio de trabajo de Bottega abriendo el selector de modelos del Composer, cambiando de Codex GPT-6.2-Sol a Claude Opus 5 en mitad de la conversación, haciendo zoom en la línea de cambio de modelo y la continuación del hilo antes de volver a la vista completa.",
        replayPlans: "Repetir el cambio de modelo",
        steps: {
          remote: {
            title: "Controla tu PC desde el móvil",
            description:
              "Envía tareas, revisa cambios en archivos y aprueba comandos locales aunque no estés en tu escritorio. Bottega Connect retransmite el tráfico sin almacenar de forma centralizada tus chats ni archivos.",
          },
          sync: {
            title: "Canvas y simuladores en el móvil",
            description:
              "Revisa y comenta tu Canvas de escritorio desde el móvil, o controla al tacto los simuladores de iOS y Android que corren en tu ordenador: cada acción se sincroniza al instante.",
            canvasHint: "Canvas · enfoque en pantalla y comentarios en vivo",
            deviceHint: "Simuladores · señal en directo y control táctil",
          },
          plans: {
            title: "Conserva tus planes de Agente",
            description:
              "Conéctate directamente a las CLI oficiales de Codex, Claude Code, Kimi Code, OpenCode o ACP que ya tienes activas en tu ordenador, sin pagar suscripciones duplicadas.",
            blogLink: "Por qué mantengo varios planes de IA",
          },
          handoff: {
            title: "Relevo multi-Agente",
            description:
              "Claude diseña en Canvas, pasa la implementación a Codex y la revisión móvil a Kimi. Todo vuelve al mismo Chat.",
          },
        },
        bridgePanel: {
          threadTitle: "Rutas sin conexión",
          prompt: "Añade el aviso sin conexión y ejecuta las pruebas en mi Mac.",
          phoneIntro: "Listo para editar el aviso y ejecutar las pruebas locales sin conexión.",
          approvalEyebrow: "Aprobación necesaria",
          approvalHeading: "Ejecutar comando",
          commandLabel: "Comando",
          allowOnce: "Permitir una vez",
          allowed: "✓ Permitido",
          allowSession: "Permitir esta sesión",
          decline: "Rechazar",
          desktopApprovalTitle: "Aprobación de comando",
          approve: "Aprobar",
          phoneRunning: "Ejecutando pnpm test:offline…",
          desktopRunning: "Ejecutando en local en MacBook Pro…",
          workedFor: "Trabajó 1 min 18 s",
          edited: "Editado",
          ran: "Ejecutado",
          testsPassed: "14 aprobadas",
          phoneReply:
            "Se añadió el aviso sin conexión con desnivel en caché. Las 14 pruebas sin conexión pasaron en tu Mac.",
          desktopReply:
            "Se añadió el aviso sin conexión con desnivel en caché y barra de reintento. Las 14 pruebas sin conexión pasaron en local en tu Mac.",
        },
        syncPanel: {
          canvasTab: "Revisión de Canvas",
          deviceTab: "Control de simulador",
          mobileBoard2: "Trail · 2 / 3",
          mobileBoard3: "Saved · 3 / 3",
          commentTitle: "Nota #1",
          commentSynced: "Sincronizada en Mac",
          commentText: "Añadir aviso de reintento sin conexión arriba",
          pcCommentSource: "Nota Canvas móvil · Saved",
        },
        bento: {
          remoteTitle: "Controla tu ordenador desde el móvil.",
          remoteDescription:
            "Aprueba ejecuciones, revisa Canvas y toca simuladores en vivo lejos de tu escritorio. Bottega Connect retransmite el tráfico sin almacenar tus chats ni archivos.",
          scenesAriaLabel: "Escenas de control remoto",
          scenes: {
            approval: {
              title: "Aprobar comandos",
              description: "Permitir ejecuciones y ver cambios en tu Mac",
            },
            canvas: {
              title: "Revisión de Canvas",
              description: "Dejar notas en tus pantallas desde el móvil",
            },
            device: {
              title: "Control de simulador",
              description: "Manejar simuladores iOS y Android en vivo",
            },
          },
          plansSubtitle:
            "Usa las suscripciones de IA que ya pagas: conéctalas directamente sin pagar dos veces.",
          plansGridLabel: "16 planes de IA compatibles",
        },
      },
    },
    trust: {
      title: ["Código abierto.", "Archivos locales.", "Cero telemetría."],
      lede: "El código propio de Bottega tiene licencia MIT, sin analítica, seguimiento ni envío de fallos. Cada Agente inicia sesión directamente con tu propia cuenta.",
      github: "Ver en GitHub",
      points: [
        {
          title: "Núcleo con licencia MIT.",
          body: "Inspecciona cada archivo, verifica las dependencias o haz fork y compila tu propia versión de escritorio.",
        },
        {
          title: "Tu carpeta local.",
          body: "Chats, Proyectos, Base, Apps y Skills se guardan como archivos legibles en tu ordenador.",
        },
        {
          title: "Cero telemetría.",
          body: "Sin analítica, seguimiento ni informes de fallos. Los registros permanecen locales salvo que los exportes.",
        },
      ],
      showcase: {
        ariaLabel: "Verificación de código abierto y cero telemetría",
        cardTitle: "Auditar y compilar el código",
        copyCommands: "Copiar comandos",
        copied: "Copiado",
        steps: {
          source: {
            title: "Código abierto, cero telemetría",
            description:
              "El código propio de Bottega tiene licencia MIT y cero seguimiento: tu uso nunca llega a nuestros servidores y los registros se quedan en tu equipo salvo que los exportes tú mismo. Audita el código o compílalo por tu cuenta.",
            note: "Los editores incluidos (Canvas, Slides y Design System) conservan sus licencias; revísalas antes de distribuirlo o alojarlo comercialmente.",
          },
          relay: {
            title: "Connect solo reenvía",
            description:
              "Al controlar tu ordenador desde el móvil con Bottega Connect, el tráfico entre tus dispositivos pasa por un túnel en tiempo real sin almacenar de forma centralizada tus chats ni archivos. Desactívalo cuando quieras para trabajar solo en local.",
          },
        },
        terminal: {
          cloned: "Bottega clonado en ./Bottega",
          installed: "Dependencias instaladas",
          noTracking: "Sin paquetes de analítica ni seguimiento",
        },
        relayPanel: {
          phoneTitle: "Tu móvil",
          phoneSub: "Enviar · Aprobar",
          relayTitle: "Túnel Connect",
          relayStatus: "Solo reenvío",
          relaySub: "Sin guardar chats ni archivos",
          computerTitle: "Tu ordenador",
          computerSub: "Ejecución y guardado local",
          caption:
            "Tus chats y archivos de proyecto se quedan en tu ordenador, sin almacenamiento centralizado.",
        },
      },
    },
    apps: {
      eyebrow: "Apps · Dock · Widgets",
      title: ["Crea Apps nativas de IA.", "Tenlas siempre a un clic."],
      lede: "Describe una App y Bottega la construye: los datos, la interfaz, los permisos. Fíjala en Bottega Dock, junto al resto de tu Mac, y deja que los widgets vigilen tus planes de IA mientras trabajas.",
      cells: [
        {
          title: "Apps",
          tag: "describir → construir → cambiar",
          body: "Di lo que necesitas y obtén una App que funciona, con sus propios datos e interfaz. Cámbiala de la misma manera: conversando.",
        },
        {
          title: "Bottega Dock",
          tag: "en lugar del Dock o a su lado",
          body: "Una barra en la parte inferior de la pantalla para tus Apps, el Finder, Descargas y la Papelera. El Dock del sistema siempre está a un clic.",
        },
        {
          title: "Widgets",
          tag: "en vivo · ocultables al compartir",
          body: "Los límites de IA y el uso de hoy, directamente en el Dock. Los anillos se vuelven naranjas cuando a un plan le queda poco.",
        },
      ],
      build: {
        eyebrow: "Apps",
        title: "Descríbela. Bottega la construye.",
        body: "Un entrenador de fitness con IA, un registro de gastos con IA o algo completamente tuyo. Bottega convierte la idea en una App que funciona, de los datos a la interfaz. Se incluyen cuatro Apps:",
      },
      dock: {
        eyebrow: "Dock",
        title: "Tus Apps, en un Dock propio.",
        body: "Bottega Dock es un plugin para Mac con chip de Apple y macOS 26.x o 27.x. Abre tus Apps de Bottega desde su propia barra. El modo de coexistencia conserva el Dock de macOS. La sustitución requiere una instalación verificada y tu confirmación final. La validación en un Mac físico con macOS 26, la sustitución con un paquete firmado, la recuperación tras cerrar sesión o reiniciar y los cambios de pantalla siguen siendo verificaciones independientes.",
        points: [
          "Un clic abre cualquier App de Bottega",
          "El modo de coexistencia conserva el Dock de macOS",
          "Finder, Descargas y apps de Mac al lado",
        ],
      },
      widgets: {
        eyebrow: "Widgets",
        title: "Widgets que creas tú.",
        body: "El Dock también tiene widgets, y los creas igual que las Apps: describe uno y tu Agente lo construye. Empieza con Límites de IA —lo que queda del plan de cada Agente— o pide uno que siga un presupuesto o los entrenamientos de la semana.",
        cases: [
          "Codex, Claude y Kimi, lado a lado",
          "Tokens y coste estimado de hoy",
          "El total del mes en Control de gastos",
          "Días seguidos, desde el Registro de entrenamiento",
        ],
      },
    },
    faq: {
      title: "Preguntas frecuentes",
      lede: "¿Tienes otra duda? El equipo de Bottega lee cada issue.",
      issues: "Preguntar en GitHub",
      items: [
        {
          question: "¿Bottega es gratis?",
          answer:
            "Sí. Usar Bottega en tu ordenador es gratis, y funciona con los planes de Agente que ya pagas. El código propio de Bottega tiene licencia MIT y los componentes incluidos conservan sus licencias. El control remoto desde tus otros dispositivos, mediante Bottega Connect, tiene una prueba gratuita de 7 días y después necesita un plan.",
          pricingLinkLabel: "Ver planes y precios",
        },
        {
          question: "¿Con qué Agentes funciona?",
          answer:
            "En Ajustes › Proveedores puedes añadir Codex, Claude Code, OpenCode, Cursor, Grok, Antigravity, Kiro, Pi, Muse Code y fx. También puedes añadir Kimi Code, Devin y más desde el ACP Registry, o conectar Agentes locales como Hermes Agent y DeepSeek Harness mediante ACP.",
        },
        {
          question: "¿Necesito claves de API o una suscripción nueva?",
          answer:
            "No. Usa tus cuentas o suscripciones actuales: según el Agente, solo tienes que iniciar sesión o introducir tu clave de API.",
        },
        {
          question: "¿Dónde se guardan mis datos?",
          answer:
            "En la carpeta que elijas en tu ordenador. Chats, adjuntos, Proyectos, Base, Apps y Skills se guardan como archivos legibles: basta con copiar la carpeta para hacer una copia de seguridad.",
        },
        {
          question: "¿Alguien puede leer mis Chats cuando uso el control remoto?",
          answer:
            "Bottega Connect protege tus Chats en tránsito. El proveedor del túnel puede acceder a su contenido al transmitirlos. Cuando llegue el cifrado de extremo a extremo, tu dispositivo cifrará los Chats antes de enviarlos. El proveedor del túnel solo verá datos cifrados.",
        },
        {
          question: "¿Qué plataformas son compatibles?",
          answer:
            "Bottega tiene instaladores de escritorio para Mac con chip de Apple, Windows (x64) y Linux (x64). Con el control remoto activado, también puedes usar Bottega en iOS y Android. Consulta las novedades para ver las notas de versión y actualización.",
        },
        {
          question: "¿Puedo publicar mi propia versión?",
          answer:
            "Sí. Haz fork del repositorio, personalízalo y compílalo en tres comandos. El código propio de Bottega tiene licencia MIT y los componentes incluidos conservan sus licencias. Los editores Canvas, Slides y Design System usan la BaoCut Community License: su redistribución comercial, integración en software comercial o alojamiento comercial requiere una licencia escrita de sus titulares.",
        },
      ],
    },
  },
  blog: {
    metaTitle: "Así desarrollo Bottega",
    metaDescription:
      "Te cuento cómo trabajo con agentes de programación, desde el primer boceto hasta la revisión final del código.",
    eyebrow: "Blog",
    title: "Así desarrollo Bottega",
    introduction:
      "Te cuento cómo trabajo con agentes de programación, desde el primer boceto hasta la revisión final del código.",
    readPost: "Leer artículo",
    leadSectionLabel: "Artículo destacado",
    morePostsLabel: "Más artículos",
    outlineLabel: "En este artículo",
    pinnedLabel: "Fijado",
    topicNavLabel: "Temas del blog",
    allTopics: "Todo",
    updatedLabel: "Actualizado el {date}",
    topics: {
      workflow: {
        label: "Flujo de trabajo",
        metaTitle: "Flujo de trabajo en Bottega — Desarrollo multi-agente",
        metaDescription:
          "Flujos prácticos con varios agentes en Bottega: desde especificaciones y verificación visual hasta revisiones cruzadas.",
        pageTitle: "Flujo de trabajo en Bottega — Página {page}",
        pageDescription:
          "Página {page} de {total} de Flujo de trabajo en Bottega — prácticas de desarrollo y revisión.",
      },
      philosophy: {
        label: "Producto y visión",
        metaTitle: "Producto y visión de Bottega — Filosofía local",
        metaDescription:
          "Por qué Bottega parte de T3 Code sin telemetría, por qué apostamos por el todo en uno y cómo planteamos el precio.",
        pageTitle: "Producto y visión de Bottega — Página {page}",
        pageDescription:
          "Página {page} de {total} de Producto y visión de Bottega — filosofía local, decisiones y precios.",
      },
    },
    authorCard: {
      eyebrow: "Escrito por",
      role: "Creador de Bottega",
      bio: "Construye un espacio de trabajo IA local con núcleo abierto y cero telemetría de producto.",
      githubLabel: "GitHub",
      xLabel: "@thinkingjimmy",
    },
    related: {
      heading: "Seguir leyendo",
      allPosts: "Todos los artículos",
    },
    pagination: {
      label: "Paginación del blog",
      previous: "Anterior",
      next: "Siguiente",
      pageIndicator: "Página {page} de {total}",
      pageLabel: "Página {page}",
      pageTitle: "Así desarrollo Bottega — Página {page}",
      pageDescription:
        "Página {page} de {total} — Te cuento cómo trabajo con agentes de programación, desde el primer boceto hasta la revisión final del código.",
    },
  },
  changelog: {
    metaTitle: "Novedades de Bottega — Versiones e hitos",
    metaDescription:
      "Hitos de producto de Bottega: cuándo alcanzó cada función su primera forma coherente.",
    eyebrow: "Novedades",
    title: "Lo que realmente se publicó.",
    introduction:
      "Hitos de producto, no iteraciones internas. Cada fecha indica cuándo una función alcanzó por primera vez una forma coherente y utilizable.",
  },
  privacy: {
    metaTitle: "Privacidad",
    metaDescription:
      "Bottega no recopila datos de uso. Qué se queda en tu ordenador, qué sale de él y por qué.",
    eyebrow: "Privacidad",
    title: "Tu trabajo sigue siendo tuyo.",
    introduction:
      "Bottega no recopila datos sobre cómo lo usas. El código que enviaría esos datos no está en el producto, así que no hay nada que desactivar.",
    updated: "Última actualización: 2026-12-26",
    sections: [
      {
        title: "Lo que no recopilamos",
        paragraphs: [
          "Bottega no tiene analítica de producto, informes de fallos ni seguimiento de uso, ni en el escritorio, ni en la web, ni en el teléfono.",
        ],
        items: [
          "Ningún registro de lo que haces, de las funciones que usas ni de los modelos que eliges.",
          "Ningún informe de fallos o errores.",
          "Ningún identificador de analítica: nada vincula lo que haces en la app contigo, tu cuenta, tu dispositivo o tu ordenador. Bottega Connect necesita identificadores de cuenta y de ordenador para funcionar; la sección Bottega Connect de abajo los enumera.",
        ],
      },
      {
        title: "Dónde se queda tu trabajo",
        paragraphs: [
          "Tus conversaciones, código, datos, documentos y Apps son archivos en tu propio ordenador, en tus carpetas de proyecto y en la carpeta de inicio de Bottega. Puedes abrirlos sin Bottega.",
        ],
        items: [
          "Los registros y el historial de uso son archivos locales. Bottega no los envía a ningún sitio.",
        ],
      },
      {
        title: "Lo que sale de tu ordenador",
        paragraphs: [
          "Algunas funciones necesitan la red. Cada solicitud de esta lista sirve a esa función y a nada más.",
        ],
        items: [
          "La IA que elegiste: tus mensajes y tu código van al proveedor del agente que instalaste y seleccionaste. Se aplican las condiciones de ese proveedor.",
          "Instaladores e inicio de sesión de agentes: cuando haces clic en Instalar para Claude Code, Codex o Antigravity CLI, Bottega ejecuta el instalador oficial de ese proveedor (claude.ai, chatgpt.com o antigravity.google) en el ordenador seleccionado. Cualquier código de inicio de sesión o clave API que introduzcas se envía a la CLI de ese ordenador a través de tu conexión activa (pasando por el relay de Bottega si usas Bottega Connect) y Bottega nunca lo guarda ni lo registra.",
          "Actualizaciones: la aplicación pregunta a GitHub por la última versión, con su propia versión y plataforma.",
          "Listas de modelos y precios: archivos públicos de los proveedores y de GitHub.",
          "Iconos de enlaces: para un enlace a un sitio web público, la aplicación pide el icono al servicio de iconos de Google, con el nombre de ese sitio. Las direcciones locales y privadas nunca se envían.",
          "Mercado oficial de plantillas: al abrir Espacio → Plantillas sin caché local, ver iconos o vistas previas aún no almacenados en caché, pulsar Actualizar, previsualizar, instalar o actualizar una plantilla oficial, o cuando un agente solicita instalar una plantilla en el chat (Bottega descarga el paquete desde GitHub para ejecutar la verificación de seguridad estática antes de mostrar la tarjeta de confirmación, incluso si luego la rechazas), Bottega obtiene archivos de plantilla de solo lectura desde GitHub (openartifactsai/open-artifacts-templates). El recuento de instalaciones está desactivado, nunca se contacta a open-artifacts.ai y tus materiales solo se envían al proveedor de IA que elijas al crear con una plantilla.",
          "Comentarios de los agentes: cuando pides a un agente que informe de un problema con Bottega, te muestra el informe en una tarjeta. Desde la tarjeta lo abres como una nueva issue de GitHub y lo envías tú, con tu cuenta de GitHub. El informe no contiene texto de los mensajes, y otras personas pueden leer la issue. Puedes desactivar esta función en Ajustes.",
          "Mapas: una vista de mapa en Base pide a OpenFreeMap la zona que está en pantalla.",
          "Exportación de trazas: solo a una dirección que tú mismo introduces en Ajustes.",
          "Política administrada: cuando un administrador despliega un archivo de política remota firmada, la aplicación obtiene ese documento por HTTPS al iniciar. No se envía ningún dato sobre el usuario.",
        ],
      },
      {
        title: "Analítica del sitio web",
        paragraphs: [
          "La promesa de cero telemetría cubre el producto Bottega en sí. El sitio web público de marketing (www.getbottega.app) utiliza Google Analytics para medir las visitas y el tráfico.",
        ],
        items: [
          "Google Analytics solo se ejecuta en las páginas públicas de marketing, nunca dentro de las aplicaciones de escritorio, web o móvil de Bottega.",
          "La página de retorno de inicio de sesión de escritorio (www.getbottega.app/auth/desktop/) omite Google Analytics para que los parámetros de retorno nunca lleguen a scripts de terceros.",
          "La página a la que te devuelve el pago (www.getbottega.app/purchase/done/) no carga Google Analytics ni envía referente, así que el identificador de compra de su dirección nunca llega a scripts de terceros.",
        ],
      },
      {
        title: "Bottega Connect",
        paragraphs: [
          "Bottega Connect es opcional. Permite que tu teléfono llegue a tu ordenador. Cuando inicias sesión, el servicio de inicio de sesión y el relay de Bottega guardan tu cuenta, los nombres de tus ordenadores y dispositivos, y los tokens de notificación. En escritorio, la aplicación también comprueba que la página estática de retorno www.getbottega.app/auth/desktop/ esté disponible (sin enviar datos de cuenta) para que tu navegador muestre una página de confirmación y devuelva la sesión de forma local.",
          "Tus dispositivos se conectan directamente cuando es posible o usan un túnel hasta tu ordenador. Los registros de funcionamiento del relay recogen las tasas de error y la duración de las solicitudes sin identificarte.",
          "Cuando cierras la sesión de un dispositivo, el relay guarda el identificador de tu cuenta, la huella de la clave del dispositivo, el identificador de la sesión, la versión de la revocación y la respuesta de cada ordenador afectado. Cuando un ordenador confirma el cierre de sesión, el relay lo quita de la lista de pendientes. Para impedir que se reactive la sesión, conserva los identificadores de cuenta y sesión, la huella de la clave y la versión hasta que elimines la cuenta. Cada ordenador comprueba cada 15 minutos si hay solicitudes pendientes y aplica las revocaciones en cuanto las recibe.",
          "Para evitar avisos repetidos, el relay sincroniza los avisos de inicio de sesión que has leído y los dispositivos que has confirmado. Guarda los identificadores de la cuenta, la clave del dispositivo, la sesión, el ordenador y el evento, junto con la hora del evento. Estos registros no contienen el texto del aviso, nombres de dispositivos ni direcciones IP. Los registros de lectura y confirmación caducan 30 días después del evento y se borran al eliminar la cuenta. La confirmación solo vale para esa sesión. Cada ordenador sigue controlando el acceso.",
          "Después de la prueba gratuita, el control remoto necesita un plan de Bottega Connect. Los planes los gestiona el servicio de facturación de Bottega, y los pagos los procesa Waffo Pancake. El servicio de facturación no registra ninguna actividad: solo indica cuántos de tus ordenadores pueden tener el control remoto activado.",
        ],
        items: [
          "Estado del plan: el relay de Bottega pregunta al servicio de facturación de Bottega por el estado de tu plan. Cada pregunta lleva el identificador de tu cuenta y, cuando se refiere a un ordenador, el identificador de ese ordenador en tu cuenta. Ninguna pregunta incluye el contenido de tu trabajo.",
          "Cuándo pregunta el relay: cuando inicias sesión, abres la página de Connect o vuelves a la app; cuando un ordenador arranca, inicia sesión, ocupa el lugar de otro ordenador o vuelve a pedir su túnel; a la hora que el relay indicó a un ordenador para su próxima comprobación; cuando el primer ordenador de tu cuenta activa el control remoto (esta pregunta lleva también la hora); cuando uno de tus dispositivos lista tus ordenadores o se conecta a uno de ellos; cuando un ordenador envía la actividad de los agentes a tus teléfonos; y aproximadamente cada cinco minutos, por cada cuenta que tiene un ordenador con la sesión iniciada. Las preguntas de cada cinco minutos solo llevan identificadores de cuenta.",
          "Cuando un ordenador comprueba su propio plan: un ordenador pregunta al relay por su plan en los momentos indicados arriba, y también cuando el relay le avisa de que lo compruebe, cuando pierde su conexión con la red del relay y cuando ejecutas «bottega connect status» en él. Cada solicitud lleva los mismos dos identificadores y nada más. Si una solicitud no recibe respuesta, el ordenador vuelve a preguntar un minuto después.",
          "Compra: cuando haces clic en Comprar y pagas en el navegador, el servicio de facturación y Waffo Pancake reciben el identificador de tu cuenta, tu correo electrónico, el plan elegido, tu idioma, los identificadores del ordenador desde el que compras y del que has elegido conservar, y la versión de tu plan que la app vio por última vez. El correo rellena la página de pago; el servicio de facturación no lo guarda.",
          "Precios, comprobación del pago y pedidos: cuando se abre la vista de inicio de sesión de la página de Connect, la app pide los precios, y esa solicitud no dice nada de ninguna cuenta. Cuando vuelves de la página de pago, el relay pregunta al servicio de facturación por el resultado de la compra, con el identificador de tu cuenta y el identificador de la compra. Cuando abres tus pedidos, el enlace lleva el identificador de tu cuenta y tu idioma, y no lleva tu correo electrónico.",
          "Datos de pago: tus datos de pago y tu dirección de facturación solo llegan a Waffo Pancake, que los trata según su propia política de privacidad.",
          "Avisos de pago: cuando Waffo Pancake informa de un pago al servicio de facturación, su aviso incluye algunos datos del comprador: el correo electrónico, el método de pago, la marca de la tarjeta y sus cuatro últimos dígitos, y el país de la dirección de facturación. El servicio de facturación no los guarda.",
          "Lo que guarda el relay sobre tu plan: la última respuesta del servicio de facturación sobre tu cuenta, que el relay usa durante un minuto como máximo, y el momento en que tu cuenta activó el control remoto por primera vez. Cuando empiezas una compra en un ordenador, el relay guarda durante 30 minutos el identificador de tu cuenta, el identificador de ese ordenador y la hora; una limpieza que se ejecuta cada cinco minutos elimina los registros más antiguos. Cuando un ordenador tiene que volver a comprobar su plan, el relay guarda el identificador de tu cuenta, el identificador de ese ordenador, la hora desde la que debe comprobarlo y la hora en que el relay le avisó por última vez, hasta que el ordenador lo ha comprobado. Cuando la comprobación de cada cinco minutos se queda sin tiempo, el relay guarda el identificador de la cuenta en la que se detuvo hasta la siguiente ejecución.",
          "Lo que guarda el servicio de facturación: el identificador de tu cuenta, el inicio y el fin de tu prueba, los identificadores de pedido, la fecha y hora de los pagos, la moneda y los importes, los importes reembolsados, los presupuestos de tus compras, el plan y el inicio y el fin de cada periodo pagado, y los identificadores de los ordenadores que has elegido conservar.",
          "Eliminación de la cuenta: cuando eliminas tu cuenta, el servicio de facturación elimina el registro de tu cuenta, tus presupuestos y los identificadores de tus ordenadores. Conserva los pedidos, los periodos pagados, los reembolsos y los eventos de pago, porque son registros de cobro, y sustituye en ellos el identificador de tu cuenta por una marca que no permite recuperarlo. El relay elimina sus propios registros de tu cuenta y después avisa al servicio de facturación con el identificador de tu cuenta. Hasta entonces, el relay solo conserva el identificador de tu cuenta.",
          "Preguntas o correcciones: escribe a privacy@getbottega.app o abre una issue en el repositorio de Bottega en GitHub.",
          "Cualquier cambio en esta página aparece aquí con una fecha nueva.",
        ],
      },
    ],
  },
  terms: {
    metaTitle: "Términos del servicio",
    metaDescription:
      "Reglas de uso, licencias, facturación, política sin reembolsos y responsabilidades de Bottega y Bottega Connect.",
    eyebrow: "Términos del servicio",
    title: "Reglas claras para usar Bottega.",
    introduction:
      "Estos términos regulan el uso del sitio web de Bottega, de sus aplicaciones de escritorio, web y móvil, y de los servicios alojados como Bottega Connect. Al descargar, acceder o usar Bottega, aceptas estos términos.",
    updated: "Última actualización: 2026-12-22",
    privacyNote: "Consulta cómo trata Bottega tus datos y qué información sale de tu ordenador.",
    privacyLink: "Política de privacidad",
    pricingLink: "Planes y precios",
    sections: [
      {
        title: "Alcance y aceptación",
        paragraphs: [
          "Bottega ofrece software de espacio de trabajo local-first junto con servicios alojados opcionales, incluido Bottega Connect para el acceso remoto entre tus dispositivos.",
        ],
        items: [
          "Al descargar, acceder o usar Bottega, o al crear una cuenta de Bottega Connect, aceptas estos términos y confirmas que tienes capacidad legal para celebrarlos.",
          "Si utilizas Bottega en nombre de una empresa u otra organización, declaras contar con autoridad para vincular a dicha organización a estos términos.",
          "Algunos planes de pago o funciones opcionales pueden mostrar condiciones adicionales en el proceso de pago o dentro de la aplicación; esas condiciones se aplican junto con esta página.",
        ],
      },
      {
        title: "Reglas de uso y cuentas",
        paragraphs: [
          "Eres responsable de cómo configuras Bottega, de proteger tus credenciales y del uso que hagas de los agentes de IA conectados o de los servicios de relay alojados.",
        ],
        items: [
          "Seguridad de la cuenta y los dispositivos: protege tus credenciales de Bottega Connect, ordenadores y dispositivos vinculados, tokens de emparejamiento y claves API de terceros, y revoca el acceso de inmediato si algún dispositivo o token se ve comprometido.",
          "Uso aceptable: no utilices Bottega ni Bottega Connect para actividades ilícitas, distribución de malware, acceso no autorizado a sistemas de terceros ni conductas que perjudiquen a otras personas.",
          "Integridad de los servicios alojados: no ataques, sobrecargues, revendas sin autorización ni eludas los límites de dispositivos, túneles o conexiones de Bottega Connect o su infraestructura de relay.",
          "Proveedores de IA de terceros: Bottega se conecta a los agentes de IA y servicios externos que tú eliges e instalas (como Codex, Claude Code, OpenCode, Cursor o Kimi Code). Su uso se rige por las condiciones, tarifas y límites de cada proveedor.",
        ],
      },
      {
        title: "Licencias de software y tu contenido",
        paragraphs: [
          "Tus archivos se almacenan localmente en tus dispositivos (mientras que las instrucciones y el código que envías a los agentes de IA son procesados por los proveedores que elijas), y los componentes integrados siguen regidos por sus respectivas licencias.",
        ],
        items: [
          "Tu contenido sigue siendo tuyo: conservas todos los derechos y la titularidad sobre tus conversaciones, código, archivos, datos de Base, documentos y Apps. Bottega no reclama propiedad sobre tu contenido.",
          "Licencias de componentes: el código propio de Bottega se distribuye bajo la Licencia MIT, mientras que los componentes integrados mantienen sus propias licencias. En particular, los editores Canvas, Slides y Design System utilizan la BaoCut Community License y requieren autorización escrita independiente de sus titulares de derechos para su redistribución comercial, integración en software comercial o alojamiento comercial.",
          "Marca y sitio web: el nombre Bottega, el logotipo y el diseño del sitio web no pueden usarse para sugerir respaldo oficial ni para confundir a los usuarios sobre el origen de una distribución modificada.",
        ],
      },
      {
        title: "Planes y pago",
        paragraphs: [
          "Usar Bottega en tu propio ordenador es gratis. El control remoto de tus ordenadores desde tus otros dispositivos, mediante Bottega Connect, necesita un plan después de la prueba gratuita.",
        ],
        items: [
          "Prueba gratuita: cada cuenta tiene una prueba gratuita de 7 días. Empieza cuando el primer ordenador de la cuenta activa el control remoto. Durante la prueba, hasta 3 ordenadores pueden tener el control remoto activado. No se pide tarjeta.",
          "Planes: Basic permite activar el control remoto en 1 ordenador. Pro permite activarlo en 3 ordenadores a la vez. Los móviles, las tablets y los ordenadores que solo controlan a otros no cuentan. Los precios vigentes están en la página de precios.",
          "Compra única: un plan es una compra única, válida durante un año desde el momento del pago. No se renueva por sí solo, y no se cobra ningún otro pago si no vuelves a comprar. Si vuelves a comprar antes de que termine el año, el nuevo año se añade a continuación del actual.",
          "Cuando termina un plan: cuando termina la prueba o el año, el control remoto se pausa en todos tus ordenadores hasta una nueva compra. Tus ordenadores mantienen la sesión iniciada, y el uso local de Bottega en cada ordenador no se ve afectado.",
          "Pago y vendedor: los pagos los procesa Waffo Pancake, que es el vendedor oficial (seller of record) de la transacción. El plan, los impuestos aplicables y el total se muestran antes de que confirmes el pago. Waffo Pancake envía tu recibo y trata tus datos de pago según sus propios términos.",
          "Cambios en planes y precios: podemos cambiar lo que incluye un plan o su precio para compras futuras. Un cambio no afecta a un año que ya has pagado.",
        ],
      },
      {
        title: "Reembolsos",
        paragraphs: [
          "No hay reembolsos después de la compra, salvo cuando la ley lo exija. Usa la prueba gratuita para decidir antes de comprar.",
        ],
        items: [
          "Sin reembolsos: una vez procesado el pago, no ofrecemos reembolsos totales ni parciales, créditos por el tiempo no usado ni cambios.",
          "Cuando la ley exige un reembolso: nada de estos términos limita un derecho al que la ley no te permite renunciar. Esos reembolsos los gestiona Waffo Pancake, vendedor oficial de la transacción.",
          "Los reembolsos y las devoluciones de cargo terminan el acceso: cuando un pedido se reembolsa por completo, o se abre una devolución de cargo (chargeback) sobre él, termina el acceso que ese pedido daba. Un reembolso parcial no cambia tu acceso.",
          "Comprueba antes de comprar: comprueba el plan y el total en la página de pago. Para dudas sobre un pedido, escribe a support@getbottega.app.",
        ],
      },
      {
        title: "Incumplimiento del usuario y terminación del servicio",
        paragraphs: [
          "Incumplir estos términos o abusar de los servicios alojados conlleva medidas directas y responsabilidad por los daños ocasionados.",
        ],
        items: [
          "Suspensión y terminación: si incumples estos términos, abusas de Bottega Connect o de su infraestructura de relay, intentas eludir límites técnicos o de facturación o incumples el pago de las cuotas aplicables, podemos limitar, suspender o cancelar tu cuenta y acceso alojado, con o sin previo aviso y sin reembolso.",
          "Responsabilidad por incumplimiento: eres responsable de cualquier pérdida, reclamación, responsabilidad o gasto razonable derivado de tu incumplimiento de estos términos, del uso ilícito del servicio, de la infracción de derechos de terceros o de las acciones ejecutadas a través de tus cuentas, dispositivos o agentes conectados.",
          "Archivos locales intactos: suspender o cancelar una cuenta alojada detiene el acceso a Bottega Connect y a los servicios alojados relacionados, pero no elimina los archivos almacenados localmente en tu ordenador.",
        ],
      },
      {
        title: "Descargo de responsabilidad y limitación de responsabilidad",
        paragraphs: [
          "El software de Bottega y sus servicios alojados (incluidas las funciones beta y Bottega Connect) se proporcionan «tal cual» y «según disponibilidad», sin garantías de ningún tipo, expresas ni implícitas.",
        ],
        items: [
          "Riesgo de ejecución local: Bottega ejecuta agentes de programación, terminales y herramientas en tu ordenador con los privilegios de tu usuario del sistema operativo; no es un entorno aislado (sandbox). Eres el único responsable de revisar los comandos, mantener copias de seguridad y asumir cualquier cambio en tus archivos, sistemas o servicios externos.",
          "Resultados de IA y disponibilidad: los modelos de IA pueden generar resultados inexactos, incompletos o inseguros, y los proveedores externos o la infraestructura de túneles pueden sufrir interrupciones. Bottega no garantiza la exactitud de los resultados ni una disponibilidad ininterrumpida.",
          "Interfaces personalizadas y extensiones: cargar interfaces personalizadas, servidores MCP de terceros o skills externas corre por tu cuenta y riesgo.",
          "Limitación de responsabilidad: en la máxima medida permitida por la ley aplicable, Bottega y sus mantenedores y colaboradores no serán responsables de daños indirectos, incidentales, especiales, consecuentes o punitivos, ni de la pérdida de datos, beneficios o negocio. La responsabilidad total agregada por cualquier reclamación relacionada con Bottega no superará el importe que hayas pagado efectivamente a Bottega por el servicio de pago en los 12 meses anteriores a la reclamación (o cero si solo utilizaste funciones gratuitas).",
        ],
      },
      {
        title: "Cambios en estos términos y contacto",
        paragraphs: [
          "Podemos actualizar las funciones de Bottega, modificar o interrumpir servicios alojados o beta y revisar estos términos conforme evoluciona el producto.",
        ],
        items: [
          "Actualizaciones: los términos revisados entran en vigor cuando se publican en esta página con una nueva fecha. Continuar usando Bottega después de su entrada en vigor implica la aceptación de los términos actualizados.",
          "Divisibilidad: si alguna disposición de estos términos se considera inaplicable según la ley vigente, el resto de disposiciones seguirá en pleno vigor.",
          "Contacto: para consultas sobre tu cuenta, facturación o estos términos, escribe a support@getbottega.app; para preguntas generales sobre el producto, también puedes abrir una issue en el repositorio de Bottega en GitHub.",
        ],
      },
    ],
  },
  purchaseDone: {
    metaTitle: "Compra de Bottega Connect",
    metaDescription: "Vuelve a Bottega después de pagar un plan de Bottega Connect.",
    states: {
      paid: {
        title: "Pago recibido",
        body: "Vuelve a Bottega. El control remoto se reanuda solo en unos minutos. Si conservaste otro ordenador, abre Bottega en él para que se reanude de inmediato.",
      },
      recorded: {
        title: "Esta compra está registrada",
        body: "Vuelve a Bottega para ver tu plan.",
      },
      "link-expired": {
        title: "Este enlace de pago ha caducado",
        body: "Abre de nuevo los planes en Bottega para obtener uno nuevo.",
      },
      "not-allowed": {
        title: "Esta compra no está disponible para tu cuenta en este momento",
      },
      unavailable: {
        title: "No se pudo abrir la página de pago",
        body: "Inténtalo de nuevo en un momento.",
      },
      unknown: {
        title: "Vuelve a Bottega para ver tu plan",
      },
    },
    backToBottega: "Volver a Bottega",
    ifNotOpened: "Si Bottega no se abre, cambia tú a la aplicación. Tu plan se actualiza allí.",
  },
  thanks: {
    metaTitle: "Agradecimientos",
    metaDescription:
      "Los proyectos de código abierto detrás de Bottega: agradecimiento especial a T3 Code y Open Artifact.",
    eyebrow: "Agradecimientos",
    title: "Construido con gratitud.",
    introduction:
      "Bottega se apoya en creadores de código abierto que deciden compartir su trabajo. Estos dos proyectos hacen posible Bottega.",
    visitRepo: "Ver en GitHub",
    projects: [
      {
        id: "t3code",
        name: "T3 Code",
        repo: "pingdotgg/t3code",
        url: "https://github.com/pingdotgg/t3code",
        role: "Base upstream · Licencia MIT",
        summary:
          "Bottega nace como un fork de T3 Code. Su arquitectura de escritorio, web y móvil, su motor de orquestación y su entorno multi-proveedor forman los cimientos de Bottega.",
        note: "Gracias a Theo, Julius y a todas las personas que contribuyen en T3 Code por crear un espacio rápido y abierto para agentes de código.",
      },
      {
        id: "open-artifact",
        name: "Open Artifact",
        repo: "JimLiu/open-artifact",
        url: "https://github.com/JimLiu/open-artifact",
        role: "Editores visuales · Canvas, Docs, Diapositivas y Hojas",
        summary:
          "Open Artifact impulsa los editores integrados de Bottega, permitiendo revisar y editar diseños en Canvas, documentos, presentaciones, hojas de cálculo y sistemas de diseño junto al Chat.",
        note: "Gracias a JimLiu y al equipo de Open Artifact por crear editores que llevan el trabajo de los Agentes más allá del texto plano.",
      },
    ],
    closingTitle: "Y a toda la comunidad de código abierto",
    closingBody:
      "Gracias a los equipos de cada CLI de Agentes, a quienes mantienen nuestras dependencias y a los primeros usuarios que ayudan a mejorar Bottega.",
    licensesLink: "Ver las licencias completas de los componentes en GitHub",
  },
  features: {
    sidebarLabel: "Funciones",
    onThisPage: "En esta página",
    sidebarNavigation: "Documentación de funciones",
    breadcrumb: "Funciones",
    "why-all-in-one": {
      metaTitle: "All-in-one — Espacio IA de la spec al lanzamiento",
      metaDescription:
        "Conecta tus Agentes actuales, cambia de modelo en el hilo y reúne specs, diseño UI, /review-ui, Base local y control móvil en una sola app.",
      label: "All-in-one",
      menuCopy: "Cambia de agente en la misma conversación.",
      deck: "Conecta los Agentes a los que ya estás suscrito y reúne especificaciones, diseño UI, vistas previas en vivo, validación previa al lanzamiento y control móvil en una sola app. Tu contexto queda en un solo lugar y dejas de saltar entre herramientas.",
    },
    "remote-control": {
      metaTitle: "Control remoto — Dirige Agentes locales desde el móvil",
      metaDescription:
        "Inicia sesión con tu cuenta de Bottega para conectar equipo y móvil: aprueba comandos, consulta Canvas sincronizado y mantén archivos en local.",
      label: "Control remoto",
      menuCopy: "Sigue el progreso de tu Mac desde el móvil o la tableta.",
      title:
        "Aléjate del escritorio y sigue avanzando tareas locales desde el móvil u otro ordenador.",
      deck: "Inicia sesión con la misma cuenta de Bottega y tus dispositivos se enlazan solos. Envía tareas, aprueba comandos locales y sigue hilos y PR fuera del escritorio — siempre ejecutándose sobre tus CLI de Agente y archivos locales.",
      rows: {
        bridge: {
          title: "Envía tareas y aprueba comandos sin volver al escritorio",
          body: "Trabajar con IA suele ser esperar unos minutos mientras tu equipo ejecuta y tocar una vez para confirmar. Mientras tomas café, vas en transporte o descansas en el sofá, abre el móvil para enviar tareas, aprobar comandos locales y ver diffs y pruebas en vivo.",
        },
        canvas: {
          title: "El lienzo Canvas de tu equipo, listo y sincronizado en el móvil",
          body: "Las revisiones de diseño no tienen que esperar a que regreses al escritorio. Los tableros Canvas abiertos en tu ordenador se sincronizan en tiempo real con el móvil con foco en una pantalla, zoom táctil y cambio rápido entre vistas — con la misma experiencia que en PC.",
          mobileSubtitle: "Saved · Pantalla 3 / 3",
        },
        device: {
          title: "Toca y prueba los simuladores de tu equipo directo desde el móvil",
          body: "Los simuladores de iOS y Android que corren en tu ordenador ya no quedan atados al monitor. La vista móvil adapta el simulador en vivo al control táctil con una barra flotante para inicio, selector de apps, recarga de señal, rotación en iOS, botón atrás en Android y cambio rápido entre simuladores activos.",
        },
        relay: {
          title: "Connect solo reenvía en tiempo real; tus archivos siguen en tu equipo",
          body: "Activar el control remoto nunca exige subir tu repositorio ni tus conversaciones a la nube. Bottega Connect protege el tráfico en tránsito y reenvía directo a tu ordenador sin almacenamiento centralizado; prioriza conexión directa en LAN y funciona 100 % en local al desactivar Connect.",
        },
      },
      faq: {
        title: "Preguntas frecuentes sobre Control remoto",
        subtitle: "Todas las respuestas ya están abiertas; no hace falta desplegarlas una por una.",
        filterLabel: "Filtrar preguntas frecuentes por tema",
        allTab: "Todas",
        groups: [
          {
            id: "connection",
            title: "Conexión y dispositivos",
            items: [
              {
                question: "¿Necesito IP pública, abrir puertos o montar una VPN propia?",
                answer:
                  "No. Inicia sesión con la misma cuenta de Bottega en tu ordenador y en el móvil para enlazarlos automáticamente. Si comparten red local priorizan conexión directa y pasan sin cortes al túnel de Connect al cambiar a 5G o Wi-Fi externo.",
              },
              {
                question:
                  "¿Qué más puedo hacer desde el móvil o tablet además de chatear y aprobar comandos?",
                answer:
                  "Enviar notas de voz, reordenar mensajes en cola, revisar y fusionar PR desde la tarjeta del chat, consultar y editar tablas de Base, explorar tableros Canvas, tocar simuladores del escritorio y previsualizar tu localhost mediante un túnel seguro.",
              },
            ],
          },
          {
            id: "security",
            title: "Seguridad y privacidad",
            items: [
              {
                question: "¿El relé almacena mi código o historial de chat?",
                answer:
                  "No. Las conversaciones, el código y los archivos del proyecto permanecen siempre en tu ordenador. Bottega Connect protege las comunicaciones en tránsito y solo reenvía en tiempo real sin almacenamiento centralizado, con cero telemetría.",
              },
              {
                question: "¿Cómo se controla un dispositivo nuevo y qué pasa si pierdo el móvil?",
                answer:
                  "Cada dispositivo guarda su propia clave DPoP y puedes activar la aprobación local en el equipo para cada nueva conexión desde Ajustes. Si pierdes el móvil, cierra su sesión desde un ordenador conectado para revocar su acceso Connect en los hosts accesibles y con permiso de escritura de la misma cuenta; revisa cualquier aviso de cierre incompleto para reintentarlo cuando el host afectado vuelva a estar accesible y editable, y revoca aparte cualquier emparejamiento manual en el propio host.",
              },
            ],
          },
          {
            id: "plans",
            title: "Prueba y planes",
            items: [
              {
                question: "¿Tengo que pagar para usar Bottega en local en mi ordenador?",
                answer:
                  "No. El uso local —todos los Agentes, Apps, vistas de Base y editores— es gratis para siempre. El control remoto de tu ordenador desde un móvil u otro dispositivo, mediante Bottega Connect, necesita la prueba gratuita o un plan, en cualquier red, incluido el Wi-Fi de casa.",
              },
              {
                question: "¿Cuántos ordenadores cubre un plan y se renueva solo?",
                answer:
                  "Un plan fija cuántos ordenadores pueden tener el control remoto activado: 1 con Basic y 3 con Pro. Los móviles, las tablets y los ordenadores que solo controlan a otros no cuentan. La prueba gratuita dura 7 días, en hasta 3 ordenadores, sin tarjeta. Un plan es una compra única, válida durante un año desde el momento del pago, y no se renueva por sí solo.",
              },
            ],
          },
        ],
        contactTitle: "¿Quieres ver el detalle de los planes y los precios?",
        contactDescription:
          "Consulta qué incluyen Free, Basic y Pro y las preguntas frecuentes sobre precios, o escríbenos cuando quieras.",
        contactCta: "Ver planes y precios",
      },
    },
    "review-ui": {
      metaTitle: "Review UI — Mapa interactivo sin conexión para validar UI",
      metaDescription:
        "Ejecuta /review-ui para recorrer flujos reales en web, iOS y Android, capturar claro y oscuro, desplegar ramas límite y revisar evidencia honesta.",
      label: "Review UI",
      menuCopy: "Valida pantallas reales con mapas sin conexión",
      title: "Recorre la app real. Valida en un mapa.",
      deck: "No tienes que leer diffs de código para saber que cada pantalla funciona. Escribe /review-ui y Bottega recorre el navegador o simulador real para entregar un mapa UI Journey sin conexión con evidencia verificada.",
      pillars: [
        {
          title: "Capturas reales, nunca fingidas",
          body: "Cada imagen sale de una ejecución real en Browser o Device: sin maquetas inventadas ni capturas claras invertidas para simular el modo oscuro.",
        },
        {
          title: "Probado y no probado bien separados",
          body: "Cada revisión registra commit, dispositivo, idioma, datos fixture y cualquier ruta que las limitaciones del entorno impidieron probar.",
        },
        {
          title: "Solo lectura y consultable sin conexión",
          body: "La revisión no toca el código de tu app y guarda un paquete estático sin red en .bottega/ui-reviews/.",
        },
      ],
      stories: [
        {
          eyebrow: "Captura real en navegador y dispositivo",
          title: "Recorre la interfaz real en modo claro y oscuro.",
          body: "Tu Agente pulsa, escribe, cambia la apariencia y guarda capturas reales desde los paneles Browser y Device de Bottega. Alterna todo el mapa con un clic.",
          points: [
            "Cubre web de escritorio, vistas móviles y simuladores de iOS y Android",
            "Registra dimensiones exactas y sumas SHA-256 de cada captura",
          ],
        },
        {
          eyebrow: "Ruta principal y ramas plegables",
          title: "Flujo principal claro, todos los casos límite a mano.",
          body: "La mayoría de fallos se esconden en estados vacíos, reintentos sin red y errores de validación. Review UI despliega la ruta principal y pliega cada rama justo debajo.",
          points: [
            "Distribución automática sin solapamientos, zoom fluido y saltos con teclado",
            "Los estados rotos se capturan tal cual en lugar de ocultarse",
          ],
        },
        {
          eyebrow: "Informe honesto de evidencia",
          title: "Sabe qué se verificó de verdad y qué quedó pendiente.",
          body: "Cada revisión incluye el modal Evidence junto a REVIEW.md y journey.json, separando con claridad las pruebas reales de las limitaciones del entorno.",
          points: [
            "Distingue datos fixture locales de servicios reales en producción",
            "Envía cualquier detalle visual al Chat para corregirlo y recapturar",
          ],
        },
      ],
    },
    apps: {
      metaTitle: "Crea aplicaciones con tus agentes de IA",
      metaDescription:
        "Convierte el trabajo de tus Agentes en apps duraderas con interfaz propia, datos locales y permisos claros: Design Canvas, Kanban, Control de gastos y Fitness Log.",
      label: "Apps",
      menuCopy: "Apps a medida para tu flujo de trabajo",
      title: "Convierte el trabajo del Agente en apps reales.",
      deck: "Cada App combina una interfaz dedicada con datos locales y permisos claros, para que las herramientas útiles no se pierdan en el historial del chat.",
      screenshot: {
        alt: "Biblioteca de Apps de Bottega con Bottega Design Canvas instalado y marcado como Ready",
        caption:
          "Tus Apps instaladas están siempre a un clic en la biblioteca con un estado claro.",
      },
      sections: [
        {
          heading: "Hechas para cada tarea",
          paragraphs: [
            "En lugar de un panel genérico, cada App tiene su propia interfaz y datos locales, con el Chat al lado para pedir cambios cuando quieras.",
            "Se incluyen cuatro Apps de serie: Design Canvas, Development Kanban, Expense Tracker y Fitness Log.",
          ],
          points: [],
        },
        {
          heading: "Interfaz y datos sincronizados",
          paragraphs: [
            "Cada App se conecta directamente a su Base local: tú trabajas en una interfaz a medida mientras el Agente lee o actualiza los mismos registros.",
          ],
          points: [
            "Design Canvas previsualiza diseños HTML interactivos y envía notas visuales al Chat.",
            "Development Kanban organiza tareas y hallazgos de revisión en registros estructurados.",
            "Expense Tracker convierte gastos en lenguaje natural en un libro y gráficos.",
            "Fitness Log registra series y las proyecta en un mapa de calor muscular.",
          ],
        },
        {
          heading: "Permisos claros desde el inicio",
          paragraphs: [
            "Cada App declara qué acceso a datos necesita — leer, añadir, editar, eliminar o adjuntos — y espera tu confirmación.",
            "Comparte Apps reutilizables sin incluir jamás tus credenciales ni archivos privados.",
          ],
          points: [],
        },
      ],
    },
    customizable: {
      metaTitle: "Personaliza tus apps por Chat con IA",
      metaDescription:
        "Personaliza cualquier App editable de Bottega conversando con un Agente. Describe el cambio, actualiza el código y recompila en el mismo espacio.",
      label: "Personalizable",
      menuCopy: "Edita cualquier App con solo chatear",
      title: "Edita cualquier App solo chateando.",
      deck: "¿Necesitas otra vista, campo o diseño? Abre Editar App dentro de Bottega, explica qué cambiar y recompila sin cambiar de herramienta.",
      screenshot: {
        alt: "Pantalla de detalle de Bottega Design Canvas con pestañas App y Data, ajustes, Chat y menú de acciones",
        caption:
          "Cada App reúne su interfaz, datos, ajustes y acciones de código en una sola vista.",
      },
      sections: [
        {
          heading: "Cámbiala igual que la creaste",
          paragraphs: [
            "Elige Editar App en cualquier App editable para abrir un Chat de Agente conectado a su proyecto fuente.",
            "Describe el cambio en lenguaje natural: el Agente elegido actualiza el código y recompila la App en tu espacio.",
          ],
          points: [],
        },
        {
          heading: "Usar y editar siguen separados",
          paragraphs: [
            "El uso diario y la edición del código viven en Chats distintos, evitando que una petición normal modifique el código por accidente.",
          ],
          points: [
            "El Chat de uso trabaja solo con la App instalada y sus registros.",
            "Editar App abre el proyecto fuente dedicado con total seguridad.",
            "Los permisos de datos siguen acotados a la App instalada.",
          ],
        },
        {
          heading: "Código real, nunca una caja negra",
          paragraphs: [
            "Revisa el historial de versiones, abre el banco de trabajo, importa mejoras o comparte en GitHub cuando quieras.",
            "Bottega solo muestra Editar App cuando existe código fuente editable real.",
          ],
          points: [],
        },
      ],
    },
    base: {
      metaTitle: "Base: datos locales y seis vistas con IA",
      metaDescription:
        "Organiza datos locales por Chat en Bottega Base. Explora los mismos registros en tabla, lista, Kanban, gráfico, galería y mapa entre Chats y Agentes.",
      label: "Base",
      menuCopy: "Organiza y explora datos con tu Agente",
      title: "Convierte conversaciones en datos estructurados.",
      deck: "Base es un espacio de datos local compartido entre tú y cada Agente. Registra y consulta desde el Chat y explora seis vistas en vivo.",
      sections: [
        {
          heading: "Di qué registrar y Base crea la tabla",
          paragraphs: [
            "Lleva gastos, inventario o tareas simplemente chateando o enviando un recibo. Tu Agente crea campos, añade filas y responde preguntas justo junto a la tabla.",
          ],
          points: [],
        },
        {
          heading: "Seis vistas, una sola fuente",
          paragraphs: [
            "Cambia entre Tabla, Lista, Kanban, Gráfico, Galería y Mapa sin duplicar filas: todas las vistas leen los mismos datos locales.",
          ],
          points: [
            "Filtra, ordena y agrupa registros al instante.",
            "Calcula valores con fórmulas y relaciona tablas entre sí.",
            "Adjunta recibos o imágenes y revisa el historial de cambios.",
            "Importa y exporta CSV, JSON y XLSX cuando quieras.",
          ],
        },
        {
          heading: "Compartida entre Chats, Agentes y Apps",
          paragraphs: [
            "Usa una Base para un Chat o compártela en todo un proyecto: lo que Claude guarda hoy, Codex puede leerlo mañana.",
            "Las Apps también pueden ofrecer interfaces a medida sobre Base, con permisos explícitos en cada actualización.",
          ],
          points: [],
        },
        {
          heading: "Copias locales sin complicaciones",
          paragraphs: [
            "Todo vive en la carpeta que elijas. Cierra Bottega y copia la carpeta para respaldarla, o muévela en Ajustes › General › Mover carpeta.",
            "Para varios dispositivos, usa Bottega Connect en lugar de carpetas sincronizadas como iCloud Drive, Dropbox o OneDrive.",
          ],
          points: [],
        },
      ],
    },
    allInOneArticle: {
      blogCta: "Leer el blog: Por qué Bottega apuesta por el todo en uno",
      reviewUiLink: "Explorar Review UI",
      baseLink: "Explorar Base",
      steps: [
        {
          title: "Cambia de modelo, conserva el hilo.",
          paragraphs: [
            "Cada modelo tiene su punto fuerte: diseña pantallas con Claude, cambia a Codex para programar y revisa con otro modelo, todo dentro del mismo hilo sin cambiar de app ni cortar el contexto.",
            "Si una suscripción alcanza su límite a mitad de una tarea, salta directo a otro plan que ya pagas y sigue avanzando sin esperar a que se reinicie la cuota.",
          ],
          points: [
            "Relevo según el punto fuerte de cada modelo: diseño, código y revisión en un mismo hilo",
            "Sin pausas al tocar el tope de un plan: cambia al instante a otra suscripción con cuota",
            "Aprovecha al máximo cada plan que pagas sin dejar ninguno a medias",
          ],
        },
        {
          title: "Aclara la spec antes de que la IA empiece.",
          paragraphs: [
            "Las reglas decididas en un chat largo se pierden rápido, y moverlas a una app externa deja a tu IA sin la última versión. En Bottega, tu especificación vive junto al Chat como un documento editable: subraya cualquier línea para comentar y pedir cambios al instante.",
            "Queda en tu proyecto local para que diseño, código y pruebas lean siempre la versión final. Incluso si el hilo se archivó, abre el documento y vuelve a llamar al Agente con un clic.",
          ],
          points: [],
        },
        {
          title: "Cierra el diseño primero, luego toca el código.",
          paragraphs: [
            "Describir pantallas solo con texto casi siempre obliga a rehacer trabajo. En el Canvas de Bottega, el Agente lee tu spec directamente para comparar tres direcciones visuales lado a lado o desplegar un flujo completo paso a paso.",
            "Si tu repositorio incluye un DESIGN.md, Canvas sigue tus propios tokens automáticamente en lugar de inventar otro estilo. Haz clic en cualquier elemento para dejar notas visuales, confirma las pantallas y deja que el Agente programe sobre lo aprobado.",
          ],
          points: [],
        },
        {
          title: "Mira el cambio al instante. Corrígelo en el acto.",
          paragraphs: [
            "Se acabó saltar a Xcode o Chrome, hacer una captura, dibujar círculos rojos y escribir un párrafo explicando qué botón quedó corrido. El navegador integrado y los simuladores móviles corren junto al Chat — incluso iOS y Android lado a lado.",
            "¿Ves un detalle fuera de lugar? Haz clic directo en el elemento real para indicar el cambio, o dibuja una flecha sobre una captura y comprueba la corrección al momento.",
          ],
          points: [],
        },
        {
          title: "Recorre cada rincón antes de lanzar, no después.",
          paragraphs: [
            "Las pruebas unitarias en verde no detectan estados vacíos rotos, reintentos sin red ni fallos en modo oscuro. Ejecuta /review-ui para conducir el navegador o simulador real por el flujo principal y cada rama límite, capturando pantallas reales en claro y oscuro — nunca modo oscuro simulado con filtros.",
            "Se ejecuta en solo lectura y guarda un mapa navegable sin conexión junto a un informe honesto de evidencias que separa lo realmente verificado de lo que las restricciones del entorno dejaron sin probar.",
          ],
          points: [],
        },
        {
          title: "Cambia de Agente cuando quieras. Tus datos siguen ahí.",
          paragraphs: [
            "En la mayoría de las apps de IA, las notas estructuradas y tablas desaparecen en el historial en cuanto cambias de modelo. Bottega las guarda en tablas locales de Project Base: registra feedback con Claude hoy, consúltalo con Codex mañana y convierte datos vivos y capturas reales en hojas de cálculo y presentaciones Slides en minutos.",
            "Cada tabla de Base, documento, Canvas y presentación también vive en Space con vistas previas de página completa entre proyectos, como archivos locales abiertos a cualquier Agente.",
          ],
          points: [],
        },
        {
          title: "Del Issue al merge del PR, sin salir al navegador.",
          paragraphs: [
            "Deja de copiar enlaces entre GitHub, Linear, Jira y ventanas de chat. Bottega reúne los Issues y PRs de todos tus proyectos en el mismo espacio: filtra pendientes por proyecto o estado, abre un Issue para lanzar un hilo vinculado al Agente o haz checkout de un PR en un worktree aislado de Git sin tocar tu rama actual.",
            "Cuando el Agente abre un PR, aparece una tarjeta desplegable en el Chat con los checks de CI, comentarios priorizados y estadísticas de cambios. Con un clic pides corregir cualquier observación, revisas el código paso a paso con la guía de cambios y fusionas cuando todo esté en verde.",
          ],
          points: [
            "Sigue Issues de GitHub, GitLab, Linear y Jira entre proyectos con hilos vinculados",
            "Revisa checks y comentarios en tarjetas de PR dentro del Chat, y corrige o fusiona en un clic",
            "Incluye guía de cambios, diffs de código y checkout en worktree aislado",
          ],
        },
        {
          title: "Aléjate del escritorio sin pausar tu ordenador.",
          paragraphs: [
            "Trabajar con Agentes suele significar lanzar una tarea y aprobar pasos mientras tu equipo hace el trabajo pesado. Sal por un café o desplázate sin frenar nada: inicia tareas, aprueba comandos, reordena mensajes en cola o envía notas de voz desde tu teléfono.",
            "En iPad y plegables, revisa PRs, tablas de Base o vistas previas en vivo junto al Chat. ¿Alternas entre escritorio y portátil? Mueve el mismo hilo a tu otro ordenador con permisos por dirección: tus archivos y CLI nunca salen de tus máquinas.",
          ],
          points: [],
        },
      ],
    },
  },
  demo: {
    chrome: {
      newThread: "Nueva conversación",
      apps: "Apps",
      settings: "Ajustes",
      usage: "Uso",
      noProject: "Sin proyecto",
      working: "Trabajando",
      needsInput: "Respuesta",
      done: "Terminado",
      settled: "Resueltos",
      ledger: "Libro",
      analysis: "Análisis",
      date: "Fecha",
      amount: "Importe",
      category: "Categoría",
      note: "Nota",
      sum: "Suma",
      ready: "Lista",
      appTab: "App",
      dataTab: "Datos",
      askAnything: "Pregunta lo que quieras",
      approveForMe: "Aprobar por mí",
      currentAgent: "Agente actual: {name}",
      currentModel: "Modelo actual: {name}",
      recommended: "Recomendado",
      anotherApproach: "Ninguna; indica al Agente otro enfoque",
      workedFor: "Trabajó durante {duration}",
      ageNow: "ahora",
      ageMinutes: "{count} min",
      ageHours: "{count} h",
      ageDays: "{count} d",
      device: "MacBook Pro",
    },
    sidebarFooter: {
      ringAriaLabel: "Uso de {agent}: {left}% restante",
      usageDialogLabel: "Detalles de uso de Agentes",
      usageListLabel: "Uso de Agentes",
      updatedJustNow: "Actualizado ahora",
      leftPercent: "{left}% restante",
      close: "Cerrar",
      window5h: "Ventana de 5 horas",
      window7d: "Ventana de 7 días",
      windowSession: "Ventana de sesión",
      windowWeekly: "Cuota semanal",
      resetsIn: "Se restablece en {duration}",
      paceUnder: "Por debajo del ritmo",
      paceOn: "En ritmo",
      paceAhead: "Ritmo alto",
      settingsTitle: "Ajustes del espacio",
      appearance: "Apariencia",
      light: "Claro",
      dark: "Oscuro",
      sidebarQuota: "Cuota lateral",
      agentRings: "Anillos de Agente",
      approvals: "Aprobaciones",
      privacy: "Privacidad local",
      privacyValue: "Cero telemetría · Solo local",
      shortDurations: {
        codex5h: "3 h 18 m",
        codex7d: "4 d 12 h",
        antigravity5h: "2 h 40 m",
        antigravityWeekly: "5 d",
        claudeSession: "1 h 52 m",
        claudeWeekly: "3 d 6 h",
      },
      durations: {
        codex5h: "3 h 18 m",
        codex7d: "4 d 12 h",
        antigravity5h: "2 h 40 m",
        antigravityWeekly: "5 d",
        claudeSession: "1 h 52 m",
        claudeWeekly: "3 d 6 h",
      },
    },
    model: {
      search: "Buscar modelos...",
      noModels: "No se encontraron modelos",
      favorites: "Favoritos",
      showMore: "Mostrar más",
      showLess: "Mostrar menos",
      speed: "Velocidad de respuesta",
      model: "Modelo",
      effort: "Razonamiento",
      switchFollowUpAsk: "Sigue con Opus 5 y ajusta el espaciado y el contraste de las tarjetas.",
      switchFollowUpReply:
        "Retomé el hilo: ajusté la jerarquía de las tarjetas y mejoré el contraste de la insignia offline.",
      efforts: {
        low: "Ligero",
        medium: "Medio",
        high: "Alto",
        xhigh: "Muy alto",
        max: "Máximo",
        ultra: "Ultra",
      },
    },
    apps: {
      items: [
        { name: "Lienzo de diseño", description: "Convierte ideas en un lienzo visual editable" },
        { name: "Kanban de desarrollo", description: "Organiza tareas, avances y hallazgos" },
        {
          name: "Control de gastos",
          description: "Registra gastos y consulta categorías y tendencias",
        },
        {
          name: "Registro de entrenamiento",
          description: "Registra entrenamientos y músculos trabajados",
        },
      ],
    },
    baseViews: [
      {
        name: "Vista de tabla",
        tab: "Tabla",
        blurb: "Columnas tipadas, orden, filtros y suma en cualquiera",
      },
      {
        name: "Vista de gráfico",
        tab: "Gráfico",
        blurb: "Proporción por categoría y gasto por día",
      },
      { name: "Vista de galería", tab: "Galería", blurb: "La columna de adjuntos como miniaturas" },
      { name: "Vista de mapa", tab: "Mapa", blurb: "La columna de ubicación como marcadores" },
    ],
    ledger: {
      categories: ["Transporte", "Equipo", "Compra", "Salud", "Restaurantes"],
      notes: [
        "Didi, viaje al aeropuerto",
        "Apple Store",
        "Hema Fresh",
        "Gimnasio, trimestre",
        "Ramen Ikkousha",
        "Tren de alta velocidad",
        "Mercado del barrio",
        "Comida de equipo",
        "Expreso al aeropuerto",
        "Compra del fin de semana",
        "Brazo para monitor",
        "Dos cafés",
        "Farmacia",
        "Recarga de metro",
        "Teclado mecánico",
        "Hema Fresh",
        "Fideos, tarde",
        "Dentista",
      ],
      categoryShare: "Proporción por categoría",
      dailySpend: "Gasto diario",
      topExpenses: "Gastos más altos",
      receipt: "Recibo",
      location: "Ubicación",
      where: "Lugar",
      label: "Etiqueta",
    },
    kanban: {
      tabs: ["Tareas", "Hallazgos", "Todo"],
      lanes: ["En curso", "Revisión", "Terminado"],
      task: "Tarea",
      source: "Origen",
      doc: "Documento",
      titles: [
        "Mover el panel de ajustes bajo Agents",
        "Cubrir la importación CLI con pruebas de integración",
        "Auditar el flujo de actualización automática",
        "Explicar el saludo ACP en la documentación",
        "Renombrar /settings/backends sin romper favoritos",
        "Reducir el onboarding a 42 palabras",
        "Definir el protocolo de instalación",
        "Separar identidad publicada y origen",
        "Publicar las notas de la versión 0.2.0",
      ],
    },
    canvas: {
      live: "Actual",
      focus: "Enfoque",
      directions: "Direcciones",
      compare: "Comparar",
      browse: "Explorar",
      element: "Elemento",
      region: "Región",
      desktop: "Escritorio",
      tablet: "Tableta",
      mobile: "Móvil",
      fit: "Ajustar",
      anchors: "Anclas",
      selectedCount: "{count} seleccionadas",
      stale: "obsoleta",
      clear: "Borrar",
      addToChat: "Añadir al Chat",
    },
    fitness: {
      trainingRecord: "Fitness Log · Registro de entrenamiento",
      title: "Cobertura, no entrenamiento",
      subtitle:
        "Solo cuenta series terminadas. Registra y corrige desde el Chat de uso o la tabla de datos.",
      revision: "Revisión",
      createPlan: "Crear plan de entrenamiento",
      coverage: "Cobertura",
      heatmap: "Mapa de calor muscular",
      body: "Cuerpo",
      male: "Hombre",
      timeRange: "Periodo",
      last30Days: "Últimos 30 días",
      front: "Frente",
      back: "Espalda",
      intensity: "Intensidad de cobertura",
      offlineCatalog: "Catálogo sin conexión · 1324 ejercicios",
      exerciseCatalog: "Catálogo de ejercicios",
      clearFilters: "Borrar filtros",
      search: "Buscar",
      searchHint: "Nombre, alias, músculo o equipo",
      bodyPart: "Parte del cuerpo",
      muscleRegion: "Región muscular",
      equipment: "Equipo",
      all: "Todo",
      exercises: "1324 ejercicios",
      showing: "Mostrando 1–24",
      groups: ["Pecho", "Piernas superiores", "Espalda", "Hombros", "Brazos"],
    },
    widgets: {
      limits: "Límites de IA",
      usage: "Uso de IA",
      spend: "Gasto del mes",
      streak: "Racha de entrenamiento",
      leftInWindow: "Queda en esta ventana",
      today: "Hoy",
      tokens: "tokens",
      estimatedCost: "≈ {cost} de coste estimado",
      inMonth: "en septiembre",
      month: "Septiembre",
      streakUnit: "días seguidos",
      days: "días",
    },
    artifact: {
      title: "Web de Bottega · Inicio",
      viewCanvas: "Ver Canvas",
      closeCanvas: "Cerrar Canvas",
      viewDesign: "Ver diseño",
      artboard: "Mesa de trabajo",
      page: "Página {number}",
      askAgent: "Preguntar al Agente",
      zoom: "Zoom de Canvas",
      play: "Probar",
      stop: "Detener",
      feedback: "En Canvas, elige un diseño, deja un comentario y envíalo al Agente.",
      boards: {
        desktop: {
          title: "Inicio en escritorio",
          description: "Muestra primero el espacio de trabajo y el teléfono.",
        },
        mobile: {
          title: "Inicio en móvil",
          description: "Muestra el producto en una sola columna fácil de leer.",
        },
        dark: {
          title: "Inicio en modo oscuro",
          description: "Usa la paleta oscura y el fondo de la pantalla de bienvenida.",
        },
      },
    },
    heroArtifact: {
      title: "Weekend Atlas · App screens",
      viewDesign: "Ver pantalla",
      feedback: "Comenta una pantalla y elige Enviar al Agente para revisarla.",
      boards: {
        explore: {
          title: "Explore",
          description: "Busca rutas cercanas con filtros rápidos y tarjetas de recorrido.",
        },
        trail: {
          title: "Trail",
          description: "Mapa topográfico, distancia, tiempo, desnivel y botón Start walk.",
        },
        saved: {
          title: "Saved",
          description: "Rutas guardadas con filtros por recorridas o por probar.",
        },
      },
    },
    chats: {
      mobileAppDesign: {
        title: "Diseñar la app móvil",
        ask: "Diseña la app Weekend Atlas para iPhone: Explore, Trail y Saved.",
        trace: [
          "Revisé las notas de rutas y la paleta de Weekend Atlas",
          "Creé las pantallas Explore, Trail y Saved en Canvas",
        ],
        reply:
          "Las tres pantallas están en el Canvas. Pulsa Probar para pasar de Explore a una ruta.",
        status: "Puliendo las pantallas de la app",
      },
      websiteDesign: {
        title: "Diseñar la web de Bottega",
        ask: "Pon la vista previa del producto al principio de la página de inicio y destaca el botón de descarga.",
        trace: [
          "Revisé el sitio y la identidad de la app",
          "Creé tres versiones de inicio en Canvas",
        ],
        reply: "Las versiones de inicio están listas en Canvas. Pulsa Probar para cambiar el tema.",
        status: "Puliendo la página de inicio",
      },
      settingsPanel: {
        title: "Mover el panel de ajustes",
        ask: "Coloca los ajustes backend bajo Agents y conserva los enlaces profundos.",
        trace: ["Lectura de 9 archivos en components/settings", "12 llamadas encontradas"],
        reply: "Hay tres formas; solo cambia lo que ocurre con los enlaces guardados.",
        bullets: [
          "Las 12 llamadas son cambios mecánicos en cualquier caso.",
          "Los dos enlaces profundos y la entrada de command palette no lo son.",
          "La pregunta real es qué promesa quieres hacer sobre enlaces antiguos.",
        ],
        question: {
          eyebrow: "Main Agent · Estrategia de rutas",
          text: "Las rutas antiguas están en favoritos. ¿Cómo las muevo?",
          options: [
            {
              label: "Conservar redirecciones",
              description:
                "Los caminos antiguos llegan a los nuevos; favoritos y palette siguen funcionando.",
            },
            {
              label: "Renombrar directamente",
              description: "Árbol más limpio, pero cada enlace guardado deja de funcionar.",
            },
            {
              label: "Publicar ambos una versión",
              description: "Dos rutas ahora y retirar las antiguas en 0.3.0.",
            },
          ],
        },
      },
      changelog: {
        title: "Redactar las novedades",
        ask: "Resume las fusiones de esta semana para la página de novedades.",
        trace: ["Lectura de 24 mensajes de commit", "Edición de docs/changelog/README.md"],
        reply: "Seis entradas. La semana se lee como una historia y no como lista de fusiones.",
        bullets: [
          "Seis entradas, más recientes primero, una línea cada una.",
          "Los dos refactors internos se unen; nadie fuera del repositorio los notó.",
          "Fechas absolutas, no relativas: estas notas se leen meses después.",
        ],
      },
      importTests: {
        title: "Cubrir la ruta de importación CLI",
        ask: "Añade pruebas de integración para importar sesiones CLI existentes.",
        trace: ["Lectura del módulo de importación", "Ejecución de 48 pruebas"],
        reply: "Todo en verde y una ruta antes sin prueba ya está cubierta.",
        bullets: [
          "Pasan 48 pruebas, incluidas cuatro nuevas.",
          "Un archivo de sesión incorrecto hace fallar la importación, no la App.",
          "Los fixtures viven junto al módulo para que el próximo lector los encuentre.",
        ],
      },
      onboarding: {
        title: "Recortar el texto de onboarding",
        ask: "La primera pantalla parece un manual. Déjala en lo necesario antes del primer Chat.",
        trace: ["Lectura de 4 pantallas de onboarding", "Edición de onboarding.ts en 5 idiomas"],
        reply: "Todo lo eliminado ya lo decía la propia interfaz.",
        bullets: [
          "De 140 palabras a 42.",
          "La explicación de permisos se movió al lugar donde se eligen.",
          "Los cinco idiomas se reescribieron, no se tradujeron automáticamente del inglés.",
        ],
      },
      updatePath: {
        title: "Auditar la ruta de actualización",
        ask: "Recorre la actualización automática y detecta dónde una descarga parcial puede dejar a alguien bloqueado.",
        trace: ["Seguimiento de 3 estados de actualización", "Ejecución de la suite del updater"],
        reply: "Hay un fallo real, justo el que aparece con una conexión inestable.",
        bullets: [
          "Una instalación interrumpida deja el botón en Instalando para siempre.",
          "Todo lo demás se recupera al reiniciar; la descarga continúa desde su ledger.",
          "Solución propuesta: tratar un proceso installer ausente como fase fallida, no pendiente.",
        ],
        status: "Leyendo electron/main/updater.ts",
      },
      settingsRoutes: {
        title: "Renombrar las rutas de ajustes",
        ask: "Cambia /settings/backends a /settings/agents sin romper favoritos.",
        trace: ["12 llamadas encontradas", "12 archivos editados"],
        reply: "Todo renombrado y ningún favorito lo nota.",
        bullets: [
          "12 llamadas renombradas sin búsqueda y reemplazo.",
          "La ruta antigua redirige, así que favoritos y palette siguen llegando.",
          "Pruebas de rutas en verde.",
        ],
      },
      iconGrid: {
        title: "Comparar las dos cuadrículas de iconos",
        ask: "Los iconos laterales parecen un píxel desplazados frente al Composer. ¿Qué cuadrícula está mal?",
        trace: ["Medición de 14 huecos de icono", "Lectura de sidebar-row.tsx"],
        reply: "Ninguna. La desalineación aparente es 1px de aire intencionado.",
        bullets: [
          "Ninguna está mal: ambos huecos son de 16px.",
          "La barra coloca una marca de 14px y el icono del Composer llena el hueco.",
          "Estás viendo el hueco, no el icono.",
        ],
      },
      acp: {
        title: "Explicar el saludo ACP",
        ask: "Explica qué ocurre entre iniciar una CLI y recibir el primer token.",
        trace: ["Lectura del módulo de sesión ACP", "Seguimiento de 6 mensajes"],
        reply: "Tres viajes antes del primer token. Después todo es un solo stream.",
        bullets: [
          "initialize — el client declara qué puede mostrar.",
          "session/new — la CLI abre una sesión en tu directorio.",
          "session/prompt — lo demás se transmite por el mismo canal.",
        ],
      },
    },
    handoff: {
      chatTitle: "Unificar la barra de nav",
      userLabel: "Tú",
      request:
        "¿Puedes simplificar la navegación para que sea fácil de usar en escritorio y en móvil?",
      reply:
        "He preparado un diseño más sencillo en Canvas. Le pediré a Codex que lo implemente y a Kimi que revise la versión móvil.",
      groupLabel: "{count} subagentes",
      completed: "{count} terminados",
      reel: {
        replay: "Repetir la delegación",
        description:
          "Bottega delega el trabajo en Codex y Kimi y abre la conversación de Codex en la tercera columna.",
      },
      inspector: {
        parent: "Chat de origen",
        completed: "Terminado",
        close: "Cerrar los detalles del subagente",
      },
      tasks: {
        codex: {
          title: "Implementar la navegación",
          summary: "Implementado desde Canvas",
          intro:
            "Voy a usar el diseño de Canvas para la navegación de escritorio y comprobar el manejo con el teclado.",
          report:
            "Implementé la navegación en React. Los estados de selección, puntero y enfoque siguen el diseño. Todas las opciones funcionan con el teclado.",
        },
        kimi: {
          title: "Revisar el diseño móvil",
          summary: "Menú compacto revisado",
          intro:
            "Voy a comprobar el menú compacto, las zonas táctiles y las etiquetas en pantallas estrechas.",
          report:
            "El menú cabe en 320 px. Una etiqueta larga ocupa dos líneas y propuse un nombre más corto.",
        },
      },
    },
    build: {
      canvas: {
        chatTitle: "Diseñar la app móvil",
        request: "Diseña la app Weekend Atlas para iPhone: Explore, Trail y Saved.",
        reply:
          "Las tres pantallas están en el Canvas. Pulsa Play para pasar de Explore a una ruta.",
        link: "Ver Canvas",
        feedback: "Comenta una pantalla y elige Enviar al Agente para revisarla.",
        author: "Tú",
        comment: "Pon una foto en cada tarjeta y muestra cuánto dura la caminata.",
        send: "Enviar al Agente",
      },
      device: {
        chatTitle: "Compilar la app de iOS",
        request: "Compila la app a partir del Canvas y ejecútala en el iPhone.",
        reply:
          "Weekend Atlas ya se ejecuta en el iPhone 18 Pro. Recorrí Explore, Trail y Saved y corregí dos cosas:",
        fixes: [
          "El panel ya no tapa la ruta.",
          "Los nombres largos de ruta pasan a otra línea en vez de cortarse.",
        ],
      },
      browser: {
        chatTitle: "Página de inicio",
        request: "Arranca la página de inicio y ábrela en el navegador.",
        reply:
          "Se está ejecutando en {url}, abierta en el panel del navegador. Haz clic en cualquier parte de la página y dime qué cambiar.",
        note: "Usa el verde oscuro de la app y haz este botón más grande.",
        tools: ["Seleccionar", "Región", "Dibujar", "Borrar"],
        attach: "Adjuntar",
      },
    },
    docs: {
      docs: {
        chatTitle: "Lanzamiento piloto",
        request: "Escribe el plan de lanzamiento del piloto de rutas.",
        reply:
          "El plan está en Documentos: las seis primeras rutas, qué revisar antes del piloto y cómo recoger comentarios.",
        link: "Abrir documento",
      },
      slides: {
        chatTitle: "Presentación del piloto",
        request: "Convierte el plan en una presentación corta para el viernes.",
        reply:
          "Tres diapositivas: la propuesta, cómo encontrar una ruta y las seis primeras rutas.",
        link: "Abrir presentación",
      },
      sheets: {
        chatTitle: "Seguimiento del piloto",
        request: "Lleva las rutas del piloto en una hoja de cálculo.",
        reply:
          "Seis rutas con distancia, terreno y fotos. Los totales están en la fila 8 y dos rutas siguen previstas.",
        link: "Abrir hoja",
      },
      base: {
        chatTitle: "Gastos de agosto",
        request: "Añade estos recibos a mi {table}.",
        reply:
          "Añadí 16 filas a {table} en Base. El total es {sum} y cualquier Agente podrá leerlas la próxima vez.",
        link: "Abrir tabla",
      },
    },
    reviewUi: {
      chatTitle: "Validar Weekend Atlas",
      openMapLink: "Abrir mapa",
      viewerTitle: "Weekend Atlas · Revisión de rutas",
      viewerSubtitle: "iOS 26 · Paquete sin conexión",
      themeLight: "Claro",
      themeDark: "Oscuro",
      evidenceLabel: "Evidencia",
      verifiedBadge: "Verificado",
      testedBadge: "Probado",
      chats: {
        journey: {
          request: "/review-ui Recorre Explore, Trail y Saved y genera el mapa de validación.",
          reply:
            "Se capturaron las 3 pantallas principales en iPhone 18 Pro en claro y oscuro y se abrió el mapa sin conexión en el panel navegador.",
        },
        branch: {
          request:
            "/review-ui Comprueba también el reintento sin red y la lista de guardados vacía.",
          reply:
            "Ramas desplegadas bajo 02 Trail: sin conexión conserva la elevación con barra de reintento y la lista vacía devuelve a Explore.",
        },
        evidence: {
          request: "/review-ui Incluye un informe Evidence que separe lo probado de lo omitido.",
          reply:
            "REVIEW.md y journey.json listos: 5 estados validados con SHA-256; el pago real figura como no verificado sin credenciales sandbox.",
        },
      },
      screens: {
        explore: "Inicio · 402×874",
        trail: "Detalle y guardar · Bifurcación",
        saved: "Guardados · Caché local",
      },
      edges: ["Abrir ruta", "Guardar"],
      branchPill: "↳ Ramas: reintento sin red y estado vacío (+2 nodos)",
      branchMeta: "5 capturas reales · 0 simuladas",
      branchPanelTitle: "02 Trail · Ramas límite (2 desplegadas)",
      branchPanelTag: "Captura real",
      branches: [
        {
          title: "Error de carga sin red",
          body: "Mantiene los datos en caché y muestra una barra Reintentar en lugar de pantalla blanca.",
        },
        {
          title: "Lista Guardados vacía",
          body: "Al vaciar guardados muestra una guía clara con botón principal de vuelta a 01 Explore.",
        },
      ],
      evidence: {
        title: "Evidence · Informe honesto de verificación",
        subtitle: "Weekend Atlas · commit 8d4f2a1 · iPhone 18 Pro (402×874)",
        fixtureBadge: "Datos fixture",
        verifiedHeading: "Verificado (3)",
        verified: [
          "Navegación completa Explore → Trail → Saved y sincronización de guardados",
          "Capturas en modo claro y oscuro emparejadas en las 3 pantallas principales",
          "Recuperación sin red y guía de estado vacío verificadas en vivo",
        ],
        unverifiedHeading: "No verificado y limitaciones (2)",
        unverified: "Callback real de Apple Pay (sin credenciales sandbox locales)",
        limitation: "Capturado con rutas fixture locales y no con la API de clima en vivo",
        runtime: "runtime: Bottega Device Panel",
        checksum: "locale: es · SHA-256 verificado",
      },
    },
    baseVisual: {
      schemaLabel:
        "Un recibo enviado a un Chat y la fila que Base registra a partir de él en la columna contigua",
      chatLedger: "Gastos",
      askReceipt: "Registra este recibo.",
      replyReceipt: "Registrado: {row}.",
      typesLabel: "Tipos de columna",
      columnTypes: [
        "Texto",
        "Número",
        "Fecha",
        "Selección",
        "Casilla",
        "URL",
        "Ubicación",
        "Adjunto",
        "Fórmula",
        "Relación",
      ],
      schemaCaption:
        "Base es la tercera columna del Chat, no una ventana aparte. Los nombres de herramienta son los del producto: base_describe lee las columnas y la revisión actual, y base_insert_rows escribe la fila con un identificador dado por quien llama. Este registro usa cuatro de los diez tipos de columna de abajo.",
      viewsLabel:
        "Una misma Base recorriendo sus vistas de tabla, lista, kanban, mapa, gráfico y galería",
      viewNames: ["Tabla", "Lista", "Kanban", "Mapa", "Gráfico", "Galería"],
      viewsCaption:
        "Seis tipos de vista, ni uno más: table, list, kanban, map, chart, gallery. Bajo la barra de pestañas no hay ninguna copia: cada vista lee las mismas dieciocho filas más un filtro, una ordenación y algo de configuración. El kanban agrupa por la columna de selección, el mapa se apoya en la columna de ubicación y la galería en la de adjuntos.",
      chatsLabel:
        "Tres fotogramas de un mismo espacio de trabajo: un Chat que archiva un recibo, la Base de Project donde aterriza la fila y un segundo Chat que relee allí el total del mes",
      chatMonthly: "Gasto mensual",
      askMonthly: "¿Cuánto gasté el mes pasado?",
      replyMonthly: "{count} registros, {sum} en total.",
      baseOwner: "Una misma Base de Project",
      noteFile: "Entrega el recibo:\nla fila la escribe el Agent",
      noteStore: "La fila aterriza en Base,\nno en este Chat",
      noteReuse: "Vuelve a preguntar desde otro Chat",
      noteSame: "y el total se relee\nen esas mismas filas",
      chatsCaption:
        "Tres fotogramas del mismo espacio de trabajo, de arriba abajo. Fuera de la letra manuscrita todo es texto del producto: la fila que nombra la primera respuesta es la primera fila de la Base de debajo, y el total de la última respuesta es la propia fila de resumen de esa Base: al segundo Chat no le dan la respuesta, la lee.",
    },
  },
} satisfies CatalogShape<typeof en>;
