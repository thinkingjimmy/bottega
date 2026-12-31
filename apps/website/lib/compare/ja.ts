/**
 * [INPUT]: Uses the English compare baseline and CompareCatalog parity type
 * [OUTPUT]: Exports the Japanese comparison directory, product comparisons and T3 Code letter
 * [POS]: Japanese translation for /ja/compare/ and /ja/compare/[slug]/
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CompareCatalog } from "./types.ts";

export const compareJa = {
  hub: {
    metaTitle: "Bottega 比較：T3 Code・Codex・Claude・Cursor",
    metaDescription:
      "Bottega と T3 Code・Codex App・Claude Desktop・Cursor を公平に比較。マルチ Agent 対応、ビジュアルエディター、ローカル Base データ、テレメトリーなしの違いを確認できます。",
    title: "Bottega と他ツールの比較",
    introduction:
      "どのツールにも設計上のトレードオフがあります。Bottega が向いている場面と、他のツールが合う場面を率直にまとめました。",
    readComparison: "比較を見る",
    nextComparison: "次の比較を表示",
  },
  ui: {
    allComparisons: "すべての比較",
    updated: "最終更新：2026-12-31",
    methodology: "公開ドキュメントおよび Bottega の現行リリース機能に基づいています。",
    sectionSummary: "ひと目でわかる結論",
    sectionMatrix: "機能比較",
    sectionDifferences: "主な違い",
    chooseBottega: "Bottega が向いている人",
    chooseOther: "{name} が向いている人",
    dimension: "項目",
    bottega: "Bottega",
    versus: "vs",
  },
  pages: {
    "t3-code": {
      competitor: "T3 Code",
      navLabel: "vs T3 Code",
      metaTitle: "Bottega vs T3 Code：ローカルデータ・編集・プライバシー",
      metaDescription:
        "T3 Code の代替をお探しですか？Bottega と T3 Code を Canvas・文書・スライド・表計算エディター、ローカル Base、プライバシーとテレメトリーで比較します。",
      cardSummary:
        "T3 Code のオープン基盤から派生し、ビジュアルエディター・ローカル Base・テレメトリー完全削除を加えました。",
      shortSummary: "コード、差分、Markdown プレビュー",
      title: "Bottega vs T3 Code",
      deck: "Bottega は T3 Code から独立したフォークです。ビジュアルエディターとローカルデータの共有機能を加え、テレメトリーを取り除きました。",
      letter: {
        greeting: "Theo、Julius、そして T3\u00a0Code を支える皆さんへ",
        body: "T3 Code をオープンソースにしてくださり、ありがとうございます。私が毎日使っているツールを、コードを書かない人にも届けたくて Bottega を作りました。皆さんのおかげで実現できました。",
        closing: "感謝を込めて",
      },
      chooseBottega: [
        "テレメトリーを一切望まない（分析・トレース・クラッシュ送信コードをオフではなく削除済み）。",
        "Canvas・文書・スライド・表計算・Base をチャットの隣で使いたい。",
        "Agent を切り替えても引き継げる構造化データをローカル Base に残したい。",
      ],
      chooseOther: [
        "T3 Code の最新アップストリーム機能を公開当日にすぐ使いたい。",
        "既存リポジトリのコード編集だけに集中し、Base やドキュメント編集は不要。",
        "T3 チーム公式の配布版をそのまま使いたい。",
      ],
      matrix: [
        {
          label: "基盤アーキテクチャ",
          bottega: "T3 Code のオーケストレーション基盤からフォーク",
          other: "オリジナルの上流プロジェクト",
        },
        {
          label: "マルチ Agent CLI",
          bottega: "Codex・Claude Code・Kimi・OpenCode・ACP など",
          other: "Codex・Claude Code・Cursor・OpenCode など",
        },
        {
          label: "デザインと使い勝手",
          bottega: "日常の作業向け。モデルと設定項目を縦一列に配置",
          other: "開発者向け。モデルと設定項目を複数の列に配置",
          designNote: "デザインの詳細でモデル選択画面を比較",
        },
        {
          label: "チャット横のエディター",
          bottega: "Canvas・文書・スライド・表計算を内蔵（Open Artifact）",
          other: "コード・Diff・Markdown プレビュー中心",
        },
        {
          label: "ローカル構造化データ（Base）",
          bottega: "6 ビューを備えた Base を内蔵、全 Agent で共有",
          other: "未内蔵",
        },
        {
          label: "テレメトリー・分析",
          bottega: "追跡コードなし（デスクトップ・Web・モバイルから削除）",
          other: "製品分析・接続トレース・モバイルクラッシュ報告あり",
          guide: {
            path: "/blog/disable-t3-code-telemetry/",
            label: "T3 Code テレメトリー無効化とゼロテレメトリー版ガイドを読む",
          },
        },
        {
          label: "上流機能の反映速度",
          bottega: "エンジン更新を定期的に取り込み",
          other: "T3 Code の新機能を最速で提供",
        },
        {
          label: "ライセンス",
          bottega: "コア MIT（同梱エディターは各ライセンス）",
          other: "オープンソース（MIT）",
        },
      ],
      differences: [
        {
          heading: "設定でオフにするのではなく、追跡コード自体を削除",
          body: "Bottega では分析・接続トレース・モバイルのクラッシュ報告をすべて製品コードベースから削除し、自動テストで監視しています。ビルド設定やフラグで有効化されることはありません。",
        },
        {
          heading: "コードと Diff の先までひとつの画面で",
          body: "T3 Code の強みである開発基盤を保ちつつ、Canvas・文書・スライド・表計算エディターとローカル Base を追加。設計や資料、データもそのまま残せます。",
        },
        {
          heading: "更新タイミングについての正直な違い",
          body: "独自の UI・エディター・プライバシー保証を維持しながら上流を同期するため、T3 Code の最新コーディング機能は少し遅れて届きます。コード編集のみなら T3 Code も非常に優れた選択肢です。",
        },
      ],
    },
    "codex-app": {
      competitor: "Codex App",
      navLabel: "vs Codex App",
      metaTitle: "Bottega vs Codex App：マルチ Agent 環境",
      metaDescription:
        "Bottega と OpenAI Codex App を比較。公式 Codex CLI をそのまま使いながら、Claude Code・Kimi Code・OpenCode・Canvas・ローカル Base も一緒に使えます。",
      cardSummary:
        "お持ちの OpenAI プランで公式 Codex CLI を使いつつ、Claude Code や Kimi・OpenCode へ自由に切り替えられます。",
      shortSummary: "OpenAI 公式の Codex 連携",
      title: "Bottega vs Codex App",
      deck: "Codex App は OpenAI の Codex 体験に特化しています。Bottega なら公式 Codex CLI をそのまま使いつつ、Claude Code・Kimi Code・OpenCode やビジュアルエディターも並べて使えます。",
      chooseBottega: [
        "Codex に加えて Claude Code・Kimi Code・OpenCode も使い分け、ひとつのワークスペースにまとめたい。",
        "Claude で Canvas 設計し、実装を Codex、モバイル確認を Kimi へ任せる連携をしたい。",
        "オープンソースでローカル Base・文書/スライド/表計算エディター・テレメトリーなしを重視する。",
      ],
      chooseOther: [
        "OpenAI の Codex のみを使い、他のコーディング Agent へ切り替えることがない。",
        "OpenAI 公式のデスクトップクライアントとクラウド連携を重視する。",
        "Canvas やスライド・表計算エディター、ローカル Base は不要。",
      ],
      matrix: [
        {
          label: "Codex 対応",
          bottega: "公式 Codex CLI（自分のアカウント・モデル・承認設定）",
          other: "OpenAI 公式の Codex 統合",
        },
        {
          label: "他の AI Agent",
          bottega: "Claude Code・Kimi Code・OpenCode・Cursor・Pi・ローカル ACP",
          other: "OpenAI Codex 中心",
        },
        {
          label: "Agent 間の引き継ぎ",
          bottega: "同じチャット内で別 Agent にサブタスクを委任",
          other: "単一ベンダー中心",
          guide: {
            path: "/blog/use-claude-code-and-codex-together/",
            label: "Claude Code と Codex の併用ワークフローを読む",
          },
        },
        {
          label: "チャット横のエディター",
          bottega: "Canvas・文書・スライド・表計算を内蔵",
          other: "コードと Diff 中心",
        },
        {
          label: "ローカル構造化データ",
          bottega: "Base を内蔵し全チャット・Agent で共有",
          other: "未内蔵",
        },
        {
          label: "スマホからのリモート操作",
          bottega: "Bottega Connect で iOS・Android（折りたたみ対応）から操作",
          other: "ベンダー独自の提供形態",
        },
        {
          label: "オープンソース・テレメトリー",
          bottega: "コア MIT、追跡コードなし",
          other: "クローズドソース",
        },
      ],
      differences: [
        {
          heading: "公式 Codex CLI のまま、ベンダーに縛られない",
          body: "Bottega は公式 Codex CLI をそのまま動かすため、モデルも承認ルールもそのまま。別のモデルが適した作業では、同じサイドバーからすぐ切り替えられます。",
        },
        {
          heading: "画面を見て、指して直すワークフロー",
          body: "コードの差分だけでなく、Canvas・iOS/Android シミュレーター・内蔵ブラウザーをチャット横に配置。要素をクリックして Codex に修正を伝えられます。",
        },
        {
          heading: "ローカル保存・オープンソース・追跡なし",
          body: "会話もファイルも Base もすべて自分のパソコン上のファイルとして保存。Bottega 独自のコードは MIT ライセンスで追跡コードを含みません。",
        },
      ],
    },
    "claude-desktop": {
      competitor: "Claude Desktop",
      navLabel: "vs Claude Desktop",
      metaTitle: "Bottega vs Claude Desktop：開発とローカルデータ",
      metaDescription:
        "開発やローカルデータ管理向けの Claude Desktop 代替を比較。マルチ Agent 対応、ローカルフォルダー保存、編集可能な Canvas/Base、プライバシーの違いを解説。",
      cardSummary:
        "ローカルの Claude Code を Codex や OpenCode と並べて使い、会話もデータも自分のフォルダーに保存できます。",
      shortSummary: "Artifacts とチャット",
      title: "Bottega vs Claude Desktop",
      deck: "Claude Desktop は Anthropic 公式の洗練されたデスクトップアプリです。Bottega は Claude Code を他の Agent と併用しつつ、会話もデータも自分のパソコンに置きたい人のためのワークスペースです。",
      chooseBottega: [
        "Claude Code と Codex・Kimi Code・OpenCode をひとつのワークスペースで使い分けたい。",
        "会話・添付ファイル・文書・Base データをクラウドではなく自分のローカルフォルダーに保存したい。",
        "パソコン上の Agent をスマホから操作でき、テレメトリーもない環境がほしい。",
      ],
      chooseOther: [
        "Claude のみを使い、Anthropic 公式のチャット体験とクラウド履歴を重視する。",
        "ローカルの CLI を入れず、Anthropic のクラウド機能だけで完結させたい。",
        "ローカルフォルダー中心の作業環境よりも汎用クラウドチャットを求めている。",
      ],
      matrix: [
        {
          label: "Claude 対応",
          bottega: "ローカルの公式 Claude Code CLI（既存プラン利用）",
          other: "Anthropic 公式デスクトップアプリ・クラウド Claude",
        },
        {
          label: "他の AI Agent",
          bottega: "Codex・Kimi Code・OpenCode・Cursor・Pi・ローカル ACP",
          other: "Claude のみ",
        },
        {
          label: "会話とデータの保存先",
          bottega: "選んだローカルフォルダー（コピーでバックアップ可能）",
          other: "主に Anthropic クラウドに保存",
        },
        {
          label: "チャット横のエディター",
          bottega: "編集可能な Canvas・文書・スライド・表計算・Base",
          other: "チャット内の Artifact プレビュー",
        },
        {
          label: "アプリ検証とプレビュー",
          bottega: "Canvas・iOS/Android シミュレーター・ブラウザー指摘",
          other: "専用の開発ワークスペースではない",
          guide: {
            path: "/blog/claude-code-visual-ui-review/",
            label: "ビジュアル UI レビューとシミュレータ活用ガイドを読む",
          },
        },
        {
          label: "同期とリモート操作",
          bottega: "任意で Bottega Connect を使い、スマホからリモート操作",
          other: "Anthropic アカウントによるクラウド同期",
        },
        {
          label: "オープンソース・テレメトリー",
          bottega: "コア MIT、追跡コードなし",
          other: "クローズドソース",
        },
      ],
      differences: [
        {
          heading: "作業はクラウドではなく、自分のフォルダーに",
          body: "Bottega では会話も文書も Base もパソコン上のファイルです。明日 Claude から Codex へ切り替えても、履歴やデータが置き去りになりません。",
        },
        {
          heading: "アプリ開発から資料作成までひと続きに",
          body: "ローカル Claude Code CLI と Canvas・文書・スライド・表計算・Base・シミュレーターを同じ画面に統合し、その場で編集・再利用できます。",
        },
        {
          heading: "公式 Claude Code の体験をそのまま拡張",
          body: "お持ちの Claude プランで公式 CLI を直接動かせます。Agent 間で作業を引き継いだり、スマホから操作したりできます。",
        },
      ],
    },
    cursor: {
      competitor: "Cursor",
      navLabel: "vs Cursor",
      metaTitle: "Bottega vs Cursor：追加契約不要の Agent 作業台",
      metaDescription:
        "Bottega と Cursor を比較。AI コード IDE と、既存の CLI プランで複数 Agent・ビジュアル編集・ローカルデータを操る Agent ファースト環境の違いと併用方法を解説。",
      cardSummary:
        "Cursor は AI コード IDE。Bottega は複数 Agent の指揮・ビジュアル編集・ローカルデータ管理に特化し、追加契約も不要です。",
      shortSummary: "多機能な AI コードエディター",
      title: "Bottega vs Cursor",
      deck: "Cursor はコードを直接書くための AI IDE です。Bottega は複数の Agent を並行して指揮し、デザインや文書、データまで扱うためのワークスペースで、両方を併用する開発者も多くいます。",
      chooseBottega: [
        "既存のサブスクリプションを使って Codex・Claude Code・Kimi Code・OpenCode（さらに Cursor Agent も）を並べて動かしたい。",
        "コードだけでなく、Canvas・文書・スライド・表計算・Base までチャット横で完結させたい。",
        "オープンソースでテレメトリーがなく、外出先からスマホで操作できる環境がほしい。",
      ],
      chooseOther: [
        "VS Code ベースのフル IDE で、Tab 補完・デバッガー・拡張機能を使いながら自分でコードを書きたい。",
        "複数の CLI を管理せず、1 つの IDE サブスクリプションにまとめたい。",
        "複数 Agent の統括よりも、エディター内で 1 行ずつ編集する時間が長い。",
      ],
      matrix: [
        {
          label: "製品カテゴリー",
          bottega: "Agent ファーストのワークスペース（IDE と併用可能）",
          other: "フル AI コードエディター / IDE（VS Code 派生）",
        },
        {
          label: "料金と契約",
          bottega: "アプリは無料、お持ちの Agent プランや API キーを利用",
          other: "Cursor 独自の有料プランと従量課金",
        },
        {
          label: "行内編集・Tab 補完",
          bottega: "Agent への委任・Diff 確認・ビジュアル指摘に特化",
          other: "強力な Tab 補完と行内編集",
        },
        {
          label: "マルチ Agent CLI",
          bottega: "公式 Codex・Claude Code・Kimi・OpenCode・Cursor・ACP",
          other: "Cursor 内蔵 Agent とモデルルーター",
          guide: {
            path: "/blog/open-source-gui-claude-code-codex/",
            label: "オープンソース GUI ガイドを読む",
          },
        },
        {
          label: "文書・スライド・表計算・Base",
          bottega: "ビジュアルエディターとローカル Base を内蔵",
          other: "コード編集中心",
        },
        {
          label: "モバイルリモート操作",
          bottega: "Bottega Connect で iOS・Android から操作",
          other: "デスクトップ IDE + Web バックグラウンド Agent",
        },
        {
          label: "オープンソース・テレメトリー",
          bottega: "コア MIT、追跡コードなし",
          other: "クローズドソース",
        },
      ],
      differences: [
        {
          heading: "IDE の置き換えではなく、頼れる相棒",
          body: "Bottega を使うために Cursor を手放す必要はありません。細かい編集は Cursor に任せ、複数 Agent の並行実行やデザイン・資料作成を Bottega で進める併用が自然です。",
        },
        {
          heading: "既存の AI プランに上乗せ料金なし",
          body: "Bottega 本体は無料で、各 Agent の公式 CLI に直接接続します。デスクトップ UI のために二重課金する必要はありません。",
        },
        {
          heading: "コード以外の成果物もその場で編集",
          body: "画面デザイン、仕様書、スライド、Base のデータ管理までチャットの隣で直接編集できるため、IDE で生ファイルを追う手間が減ります。",
        },
      ],
    },
  },
} satisfies CompareCatalog;
