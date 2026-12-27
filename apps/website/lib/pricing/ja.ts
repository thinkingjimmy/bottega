/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Japanese pricing page catalog
 * [POS]: Japanese locale catalog for /ja/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingJa: PricingCatalog = {
  metaTitle: "Bottega 料金 — ローカル無料と Connect プラン",
  metaDescription:
    "Bottega はすべての Agent、App、Base、エディターを含めローカルでは無料。他の端末からパソコンへ接続したいときだけ Bottega Connect の年額プランをご利用ください。",
  hero: {
    title: "ローカルは無料。端末間の接続だけ年額プラン。",
    line1Before: "ローカルは無料",
    line1After: "。",
    line2Before: "端末間の接続だけ",
    line2After: "年額プラン。",
    zeroKeyLabel: "ローカルはずっと無料",
    duoButtonLabel: "Basic と Pro の接続プラン表示を切り替え",
    description:
      "ご自身のパソコン上では、すべての Agent・App・Base・エディターを無料で使えます。スマホや別の端末からパソコンを使いたいときだけ Bottega Connect が必要です。",
    note: "パソコン 3 台分の 7 日間無料トライアル付き。カード登録不要・自動更新なし。",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "自分のパソコンだけで Bottega をフル活用。アカウント不要。",
      unit: "ローカルはずっと無料",
      features: [
        { text: "すべての Agent、App、Base、ビジュアルエディター", kind: "included" },
        { text: "契約中の Codex や Claude Code プランをそのまま利用", kind: "included" },
        { text: "作業ファイルはローカル保存、テレメトリーなし", kind: "included" },
        { text: "Bottega Connect による端末間接続は対象外", kind: "excluded" },
      ],
      cta: "デスクトップ版を無料ダウンロード",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "メインのパソコン 1 台に、スマホや別端末からいつでも接続。",
      unit: "/ 年 · 1 回払い",
      features: [
        { text: "Free の全ローカル機能を含む", kind: "included" },
        { text: "リモート操作をオンにできるパソコン 1 台", kind: "highlight" },
        { text: "スマホ・タブレット・別 PC からのログインは無制限", kind: "included" },
        { text: "新しいパソコンへいつでも移行可能 · 自動更新なし", kind: "included" },
      ],
      cta: "デスクトップ版をダウンロードして開始",
    },
    {
      id: "pro",
      name: "Pro",
      summary: "自宅・職場・開発機をまとめて常時接続。",
      unit: "/ 年 · 1 回払い",
      features: [
        { text: "Basic の全機能を含む", kind: "included" },
        { text: "リモート操作を同時にオンにできるパソコン 3 台", kind: "highlight" },
        { text: "自宅・職場・開発機の間でスレッドをそのまま引き継ぎ", kind: "included" },
      ],
      cta: "デスクトップ版をダウンロードして開始",
    },
  ],
  whyWeCharge: {
    lead: "オープンソースなのに有料プランがある理由は？",
    body: "中継インフラの運用コストや継続開発への投資、費用をかけずに使う選択肢を率直にまとめました。",
    cta: "「有料プランを提供する理由」を読む",
  },
  connect: {
    title: "プランの「台数」はどう数えますか？",
    description:
      "同じ Bottega アカウントでログインするだけで端末がつながります。プランに含まれるのは「リモート操作をオンにしたパソコン」だけ。スマホやタブレット、リモート操作オフのノート PC は無料でログインして操作できます。",
    switcherLabel: "プラン別の接続イメージを切り替え",
    basicTab: "Basic · パソコン 1 台",
    proTab: "Pro · パソコン 3 台",
    clientsHeading: "操作する端末（台数に含まれません）",
    hostsHeadingBasic: "リモート操作がオンのパソコン（1 / 3）",
    hostsHeadingPro: "リモート操作がオンのパソコン（3 / 3）",
    arrowInLabel: "操作端末から Bottega Connect 中継への接続",
    arrowSlot1Label: "Bottega Connect から自宅 Mac Studio（1 台目）への接続",
    arrowSlot2Label: "Bottega Connect から職場 MacBook Pro（2 台目）への接続",
    arrowSlot3Label: "Bottega Connect から Linux 開発機（3 台目）への接続",
    clientPhoneTitle: "スマホ / タブレット",
    clientPhoneNote: "5G やカフェの Wi‑Fi からログイン操作",
    clientLaptopTitle: "2 台目のノート PC",
    clientLaptopNote: "リモート操作はオフのまま、もう 1 台のパソコンを操作",
    clientUnlimitedTitle: "+ 台数無制限",
    clientUnlimitedNote: "追加のスマホ・タブレット・ノート PC · 上限なし",
    hubTitle: "Bottega Connect",
    hubSubtitle: "同一アカウントで自動接続",
    hubCaption: "VPN 不要 · サーバー構築不要 · どのネットワークでも利用可能",
    slot1Title: "自宅 · Mac Studio",
    slot1Note: "リモート操作オン · ローカルで Agent 実行",
    slot2EmptyTitle: "2 台目（Basic では対象外）",
    slot2EmptyNote: "Pro へ上げると 2 台目のパソコンも接続可能に",
    slot3EmptyTitle: "3 台目（Basic では対象外）",
    slot3EmptyNote: "Pro へ上げると 3 台目のパソコンも接続可能に",
    slot2ActiveTitle: "職場 · MacBook Pro",
    slot2ActiveNote: "リモート操作オン · マシン間の引き継ぎに対応",
    slot3ActiveTitle: "検証環境 · Linux 開発機",
    slot3ActiveNote: "リモート操作オン · リモートビルドや常駐タスクを実行",
  },
  faq: {
    title: "料金に関するよくある質問",
    subtitle: "すべての回答をあらかじめ開いた状態でまとめて確認できます。",
    filterLabel: "カテゴリで FAQ を絞り込む",
    allTab: "すべて",
    groups: [
      {
        id: "plans",
        title: "プランとパソコン",
        items: [
          {
            question: "Bottega を使うには必ず課金が必要ですか？",
            answer:
              "いいえ。ご自身のパソコン上で Bottega を使うのは無料で、すべての Agent、App、Base、エディターが含まれます。他の端末からそのパソコンへ接続したい場合のみ有料です。",
          },
          {
            question: "Bottega への支払いと Agent への支払いの違いは？",
            answer:
              "Bottega Connect のプランは端末同士をつなぐサービスへの対価です。Codex や Claude Code など各 Agent の契約は別もので、これまで通り各提供元へお支払いください。",
          },
          {
            question: "パソコンが 2 台あります。どちらのプランを選ぶべきですか？",
            answer:
              "スマホから接続したいのが 1 台だけなら Basic で十分です。2 台目のパソコンもログインしたまま 1 台目を利用できます。両方へ接続したい場合は Pro をお選びください。",
          },
          {
            question: "新しいパソコンへプランを移せますか？",
            answer:
              "はい。新しいパソコンでリモート操作をオンにしてください。プランの台数がいっぱいのときは、Bottega が古いパソコンから 1 ステップで切り替えます。古いパソコンもログインを維持したまま新しいパソコンを使えます。",
          },
          {
            question: "自宅の Wi‑Fi ならプランなしでも接続できますか？",
            answer:
              "できません。リモート操作には、同じ Wi‑Fi 上であっても、どのネットワークでも無料トライアルまたはプランが必要です。",
          },
          {
            question: "4 台以上のパソコンで使いたいです。",
            answer: "必要な台数を添えて support@getbottega.app までメールでお知らせください。",
          },
        ],
      },
      {
        id: "trial",
        title: "トライアルと更新",
        items: [
          {
            question: "無料トライアルはいつ始まりますか？",
            answer:
              "アカウントの最初のパソコンがリモート操作をオンにした時点で始まります。パソコンで初めて Bottega アカウントにログインすると、リモート操作は自動でオンになります。7 日間・パソコン 3 台まで対象で、カード登録は不要です。スマホのみのログインでは開始しません。",
          },
          {
            question: "トライアルが終わるとどうなりますか？",
            answer:
              "終了の 2 日前にパソコンとスマホでお知らせします。終了時点で未購入の場合、リモート操作が一時停止し、どのネットワークからもパソコンへ接続できなくなります。各パソコンでのローカル利用とログイン状態はそのまま維持されます。",
          },
          {
            question: "プラン購入後はどうなりますか？",
            answer:
              "再ログインなしでリモート操作が自動で再開します。1 年間の有効期間はお支払いの時点から始まります。トライアル期間中に購入した場合も同じです。",
          },
          {
            question: "トライアル中に複数台使い、その後 Basic を買うとどうなりますか？",
            answer:
              "お支払いの前に、リモート操作を残すパソコン 1 台を選んでいただきます。残りのパソコンはログインしたまま、その 1 台を利用できます。",
          },
          {
            question: "来年、自動で課金されますか？",
            answer:
              "いいえ。1 回払いで 1 年間使える仕組みです。期限前に Bottega がお知らせします。更新しない場合は、更新するまでリモート操作が一時停止します。",
          },
        ],
      },
      {
        id: "payment",
        title: "お支払い",
        items: [
          {
            question: "どこからプランを購入できますか？",
            answer:
              "パソコン版の Bottega アプリ内から購入できます。モバイルアプリでは販売していません。",
          },
          {
            question: "利用できる支払い方法は？",
            answer:
              "クレジットカード、Apple Pay、Google Pay に対応しています。中国本土のお客様は Alipay と WeChat Pay もご利用いただけます。",
          },
          {
            question: "価格は税込ですか？販売元はどこですか？",
            answer:
              "価格は税抜です。決済画面でお住まいの国や地域に応じた税額が加算されます。お支払いは Waffo Pancake が処理します。Waffo Pancake はこの取引の販売者（seller of record）で、領収書も Waffo Pancake から送信されます。",
          },
          {
            question: "返金はできますか？",
            answer:
              "できません。購入後の返金には対応していません。ただし、法令により返金が義務付けられている場合を除きます。事前に無料トライアルでお試しの上ご判断ください。",
            refundLinkLabel: "返金ポリシーを見る",
          },
        ],
      },
    ],
    contactTitle: "ほかに質問はありますか？",
    contactDescription: "料金、4 台以上のパソコン、領収書についてお気軽にメールでご相談ください。",
    contactCta: "support@getbottega.app へメールする",
  },
};
