/**
 * [INPUT]: The languages of the website.
 * [OUTPUT]: The status copy and the choice of a language.
 * [POS]: The names of features match apps/website.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ServiceId } from "./env.ts";

export const LOCALES = ["en", "zh-CN", "ja", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];

type PerService = Readonly<Record<ServiceId, string>>;

export interface Text {
  readonly label: string;
  readonly appearance: string;
  readonly start: string;
  readonly end: string;
  readonly inspect: string;
  readonly retry: string;
  readonly slowSignIn: string;
  readonly title: string;
  readonly back: string;
  readonly nav: Readonly<{
    menu: string;
    features: string;
    allInOne: string;
    remoteControl: string;
    designNotes: string;
    compare: string;
    pricing: string;
    blog: string;
    changelog: string;
    download: string;
  }>;
  readonly deckTitle: (days: number) => string;
  readonly noticeHeading: Readonly<Record<"slow" | "down" | "unknown", string>>;
  readonly names: PerService;
  readonly allGood: string;
  readonly unknown: string;
  readonly down: PerService;
  readonly slow: PerService;
  /** What a person should know and do while the service is down. */
  readonly advice: PerService;
  /** For sign-in while remote control is not known to work: nothing can be said of connected computers. */
  readonly loginOnly: string;
  readonly states: Readonly<Record<"ok" | "slow" | "down" | "unknown", string>>;
  readonly noData: string;
  readonly past: string;
  readonly pastDown: PerService;
  readonly pastSlow: PerService;
  readonly everyMinute: (time: string) => string;
  readonly lastCheck: (time: string) => string;
  readonly since: (time: string, duration: string) => string;
  readonly told: string;
  readonly lasted: (duration: string) => string;
  readonly duration: (hours: number, minutes: number) => string;
  readonly uptime: (percent: string) => string;
  readonly period: (days: number) => string;
  readonly today: string;
}

