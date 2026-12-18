/**
 * [INPUT]: Uses PricingCatalog contract from ./types
 * [OUTPUT]: Exports the Japanese pricing page catalog
 * [POS]: Japanese locale catalog for /ja/pricing/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PricingCatalog } from "./types";

export const pricingJa: PricingCatalog = {
  metaTitle: "料金",
  metaDescription:
    "Bottega はすべての Agent、App、Base、エディターを含めローカルでは無料。他の端末からパソコンへ接続したいときだけ Bottega Connect の年額プランをご利用ください。",
  hero: {
    title: "ローカルは無料。端末間の接続だけ年額プラン。",
    description:
      "ご自身のパソコン上では、すべての Agent・App・Base・エディターを無料で使えます。スマホや別の端末からネットワーク越しにパソコンへ接続したいときだけ Bottega Connect が必要です。",
    note: "パソコン 3 台分の 7 日間無料トライアル付き。カード登録不要・自動更新なし。",
  },
  plans: [
    {
      id: "free",
      name: "Free",
      summary: "自分のパソコンだけで Bottega をフル活用。サブスクリプション不要。",
      price: "$0",
      unit: "ローカルはずっと無料",
      features: [
        { text: "すべての Agent、App、Base、ビジュアルエディター", kind: "included" },
        { text: "契約中の Codex や Claude Code などのプランをそのまま利用", kind: "included" },
        {
          text: "作業ファイルは自分のパソコンに保存、Bottega からのテレメトリーなし",
          kind: "included",
        },
        { text: "Bottega Connect による端末間接続は対象外", kind: "excluded" },
      ],
      cta: "デスクトップ版を無料ダウンロード",
      note: "ログインなしでもローカル利用可能",
    },
    {
      id: "basic",
      name: "Basic",
      summary: "メインのパソコン 1 台に、スマホや別端末からいつでも接続したい方に。",
      price: "$30",
      unit: "/ 年 · 1 回払いで 1 年間利用",
      features: [
        { text: "Free の全ローカル機能を含む", kind: "included" },
        { text: "外部から接続できるパソコン枠 1 台分", kind: "highlight" },
        {
          text: "スマホ・タブレット・別のパソコンからのログイン操作は台数無制限",
          kind: "included",
        },
        { text: "買い替え時も新しいパソコンへ枠をいつでも移動可能", kind: "included" },
        { text: "自動課金なし。期限前にパソコンとスマホでお知らせ", kind: "included" },
      ],
      cta: "デスクトップ版をダウンロードして開始",
      note: "パソコン版でログインすると 7 日間無料トライアル開始（カード不要）",
    },
    {
      id: "pro",
      name: "Pro",
      badge: "複数台におすすめ",
      summary: "自宅・職場・開発機を行き来し、すべてのパソコンへ常時接続したい方に。",
      price: "$50",
      unit: "/ 年 · 1 回払いで 1 年間利用",
      features: [
        { text: "Free の全ローカル機能を含む", kind: "included" },
        { text: "外部から接続できるパソコン枠 3 台分", kind: "highlight" },
        {
          text: "スマホから 3 台すべてに直接接続し、パソコン間でタスクを引き継ぎ",
          kind: "included",
        },
        { text: "端末間でパソコン枠をいつでも再割り当て可能", kind: "included" },
        { text: "4 台以上必要な場合は support@getbottega.app へご連絡ください", kind: "included" },
      ],
      cta: "デスクトップ版をダウンロードして開始",
      note: "パソコン版 Bottega で購入。トライアル中なら終了日から 1 年開始",
    },
  ],
  billingBar: [
    "お支払い方法：カード、Apple Pay、Google Pay（中国本土では Alipay・WeChat Pay にも対応）。",
    "価格は税抜です。決済と領収書発行はオンライン販売事業者（Merchant of Record）の Waffo が行います。",
  ],
  connect: {
    title: "パソコンの「接続枠」とは？",
    description:
      "同じ Bottega アカウントでログインするだけで端末がつながります。接続枠は「外部から接続を受け入れるパソコンの台数」を決め、枠のないスマホや 2 台目のパソコンからもログインして操作できます。",
    switcherLabel: "プラン別の接続イメージを切り替え",
    basicTab: "Basic · 1 台枠",
    proTab: "Pro · 3 台枠",
    clientsHeading: "操作する端末（枠を消費しません）",
    hostsHeadingBasic: "接続枠を持つパソコン（1 / 3）",
    hostsHeadingPro: "接続枠を持つパソコン（3 / 3 稼働中）",
    arrowInLabel: "操作端末から Bottega Connect 中継への接続",
    arrowSlot1Label: "Bottega Connect から自宅 Mac Studio（枠 1）への接続",
    arrowSlot2Label: "Bottega Connect から職場 MacBook Pro（枠 2）への接続",
    arrowSlot3Label: "Bottega Connect から Linux 開発機（枠 3）への接続",
    clientPhoneTitle: "スマホ / iPad",
    clientPhoneNote: "5G やカフェの Wi‑Fi からログイン操作",
    clientLaptopTitle: "2 台目のノート PC",
    clientLaptopNote: "枠なしでも接続枠のあるホスト PC を遠隔操作",
    hubTitle: "Bottega Connect",
    hubSubtitle: "同一アカウントで自動接続",
    hubCaption: "VPN 不要 · サーバー構築不要 · どのネットワークでも利用可能",
    slot1Title: "自宅 · Mac Studio",
    slot1Note: "枠 1 · 外部接続を受信、ローカルで Agent 実行",
    slot2EmptyTitle: "枠 2（未使用）",
    slot2EmptyNote: "Pro へ上げると 2 台目のパソコンも接続可能に",
    slot3EmptyTitle: "枠 3（未使用）",
    slot3EmptyNote: "Pro へ上げると 3 台目のパソコンも接続可能に",
    slot2ActiveTitle: "職場 · MacBook Pro",
    slot2ActiveNote: "枠 2 · 外部接続とマシン間引き継ぎに対応",
    slot3ActiveTitle: "検証環境 · Linux 開発機",
    slot3ActiveNote: "枠 3 · リモートビルドや常駐タスクを受信",
    footBasic:
      "Basic（年 $30）：メイン PC 1 台が接続を受け入れ、スマホや 2 台目のノート PC から操作できます。",
    footPro:
      "Pro（年 $50）：3 台すべてのパソコンが接続を受け入れ、スマホからの切り替えや 3 台間のタスク引き継ぎができます。",
    footTransfer: "新しいパソコンへの枠移動は設定からいつでも可能",
    takeaways: [
      {
        title: "自宅 Wi‑Fi でも 5G でも同じ仕組み",
        body: "端末間のすべての接続は Bottega Connect 経由で行われるため、ネットワークの種類に関わらずトライアルまたはプランが必要です。",
      },
      {
        title: "期限切れでもローカル作業は止まらない",
        body: "自動更新はありません。未更新時は Connect のみ一時停止し、各パソコン上の Bottega とログイン状態はそのまま使えます。",
      },
      {
        title: "枠は端末固定ではなくアカウントに紐づく",
        body: "新しいパソコンへいつでも枠を移せます。古いパソコンもログインを保ったまま新しいパソコンを操作できます。",
      },
    ],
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
              "はい。Bottega 内でプランの枠を新しいパソコンへ割り当て直せます。古いパソコンもログインを維持したまま新しいパソコンを使えます。",
          },
          {
            question: "自宅の Wi‑Fi ならプランなしでも接続できますか？",
            answer:
              "できません。端末間のすべての接続には、どのネットワークであっても無料トライアルまたはプランが必要です。",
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
              "パソコンで Bottega アカウントにログインした瞬間から始まります。7 日間・パソコン 3 台まで対象で、カード登録は不要です。スマホのみのログインでは開始しません。",
          },
          {
            question: "トライアルが終わるとどうなりますか？",
            answer:
              "終了の 2 日前にパソコンとスマホでお知らせします。終了時点で未購入の場合、Connect が一時停止し、どのネットワークからもパソコンへ接続できなくなります。各パソコンでのローカル利用とログイン状態はそのまま維持されます。",
          },
          {
            question: "プラン購入後はどうなりますか？",
            answer:
              "再ログインなしで Connect が自動再開します。トライアル期間中に購入した場合、1 年間の契約期間はトライアル終了日から始まるため、残り日数は無駄になりません。",
          },
          {
            question: "トライアル中に複数台使い、その後 Basic を買うとどうなりますか？",
            answer:
              "枠を残すパソコン 1 台を選んでいただきます。残りのパソコンはログインしたまま、その 1 台を利用できます。",
          },
          {
            question: "来年、自動で課金されますか？",
            answer:
              "いいえ。1 回払いで 1 年間使える仕組みです。期限前に Bottega がお知らせします。更新しない場合は、更新されるまで Connect が一時停止します。",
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
              "価格は税抜です。決済画面でお住まいの国や地域に応じた税額が加算されます。注文処理はオンライン販売事業者（Merchant of Record）である Waffo が行い、領収書も Waffo から送信されます。",
          },
          {
            question: "返金はできますか？",
            answer:
              "できません。購入後の返金には対応していません。事前に無料トライアルでお試しの上ご判断ください。",
            refundLinkLabel: "返金ポリシーを見る",
          },
        ],
      },
    ],
    contactTitle: "ほかに質問はありますか？",
    contactDescription:
      "料金、4 台以上のパソコン枠、領収書についてお気軽にメールでご相談ください。",
    contactCta: "support@getbottega.app へメールする",
  },
};
