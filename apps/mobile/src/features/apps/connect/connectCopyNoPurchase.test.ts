/**
 * [INPUT]: The committed mobile translation catalogs and the source files of the phone's account, computer and connection screens.
 * [OUTPUT]: A failure when a string of those screens names a purchase or an amount of money in any language, when any string of the phone carries the address of a pricing, purchase, checkout or orders page, and when a file of those screens holds such an address or asks the relay for one.
 * [POS]: Guard of the App Store rule for a companion app: nothing is sold on the phone. The word rule is scoped to the Connect screens because the catalogs also hold the agent's "plan" mode, git's "checkout", the providers' subscription limits, and the plan texts of packages/client-runtime that only the desktop shows.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

const MOBILE_SOURCE = NodePath.resolve(__dirname, "../../..");
const CATALOG_DIRECTORY = NodePath.join(MOBILE_SOURCE, "i18n/translations");

/** Where the phone says something about the account, its computers, or a connection to one. */
const CONNECT_SOURCES = [
  "features/apps/connect",
  "features/cloud",
  "features/connection",
  "features/settings/SettingsAuthRouteScreen.tsx",
];

/**
 * Each language's words for buying, paying, renewing, upgrading, a plan, a price and a
 * subscription, as whole words. A word that also has an everyday meaning in that language is
 * left out or narrowed, and the comment says which: the rule must not fail on "update" or
 * "background".
 */
const PURCHASE_WORDS: Readonly<Record<string, ReadonlyArray<string>>> = {
  en: [
    "buy(?:s|ing)?|bought|purchas(?:e|es|ed|ing)",
    "pay(?:s|ing|ment|ments)?|paid|checkout|billing",
    "renew(?:s|ed|ing|al|als)?|upgrad(?:e|es|ed|ing)",
    "plans?|pric(?:e|es|ed|ing)|subscri(?:be|bes|bed|bing|ber|bers|ption|ptions)",
  ],
  // "comprobar" (to check) and "actualizar" (to update) are everyday words.
  es: [
    "compra(?:r|s|do|da|ndo|mos)?|compre(?:s|n|mos)?|compr[oó]",
    "pag(?:ar|o|os|a|as|ue|ues|uen|ado|ada|ando|amos)|facturaci[oó]n",
    "renov(?:ar|aci[oó]n|aciones|ado|ada|ando)|renuev[ae][sn]?|upgrade",
    "plan(?:es)?|precios?|tarifas?|suscripci(?:[oó]n|ones)|suscrib\\p{L}*",
  ],
  // "segundo plano" is the background, "comprovar" is to prove, and "assinar" and
  // "assinatura" are also to sign and a signature, so only "plano de assinatura" counts.
  "pt-BR": [
    "compra(?:r|s|do|da|ndo|mos)?|compre(?:m|i)?|comprou",
    "pag(?:ar|o|os|a|as|ue|uem|ou|ado|ada|ando|amento|amentos)|cobran[çc]a|faturamento",
    "renov(?:ar|a[çc][ãa]o|a[çc][õo]es|ado|ada|ando)|renov[ae]m?|upgrade",
    "(?<!segundo )planos?|pre[çc]os?",
  ],
  // "arrière-plan" and "premier plan" are the background and the foreground; "mise à jour"
  // is an update.
  fr: [
    "ach(?:at|ats|eter|etez|[èe]te|[èe]tes|et[ée]e?s?)",
    "pay(?:er|ez|[ée]e?s?|ant|e|ement|ements)|paie(?:ment|ments)?|facturation",
    "renouvel(?:er|ez|lement|lements|[ée]e?s?)|renouvelle[sz]?|mise à niveau|mettre à niveau|upgrade",
    "forfaits?|(?<!premier )(?<!second )plans?|prix|tarifs?|tarification|abonnements?|abonn(?:er|ez|[ée]e?s?)",
  ],
  // "Zahl" is a number and "geplant" is scheduled, so only the forms of paying and the noun.
  de: [
    "kauf(?:en|e|st|t)?|gekauft|käufe|erwerben",
    "bezahl\\p{L}*|zahlung\\p{L}*|kostenpflichtig\\p{L}*|abrechnung\\p{L}*",
    "verlänger\\p{L}*|upgrade(?:n|s)?|hochstufen",
    "plan|pläne|tarif(?:e|s)?|preis(?:e|en)?|abo(?:s)?|abonn\\p{L}*",
  ],
  pl: [
    "kup(?:ić|uj|ujesz|no|ienie|ię)|zakup(?:y|u|ów|ić)?",
    "płac(?:ić|isz|ę|enie)|zapłac\\p{L}*|płatn\\p{L}*|opłat\\p{L}*",
    "odn(?:ów|owić|owienie|awianie)\\p{L}*|ulepsz(?:yć|enie)|upgrade",
    "plan(?:u|y|ów|ie|em)?|abonament\\p{L}*|subskrypcj\\p{L}*|cen(?:a|y|ę|nik)\\p{L}*",
  ],
  ru: [
    "куп(?:ить|ите|и|лен|лена|ил)|покуп\\p{L}*|приобре(?:сти|тите|тение)",
    "оплат\\p{L}*|плат(?:ёж|еж|ежи|ить|ный|ная|ное|ные)\\p{L}*|заплат\\p{L}*",
    "продл(?:ить|ите|ение|евать|и)\\p{L}*|апгрейд\\p{L}*",
    "тариф\\p{L}*|план(?:а|ы|ов|у|е|ом)?|подписк\\p{L}*|цен(?:а|ы|у|е)|стоимост[ьи]",
  ],
  sv: [
    "köp(?:a|er|t|te|et)?|inköp",
    "betal\\p{L}*|faktur\\p{L}*",
    "förny(?:a|ar|else|ad|at)\\p{L}*|uppgrader\\p{L}*",
    "plan(?:en|er)?|abonnemang\\p{L}*|prenumer\\p{L}*|pris(?:er|et|sättning)?",
  ],
};