export const TEXT: Readonly<Record<Locale, Text>> = {
  en: {
    label: "Service status",
    appearance: "Appearance",
    start: "Started",
    end: "Restored",
    inspect: "Daily status",
    retry: "Please check back in a few minutes.",
    slowSignIn: "Give Bottega a minute to finish signing you in before you try again.",
    title: "Bottega service status",
    back: "Back to website",
    nav: {
      menu: "Site menu",
      features: "Features",
      allInOne: "All-in-one",
      remoteControl: "Remote Control",
      designNotes: "Design Details",
      compare: "How does Bottega compare?",
      pricing: "Pricing",
      blog: "Blog",
      changelog: "Changelog",
      download: "Download",
    },
    deckTitle: (days) => `Core services · Last ${days} days`,
    noticeHeading: {
      slow: "What to expect right now",
      down: "Your local workspace is unaffected",
      unknown: "Status check paused",
    },
    names: { remote: "Remote control", login: "Sign-in", billing: "Purchases and renewals" },
    allGood: "All services are working",
    unknown: "We can’t confirm the status right now",
    down: {
      remote: "Remote control is down",
      login: "Sign-in is down",
      billing: "Purchases and renewals are down",
    },
    slow: {
      remote: "Remote control is slow",
      login: "Sign-in is slow",
      billing: "Purchases and renewals are slow",
    },
    advice: {
      remote:
        "Bottega still works on the computer itself. You don’t need to restart or sign in again. Your devices reconnect on their own.",
      login:
        "You can’t sign in right now. Computers that are already connected keep working for now, but may lose the connection later. Don’t sign out.",
      billing:
        "You can’t buy or renew right now. If you have already paid, it may take longer to show. Please don’t pay again.",
    },
    loginOnly: "You can’t sign in right now. Don’t sign out.",
    states: { ok: "Working", slow: "Slow", down: "Down", unknown: "Not checked" },
    noData: "No checks yet",
    past: "Past interruptions",
    pastDown: {
      remote: "Remote control was down",
      login: "Sign-in was down",
      billing: "Purchases and renewals were down",
    },
    pastSlow: {
      remote: "Remote control was slow",
      login: "Sign-in was slow",
      billing: "Purchases and renewals were slow",
    },
    everyMinute: (time) => `Checked at ${time}. We check every minute.`,
    lastCheck: (time) => `The last check was ${time}.`,
    since: (time, duration) => `Since ${time}, for ${duration} so far.`,
    told: "We have been alerted.",
    lasted: (duration) => `for ${duration}`,
    duration: (h, m) => (h === 0 ? `${m} min` : `${h} h ${m} min`),
    uptime: (percent) => `${percent} uptime`,
    period: (days) => `Last ${days} days`,
    today: "Today",
  },
  "zh-CN": {
    label: "服务状态",
    appearance: "外观",
    start: "中断时间",
    end: "恢复时间",
    inspect: "每日状态",
    retry: "请过几分钟再回来查看。",
    slowSignIn: "请先等一分钟。如果还没登录成功，再试一次。",
    title: "Bottega 服务状态",
    back: "回到官网",
    nav: {
      menu: "网站导航",
      features: "功能",
      allInOne: "All-in-one",
      remoteControl: "远程控制",
      designNotes: "设计细节",
      compare: "Bottega 和其他工具有什么不同？",
      pricing: "定价",
      blog: "博客",
      changelog: "更新日志",
      download: "下载",
    },
    deckTitle: (days) => `核心服务 · 过去 ${days} 天`,
    noticeHeading: {
      slow: "当前影响说明",
      down: "电脑本地使用不受影响",
      unknown: "暂时无法确认状态",
    },
    names: { remote: "远程控制", login: "登录", billing: "购买和续费" },
    allGood: "所有服务正常",
    unknown: "暂时不能确认服务状态",
    down: { remote: "远程控制现在连不上", login: "现在不能登录", billing: "现在不能购买和续费" },
    slow: {
      remote: "远程控制现在比较慢",
      login: "登录现在比较慢",
      billing: "购买和续费现在比较慢",
    },
    advice: {
      remote: "直接在电脑上用 Bottega 不受影响。不用重启，也不用重新登录，恢复后会自己连上。",
      login: "现在不能新登录。已经连上的电脑暂时不受影响，过一会儿也可能连不上。请不要退出账号。",
      billing: "现在不能购买或续费。如果已经付过款，可能会晚一点生效，请不要重复付款。",
    },
    loginOnly: "现在不能登录，请不要退出账号。",
    states: { ok: "正常", slow: "比较慢", down: "中断", unknown: "未检查" },
    noData: "还没有检查",
    past: "过去的中断",
    pastDown: { remote: "远程控制连不上", login: "不能登录", billing: "不能购买和续费" },
    pastSlow: { remote: "远程控制变慢", login: "登录变慢", billing: "购买和续费变慢" },
    everyMinute: (time) => `${time} 检查过，每分钟检查一次。`,
    lastCheck: (time) => `上一次检查是 ${time}。`,
    since: (time, duration) => `从 ${time} 开始，已经 ${duration}。`,
    told: "我们已收到通知。",
    lasted: (duration) => `持续 ${duration}`,
    duration: (h, m) => (h === 0 ? `${m} 分钟` : `${h} 小时 ${m} 分钟`),
    uptime: (percent) => `${percent} 可用`,
    period: (days) => `过去 ${days} 天`,
    today: "今天",
  },
  ja: {
    label: "サービスの稼働状況",
    appearance: "外観",
    start: "発生",
    end: "復旧",
    inspect: "日ごとの状況",
    retry: "数分後にもう一度ご確認ください。",
    slowSignIn: "ログインが完了するまで 1 分ほど待ってから、もう一度お試しください。",
    title: "Bottega サービス状況",
    back: "公式サイトへ戻る",
    nav: {
      menu: "サイトメニュー",
      features: "機能",
      allInOne: "All-in-one",
      remoteControl: "リモート操作",
      designNotes: "デザインの工夫",
      compare: "Bottega と他のツールの違いは？",
      pricing: "料金",
      blog: "ブログ",
      changelog: "更新履歴",
      download: "ダウンロード",
    },
    deckTitle: (days) => `主要サービス · 過去 ${days} 日間`,
    noticeHeading: {
      slow: "現在の影響について",
      down: "パソコン本体での利用は影響なし",
      unknown: "状態を確認できません",
    },
    names: { remote: "リモート操作", login: "ログイン", billing: "購入と更新" },
    allGood: "すべてのサービスが正常です",
    unknown: "現在の状況を確認できません",
    down: {
      remote: "リモート操作に接続できません",
      login: "ログインできません",
      billing: "購入と更新ができません",
    },
    slow: {
      remote: "リモート操作が遅くなっています",
      login: "ログインが遅くなっています",
      billing: "購入と更新が遅くなっています",
    },
    advice: {
      remote:
        "パソコン本体での Bottega の利用には影響ありません。再起動や再ログインは不要です。復旧すると自動でつながります。",
      login:
        "新しくログインできません。接続済みのパソコンは今のところ使えますが、しばらくすると切れることがあります。ログアウトしないでください。",
      billing:
        "現在、購入や更新はできません。すでにお支払い済みの場合は、反映が遅れることがあります。もう一度支払わないでください。",
    },
    loginOnly: "現在ログインできません。ログアウトしないでください。",
    states: { ok: "正常", slow: "遅い", down: "停止中", unknown: "未確認" },
    noData: "まだ確認していません",
    past: "過去の障害",
    pastDown: {
      remote: "リモート操作に接続できない",
      login: "ログインできない",
      billing: "購入と更新ができない",
    },
    pastSlow: {
      remote: "リモート操作の遅延",
      login: "ログインの遅延",
      billing: "購入と更新の遅延",
    },
    everyMinute: (time) => `${time} に確認しました。1 分ごとに確認しています。`,
    lastCheck: (time) => `最後の確認は ${time} です。`,
    since: (time, duration) => `${time} から ${duration}続いています。`,
    told: "運営に通知済みです。",
    lasted: (duration) => duration,
    duration: (h, m) => (h === 0 ? `${m} 分` : `${h} 時間 ${m} 分`),
    uptime: (percent) => `稼働率 ${percent}`,
    period: (days) => `過去 ${days} 日間`,
    today: "今日",
  },
  fr: {
    label: "État des services",
    appearance: "Apparence",
    start: "Début",
    end: "Rétablissement",
    inspect: "État par jour",
    retry: "Revenez dans quelques minutes.",
    slowSignIn: "Attendez une minute pour laisser la connexion aboutir avant de réessayer.",
    title: "État des services Bottega",
    back: "Retour au site",
    nav: {
      menu: "Menu du site",
      features: "Fonctions",
      allInOne: "All-in-one",
      remoteControl: "Contrôle à distance",
      designNotes: "Détails de conception",
      compare: "Qu’est-ce qui distingue Bottega ?",
      pricing: "Tarifs",
      blog: "Blog",
      changelog: "Nouveautés",
      download: "Télécharger",
    },
    deckTitle: (days) => `Services principaux · Sur ${days} jours`,
    noticeHeading: {
      slow: "Ce qu’il faut savoir",
      down: "Bottega reste disponible en local",
      unknown: "Vérification en attente",
    },
    names: {
      remote: "Contrôle à distance",
      login: "Connexion au compte",
      billing: "Achats et renouvellements",
    },
    allGood: "Tous les services fonctionnent",
    unknown: "Impossible de confirmer l’état pour le moment",
    down: {
      remote: "Le contrôle à distance est en panne",
      login: "La connexion au compte est en panne",
      billing: "Les achats et renouvellements sont en panne",
    },
    slow: {
      remote: "Le contrôle à distance est lent",
      login: "La connexion au compte est lente",
      billing: "Les achats et renouvellements sont lents",
    },
    advice: {
      remote:
        "Bottega fonctionne toujours sur l’ordinateur lui-même. Inutile de redémarrer ou de vous reconnecter : vos appareils se reconnecteront seuls.",
      login:
        "Vous ne pouvez pas vous connecter pour le moment. Les ordinateurs déjà connectés fonctionnent encore, mais pourraient perdre la connexion plus tard. Ne vous déconnectez pas.",
      billing:
        "Vous ne pouvez pas acheter ni renouveler pour le moment. Si vous avez déjà payé, la prise en compte peut tarder. Ne payez pas une seconde fois.",
    },
    loginOnly: "Vous ne pouvez pas vous connecter pour le moment. Ne vous déconnectez pas.",
    states: { ok: "Fonctionne", slow: "Lent", down: "En panne", unknown: "Non vérifié" },
    noData: "Pas encore de vérification",
    past: "Interruptions passées",
    pastDown: {
      remote: "Contrôle à distance en panne",
      login: "Connexion au compte en panne",
      billing: "Achats et renouvellements en panne",
    },
    pastSlow: {
      remote: "Contrôle à distance lent",
      login: "Connexion au compte lente",
      billing: "Achats et renouvellements lents",
    },
    everyMinute: (time) => `Vérifié à ${time}. Nous vérifions chaque minute.`,
    lastCheck: (time) => `Dernière vérification : ${time}.`,
    since: (time, duration) => `Depuis ${time}, soit ${duration} pour l’instant.`,
    told: "Nous avons été alertés.",
    lasted: (duration) => `pendant ${duration}`,
    duration: (h, m) => (h === 0 ? `${m} min` : `${h} h ${m} min`),
    uptime: (percent) => `${percent} de disponibilité`,
    period: (days) => `Sur ${days} jours`,
    today: "Aujourd’hui",
  },
  es: {
    label: "Estado de los servicios",
    appearance: "Apariencia",
    start: "Inicio",
    end: "Restablecimiento",
    inspect: "Estado diario",
    retry: "Vuelve a consultar esta página en unos minutos.",
    slowSignIn:
      "Espera un minuto para que se complete el inicio de sesión antes de volver a intentarlo.",
    title: "Estado de los servicios de Bottega",
    back: "Volver al sitio web",
    nav: {
      menu: "Menú del sitio",
      features: "Funciones",
      allInOne: "All-in-one",
      remoteControl: "Control remoto",
      designNotes: "Detalles de diseño",
      compare: "¿En qué se diferencia Bottega?",
      pricing: "Precios",
      blog: "Blog",
      changelog: "Novedades",
      download: "Descargar",
    },
    deckTitle: (days) => `Servicios principales · Últimos ${days} días`,
    noticeHeading: {
      slow: "Qué esperar ahora",
      down: "Tu equipo local sigue funcionando",
      unknown: "Comprobación pendiente",
    },
    names: {
      remote: "Control remoto",
      login: "Inicio de sesión",
      billing: "Compras y renovaciones",
    },
    allGood: "Todos los servicios funcionan",
    unknown: "Ahora no podemos confirmar el estado",
    down: {
      remote: "El control remoto no funciona",
      login: "El inicio de sesión no funciona",
      billing: "Las compras y renovaciones no funcionan",
    },
    slow: {
      remote: "El control remoto va lento",
      login: "El inicio de sesión va lento",
      billing: "Las compras y renovaciones van lentas",
    },
    advice: {
      remote:
        "Bottega sigue funcionando en el propio ordenador. No hace falta reiniciar ni volver a iniciar sesión: tus dispositivos se conectarán solos.",
      login:
        "Ahora no puedes iniciar sesión. Los ordenadores ya conectados siguen funcionando, pero podrían perder la conexión más tarde. No cierres la sesión.",
      billing:
        "Ahora no puedes comprar ni renovar. Si ya has pagado, puede tardar en aplicarse. No pagues otra vez.",
    },
    loginOnly: "Ahora no puedes iniciar sesión. No cierres la sesión.",
    states: { ok: "Funciona", slow: "Lento", down: "No funciona", unknown: "Sin comprobar" },
    noData: "Aún sin comprobaciones",
    past: "Interrupciones anteriores",
    pastDown: {
      remote: "Control remoto sin servicio",
      login: "Inicio de sesión sin servicio",
      billing: "Compras y renovaciones sin servicio",
    },
    pastSlow: {
      remote: "Control remoto lento",
      login: "Inicio de sesión lento",
      billing: "Compras y renovaciones lentas",
    },
    everyMinute: (time) => `Comprobado a las ${time}. Lo comprobamos cada minuto.`,
    lastCheck: (time) => `Última comprobación: ${time}.`,
    since: (time, duration) => `Desde ${time}; lleva ${duration}.`,
    told: "Ya hemos recibido el aviso.",
    lasted: (duration) => `durante ${duration}`,
    duration: (h, m) => (h === 0 ? `${m} min` : `${h} h ${m} min`),
    uptime: (percent) => `${percent} de disponibilidad`,
    period: (days) => `Últimos ${days} días`,
    today: "Hoy",
  },
};

/** The website's paths: `/zh-CN/`. English also has one here, because `/` follows the browser. */
export const localeOfPath = (pathname: string): Locale | null =>
  LOCALES.find((locale) => pathname === `/${locale}` || pathname === `/${locale}/`) ?? null;

export const websiteUrl = (locale: Locale): string =>
  `https://www.getbottega.app/${locale === "en" ? "" : `${locale}/`}`;

export function preferredLocale(header: string | null): Locale {
  const wanted = (header ?? "")
    .split(",")
    .map((part) => {
      const [tag = "", quality] = part.trim().split(/;\s*q=/);
      return {
        language: tag.toLowerCase().split("-")[0],
        quality: quality === undefined ? 1 : Number(quality) || 0,
      };
    })
    .toSorted((a, b) => b.quality - a.quality);
  for (const { language, quality } of wanted) {
    const match = LOCALES.find((locale) => locale.toLowerCase().split("-")[0] === language);
    if (quality > 0 && match !== undefined) return match;
  }
  return "en";
}