/**
 * The languages that write no spaces between words, matched anywhere in the text. "更新" is
 * both renew and update in Japanese, and "갱신" in Korean, so only their purchase compounds
 * are listed.
 */
const PURCHASE_TERMS: Readonly<Record<string, ReadonlyArray<string>>> = {
  zh: [
    "购买",
    "付费",
    "付款",
    "支付",
    "续费",
    "续订",
    "升级",
    "方案",
    "套餐",
    "价格",
    "定价",
    "订阅",
    "收费",
    "结账",
  ],
  ja: [
    "購入",
    "買う",
    "支払",
    "課金",
    "有料",
    "契約更新",
    "契約を更新",
    "アップグレード",
    "プラン",
    "料金",
    "価格",
    "サブスク",
    "定期購読",
  ],
  ko: [
    "구매",
    "구입",
    "결제",
    "지불",
    "유료",
    "구독 갱신",
    "업그레이드",
    "요금",
    "플랜",
    "가격",
    "구독",
  ],
};

const LOCALES = [...Object.keys(PURCHASE_WORDS), ...Object.keys(PURCHASE_TERMS)];

function purchaseWordPattern(locale: string): RegExp {
  const words = PURCHASE_WORDS[locale];
  if (words !== undefined) {
    // A hyphen joins a compound, so "arrière-plan" does not end in the word "plan".
    return new RegExp(`(?<![\\p{L}\\p{N}-])(?:${words.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  }
  return new RegExp(PURCHASE_TERMS[locale]!.join("|"), "gu");
}

function findPurchaseWords(locale: string, text: string): ReadonlyArray<string> {
  return [...text.matchAll(purchaseWordPattern(locale))].map((match) => match[0]);
}

/**
 * A sign, a code or a word for a currency next to a number, in the order a language writes
 * them: "$4.99", "4,99 €", "USD 30", "30 美元", "1 990 kr".
 */
const CURRENCY =
  "[$€£¥₩₽₹₺]|R\\$|US\\$|zł|kr|руб\\.?|元|円|원|美元|欧元|ドル|달러|" +
  "USD|EUR|GBP|JPY|CNY|RMB|KRW|PLN|RUB|SEK|BRL|" +
  "dollars?|euros?|dólares?|reais|kronor|rubl\\p{L}*|złot\\p{L}*";
const AMOUNT = "\\d+(?:[.,\\s\\u00a0]\\d+)*";
const CURRENCY_AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${CURRENCY})\\s?${AMOUNT}|${AMOUNT}\\s?(?:${CURRENCY})(?![\\p{L}\\p{N}])`,
  "giu",
);

function findCurrencyAmounts(text: string): ReadonlyArray<string> {
  return [...text.matchAll(CURRENCY_AMOUNT)].map((match) => match[0]);
}

/** A word in a host or a path that names a page where something is priced, bought or billed. */
const PURCHASE_PAGE =
  "pric|purchas|checkout|billing|subscri|upgrad|(?<![a-z])(?:buy|pay(?:ments?)?|plans?|orders?)(?![a-z])";

/** An address in running text whose host or path names such a page. */
const PURCHASE_URL = new RegExp(
  `(?:https?:\\/\\/|www\\.|\\b[\\w-]+\\.(?:app|com|io|dev)\\/)[^\\s"'<>)]*(?:${PURCHASE_PAGE})[^\\s"'<>)]*`,
  "giu",
);

/**
 * What a source file can open: an address or a path written as a string, and the relay's
 * requests that answer with the address of the checkout or of the orders.
 */
const LINK_TARGET = /(["'`])((?:https?:\/\/|www\.|\/|[\w-]+\.(?:app|com|io|dev)\/)[^"'`\s]*)\1/gu;
const PURCHASE_LINK_REQUEST = /\b(?:createPlanPurchaseLink|createPlanOrdersLink)\b/gu;

function findPurchaseLinkTargets(source: string): ReadonlyArray<string> {
  const page = new RegExp(PURCHASE_PAGE, "iu");
  return [
    ...[...source.matchAll(LINK_TARGET)]
      .map((match) => match[2]!)
      .filter((target) => page.test(target)),
    ...[...source.matchAll(PURCHASE_LINK_REQUEST)].map((match) => match[0]),
  ];
}

type Catalog = Readonly<Record<string, unknown>>;

function readCatalog(locale: string): Catalog {
  return JSON.parse(
    NodeFS.readFileSync(NodePath.join(CATALOG_DIRECTORY, `${locale}.json`), "utf8"),
  ) as Catalog;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** The words of a catalog message, without the names of its variables and branches. */
function messageText(message: unknown): ReadonlyArray<string> {
  if (typeof message === "string") return [message];
  return Array.isArray(message) ? message.flatMap(partText) : partText(message);
}

function partText(part: unknown): ReadonlyArray<string> {
  if (typeof part === "string") return [part];
  // ["name"] is a variable; ["name", "plural" | "select", branches] picks one branch.
  if (Array.isArray(part)) {
    return isRecord(part[2]) ? Object.values(part[2]).flatMap(messageText) : [];
  }
  if (!isRecord(part)) return [];
  // A <T> element keeps its children in `c` and the branches of a plural in `d.b`.
  const branches = isRecord(part.d) ? part.d.b : undefined;
  return [
    ...("c" in part ? messageText(part.c) : []),
    ...(isRecord(branches) ? Object.values(branches).flatMap(messageText) : []),
  ];
}

function readSources(entry: string): ReadonlyArray<string> {
  const path = NodePath.join(MOBILE_SOURCE, entry);
  if (NodeFS.statSync(path).isDirectory()) {
    return NodeFS.readdirSync(path).flatMap((name) => readSources(NodePath.join(entry, name)));
  }
  return /\.tsx?$/.test(path) && !path.includes(".test.")
    ? [NodeFS.readFileSync(path, "utf8")]
    : [];
}

const connectSource = CONNECT_SOURCES.flatMap(readSources).join("\n");

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * True when the piece is written in the source as text: it stands between the quotes of a
 * string, between a template's placeholders, or between the tags of a <T> element. A bare
 * search would also find the word inside an identifier such as `getPlan`.
 */
function isWrittenAsText(source: string, piece: string): boolean {
  const text = piece.trim();
  if (text.length === 0) return true;
  if (!source.includes(text)) return false;
  return new RegExp(
    `["'\`}>]\\s*${escapeForPattern(text)}\\s*["'\`<]|${escapeForPattern(text)}\\s*\\$\\{`,
    "u",
  ).test(source);
}

const english = readCatalog("en");
const connectKeyCache = new Map<string, boolean>();

/** A catalog key belongs to the Connect screens when each piece of its English text is written there. */
function isConnectKey(key: string): boolean {
  const cached = connectKeyCache.get(key);
  if (cached !== undefined) return cached;
  const pieces = messageText(english[key]);
  const belongs =
    pieces.length > 0 && pieces.every((piece) => isWrittenAsText(connectSource, piece));
  connectKeyCache.set(key, belongs);
  return belongs;
}

describe("the phone sells nothing", () => {
  it("recognizes a purchase word in each language, and not its everyday neighbours", () => {
    const samples: Readonly<Record<string, readonly [purchase: string, everyday: string]>> = {
      en: ["Upgrade your plan to buy more.", "Update required"],
      zh: ["购买方案后自动恢复。", "需要更新"],
      es: ["Compra un plan para continuar.", "Comprobar la actualización de la página"],
      "pt-BR": ["Compre um plano para continuar.", "Atualização em segundo plano"],
      fr: ["Achetez un forfait pour continuer.", "Mise à jour en arrière-plan"],
      de: ["Kaufe einen Tarif, um fortzufahren.", "Anzahl der geplanten Aktualisierungen"],
      ja: ["プランを購入すると再開します。", "アプリを更新"],
      ko: ["요금제를 구매하면 다시 시작됩니다.", "토큰 갱신 필요"],
      pl: ["Kup plan, aby kontynuować.", "Zaplanowane aktualizacje"],
      ru: ["Купите тариф, чтобы продолжить.", "Запланированные обновления"],
      sv: ["Köp en plan för att fortsätta.", "Schemalagda uppdateringar"],
    };
    expect(Object.keys(samples).sort()).toEqual([...LOCALES].sort());
    for (const [locale, [purchase, everyday]] of Object.entries(samples)) {
      expect(findPurchaseWords(locale, purchase), `${locale}: ${purchase}`).not.toEqual([]);
      expect(findPurchaseWords(locale, everyday), `${locale}: ${everyday}`).toEqual([]);
    }
  });

  it("has a word list for every locale the app ships", () => {
    const shipped = NodeFS.readdirSync(CATALOG_DIRECTORY)
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -".json".length));
    expect(shipped.sort()).toEqual([...LOCALES].sort());
  });

  it("reads the words of each shape of catalog message, without its variables", () => {
    expect(messageText("Plain")).toEqual(["Plain"]);
    expect(messageText(["Before ", ["name"], " after"])).toEqual(["Before ", " after"]);
    expect(
      messageText([
        ["count", "plural", { one: [["count"], " thing"], other: [["count"], " things"] }],
      ]),
    ).toEqual([" thing", " things"]);
    // A <T> element with a plural inside.
    expect(
      messageText({
        t: "Plural",
        i: 1,
        d: {
          b: {
            one: { t: "C2", i: 2, c: [{ i: 3, v: "v" }, " item"] },
            other: [{ i: 2, v: "v" }, " items"],
          },
          t: "p",
        },
      }),
    ).toEqual([" item", " items"]);
  });

  it("counts a piece as a screen's own only where the source writes it as text", () => {
    const source = [
      "const title = gt`Before ${{ name: computer.name }} after`;",
      'const label = msg("In quotes");',
      "<T>",
      "  Between tags",
      "</T>;",
      "const plan = await relay.getPlan({ clerkToken });",
    ].join("\n");
    for (const piece of ["Before ", " after", "In quotes", "Between tags"]) {
      expect(isWrittenAsText(source, piece), piece).toBe(true);
    }
    // In the source, and only as part of a name.
    for (const piece of ["Plan", "plan", "relay"]) {
      expect(isWrittenAsText(source, piece), piece).toBe(false);
    }
    expect(isWrittenAsText(source, "Not there")).toBe(false);
  });

  it("finds enough strings of the Connect screens in the catalog for the rules to mean something", () => {
    let found = 0;
    for (const key of Object.keys(english)) {
      if (isConnectKey(key)) found += 1;
      if (found === 50) break;
    }
    expect(found).toBe(50);
  });

  it("recognizes an amount of money in the way each language writes it, and not a plain number", () => {
    for (const amount of [
      "$4.99",
      "US$30",
      "4,99 €",
      "30 USD",
      "EUR 50",
      "¥30",
      "30 美元",
      "30元",
      "3,000円",
      "30,000원",
      "1 990 kr",
      "129 zł",
      "2 990 руб.",
      "R$ 29,90",
      "30 dollars",
    ]) {
      expect(findCurrencyAmounts(`Only ${amount} more`), amount).not.toEqual([]);
    }
    for (const plain of [
      "Ends in 2 days.",
      "还剩 2 天。",
      "Update to 0.2.5",
      "3 computers",
      "Port 3773",
      "${count} of 30",
    ]) {
      expect(findCurrencyAmounts(plain), plain).toEqual([]);
    }
  });

  it("recognizes what a file can open that leads to a pricing, purchase, checkout or orders page", () => {
    for (const line of [
      'void Linking.openURL("https://www.getbottega.app/pricing");',
      "openExternalUrl(`https://billing.example.com/checkout/abc`);",
      'navigate("/orders");',
      "const link = await relay.createPlanPurchaseLink({ clerkToken, payload });",
      "const link = await relay.createPlanOrdersLink({ clerkToken, payload });",
    ]) {
      expect(findPurchaseLinkTargets(line), line).not.toEqual([]);
    }
    for (const line of [
      'import { useGT } from "gt-react-native";',
      'import { payload } from "../payload/order";',
      'void Linking.openURL("https://www.getbottega.app/auth/desktop/");',
      "const plan = await relay.getPlan({ clerkToken });",
    ]) {
      expect(findPurchaseLinkTargets(line), line).toEqual([]);
    }
  });

  it("names no purchase and no amount of money in any string of the Connect screens, in any language", () => {
    const offenders: string[] = [];
    for (const locale of LOCALES) {
      const catalog = readCatalog(locale);
      for (const [key, message] of Object.entries(catalog)) {
        // The translation and its English source are both read: a seed that was never
        // translated is shown in English.
        const text = messageText(message).join(" ");
        const source = messageText(english[key]).join(" ");
        const found = [
          ...findPurchaseWords(locale, text),
          ...findPurchaseWords("en", source),
          ...findCurrencyAmounts(text),
          ...findCurrencyAmounts(source),
        ];
        if (found.length > 0 && isConnectKey(key)) {
          offenders.push(`${locale} ${key}: ${[...new Set(found)].join(", ")}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("opens no pricing, purchase, checkout or orders page from a file of the Connect screens", () => {
    expect(findPurchaseLinkTargets(connectSource)).toEqual([]);
  });

  it("carries no address of a pricing, purchase, checkout or orders page, in any string", () => {
    const offenders: string[] = [];
    for (const locale of LOCALES) {
      for (const [key, message] of Object.entries(readCatalog(locale))) {
        for (const match of messageText(message).join(" ").matchAll(PURCHASE_URL)) {
          offenders.push(`${locale} ${key}: ${match[0]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
