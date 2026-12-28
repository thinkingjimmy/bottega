/**
 * [INPUT]: Uses the English baseline and CatalogShape parity type
 * [OUTPUT]: Exports the complete Japanese website catalog, including interactive design comparisons
 * [POS]: Japanese translation of every visitor-visible website string
 * [PROTOCOL]: Update this header when making changes.
 */

import type { CatalogShape } from "../catalog-shape.ts";
import type { en } from "./en.ts";

export const ja = {
  meta: {
    siteTitle: "Bottega — AI エージェントワークスペース",
    siteDescription:
      "Codex、Claude Code、Kimi Code、OpenCode をひとつのデスクトップに。お持ちのプランのままアプリを作り、すべてのデータをローカルに保存できます。",
    socialImageAlt:
      "Bottega：Codex、Claude Code、Kimi Code、OpenCode をまとめるデスクトップワークスペース",
  },
  language: { label: "言語", selected: "選択中" },
  theme: {
    toggle: "現在のテーマは{current}です。{next}に切り替えます。",
    auto: "システム設定（{system}）",
    light: "ライト",
    dark: "ダーク",
  },
  nav: {
    menu: "サイトメニュー",
    features: "機能",
    pricing: "料金",
    designNotes: "デザインの工夫",
    designNotesCopy: "毎日使うモデル選択画面の工夫を紹介します。",
    compare: "Bottega と他のツールの違いは？",
    artwork: {
      ask: "質問を入力",
      effort: "推論の強度",
      high: "高",
      speed: "速度",
      fast: "高速",
    },
    blog: "ブログ",
    changelog: "更新履歴",
  },
  designNotes: {
    metaDescription:
      "Bottega と T3 Code でモデル選択・プロンプト退避・画像表示を、Bottega と Codex で長い会話から過去の質問を探す仕組みを比べます。",
    introduction:
      "実際の画面を見比べながら、Bottega の心地よい操作感の裏にある判断をまとめました。",
    hero: {
      line1Before: "毎日使う",
      line1After: "細部の工夫",
      line2Before: "なぜ",
      line2After: "こう設計したか",
      sliderLabel: "推論の強さを切り替える",
      coversLabel: "2 枚の表紙を広げる・重ねる",
      filterLabel: "エリアごとにデザインの工夫を絞り込む",
      scrollLeft: "前のカテゴリーを見る",
      scrollRight: "他のカテゴリーを見る",
      cards: {
        effort: "推論の強さ",
        high: "高",
        shortQuestion: "どっちの表紙？",
        shortFollowup: "タイトル左上",
      },
    },
    categories: {
      all: "すべて",
      composer: "入力と操作",
      reading: "会話と閲覧",
    },
    modelPicker: {
      title: "3 つの設定を縦一列に",
      rationale:
        "T3 Code では、モデルを選んだあと、右を見て推論の強度を調整し、左下に戻って速度を選びます。Bottega では上から順に選べるように、3 つの設定を縦に並べました。",
      motion:
        "推論の強度を変えると、スライダーの色も変わります。「高速」を選ぶと光の筋が流れ、「超高速」にすると光も速くなります。",
      description:
        "白い線が視線の動きを示します。T3 Code では左右に移動し、Bottega ではプロバイダー、モデル、推論の強度、応答速度の順に真下へ進みます。",
    },
    promptStash: {
      title: "退避ボタンを入力欄の中に収める",
      intro:
        "私はこの退避機能がとても気に入っています。プロンプトを書いている途中で別のことを先に聞きたくなったら、⌘S（Windows / Linux は Ctrl+S）で下書きを退避して入力欄を空にできます。戻したいときは「退避」を押すか、空の入力欄でもう一度 ⌘S を押すだけです。",
      rationale:
        "ただ、T3 Code の配置はあまりしっくりきませんでした。入力欄の外側にタブが突き出ていて主張が強く、入力中も少し目障りです。データの帰属で考えると退避した内容は入力欄のものなので、Bottega では退避ボタンを入力欄の中に入れました。さらに邪魔にならないよう、文字を打ち始めるとボタンも消えます。",
      caption:
        "「退避」を開くか、両方の入力欄に何か打ってみてください。T3 Code は上のタブが外に残ったままですが、Bottega は入力を始めるとボタンが消えます。書いた内容は ⌘S（Windows / Linux は Ctrl+S）で退避できます。",
      demo: {
        placeholder: "何でも聞いてください…",
        t3InputLabel: "T3 Code の入力欄",
        bottegaInputLabel: "Bottega の入力欄",
        stash: "退避",
        openStash: "退避したプロンプト {count} 件。一覧を開く",
        closeStash: "退避一覧を閉じる",
        stashedPrompts: "退避したプロンプト",
        restorePrompt: "退避したプロンプトを復元：{prompt}",
        deletePrompt: "退避したプロンプトを削除",
        sendPrompt: "送信",
        reset: "リセット",
        justNow: "たった今",
        samples: [
          {
            text: "今週のショートカットと入力欄の変更をまとめた更新履歴の下書きを作って",
            time: "3 分前",
          },
          {
            text: "狭い画面でモバイル下部のボタンが詰まらないか確認して",
            time: "18 分前",
          },
        ],
      },
    },
    imageStack: {
      title: "1 つのメッセージに 2 枚の画像",
      rationale:
        "T3 Code では表紙が 2 枚並び、右端のコンパスが一部切れます。Bottega では、質問のすぐ上に 1 枚目が丸ごと収まるように画像を重ねました。",
      caption:
        "1 枚目を押してみてください。T3 Code ではすぐにプレビューが開きます。Bottega では 2 枚が縦に並び、見たい方を選べます。",
      demo: {
        question: "この記事の表紙、どっちがいい？",
        tools: "製図道具とコンパス",
        paper: "紙と筆と墨つぼ",
        expand: "展開 2",
        collapse: "折りたたむ",
        expandImages: "画像を 2 枚展開",
        collapseImages: "画像を折りたたむ",
        preview: "「{image}」をプレビュー",
        close: "プレビューを閉じる",
        previous: "前の画像",
        next: "次の画像",
      },
    },
    threadDirectory: {
      title: "8 日続いた会話から、水曜の質問を探すには？",
      rationale:
        "表紙を選んだのは水曜。でも、何回目の質問だったかは覚えていません。Codex の目次には、質問するたびに短い線が 1 本増えます。Bottega では昨日までの質問を 1 日 1 本にまとめ、今日の分は質問ごとに表示します。",
      caption: "線にカーソルを合わせると質問が表示され、質問をクリックするとその会話に戻れます。",
      touchCaption: "線をタップして質問を選ぶと、その会話に戻れます。",
      demo: {
        marks: "線 {count} 本",
        turns: "{count} 回のやり取り",
        today: "今日",
        back: "目次に戻る",
      },
      messages: {
        illustrate: [
          "記事の挿絵を 2 枚描いて",
          "1 枚目はコンパスと定規、2 枚目は紙と筆にしました。",
        ],
        background: ["背景は両方とも生成りで", "どちらも温かみのある白にしました。"],
        compass: ["コンパスを少し左へ", "中央に少し寄せて、右側に余白を作りました。"],
        simplify: ["2 枚目をもっとシンプルに", "紙と筆と墨つぼだけを残しました。"],
        landscape: ["どちらも横長で書き出して", "どちらも 16∶9 で書き出しました。"],
        compare: ["2 枚の挿絵を並べて", "左に製図道具、右に紙と筆を並べました。"],
        thumbnail: ["小さくても見やすいのは？", "2 枚目です。黒い机に白い紙がよく映えます。"],
        coverAnswer: "1 枚目です。コンパスと定規で、ものづくりの話だと伝わります。",
        title: ["タイトルを左上に置いてみて", "左上の余白に 1 行で収まりました。"],
        choice: [
          "文字なしで 1 枚目にしよう",
          "コンパスと定規はそのままに、タイトルを画像の外に出しました。",
        ],
        mobile: ["もう一度スマホ版を見せて", "表紙全体が見えて、タイトルも 1 行に収まっています。"],
        share: ["共有カードも同じ画像で", "共有カードにも記事と同じ表紙を使いました。"],
        publish: [
          "記事をトップページに載せて",
          "水曜に選んだ表紙を使って、記事を先頭に載せました。",
        ],
      },
    },
    controls: {
      play: "比較を再生",
      pause: "比較を一時停止",
      resume: "比較を再開",
      replay: "もう一度",
    },
    teaser: {
      topic: "デスクトップ · モデル選択",
      title: "なぜ 3 列を 1 列にまとめたのか？",
      description:
        "2 つの画面を見比べながら、モデル一覧、推論の強度、応答速度の配置を変えた理由を紹介します。",
      link: "デザインの工夫を見る",
    },
  },
  download: {
    short: "ダウンロード",
    viewRelease: "リリースを見る",
    releaseNotes: "リリースノートとインストール",
    action: {
      mac: "macOS 版をダウンロード",
      windows: "Windows 版をダウンロード",
      linux: "Linux 版をダウンロード",
    },
    menuLabel: "プラットフォームを選択",
    platforms: {
      mac: "Mac — Apple シリコン",
      windows: "Windows — x64",
      linux: "Linux — AppImage",
    },
  },
  downloadSection: {
    title: "いつもの Agent で、今すぐ始めよう。",
    description:
      "Apple シリコン搭載 Mac 向けに無料配布。お持ちのプランとローカルデータのまま、テレメトリーなし。",
    note: "コア MIT · Apple シリコン Mac · テレメトリーゼロ",
    github: "GitHub で見る",
  },
  footer: {
    navigation: "フッターナビゲーション",
    tagline: "AI Agent・ビジュアル編集・ローカルデータをひとつにまとめたワークスペース。",
    contact: "サポート・連絡先",
    groups: {
      product: "プロダクト",
      compare: "比較",
      resources: "リソース",
    },
    links: {
      pricing: "料金",
      compare: "すべての比較",
      blog: "ブログ",
      designNotes: "デザインの工夫",
      changelog: "更新履歴",
      privacy: "プライバシー",
      terms: "利用規約",
      thanks: "特別感謝",
      github: "GitHub",
      issues: "Issues",
      download: "ダウンロード",
    },
  },
  common: { readMore: "詳しく見る" },
  home: {
    hero: {
      title: ["コードが書けなくても、", "良いプロダクトは作れる。"],
      codeWord: "コード",
      line2Split: ["良い", "プロダクトは作れる。"],
      description:
        "契約中の AI Agent をそのまま活用。あなたは実際の画面と体験に集中し、コードは AI が書き上げます。",
      designDetailsCta: "デザインのこだわりを見る",
      codeWidgetLabel: "コードカードの構文表示とターミナル出力を切り替える",
      duoWidgetLabel: "プレビューをオールインワンとモバイル連携で切り替える",
      phoneTime: "9:36",
      chatChip: "どこからでも",
      artifactChip: "オールインワン",
    },
    workflow: {
      title: ["仕様書から設計、検収まで。", "すべてをひとつの場所で。"],
      highlightPhrase: "ひとつの場所",
      vesselWidgetLabel: "次のワークフローステップへ進む",
      lede: "仕様書、デザインツール、シミュレーター、Issue、PR の間を行き来する必要はありません。仕様、画面案、検収キャプチャ、コードレビュー、データまで同じ場所にそろっているので、AI が文脈を見失わず全体を読み続けられます。",
      featureCta: "All-in-one を詳しく見る",
      showcase: {
        ariaLabel: "プロダクト開発の 6 つのステップ",
        steps: {
          docs: {
            title: "仕様・要件を書く",
            description:
              "チャットの横で要件と項目ルールを下書き。文を選べばその場で修正でき、仕様書はプロジェクト内に残って AI がすぐ参照できます。",
            chatTitle: "v1.2 オフライン仕様",
            ask: "先週のテスト記録をもとに、オフライン軌跡ダウンロードの仕様書と項目制約をまとめて。",
            trace1: "Project Base の要望ログを参照（3 件）",
            trace2: "Weekend Atlas v1.2 仕様書を作成",
            artifact: "v1.2 仕様書",
            reply:
              "オフライン時のフォールバック条件と容量上限を表にまとめました。このまま画面設計に進めます。",
          },
          canvas: {
            title: "画面と導線を描く",
            description:
              "AI が仕様書を読んで主要画面を Canvas に展開。画面の気になる場所をクリックしてコメントを残してから実装に進めます。",
            chatTitle: "モバイル画面を設計",
            ask: "v1.2 の仕様に合わせて Explore、Trail、Saved の 3 画面を Canvas に並べて。",
            trace1: "prd-v1.2.md のオフライン仕様を確認",
            trace2: "Canvas に 3 画面を配置",
            artifact: "Weekend Atlas · App screens",
            reply:
              "3 画面を Canvas に並べ、Saved にオフライン保存状態を組み込みました。直したい箇所にコメントしてください。",
          },
          device: {
            title: "実機シミュレーター確認",
            description:
              "チャットの隣で iPhone シミュレーターがそのまま起動。ビルド直後に手触りを試し、気になった箇所をその場で AI に直せます。",
            chatTitle: "iPhone 18 Pro プレビュー",
            ask: "Canvas の 3 画面を iPhone 18 Pro で動かして。オフライン保存とボトムシートを試したい。",
            trace1: "prd-v1.2.md と Canvas の 3 画面を参照",
            trace2: "iPhone 18 Pro · iOS 26 を起動",
            artifact: "iPhone 18 Pro · iOS 26",
            reply:
              "iPhone 18 Pro で起動しました。ボトムシートの重なりも直したので、そのまま操作を確認できます。",
          },
          review: {
            title: "リリース前の画面検収",
            description:
              "公開前に /review-ui を実行すると、主経路・オフライン再試行・空状態を自動で歩いてライト／ダーク両対応の検収マップを作ります。",
            chatTitle: "Weekend Atlas 画面検収",
            ask: "/review-ui 仕様書に沿って主経路、オフライン再試行、空の Saved を歩いて検収マップを作って。",
            trace1: "prd-v1.2.md の公開前チェックを参照",
            trace2: "ライト／ダーク対の 5 画面を撮影",
            artifact: "Weekend Atlas · UI Review",
            reply:
              "主経路 3 画面と例外 2 状態をライト／ダーク両方で検収し、未検証項目を分けてまとめました。",
          },
          data: {
            title: "報告資料とデータ共有",
            description:
              "フィードバックや進捗はローカル Base に保存してどの Agent からでも参照。発表用スライドも数分でまとまります。",
          },
          pr: {
            title: "Issue 管理と PR レビュー",
            description:
              "Issue からそのままスレッドを開いて実装し、チャット上で CI と未対応レビューを確認。条件を満たせばワンクリックでマージできます。",
            chatTitle: "#148 通信量の確認ダイアログ対応",
            ask: "Issue #148 に沿って 30 MB 超のモバイル通信確認を追加し、終わったら PR を作って。",
            trace1: "GitHub Issue #148 の要件を読み込みスレッドに紐付け",
            trace2: "feat/offline-prompt を push して PR #242 を作成",
            reply: "PR #242 を作成しました。CI はすべて通過し、未対応のレビューが 2 件あります：",
          },
        },
        docsPanel: {
          docName: "Weekend Atlas v1.2 · 仕様書",
          tabLabel: "タブ 1",
          editing: "編集中",
          youAvatar: "あ",
          heading: "オフライン軌跡保存と圏外フォールバック",
          intro:
            "出発前に「オフライン保存」を押すと、等高線マップ・標高グラフ・写真を端末に保存します。圏外では白画面にせず、保存済みデータと上部の再試行バーを表示します。",
          fieldsHeading: "主要フィールド制約",
          colField: "フィールド",
          colType: "型",
          colNote: "制約",
          row1Note: "初期上限は 5 ルートまで",
          row2Note: "30 MB 超のモバイル通信で確認表示",
          checklistHeading: "リリース前チェック",
          checks: [
            "機内モードでも保存済みの標高グラフと写真が表示されること。",
            "Saved が空のとき、Explore に戻る導線ボタンが表示されること。",
            "30 MB を超えるダウンロードはモバイル通信時に確認が出ること。",
          ],
        },
        reviewPanel: {
          subtitle: "Weekend Atlas · オフライン軌跡の検収マップ",
          offlineBypass: "圏外 · キャッシュ表示へ切替",
          exploreState: "トップ · 周辺ルート一覧",
          trailState: "詳細 · 標高とオフライン保存",
          savedState: "保存済み · オフラインデータ",
          edgeOpen: "ルートを開く",
          decisionLine1: "通信",
          decisionLine2: "状態？",
          edgeOnline: "オンライン",
          edgeSave: "保存",
          branchesButton: "例外・空状態",
        },
        dataPanel: {
          baseTitle: "Project Base · Weekend Atlas 進捗管理",
          localDb: "ローカル SQLite",
          views: ["テーブル", "ボード", "チャート", "ギャラリー", "マップ"],
          colItem: "仕様 / フィードバック",
          colStatus: "状態",
          colBundle: "容量",
          colAgent: "担当",
          rows: [
            { item: "オフライン軌跡キャッシュ", status: "検収済み", size: "14.2 MB" },
            { item: "30 MB 超過時の確認表示", status: "開発中", size: "32.8 MB" },
            { item: "空 Saved の案内ボタン", status: "検収済み", size: "—" },
            { item: "圏外時の標高フォールバック", status: "検収済み", size: "8.6 MB" },
            { item: "端末あたり 5 ルート上限", status: "確認待ち", size: "64.0 MB" },
          ],
          summaryLeft: "全 12 件 · 検収済み 9 件 · 全 Agent で共有",
          summaryRight: "合計 119.6 MB",
          chartTitle: "Base · チャートビュー",
          chartVerified: "検収済み",
          chartBuilding: "開発中",
          chartPending: "確認待ち",
          chartTrend: "直近 7 日の検収推移",
          sheetTitle: "容量試算.sheet",
          sheetColA: "A ルート",
          sheetColB: "B タイル",
          sheetColC: "C 容量",
          slidesTitle: "Weekend Atlas v1.2 · リリース報告",
          addSlide: "+ スライド",
          viewMenu: "表示",
          slide1Thumb: "v1.2 仕様",
          slide2Title: "圏外フォールバック",
          slide2Sub: "キャッシュと再試行",
          slide3Title: "5 状態の実機検収",
          slide3Sub: "ライト／ダーク証跡",
          slideBody:
            "圏外でも迷わないルート案内。仕様書、Canvas 画面案、5 状態の実機検収をそのままスライドに同期しました。",
          slideMetrics: ["主経路 3 画面", "例外 2 状態", "ブロッカー 0"],
        },
        prPanel: {
          filesChanged: "4 ファイル",
          checksPassed: "すべてのチェックに成功",
          unresolvedReviews: "2 件の未解決レビュー",
          openDetails: "詳細を開く",
          cardAction: "レビュー対応",
          squashMerge: "スカッシュマージ",
          checkout: "チェックアウト",
          updatedAgo: "4 分前に更新",
          tabSummary: "概要",
          tabGuide: "ガイド",
          tabCode: "コード",
          reviewersLabel: "レビュー担当者",
          approved: "承認済み",
          labelsLabel: "ラベル",
          descriptionLabel: "説明",
          description:
            "モバイル回線で 30 MB を超えるオフラインパックを保存する前に確認ダイアログを表示。関連：{issue}。",
          commentsHeading: "コメント (2)",
          hiddenCount: "1 件非表示",
          commentAgo: "3 分前",
          fixAction: "修正",
          addToChat: "チャットに追加",
          commentBody:
            "モバイル回線から Wi-Fi へ切り替わった後も確認状態が残っています。回線変化イベント時にリセットしてください。",
        },
      },
      stages: {
        design: {
          title: "設計を決める",
          note: "Design キャンバス",
          body: "実装前に Canvas 上でレイアウトと画面遷移を確認し、要素ごとにコメントを残して合意できます。",
        },
        preview: {
          title: "動きを試す",
          note: "デバイス・ブラウザー",
          body: "チャットの隣で iOS・Android や Web をすぐ動かし、画面の要素をクリックして修正を指示できます。",
        },
        verify: {
          title: "画面を検収",
          note: "/review-ui",
          body: "主経路と例外状態を自動で操作して撮影し、オフラインで見返せる UI Journey マップと証跡を作成します。",
        },
        docs: {
          title: "資料を作る",
          note: "Open Artifact",
          body: "仕様書・スライド・表計算をチャットの隣でそのまま開き、Agent の下書きを直接編集できます。",
        },
        base: {
          title: "データを管理",
          note: "Base",
          body: "全 Agent で共有できるローカル Base テーブルに構造化データをまとめ、どの Agent からでも引き継げます。",
        },
      },
      build: {
        eyebrow: "アプリ開発",
        title: "設計して、動かして、指して直す。",
        body: "Canvas で画面を設計し、チャットの横のシミュレーターで動作確認。要素をクリックして修正を指示できます。",
        cases: {
          canvas: {
            name: "Canvas",
            description: "画面を並べて設計",
          },
          device: {
            name: "デバイス",
            description: "iOS・Android で実行",
          },
          browser: {
            name: "ブラウザー",
            description: "要素をクリックして修正指示",
          },
        },
      },
      reviewUi: {
        eyebrow: "UI 検収",
        title: "実画面を歩いて、検収を 1 枚のマップに。",
        body: "{command} と入力するだけで、Agent がブラウザーやシミュレーターを操作して主経路と例外分岐を撮影。ライト／ダーク両対応のオフライン UI Journey マップと正直な証跡レポートを届けます。",
        themeSwitchLabel: "ビューアーの外観切り替え",
        themeLight: "ライト表示",
        themeDark: "ダーク表示",
        cases: {
          journey: {
            name: "主経路マップ",
            description: "実画面キャプチャで遷移を一望",
          },
          branch: {
            name: "例外と分岐",
            description: "オフライン再試行や空状態を展開",
          },
          evidence: {
            name: "正直な証跡",
            description: "検証済みと未検証を明確に分離",
          },
        },
      },
      docs: {
        eyebrow: "文書とデータ",
        title: "コードだけじゃない。文書、スライド、データも。",
        body: "文書・スライド・表の作成をどの Agent にも頼めて、チャットの隣でそのまま編集できます。共有データは Base に保存。エディターは {project} チームによるものです。",
        formats: {
          docs: {
            name: "文書",
            description: "企画書やメモ",
          },
          slides: {
            name: "スライド",
            description: "プレゼン資料",
          },
          sheets: {
            name: "表計算",
            description: "一覧・進捗管理",
          },
          base: {
            name: "Base",
            description: "全 Agent で共有するデータ",
          },
        },
      },
    },
    agents: {
      title: ["スマホからパソコンへ指示を出し、", "いつもの Agent とプランで動かす。"],
      lede: "外出先からでもスマホでタスクを依頼し、進捗を確認し、変更を承認できます。すでにお持ちの AI サブスクリプションをそのまま使え、プロジェクトファイルも手元のパソコンに残ります。",
      featureCta: "リモート操作を詳しく見る",
      showcase: {
        ariaLabel: "リモート操作とマルチ Agent 機能",
        plansReelDescription:
          "Bottega デスクトップのアニメーションデモ。会話の途中で Composer のモデル選択を開き、Codex GPT-6.2-Sol から Claude Opus 5 へ切り替えて、スレッド内のモデル切り替え表示と続きの応答へズームインしてから全体表示へ戻ります。",
        replayPlans: "モデル切り替えを再生",
        steps: {
          remote: {
            title: "スマホでパソコンを遠隔操作",
            description:
              "席を離れていてもスマホから指示を送り、ファイル変更を確認してコマンドを承認できます。Bottega Connect は通信を転送するだけで、会話やプロジェクトファイルを中央保存しません。",
          },
          sync: {
            title: "Canvas と実機をスマホで同期操作",
            description:
              "PC で開いた Canvas をスマホから閲覧・コメントでき、PC 上で動く iOS / Android シミュレーターもスマホからそのままタッチ操作。すべての操作がリアルタイムに反映されます。",
            canvasHint: "Canvas · 1画面フォーカスとコメント同期",
            deviceHint: "シミュレーター · ライブ映像と直接タッチ",
          },
          plans: {
            title: "お持ちの Agent プランをそのまま",
            description:
              "パソコンに導入済みの Codex、Claude Code、Kimi Code、OpenCode やローカル ACP に直接接続。二重の契約は不要です。",
            blogLink: "複数の AI プランを同時契約する理由",
          },
          handoff: {
            title: "マルチ Agent の連携リレー",
            description:
              "Claude が Canvas で設計し、実装は Codex、モバイル確認は Kimi へ。進捗も結果もすべて同じチャットに集まります。",
          },
        },
        bridgePanel: {
          threadTitle: "オフライン地図",
          prompt: "オフライン案内バナーを追加して、Mac でテストを実行して。",
          phoneIntro: "バナーを編集し、ローカルのオフラインテストを実行する準備が整いました。",
          approvalEyebrow: "承認が必要",
          approvalHeading: "コマンドを実行",
          commandLabel: "コマンド",
          allowOnce: "今回のみ許可",
          allowed: "✓ 許可済み",
          allowSession: "このセッションで許可",
          decline: "拒否",
          desktopApprovalTitle: "コマンドの承認",
          approve: "承認",
          phoneRunning: "pnpm test:offline を実行中…",
          desktopRunning: "MacBook Pro でローカル実行中…",
          workedFor: "1分18秒 作業しました",
          edited: "編集",
          ran: "実行",
          testsPassed: "14件 合格",
          phoneReply:
            "キャッシュ標高付きのオフラインバナーを追加しました。Mac で14件のテストがすべて通過しました。",
          desktopReply:
            "キャッシュ標高と再試行バー付きのオフラインバナーを追加しました。14件のオフラインテストが Mac 上ですべて合格しました。",
        },
        syncPanel: {
          canvasTab: "Canvas 閲覧・コメント",
          deviceTab: "シミュレーター操作",
          mobileBoard2: "Trail · 2 / 3",
          mobileBoard3: "Saved · 3 / 3",
          commentTitle: "コメント #1",
          commentSynced: "Mac に同期済み",
          commentText: "上部にオフライン再試行ヒントを追加",
          pcCommentSource: "スマホの Canvas コメント · Saved",
        },
        bento: {
          remoteTitle: "スマホでパソコンを遠隔操作",
          remoteDescription:
            "席を離れていても実行の承認、Canvas の確認、シミュレーターの操作ができます。Bottega Connect は通信を転送するだけで、会話やファイルを中央保存しません。",
          scenesAriaLabel: "リモート操作のシーン",
          scenes: {
            approval: {
              title: "コマンドを承認",
              description: "ローカル実行を許可し Mac の変更を確認",
            },
            canvas: {
              title: "Canvas をレビュー",
              description: "PC のボードをスマホで確認してコメント",
            },
            device: {
              title: "シミュレーター操作",
              description: "iOS / Android シミュレーターを直接タッチ",
            },
          },
          plansSubtitle:
            "すでに契約している AI プランをそのまま接続。二重に支払う必要はありません。",
          plansGridLabel: "対応する 16 の AI プラン",
        },
      },
    },
    trust: {
      title: ["オープンソース。", "ローカル保存。", "テレメトリーはゼロ。"],
      lede: "Bottega 独自のコードは MIT ライセンスで公開されており、分析・追跡・クラッシュ送信は一切含みません。各 Agent はご自身のアカウントで直接ログインします。",
      github: "GitHub で見る",
      points: [
        {
          title: "MIT ライセンスのコア。",
          body: "すべてのファイルと依存関係を監査でき、フォークして自分のデスクトップ版をビルドできます。",
        },
        {
          title: "あなたのローカルフォルダー。",
          body: "会話・プロジェクト・Base・Apps・Skills はすべて読めるファイルとしてパソコンに残ります。",
        },
        {
          title: "テレメトリーはゼロ。",
          body: "分析・追跡・クラッシュ送信はありません。ログも自分で書き出さない限りローカルに留まります。",
        },
      ],
      showcase: {
        ariaLabel: "オープンソースとゼロテレメトリーの検証",
        cardTitle: "ソースを確認してビルド",
        copyCommands: "コマンドをコピー",
        copied: "コピー済み",
        steps: {
          source: {
            title: "MIT オープンソース、テレメトリーはゼロ",
            description:
              "Bottega 独自のコードは MIT ライセンスで追跡コードを一切含みません。利用状況は当社のサーバーに送信されず、ログも自分で外部送信を設定しない限りローカルに残ります。ソース確認や自己ビルドも自由です。",
            note: "同梱の Canvas・Slides・Design System などのエディターは各ライセンスに従います。商用配布やホスティングの前にご確認ください。",
          },
          relay: {
            title: "Connect は転送のみ",
            description:
              "Bottega Connect でスマホからパソコンを遠隔操作する際、端末間の通信はトンネル経由でリアルタイムに転送されるだけで、会話やプロジェクトファイルを中央保存しません。オフにすれば完全ローカルで動作します。",
          },
        },
        terminal: {
          cloned: "Bottega を ./Bottega にクローンしました",
          installed: "依存関係をインストールしました",
          noTracking: "分析・トラッキング用のパッケージはありません",
        },
        relayPanel: {
          phoneTitle: "あなたのスマホ",
          phoneSub: "指示 · 承認",
          relayTitle: "Connect トンネル",
          relayStatus: "転送のみ",
          relaySub: "会話・ファイルは保存せず",
          computerTitle: "あなたのパソコン",
          computerSub: "ローカル実行と保存",
          caption: "会話やプロジェクトファイルはパソコンに残り、中央保存されません。",
        },
      },
    },
    apps: {
      eyebrow: "Apps · Dock · ウィジェット",
      title: ["AI ネイティブな App を作る。", "いつでもワンクリックで開ける。"],
      lede: "App を説明すれば、Bottega がデータ、画面、権限まで含めて作ります。Bottega Dock に固定すれば Mac のほかのアプリと並び、作業中はウィジェットが AI プランの残りを見守ります。",
      cells: [
        {
          title: "Apps",
          tag: "説明 → 作成 → 変更",
          body: "必要なものを伝えれば、データと画面を備えた動く App が手に入ります。変更も同じやり方——対話で。",
        },
        {
          title: "Bottega Dock",
          tag: "置き換えても、並べても",
          body: "App、Finder、ダウンロード、ゴミ箱を並べる画面下部のバー。システムの Dock にはいつでもワンクリックで戻せます。",
        },
        {
          title: "ウィジェット",
          tag: "リアルタイム · 画面共有時は非表示に",
          body: "AI の利用上限と今日の使用量を Dock に表示。プランの残りが少なくなるとリングがオレンジに変わります。",
        },
      ],
      build: {
        eyebrow: "Apps",
        title: "説明すれば、Bottega が作る。",
        body: "AI フィットネスコーチ、AI 家計簿、あるいはまったく自分だけのもの。Bottega がアイデアをデータから画面まで動く App に仕上げます。四つの App が同梱されています：",
      },
      dock: {
        eyebrow: "Dock",
        title: "あなたの App に、専用の Dock を。",
        body: "Bottega Dock は、macOS 26.x または 27.x の Apple シリコン向けプラグインです。専用バーから Bottega の App を開けます。共存モードでは macOS の Dock を維持します。置き換えにはインストールの検証と最終確認が必要です。macOS 26 の実機、署名済みパッケージによる置き換え、ログアウトや再起動後の復旧、ディスプレイ変更は別途検証が必要です。",
        points: [
          "Bottega の App をワンクリックで開く",
          "共存モードでは macOS の Dock を維持",
          "Finder、ダウンロード、Mac のアプリも隣に",
        ],
      },
      widgets: {
        eyebrow: "ウィジェット",
        title: "ウィジェットは、自分で作る。",
        body: "Dock にはウィジェットも置けます。作り方は App と同じ——説明すれば Agent が作ります。まずは各 Agent のプランの残りを示す AI 利用上限から。予算や今週のトレーニングを追うものも頼めます。",
        cases: [
          "Codex、Claude、Kimi を並べて表示",
          "今日のトークン数と推定コスト",
          "支出トラッカーの今月の合計",
          "フィットネスログの連続日数",
        ],
      },
    },
    faq: {
      title: "よくある質問",
      lede: "ほかにも気になることがあれば、ぜひどうぞ。開発チームがすべての issue を読んでいます。",
      issues: "GitHub で質問する",
      items: [
        {
          question: "Bottega は無料ですか？",
          answer:
            "はい、無料です。ご自身のパソコンで Bottega を使うのは無料で、お持ちの Agent プランをそのまま使えます。Bottega 独自のコードは MIT ライセンスで、同梱コンポーネントには各ライセンスが適用されます。Bottega Connect を使って他の端末からリモート操作する機能は、7 日間の無料トライアルのあと、プランが必要です。",
          pricingLinkLabel: "プランと料金を見る",
        },
        {
          question: "どの Agent に対応していますか？",
          answer:
            "「設定 › プロバイダー」から Codex、Claude Code、OpenCode、Cursor、Grok、Antigravity、Kiro、Pi、Muse Code、fx を追加できます。ACP Registry から Kimi Code や Devin などを追加したり、Hermes Agent や DeepSeek Harness をローカル ACP で接続したりすることも可能です。",
        },
        {
          question: "API キーや新しい契約は必要ですか？",
          answer:
            "いいえ。お持ちの Agent アカウントやプランをそのまま使えます。Agent に応じてサインインするか、API キーを入力するだけです。",
        },
        {
          question: "データはどこに保存されますか？",
          answer:
            "あなたが選んだパソコン上のフォルダーに保存されます。チャット、添付ファイル、プロジェクト、Base、アプリ、Skills はすべて読めるファイル形式なので、フォルダーをコピーするだけでバックアップできます。",
        },
        {
          question: "リモート操作中のチャットを誰かに読まれますか？",
          answer:
            "Bottega Connect は通信中のチャットを保護します。現時点では、トンネルの提供元が転送時に内容を読み取れます。エンドツーエンド暗号化の導入後は、端末で暗号化してから送るため、転送時に内容を読み取れなくなります。",
        },
        {
          question: "対応プラットフォームは？",
          answer:
            "デスクトップ版は Apple シリコン搭載 Mac、Windows（x64）、Linux（x64）向けのインストーラーを提供しています。リモート操作をオンにすると、iOS や Android からも利用できます。バージョンやアップデートの詳細は更新履歴をご覧ください。",
        },
        {
          question: "自分のバージョンを公開できますか？",
          answer:
            "はい。リポジトリを fork して自由にカスタマイズし、3 つのコマンドでビルドできます。Bottega 独自のコードは MIT ライセンスですが、同梱コンポーネントには各ライセンスが適用されます。Canvas・Slides・Design System の各エディターは BaoCut Community License のため、商用再配布、商用ソフトへの組み込み、商用ホスティングには各権利者からの書面による許諾が必要です。",
        },
      ],
    },
  },
  blog: {
    metaTitle: "Bottega をつくる",
    metaDescription:
      "最初のスケッチから最後のコードレビューまで、私がコーディングエージェントとどう開発を進めているかを紹介します。",
    eyebrow: "ブログ",
    title: "Bottega をつくる",
    introduction:
      "最初のスケッチから最後のコードレビューまで、私がコーディングエージェントとどう開発を進めているかを紹介します。",
    readPost: "記事を読む",
    leadSectionLabel: "注目の記事",
    morePostsLabel: "その他の記事",
    outlineLabel: "この記事の構成",
    pinnedLabel: "固定",
    topicNavLabel: "記事カテゴリー",
    allTopics: "すべて",
    updatedLabel: "更新: {date}",
    topics: {
      workflow: {
        label: "ワークフロー",
        metaTitle: "Bottega ワークフロー — マルチ Agent 開発とレビュー",
        metaDescription:
          "Bottega で複数 Agent を組み合わせて開発する実践ワークフロー。仕様整理、UI 検証、クロスモデルレビューまで。",
        pageTitle: "Bottega ワークフロー — {page} ページ",
        pageDescription:
          "Bottega ワークフロー {page} / {total} ページ — マルチ Agent 開発とレビューの実践記事。",
      },
      philosophy: {
        label: "プロダクトと思想",
        metaTitle: "Bottega プロダクトと思想 — ローカル優先の設計哲学",
        metaDescription:
          "T3 Code を基盤にテレメトリーなしのローカル優先ワークスペースを作る理由、All-in-one 設計、料金の考え方。",
        pageTitle: "Bottega プロダクトと思想 — {page} ページ",
        pageDescription:
          "Bottega プロダクトと思想 {page} / {total} ページ — ローカル優先の哲学とプロダクト設計の背景。",
      },
    },
    authorCard: {
      eyebrow: "著者",
      role: "Bottega 開発者・メンテナー",
      bio: "オープンソース基盤・テレメトリーなしのローカル優先 AI Agent ワークスペースを開発中。",
      githubLabel: "GitHub",
      xLabel: "@thinkingjimmy",
    },
    related: {
      heading: "あわせて読む",
      allPosts: "すべての記事",
    },
    pagination: {
      label: "記事ページ送り",
      previous: "前へ",
      next: "次へ",
      pageIndicator: "{page} / {total} ページ",
      pageLabel: "{page} ページ",
      pageTitle: "Bottega をつくる — {page} ページ目",
      pageDescription:
        "全 {total} ページ中 {page} ページ目 — 最初のスケッチから最後のコードレビューまで、私がコーディングエージェントとどう開発を進めているかを紹介します。",
    },
  },
  changelog: {
    metaTitle: "Bottega 更新履歴 — リリースと製品マイルストーン",
    metaDescription:
      "Bottega の各機能が、初めて一貫した形になった時点を記録する製品マイルストーン。",
    eyebrow: "更新履歴",
    title: "実際に届けたもの。",
    introduction:
      "内部の細かな反復ではなく、製品のマイルストーンを記録します。各日付は、その機能が初めて人に使える一貫した形になった時点です。",
  },
  privacy: {
    metaTitle: "プライバシー",
    metaDescription:
      "Bottega は利用データを収集しません。コンピューターに残るもの、外に出るもの、その理由を説明します。",
    eyebrow: "プライバシー",
    title: "あなたの作業は、あなたのものです。",
    introduction:
      "Bottega は利用状況のデータを収集しません。そのようなデータを送信するコードは製品に含まれていないため、オフにする設定もありません。",
    updated: "最終更新：2026-12-26",
    sections: [
      {
        title: "収集しないもの",
        paragraphs: [
          "Bottega には、デスクトップ、Web、スマートフォンのいずれにも、製品アナリティクス、クラッシュレポート、利用状況の追跡がありません。",
        ],
        items: [
          "操作内容、使った機能、選んだモデルを記録しません。",
          "クラッシュやエラーを報告しません。",
          "分析用の識別子はありません。アプリでの操作が、あなた、アカウント、デバイス、コンピューターに結び付けられることはありません。Bottega Connect の動作にはアカウント ID とコンピューター ID が必要で、その内容は下の「Bottega Connect」の項に記載しています。",
        ],
      },
      {
        title: "作業の保存場所",
        paragraphs: [
          "会話、コード、データ、ドキュメント、App は、あなたのコンピューター上のファイルです。プロジェクトフォルダーと Bottega のホームフォルダーにあり、Bottega がなくても開けます。",
        ],
        items: ["ログと利用履歴はローカルファイルです。Bottega はそれらをどこにも送信しません。"],
      },
      {
        title: "コンピューターの外に出るもの",
        paragraphs: [
          "一部の機能はネットワークを必要とします。以下の各リクエストは、その機能のためだけに使われます。",
        ],
        items: [
          "選んだ AI：メッセージとコードは、あなたがインストールして選択したエージェントの提供元に送られます。その提供元の規約が適用されます。",
          "エージェントのインストーラーとサインイン：Claude Code、Codex、または Antigravity CLI のインストールを実行すると、Bottega は選択したコンピューター上で各提供元の公式インストールスクリプト（claude.ai、chatgpt.com、antigravity.google）を実行します。入力したサインインコードや API キーはアクティブな接続経由（Bottega Connect を利用している場合は Bottega リレー経由）でそのコンピューターの CLI にのみ送信され、Bottega が保存・記録することはありません。",
          "アップデート：アプリは自身のバージョンとプラットフォームを添えて、GitHub に最新バージョンを問い合わせます。",
          "モデル一覧と価格：各提供元と GitHub の公開ファイルです。",
          "リンクのアイコン：公開ウェブサイトへのリンクについて、アプリはそのサイト名を添えて Google のアイコンサービスにアイコンを要求します。ローカルやプライベートなアドレスは送信しません。",
          "公式テンプレートマーケットプレイス：キャッシュが空の状態でスペース → テンプレートを開いたとき、キャッシュ済み一覧で未キャッシュのアイコンやプレビューを表示したとき、更新を押したとき、公式テンプレートをプレビュー・インストール・更新するとき、またはチャット内のエージェントがテンプレートのインストールを要求したとき（確認カードを表示する前に静的安全性スキャンのため GitHub からパッケージを取得するため、後で拒否しても読み取り専用の取得が発生します）に、Bottega は GitHub（openartifactsai/open-artifacts-templates）から読み取り専用のテンプレートファイルを取得します。インストール計測は無効で open-artifacts.ai には一切接続せず、テンプレートでの作成時に添付した資料は選択した AI プロバイダーにのみ送信されます。",
          "エージェントのフィードバック：エージェントに Bottega の問題の報告を頼むと、レポートがカードに表示されます。カードから新しい GitHub Issue として開き、自分の GitHub アカウントで送信します。レポートにメッセージの本文は含まれず、Issue はほかの人も読めます。この機能は設定でオフにできます。",
          "地図：Base の地図ビューは、画面上の範囲を OpenFreeMap に要求します。",
          "トレースのエクスポート：設定であなた自身が入力したアドレスにのみ送信します。",
          "管理ポリシー：管理者が署名済みのリモートポリシーファイルを配布している場合、起動時にそのポリシー文書を HTTPS で取得します。ユーザーに関する情報は送信されません。",
        ],
      },
      {
        title: "ウェブサイトのアナリティクス",
        paragraphs: [
          "テレメトリーなしの約束は Bottega 製品本体に適用されます。公開ウェブサイト（www.getbottega.app）では、アクセスやトラフィックを把握するために Google Analytics を使用しています。",
        ],
        items: [
          "Google Analytics は公開マーケティングページでのみ動作し、Bottega のデスクトップ・Web・モバイルアプリ内では一切動作しません。",
          "デスクトップ版のサインイン戻りページ（www.getbottega.app/auth/desktop/）では Google Analytics を読み込まないため、サインインのコールバックパラメーターが第三者スクリプトに送信されることはありません。",
          "購入手続きのあとに戻るページ（www.getbottega.app/purchase/done/）は Google Analytics を読み込まず、リファラーも送信しません。そのため、アドレスに含まれる購入 ID が第三者のスクリプトに渡ることはありません。",
        ],
      },
      {
        title: "Bottega Connect",
        paragraphs: [
          "Bottega Connect は任意の機能で、スマートフォンからコンピューターに接続できます。サインインすると、サインインサービスと Bottega のリレーが、アカウント、コンピューターとデバイスの名前、通知用のトークンを保持します。デスクトップ版でサインインする際は、ブラウザが確認ページを表示してローカルでアプリに戻れるよう、静的ページ www.getbottega.app/auth/desktop/ の到達確認も行います（アカウント情報は送信しません）。",
          "デバイスは可能な場合は直接、またはトンネル経由でコンピューターに接続します。リレーの運用ログにはエラー率やリクエストの所要時間が記録されます。利用者を特定できる情報は含まれません。",
          "デバイスをアカウントからサインアウトさせると、リレーはアカウント ID、デバイスの鍵のフィンガープリント、サインイン ID、アクセス取り消しのバージョン、対象の各コンピューターからの応答を記録します。各コンピューターから処理完了の通知が届くと、リレーはそのコンピューターを確認待ちの一覧から外します。以前のサインインが再び有効になるのを防ぐため、アカウント ID、鍵のフィンガープリント、サインイン ID、取り消しのバージョンはアカウントを削除するまで保存します。各コンピューターは 15 分ごとに未受信の要求を確認し、取り消し要求を受け取るとすぐに実行します。",
          "同じ通知の重複を防ぐため、リレーは既読のサインイン通知と確認済みのデバイスを同期します。同期にはアカウント、デバイスの鍵、サインイン、コンピューター、イベントの各識別子とイベントの発生時刻を使います。この記録に通知の本文、デバイス名、IP アドレスは含まれません。既読と確認の記録はイベントの発生から 30 日後に期限切れとなり、アカウントを削除すると消去されます。デバイスの確認は今回のサインインにのみ有効です。アクセスの許可は引き続き各コンピューターが判断します。",
          "無料トライアルの終了後、リモート操作には Bottega Connect のプランが必要です。プランは Bottega 自身の課金サービスが管理し、お支払いは Waffo Pancake が処理します。課金サービスは利用状況を記録しません。アカウントで何台のコンピューターがリモート操作をオンにできるかを答えるだけです。",
        ],
        items: [
          "プランの状態：Bottega のリレーは、Bottega の課金サービスにプランの状態を問い合わせます。問い合わせには毎回アカウント ID が含まれ、特定のコンピューターに関する問い合わせには、アカウント内でのそのコンピューターの ID も含まれます。どの問い合わせにも、作業の内容は含まれません。",
          "リレーが問い合わせるとき：サインインしたとき、接続ページを開いたとき、アプリのウィンドウに戻ったとき。コンピューターが起動したとき、サインインしたとき、別のコンピューターと入れ替わるとき、トンネルをもう一度要求したとき。リレーがコンピューターに伝えた次回の確認時刻になったとき。アカウントで最初のコンピューターがリモート操作をオンにしたとき（この問い合わせにはその時刻も含まれます）。お使いのデバイスがコンピューターの一覧を取得したとき、またはそのいずれかに接続したとき。コンピューターがエージェントのアクティビティをスマートフォンに送るとき。さらに、サインイン済みのコンピューターがあるアカウントごとに、約 5 分おき。5 分おきの問い合わせに含まれるのはアカウント ID だけです。",
          "コンピューターが自分のプランを確認するとき：コンピューターは、上に挙げたタイミングのほか、リレーから確認するよう通知されたとき、リレーのネットワークとの接続が切れたとき、そのコンピューターで bottega connect status を実行したときに、リレーにプランを問い合わせます。どのリクエストにも同じ 2 つの ID だけが含まれ、ほかの情報は含まれません。応答がなかった場合、コンピューターは 1 分後にもう一度問い合わせます。",
          "購入：「購入」をクリックしてブラウザーで支払うと、課金サービスと Waffo Pancake は、アカウント ID、メールアドレス、選択したプラン、使用している言語、購入を開始したコンピューターと残すことを選んだコンピューターの ID、アプリが最後に確認したプランのバージョンを受け取ります。メールアドレスは支払いページにあらかじめ入力するためのもので、課金サービスは保存しません。",
          "価格、支払いの確認、注文：接続ページのサインイン画面を開くと、アプリは価格を問い合わせます。このリクエストにアカウントの情報は含まれません。決済ページから戻ると、リレーは課金サービスにその購入の結果を問い合わせます。この問い合わせにはアカウント ID と購入の ID が含まれます。注文を開くと、そのリンクにはアカウント ID と言語が含まれ、メールアドレスは含まれません。",
          "支払い情報：支払い情報と請求先住所は Waffo Pancake にのみ送られ、同社のプライバシーポリシーに従って取り扱われます。",
          "支払いの通知：Waffo Pancake が課金サービスに支払い結果を通知するとき、その通知には購入者の情報の一部（メールアドレス、支払い方法、カードブランドとカード番号の下 4 桁、請求先住所の国）が含まれます。課金サービスはこれらを保存しません。",
          "リレーがプランについて保存するもの：アカウントに対する課金サービスの最新の回答（リレーが使うのは最長 1 分間）と、アカウントで初めてリモート操作をオンにした日時。コンピューターで購入を開始すると、リレーはアカウント ID、そのコンピューターの ID、開始日時を 30 分間保持し、5 分おきに実行されるクリーンアップがそれより古い記録を削除します。コンピューターがプランをもう一度確認する必要があるとき、リレーはアカウント ID、そのコンピューターの ID、確認が必要になった日時、リレーが最後に通知した日時を、そのコンピューターが確認を終えるまで保持します。5 分おきの確認が時間内に終わらなかった場合、リレーは中断した位置のアカウント ID を次回の実行まで保持します。",
          "課金サービスが保存するもの：アカウント ID、トライアルの開始日時と終了日時、注文 ID、支払い日時、通貨と金額、返金額、購入時の見積もり、有効期間ごとのプランと開始・終了日時、残すことを選んだコンピューターの ID。",
          "アカウントの削除：アカウントを削除すると、課金サービスはアカウントの記録、見積もり、コンピューターの ID を削除します。注文、有効期間、返金、支払いイベントは入金の記録であるため保持し、その中のアカウント ID は元に戻せない符号に置き換えます。リレーは、保持しているアカウントの記録を削除し、その後アカウント ID を添えて課金サービスに通知します。通知するまでの間、リレーが保持するのはアカウント ID だけです。",
          "質問や訂正：privacy@getbottega.app までメールでご連絡いただくか、GitHub の Bottega リポジトリで issue を作成してください。",
          "このページの変更は、新しい日付とともにここに掲載します。",
        ],
      },
    ],
  },
  terms: {
    metaTitle: "利用規約",
    metaDescription:
      "Bottega および Bottega Connect の利用ルール、ライセンス、課金・返金不可ポリシー、違反時の責任および免責事項。",
    eyebrow: "利用規約",
    title: "Bottega を利用するための明確なルール。",
    introduction:
      "本規約は、Bottega のウェブサイト、デスクトップ・Web・モバイルアプリ、および Bottega Connect などのホスト型サービスの利用に適用されます。Bottega をダウンロード、アクセス、または利用することで、本規約に同意したものとみなされます。",
    updated: "最終更新：2026-12-22",
    privacyNote: "データの取り扱いや、コンピューターの外に出る情報についてはこちらをご覧ください。",
    privacyLink: "プライバシーポリシー",
    pricingLink: "プランと価格",
    sections: [
      {
        title: "適用範囲と同意",
        paragraphs: [
          "Bottega はローカルファーストのワークスペースソフトウェアと、デバイス間のリモート接続を可能にする Bottega Connect などの任意のホスト型サービスを提供します。",
        ],
        items: [
          "Bottega のダウンロード・利用、または Bottega Connect アカウントの作成により、本規約に同意し、法的拘束力のある契約を結ぶ能力を有することを確認したものとします。",
          "法人やチームなどの組織を代表して Bottega を利用する場合、その組織を本規約に拘束する権限を有していることを表明するものとします。",
          "有料プランや一部機能について、決済画面またはアプリ内で追加条件が表示される場合、それらの条件も本規約と併せて適用されます。",
        ],
      },
      {
        title: "利用ルールとアカウント管理",
        paragraphs: [
          "Bottega の設定、認証情報の管理、ならびに接続する AI エージェントおよびホスト型リレーサービスの適切な利用は、利用者の責任となります。",
        ],
        items: [
          "アカウントとデバイスの保護：Bottega Connect の認証情報、接続済みコンピューターや端末、ペアリングトークン、第三者の API キーを適切に管理し、漏えいや不正利用のおそれがある場合は速やかにアクセスを取り消してください。",
          "禁止事項：違法行為、マルウェアの配布、第三者システムへの不正アクセス、その他他者に損害を与える目的で Bottega や Bottega Connect を利用しないでください。",
          "ホスト型サービスの保全：Bottega Connect やリレー基盤への攻撃、過度な負荷の付与、無断再販、デバイス数・トンネル・接続数の制限回避を行わないでください。",
          "第三者 AI プロバイダー：Bottega は、利用者が自ら選択して導入した AI エージェントや外部サービス（Codex、Claude Code、OpenCode、Cursor、Kimi Code など）に接続します。それらの利用には各提供元の規約、課金、利用制限が適用されます。",
        ],
      },
      {
        title: "ソフトウェアライセンスとコンテンツの帰属",
        paragraphs: [
          "作業ファイルはあなたのデバイスにローカル保存され（AI エージェントへ送信したプロンプトやコードは選択した提供元で処理されます）、同梱コンポーネントにはそれぞれのライセンスが適用されます。",
        ],
        items: [
          "コンテンツの帰属：会話、コード、ファイル、Base データ、ドキュメント、App に関する権利はすべて利用者に帰属します。Bottega が所有権を主張することはありません。",
          "コンポーネントのライセンス：Bottega 独自のコアコードは MIT ライセンスで提供され、同梱コンポーネントは各自のライセンスを保持します。特に Canvas、Slides、Design System エディターには BaoCut Community License が適用され、商用再配布、商用ソフトウェアへの組み込み、または商用ホスティングには権利者からの別途書面による許諾が必要です。",
          "ブランドとウェブサイト：Bottega の名称、ロゴ、ウェブサイトデザインを、公式の推奨を示唆する形や改変版の出所を誤認させる形で使用してはなりません。",
        ],
      },
      {
        title: "有料プランとお支払い",
        paragraphs: [
          "ご自身のコンピューターで Bottega を使うのは無料です。Bottega Connect を通じて他のデバイスからコンピューターをリモート操作するには、無料トライアルの終了後にプランが必要です。",
        ],
        items: [
          "無料トライアル：各アカウントにつき 1 回、7 日間の無料トライアルがあります。アカウントの最初のコンピューターがリモート操作をオンにした時点で始まります。トライアル中は最大 3 台のコンピューターでリモート操作をオンにできます。カードの登録は不要です。",
          "プラン：Basic では 1 台、Pro では同時に 3 台のコンピューターでリモート操作をオンにできます。スマートフォン、タブレット、および他のコンピューターを操作するだけのコンピューターは台数に含まれません。現在の価格は料金ページに記載しています。",
          "1 回限りの購入：プランは 1 回限りの購入で、お支払いの時点から 1 年間有効です。自動では更新されず、再度購入しない限り、以後の請求は発生しません。有効期間が終わる前に再度購入した場合、新しい 1 年は現在の有効期間の後に追加されます。",
          "プランの終了時：トライアルまたは 1 年間の有効期間が終わると、新たに購入するまで、すべてのコンピューターのリモート操作が一時停止します。コンピューターはサインインしたままで、各コンピューターでの Bottega のローカル利用には影響しません。",
          "お支払いと販売者：お支払いは Waffo Pancake が処理します。Waffo Pancake はこの取引の販売者（seller of record）です。プラン、適用される税額、合計金額は、お支払いの確定前に表示されます。領収書は Waffo Pancake から送付され、お支払い情報は同社の規約に従って取り扱われます。",
          "プランと価格の変更：プランの内容や今後の購入の価格を変更する場合があります。変更は、すでにお支払い済みの 1 年間には影響しません。",
        ],
      },
      {
        title: "返金",
        paragraphs: [
          "購入後の返金は行いません。ただし、法令により返金が義務付けられている場合を除きます。購入前に無料トライアルでご判断ください。",
        ],
        items: [
          "返金不可：お支払いの処理後は、全額または一部の返金、未使用期間分のクレジット、交換には対応しません。",
          "法令で返金が求められる場合：本規約は、法令上放棄できない権利を制限しません。この場合の返金は、販売者である Waffo Pancake が対応します。",
          "返金とチャージバックによる利用の終了：注文が全額返金された場合、または注文に対してチャージバックが申し立てられた場合、その注文によって得た利用権は終了します。一部のみの返金では、利用権は変わりません。",
          "購入前の確認：決済画面でプランと合計金額をご確認ください。注文に関するお問い合わせは support@getbottega.app までご連絡ください。",
        ],
      },
      {
        title: "規約違反時の責任とサービス停止",
        paragraphs: [
          "本規約への違反またはホスト型インフラの悪用があった場合、利用制限・停止の対象となり、生じた損害について責任を負うものとします。",
        ],
        items: [
          "利用制限と停止：本規約への違反、Bottega Connect やリレー基盤の悪用、技術的・課金上の制限回避の試み、または料金の未払いが発生した場合、当社は事前通知および返金なしでアカウントやホスト型サービスへのアクセスを制限、一時停止、または終了できるものとします。",
          "違反に伴う責任：本規約への違反、違法な利用、第三者の権利侵害、または利用者のアカウント・デバイス・接続済みエージェントを通じて実行された行為に起因する損害、請求、責任および合理的な費用は、利用者が負担するものとします。",
          "ローカルファイルへの影響なし：ホスト型アカウントの停止や終了は Bottega Connect などのホスト型サービスへのアクセスを止めるものであり、利用者のコンピューター上にローカル保存されたファイルを削除するものではありません。",
        ],
      },
      {
        title: "免責事項と責任の制限",
        paragraphs: [
          "Bottega のソフトウェアおよびホスト型サービス（ベータ機能および Bottega Connect を含む）は「現状有姿」かつ「提供可能な範囲」で提供され、明示・黙示を問わずいかなる保証も行いません。",
        ],
        items: [
          "ローカル実行に伴うリスク：Bottega は利用者の OS ユーザー権限でコンピューター上のコーディングエージェント、ターミナル、ツールを実行します（サンドボックスではありません）。コマンドの確認、バックアップの維持、およびファイル・システム・外部サービスへの影響はすべて利用者自身の責任です。",
          "AI 出力と稼働率：AI モデルは不正確、不完全、または危険な出力を生成することがあり、第三者プロバイダーやトンネル基盤に障害が生じる可能性もあります。Bottega は出力の正確性やサービスの中断なき稼働を保証しません。",
          "カスタムフロントエンドと拡張機能：カスタムフロントエンド、第三者 MCP サーバー、外部スキルの読み込みはすべて利用者自身の責任で行うものとします。",
          "責任の制限：適用法令で許容される最大限の範囲において、Bottega およびそのメンテナー・コントリビューターは、間接損害、付随的損害、特別損害、結果的損害、懲罰的損害、ならびにデータ・利益・事業の喪失について責任を負いません。Bottega に起因または関連する請求に対する賠償責任の総額は、請求発生前の 12 か月間に利用者が Bottega の有料サービスに対して実際に支払った金額（無料機能のみ利用の場合はゼロ）を上限とします。",
        ],
      },
      {
        title: "規約の変更とお問い合わせ",
        paragraphs: [
          "製品の進化に伴い、Bottega の機能の更新、ホスト型機能やベータ機能の変更・終了、ならびに本規約の改定を行う場合があります。",
        ],
        items: [
          "改定の効力：改定後の規約は、更新日付とともに本ページに掲載された時点で効力を生じます。効力発生後も Bottega の利用を継続した場合、改定後の規約に同意したものとみなされます。",
          "分離可能性：本規約のいずれかの条項が適用法令により無効または執行不能と判断された場合でも、残りの条項は引き続き完全に有効とします。",
          "お問い合わせ：アカウント、課金、または本規約に関するお問い合わせは support@getbottega.app までご連絡ください。製品に関する一般的なご質問は GitHub の Bottega リポジトリで issue を作成することもできます。",
        ],
      },
    ],
  },
  purchaseDone: {
    metaTitle: "Bottega Connect の購入",
    metaDescription: "Bottega Connect プランの購入手続きのあと、ここから Bottega に戻ります。",
    states: {
      paid: {
        title: "お支払いを確認しました",
        body: "Bottega に戻ってください。リモート操作は数分以内に自動で再開します。別のコンピュータを残した場合は、そのコンピュータで Bottega を開くと、すぐに再開します。",
      },
      recorded: {
        title: "この購入は記録されました",
        body: "Bottega に戻って、プランをご確認ください。",
      },
      "link-expired": {
        title: "この支払いリンクは有効期限が切れています",
        body: "Bottega でもう一度プランを開いて、新しいリンクを取得してください。",
      },
      "not-allowed": {
        title: "現在、このアカウントではこの購入を行えません",
      },
      unavailable: {
        title: "支払いページを開けませんでした",
        body: "しばらくしてからもう一度お試しください。",
      },
      unknown: {
        title: "Bottega に戻って、プランをご確認ください",
      },
    },
    backToBottega: "Bottega に戻る",
    ifNotOpened:
      "Bottega が開かない場合は、ご自身で Bottega に切り替えてください。プランはそこで更新されます。",
  },
  thanks: {
    metaTitle: "特別感謝",
    metaDescription:
      "Bottega を支えるオープンソースプロジェクト — T3 Code と Open Artifact への感謝。",
    eyebrow: "特別感謝",
    title: "感謝を込めて。",
    introduction:
      "Bottega は、ものづくりを公開してくれたオープンソース開発者たちの土台の上に成り立っています。特にこの 2 つのプロジェクトが Bottega を可能にしました。",
    visitRepo: "GitHub で見る",
    projects: [
      {
        id: "t3code",
        name: "T3 Code",
        repo: "pingdotgg/t3code",
        url: "https://github.com/pingdotgg/t3code",
        role: "アップストリーム基盤 · MIT ライセンス",
        summary:
          "Bottega は T3 Code のハードフォークです。デスクトップ・Web・モバイルの基盤、イベントソーシングによるオーケストレーション、マルチプロバイダー実行環境が Bottega の土台になっています。",
        note: "高速でオープンな Agent ワークスペースを築いてくれた Theo、Julius、そしてすべての T3 Code コントリビューターに感謝します。",
      },
      {
        id: "open-artifact",
        name: "Open Artifact",
        repo: "JimLiu/open-artifact",
        url: "https://github.com/JimLiu/open-artifact",
        role: "ビジュアルエディター · Canvas・文書・スライド・表計算",
        summary:
          "Open Artifact は Bottega 内のリッチエディターを支えています。Canvas デザイン、文書、スライド、表計算、デザインシステムをチャットの隣で直接編集できます。",
        note: "Agent の成果をテキストの枠から広げるエディターを作ってくれた JimLiu と Open Artifact チームに感謝します。",
      },
    ],
    closingTitle: "そしてオープンソースコミュニティへ",
    closingBody:
      "各プロバイダー CLI チーム、すべての OSS メンテナー、そしてフィードバックを届けてくれる初期ユーザーの皆さんに感謝します。",
    licensesLink: "GitHub で同梱コンポーネントのライセンスを見る",
  },
  features: {
    sidebarLabel: "機能",
    onThisPage: "このページの内容",
    sidebarNavigation: "機能ドキュメント",
    breadcrumb: "機能",
    "why-all-in-one": {
      metaTitle: "All-in-one — 要件定義から設計・検証までひとつで完結する AI ワークスペース",
      metaDescription:
        "契約済みの各社 Agent をつなぎ、同じスレッド内でモデルを切り替え。仕様作成、画面設計、実機プレビュー、/review-ui 検証、Base データ、スマホ遠隔操作までひとつに集約します。",
      label: "All-in-one",
      menuCopy: "同じ会話の中で Agent を切り替えられます。",
      deck: "すでに契約している各社の Agent をつなぎ、仕様書作成、画面設計、実機プレビュー、リリース前検証、スマホからの遠隔操作までひとつのアプリに集約。文脈が 1 か所に残り、ツールを行き来する必要がなくなります。",
    },
    "remote-control": {
      metaTitle: "リモート操作 — スマホからローカル Agent を操作",
      metaDescription:
        "同じ Bottega アカウントでサインインするだけで自動接続。スマホからのタスク指示やコマンド承認、Canvas とシミュレーターの同期操作に対応し、ファイルはローカルに留まります。",
      label: "リモート操作",
      menuCopy: "Mac で作業を続けながら、スマホやタブレットで進捗を確認。",
      title: "席を離れても、スマホや別の PC からローカル作業をそのまま前へ。",
      deck: "同じ Bottega アカウントにサインインするだけで端末同士が自動接続します。外出先からスマホで指示を出し、ローカルコマンドを承認し、スレッドや PR の進捗を確認しても、実行とファイルは常にあなたの PC 側に留まります。",
      rows: {
        bridge: {
          title: "デスクに戻らず、スマホからタスク送信とコマンド承認",
          body: "AI との作業は、PC が数分動いて確認ボタンを待つ時間の繰り返しです。飲み物を取りに行く間や移動中でも、スマホから指示を出してローカルコマンドを承認し、差分とテスト結果をそのまま確認できます。",
        },
        canvas: {
          title: "PC の Canvas キャンバスを、スマホでもそのまま閲覧・確認",
          body: "画面デザインの確認のためにデスクへ戻る必要はありません。PC で開いている Canvas の複数画面はスマホへリアルタイム同期され、単画面フォーカス・ピンチ拡大・下部切替などモバイル向けに最適化された操作感で使えます。",
          mobileSubtitle: "Saved · アートボード 3 / 3",
        },
        device: {
          title: "PC で動く実機シミュレーターを、スマホから直接タッチ検証",
          body: "PC 上で起動した iOS / Android シミュレーターをモニターの前だけで触る必要はありません。モバイル向けに画面とフローティング操作バーを最適化し、直接タッチ操作に加えてホーム、アプリ切替、ストリーム再読込、iOS 回転、Android 戻る、複数シミュレーターの切替に対応します。",
        },
        relay: {
          title: "Connect はリアルタイム転送のみ。ファイルは常にあなたの PC に",
          body: "リモート接続のためにリポジトリや会話履歴をクラウドへ預ける必要はありません。Bottega Connect は通信経路を保護して PC へリアルタイム転送するのみで集中保存を行わず、同一 LAN では直接接続を優先します。",
        },
      },
      faq: {
        title: "リモート操作に関するよくある質問",
        subtitle: "すべての回答を最初から開いています。項目ごとにクリックする必要はありません。",
        filterLabel: "テーマ別に FAQ を絞り込む",
        allTab: "すべて",
        groups: [
          {
            id: "connection",
            title: "接続と端末",
            items: [
              {
                question: "固定 IP やポート開放、自前 VPN の設定は必要ですか？",
                answer:
                  "不要です。PC とスマホで同じ Bottega アカウントにサインインするだけで自動的に接続できます。同じ LAN 内では直接接続を優先し、外出して 5G やカフェの Wi-Fi に切り替わると自動で Connect トンネルへ移行します。",
              },
              {
                question: "メッセージ送信や承認以外に、スマホやタブレットで何ができますか？",
                answer:
                  "音声メモの送信やキューの並び替えに加え、チャット内での PR レビュー・マージ、Base テーブルの閲覧・編集、同期された Canvas 確認、PC のシミュレーター操作、安全なループバック経由での localhost プレビューに対応します。",
              },
            ],
          },
          {
            id: "security",
            title: "セキュリティとプライバシー",
            items: [
              {
                question: "リレーサーバーにコードや会話履歴は保存されますか？",
                answer:
                  "保存されません。会話、コード、プロジェクトファイルはすべてあなたの PC ローカルに残ります。Bottega Connect は転送中の通信を保護してリアルタイム中継するだけで集中保存せず、製品自体もテレメトリゼロです。",
              },
              {
                question: "新しい端末の接続確認や、スマホ紛失時の対処は？",
                answer:
                  "各端末は個別の DPoP 鍵を持ち、設定で「新しい端末の初回接続を PC 側で承認」を有効にできます。スマホを紛失した場合は、接続済みの PC からその端末をログアウトして Connect セッションと到達可能な同一アカウントホストのアクセスを取り消せます。オフラインや書き込み不可のホストが残った場合は未完了の通知を確認して再接続後に再試行し、個別に手動ペアリングしたセッションもホスト側で別途取り消してください。",
              },
            ],
          },
          {
            id: "plans",
            title: "トライアルと料金プラン",
            items: [
              {
                question: "自分のパソコンでローカルに使うだけなら料金はかかりますか？",
                answer:
                  "かかりません。すべての Agent、App、Base ビュー、エディターを含め、ローカル利用はずっと無料です。Bottega Connect を使ってスマホや別の端末からパソコンをリモート操作するには、自宅の Wi-Fi を含むどのネットワークでも、無料トライアルまたはプランが必要です。",
              },
              {
                question: "プランで使えるパソコンは何台ですか？自動更新されますか？",
                answer:
                  "プランは、リモート操作をオンにできるパソコンの台数を決めます。Basic は 1 台、Pro は 3 台です。スマホ、タブレット、他のパソコンを操作するだけのパソコンは台数に含まれません。無料トライアルは 7 日間・最大 3 台で、カード登録は不要です。プランは 1 回限りの購入で、お支払いの時点から 1 年間有効です。自動では更新されません。",
              },
            ],
          },
        ],
        contactTitle: "プランの詳細と料金を確認しますか？",
        contactDescription:
          "Free・Basic・Pro の内容と料金 FAQ をご覧いただくか、いつでもメールでお問い合わせください。",
        contactCta: "料金プランを見る",
      },
    },
    "review-ui": {
      metaTitle: "Review UI — 実画面キャプチャによるオフライン UI 検収マップ",
      metaDescription:
        "/review-ui で Web・iOS・Android の実画面を自動操作し、ライト／ダークの実写キャプチャ、例外分岐、正直な証跡レポートをオフライン検収マップにまとめます。",
      label: "Review UI",
      menuCopy: "オフライン検収マップで実画面を確認",
      title: "実画面を歩いて、検収を 1 枚のマップに。",
      deck: "コード差分を読まなくても、すべての画面と例外状態が正しく動くかひと目で確認できます。/review-ui を実行すると、ブラウザーやシミュレーターを実操作し、オフラインで拡大確認できる UI Journey マップと証跡を届けます。",
      pillars: [
        {
          title: "実写のみ。偽造や色反転は一切なし",
          body: "すべての画像は Browser・Device パネルからの実撮影。未実装画面を描き足したり、ライト画面を反転してダーク風に見せたりしません。",
        },
        {
          title: "検証済みと未検証を正直に明記",
          body: "ソースの commit、端末サイズ、言語、Fixture の有無、環境制約で試せなかった経路まで自動で記録します。",
        },
        {
          title: "読み取り専用で、オフラインでいつでも再確認",
          body: "検収中はアプリコードを書き換えません。出力は .bottega/ui-reviews/ に外部通信なしの静的バンドルとして保存されます。",
        },
      ],
      stories: [
        {
          eyebrow: "実ブラウザー・実機キャプチャ",
          title: "実画面を操作し、ライトとダークを対で撮影。",
          body: "Agent が Bottega の Browser・Device パネルで実際にタップや入力、外観切り替えを行って撮影。両テーマ対応のアプリならマップ全体をワンクリックで切り替えられます。",
          points: [
            "デスクトップ Web、モバイル幅、iOS・Android シミュレーターに対応",
            "各スクリーンショットのサイズと SHA-256 チェックサムを自動検証",
          ],
        },
        {
          eyebrow: "主経路と折りたたみ例外分岐",
          title: "正常フローを見やすく保ちつつ、境界状態も漏らさない。",
          body: "不具合の多くは空状態、オフライン再試行、入力エラーに潜みます。Review UI は最短の主経路を横に並べ、例外分岐を発生元の下に折りたたんで整理します。",
          points: [
            "重なりのない自動レイアウトとスムーズなズーム・キーボード移動",
            "失敗状態も隠さずそのまま撮影し、原因とあわせて記録",
          ],
        },
        {
          eyebrow: "正直な証跡レポート",
          title: "何が検証できて、何が未検証かを一目で把握。",
          body: "ビューアー内の Evidence モーダルに加え、読みやすい REVIEW.md と構造化された journey.json を同梱し、実測結果と環境上の制約を明確に分けます。",
          points: [
            "ローカル Fixture か本番バックエンドかを明示して誤解を防止",
            "気になる箇所はチャットへ戻して修正し、そのまま再撮影で検収",
          ],
        },
      ],
    },
    apps: {
      metaTitle: "AI エージェントでアプリを構築・インストール",
      metaDescription:
        "専用の画面、ローカルデータ、明確な権限を持つ AI アプリを構築。デザインキャンバス、開発カンバン、支出トラッカー、フィットネスログを同梱。",
      label: "Apps",
      menuCopy: "業務に合わせてつくる専用アプリ",
      title: "Agent の成果を、使い続けられるアプリに。",
      deck: "各 App は専用の画面、ローカルデータ、明確な権限を備え、便利なツールが会話ログに埋もれることはありません。",
      screenshot: {
        alt: "Bottega Apps ライブラリ。インストール済みの Bottega Design Canvas が Ready と表示されている",
        caption: "インストール済み App は Apps ライブラリに並び、いつでもワンクリックで開けます。",
      },
      sections: [
        {
          heading: "タスクに合わせた専用画面",
          paragraphs: [
            "汎用ダッシュボードではなく、仕事ごとに最適化された画面とローカルデータを用意。調整したいときは隣のチャットから Agent に頼めます。",
            "Design Canvas、Development Kanban、Expense Tracker、Fitness Log の 4 つが標準で付属します。",
          ],
          points: [],
        },
        {
          heading: "画面とデータが常につながる",
          paragraphs: [
            "各 App は裏側の Base レコードと直結。人は専用 UI で操作し、Agent は同じデータを読み書きして支援します。",
          ],
          points: [
            "Design Canvas：HTML デザイン案を表示し、番号付きピンをチャットへ送り返せます。",
            "Development Kanban：実装タスクとレビュー指摘を構造化レコードで管理。",
            "Expense Tracker：自然な言葉の支出メモを台帳とグラフへ整理。",
            "Fitness Log：トレーニングを記録し、筋肉ヒートマップに可視化。",
          ],
        },
        {
          heading: "明確な権限コントロール",
          paragraphs: [
            "各 App は利用前に必要なデータ権限（読み取り・追加・変更・削除・添付）を明示し、承認後にのみ動作します。",
            "ローカルの認証情報や非公開ファイルを含めずに、再利用可能な App だけを安全に共有できます。",
          ],
          points: [],
        },
      ],
    },
    customizable: {
      metaTitle: "AI との対話でアプリをカスタマイズ",
      metaDescription:
        "チャットで話すだけで Bottega アプリの画面や機能をカスタマイズ。同じワークスペース内でコードを更新して再ビルドできます。",
      label: "カスタマイズ",
      menuCopy: "チャットで話すだけでアプリを編集",
      title: "チャットで話すだけで、App を編集。",
      deck: "新しいビューや項目がほしいときは「App を編集」を開くだけ。別のエディターへ移らず、会話でそのまま更新・再ビルドできます。",
      screenshot: {
        alt: "App と Data タブ、設定、Chat、その他メニューを表示した Bottega Design Canvas の詳細画面",
        caption: "App の画面、データ、設定、ソース編集をひとつの詳細ページにまとめています。",
      },
      sections: [
        {
          heading: "作ったのと同じやり方で直す",
          paragraphs: [
            "編集可能な App のメニューから「App を編集」を選ぶと、ソースに紐づいた通常の Agent チャットが開きます。",
            "変えたい内容を言葉で伝えるだけで、選択した Agent がコードを更新して再ビルドします。",
          ],
          points: [],
        },
        {
          heading: "利用と編集ははっきり分離",
          paragraphs: [
            "普段の利用とソース変更は別々のチャットに分かれるため、通常の依頼が意図せずコードを書き換えることはありません。",
          ],
          points: [
            "利用チャットはインストール済み App とデータの操作に集中。",
            "App を編集は専用のソースプロジェクトで安全に変更。",
            "データ権限は常にインストール済み App の範囲に限定。",
          ],
        },
        {
          heading: "ブラックボックスにしないソース管理",
          paragraphs: [
            "バージョン履歴の確認、ワークベンチ、更新の取り込み、GitHub 共有まで透明に扱えます。",
            "実際に編集できるソースがある App にだけ編集アクションを表示します。",
          ],
          points: [],
        },
      ],
    },
    base: {
      metaTitle: "Base：AI と管理するローカルデータと6つのビュー",
      metaDescription:
        "Bottega Base で AI と対話しながらローカルデータを作成・整理・検索。テーブル、リスト、カンバン、チャート、ギャラリー、マップで同じ記録を共有できます。",
      label: "Base",
      menuCopy: "Agent と一緒にデータを整理・活用",
      title: "会話の情報を、使えるデータに。",
      deck: "Base はあなたと全 Agent が共有するローカルデータ空間。チャットで記録・検索し、6 つのビューで自由に確認できます。",
      sections: [
        {
          heading: "記録したいことを伝えるだけ",
          paragraphs: [
            "経費管理や在庫、タスク一覧までチャットで伝えるかレシートを送るだけ。Agent が Base に列と行を作り、「今月いくら使った？」といった質問にもすぐ答えます。",
          ],
          points: [],
        },
        {
          heading: "ひとつのデータを 6 つのビューで",
          paragraphs: [
            "テーブル、リスト、カンバン、チャート、ギャラリー、マップを複製なしで切り替え。すべてのビューが同じローカルデータに連動します。",
          ],
          points: [
            "フィルター・並べ替え・グループ化で瞬時に絞り込み。",
            "数式による自動計算とテーブル間のリレーションに対応。",
            "レシートや画像を添付し、変更履歴も確認可能。",
            "CSV・JSON・XLSX のインポートとエクスポートに対応。",
          ],
        },
        {
          heading: "チャット・Agent・App をまたいで活用",
          paragraphs: [
            "1 つのチャット専用にも、プロジェクト全体の共有 Base としても使えます。今日 Claude で記録したデータを、明日 Codex からそのまま参照できます。",
            "App から専用 UI で操作することもでき、すべての更新は明示的な権限と競合チェックで保護されます。",
          ],
          points: [],
        },
        {
          heading: "シンプルなローカルバックアップ",
          paragraphs: [
            "すべてのデータは選んだローカルフォルダーに保存されます。Bottega を終了してフォルダーをコピーすればバックアップ完了。設定 › 一般 › フォルダーを移動からいつでも移動できます。",
            "複数端末で使う場合は、iCloud Drive や Dropbox などの同期フォルダーではなく Bottega Connect をご利用ください。",
          ],
          points: [],
        },
      ],
    },
    allInOneArticle: {
      blogCta: "ブログを読む：なぜ Bottega はオールインワンを目指すのか",
      reviewUiLink: "Review UI を詳しく見る",
      baseLink: "Base を詳しく見る",
      steps: [
        {
          title: "モデルを替えても会話はそのまま。分担もリレーも自在。",
          paragraphs: [
            "モデルごとに得意分野は違います。Claude で画面を設計し、Codex でコード実装へ切り替え、別のモデルでレビューする流れをすべて同じスレッドで完結。アプリを替えず、文脈も途切れません。",
            "作業の途中でひとつのプランが上限に達しても、契約している別のプランへすぐ切り替えて続行可能。リセット待ちをなくし、支払っているすべてのサブスクリプションを無駄なく使い切れます。",
          ],
          points: [
            "得意分野ごとに同じスレッド内でリレー：設計・実装・レビューを一貫進行",
            "ひとつの上限に達しても止まらず、残枠のある別プランへ即座に切り替え",
            "複数契約しているプランを余らせずフル活用",
          ],
        },
        {
          title: "AI が動く前に、まず要件をはっきりさせる。",
          paragraphs: [
            "長いチャットで決めたルールはすぐ埋もれ、外部ドキュメントツールへ移すと AI が最新版を読めなくなります。Bottega では合意した内容がチャット横の編集可能なドキュメントになり、曖昧な箇所を選ぶだけで AI にその場で直させられます。",
            "仕様書はローカルプロジェクト内に保存され、その後の設計・実装・検証でも常に最新版を参照。元のスレッドをアーカイブした後でも、ドキュメントを開いてワンクリックで会話を再開できます。",
          ],
          points: [],
        },
        {
          title: "まずデザインを固めてから、コードを書く。",
          paragraphs: [
            "テキストだけで画面修正を頼むと、頭の中のイメージと出来上がりが食い違いがちです。Canvas なら AI が要件ドキュメントを直接読み、大幅な見直しでは 3 つの方向性を並べて比較し、複雑な画面遷移も横一列に展開できます。",
            "リポジトリに DESIGN.md があれば既存のデザインルールを自動で踏襲するため、テイストが崩れません。気になる要素をクリックして注釈を残し、合意してから実装へ進めます。",
          ],
          points: [],
        },
        {
          title: "直したらすぐ実機で確認。見つけた瞬間に修正。",
          paragraphs: [
            "実装のたびにブラウザーやシミュレーターへ切り替え、スクショを撮って赤枠を描き、崩れた位置を文章で説明する必要はありません。内蔵ブラウザーとスマホシミュレーターがチャット横に開き、iOS と Android を並べて確認することもできます。",
            "違和感があれば画面上の要素を直接クリックして指示するか、画像に矢印を描いて返すだけ。修正結果をその場ですぐ試せます。",
          ],
          points: [],
        },
        {
          title: "公開前にすみずみまで実走検証。不具合をユーザーに残さない。",
          paragraphs: [
            "単体テストが通っても、オフライン再試行・空リスト・ダークモードの崩れは実機で起きがちです。/review-ui を実行すると、Agent が実際のブラウザーやシミュレーターで主経路と例外分岐を一歩ずつ操作し、ライト・ダーク両方の実キャプチャを撮影します。",
            "業務コードは変更せず読み取り専用で実行。最後にオフラインで拡大確認できる検証マップと、検証済み・環境制約で未検証を正直に切り分けた根拠レポートを残します。",
          ],
          points: [],
        },
        {
          title: "どの AI に替えても、データと成果物はそのまま残る。",
          paragraphs: [
            "多くの AI アプリでは、調査メモや試算表、進捗一覧がチャット履歴に散らばり、モデルを替えると作り直しになります。Bottega は構造化データをローカルの Project Base に保存。今日 Claude が記録した内容を明日 Codex がそのまま読み込み、集計やスプレッドシート、Slides 報告資料まで一気に出力できます。",
            "すべての Base テーブル、ドキュメント、Canvas、スライドは「Space」に一覧化され、プロジェクトを横断してページサムネイルからすぐ見つけて会話へ呼び戻せます。",
          ],
          points: [],
        },
        {
          title: "Issue 確認から PR マージまで、ブラウザーに戻らない。",
          paragraphs: [
            "GitHub、Linear、Jira とチャット画面の間でリンクを何度も貼り直す必要はありません。Bottega はプロジェクト横断の Issue と PR をワークスペース内に統合。プロジェクトや状態で絞り込み、Issue を開いてスレッドを紐付けたまま Agent に実装を任せたり、作業中のブランチを止めずに独立した Git worktree へ PR をチェックアウトできます。",
            "Agent が PR を作成すると、チャット内に展開できる PR カードがそのまま表示され、CI の進捗、優先度別の未対応レビュー、差分統計を一目で確認できます。エラーや指摘もワンクリックで Agent へ修正を依頼でき、すべて通ったら変更ガイドで差分を確かめてそのままマージできます。",
          ],
          points: [
            "GitHub・GitLab・Linear・Jira の Issue と紐付けスレッドを横断管理",
            "チャット内の PR カードで CI とレビューを確認し、ワンクリックで修正・マージ",
            "変更ガイド、コード差分、独立 Git worktree チェックアウトに対応",
          ],
        },
        {
          title: "席を離れても、スマホから自分の PC の作業を前進。",
          paragraphs: [
            "AI との開発は、PC が数分処理して人間の承認を待つ時間が大半です。コーヒーを淹れる間や移動中でも、スマホからタスク開始・コマンド承認・リアルタイムの差分確認、待機キューの並べ替えや音声メモ送信まで行えます。",
            "iPad や折りたたみ端末ではチャット横に PR レビュー、Base、実機プレビューを並べて表示。複数の PC 間でも同じスレッドをそのまま移動して引き継げ、ファイルと CLI は常に自分のマシンにとどまります。",
          ],
          points: [],
        },
      ],
    },
  },
  demo: {
    chrome: {
      newThread: "新しいスレッド",
      apps: "Apps",
      settings: "設定",
      usage: "使用量",
      noProject: "プロジェクトなし",
      working: "作業中",
      needsInput: "入力待ち",
      done: "完了",
      settled: "対応済み",
      ledger: "台帳",
      analysis: "分析",
      date: "日付",
      amount: "金額",
      category: "カテゴリ",
      note: "メモ",
      sum: "合計",
      ready: "準備完了",
      appTab: "アプリ",
      dataTab: "データ",
      askAnything: "何でも聞いてください",
      approveForMe: "代わりに承認",
      currentAgent: "現在の Agent: {name}",
      currentModel: "現在のモデル: {name}",
      recommended: "おすすめ",
      anotherApproach: "どれにも当てはまらない。別の方法を Agent に伝える",
      workedFor: "作業時間 {duration}",
      ageNow: "今",
      ageMinutes: "{count}分",
      ageHours: "{count}時間",
      ageDays: "{count}日",
      device: "MacBook Pro",
    },
    sidebarFooter: {
      ringAriaLabel: "{agent} の使用量: 残り {left}%",
      usageDialogLabel: "Agent 使用量の詳細",
      usageListLabel: "Agent 使用量",
      updatedJustNow: "たった今更新",
      leftPercent: "残り {left}%",
      close: "閉じる",
      window5h: "5 時間枠",
      window7d: "7 日間枠",
      windowSession: "セッション枠",
      windowWeekly: "週間上限",
      resetsIn: "{duration} 後にリセット",
      paceUnder: "余裕あり",
      paceOn: "適正ペース",
      paceAhead: "ややハイペース",
      settingsTitle: "ワークスペース設定",
      appearance: "外観",
      light: "ライト",
      dark: "ダーク",
      sidebarQuota: "サイドバー残量",
      agentRings: "Agent リング表示",
      approvals: "承認ルール",
      privacy: "ローカルプライバシー",
      privacyValue: "テレメトリなし・ローカル保存",
      shortDurations: {
        codex5h: "3時間18分",
        codex7d: "4日12時間",
        antigravity5h: "2時間40分",
        antigravityWeekly: "5日",
        claudeSession: "1時間52分",
        claudeWeekly: "3日6時間",
      },
      durations: {
        codex5h: "3 時間 18 分",
        codex7d: "4 日 12 時間",
        antigravity5h: "2 時間 40 分",
        antigravityWeekly: "5 日",
        claudeSession: "1 時間 52 分",
        claudeWeekly: "3 日 6 時間",
      },
    },
    model: {
      search: "モデルを検索...",
      noModels: "モデルが見つかりません",
      favorites: "お気に入り",
      showMore: "もっと見る",
      showLess: "折りたたむ",
      speed: "応答速度",
      model: "モデル",
      effort: "推論",
      switchFollowUpAsk: "このまま Opus 5 で引き継ぎ、カードの余白とコントラストを整えて。",
      switchFollowUpReply:
        "文脈を引き継ぎました。カードの階層を整え、オフライン表示のコントラストを高めました。",
      efforts: {
        low: "軽量",
        medium: "中",
        high: "高",
        xhigh: "非常に高",
        max: "最大",
        ultra: "Ultra",
      },
    },
    apps: {
      items: [
        { name: "デザインキャンバス", description: "アイデアを編集できるビジュアルキャンバスに" },
        { name: "開発カンバン", description: "開発タスク、進捗、課題をボードで管理" },
        { name: "支出トラッカー", description: "支出を記録し、カテゴリと傾向を確認" },
        { name: "フィットネスログ", description: "トレーニングと筋肉への負荷を記録" },
      ],
    },
    baseViews: [
      {
        name: "テーブルビュー",
        tab: "テーブル",
        blurb: "型付き列、並べ替え、フィルター、任意列の合計",
      },
      { name: "チャートビュー", tab: "チャート", blurb: "カテゴリ別比率、日別支出" },
      { name: "ギャラリービュー", tab: "ギャラリー", blurb: "添付列をサムネイルで表示" },
      { name: "マップビュー", tab: "マップ", blurb: "位置列をピンで表示" },
    ],
    ledger: {
      categories: ["交通", "機器", "食料品", "健康", "外食"],
      notes: [
        "DiDi、空港まで",
        "Apple Store",
        "Hema Fresh",
        "ジム、四半期",
        "ラーメン一幸舎",
        "高速鉄道",
        "近所の市場",
        "チームランチ",
        "空港エクスプレス",
        "週末の買い物",
        "モニターアーム",
        "コーヒー 2 杯",
        "薬局",
        "地下鉄チャージ",
        "メカニカルキーボード",
        "Hema Fresh",
        "夜食の麺",
        "歯科",
      ],
      categoryShare: "カテゴリ別比率",
      dailySpend: "日別支出",
      topExpenses: "支出の大きい順",
      receipt: "領収書",
      location: "位置",
      where: "場所",
      label: "ラベル",
    },
    kanban: {
      tabs: ["タスク", "指摘", "すべて"],
      lanes: ["進行中", "レビュー", "完了"],
      task: "タスク",
      source: "ソース",
      doc: "文書",
      titles: [
        "設定パネルを Agents の下へ移す",
        "CLI インポート経路に統合テストを追加",
        "自動更新フローを監査",
        "ACP ハンドシェイクを文書化",
        "ブックマークを壊さず /settings/backends を変更",
        "オンボーディング文を 42 語へ短縮",
        "インストールプロトコルを定義",
        "公開 identity と取得元を分離",
        "0.2.0 リリースノートを公開",
      ],
    },
    canvas: {
      live: "ライブ",
      focus: "フォーカス",
      directions: "方向",
      compare: "比較",
      browse: "閲覧",
      element: "要素",
      region: "領域",
      desktop: "デスクトップ",
      tablet: "タブレット",
      mobile: "モバイル",
      fit: "全体表示",
      anchors: "アンカー",
      selectedCount: "{count} 件を選択",
      stale: "古い",
      clear: "クリア",
      addToChat: "Chat に追加",
    },
    fitness: {
      trainingRecord: "Fitness Log · トレーニング記録",
      title: "指導ではなく、網羅",
      subtitle:
        "完了したセットだけを集計します。Use Chat またはデータ表から記録・修正してください。",
      revision: "リビジョン",
      createPlan: "トレーニング計画を作成",
      coverage: "カバレッジ",
      heatmap: "筋肉ヒートマップ",
      body: "身体",
      male: "男性",
      timeRange: "期間",
      last30Days: "過去 30 日",
      front: "前面",
      back: "背面",
      intensity: "カバレッジ強度",
      offlineCatalog: "オフラインカタログ · 1324 種目",
      exerciseCatalog: "エクササイズカタログ",
      clearFilters: "フィルターを解除",
      search: "検索",
      searchHint: "名前、別名、筋肉、器具",
      bodyPart: "身体部位",
      muscleRegion: "筋肉領域",
      equipment: "器具",
      all: "すべて",
      exercises: "1324 種目",
      showing: "1–24 を表示",
      groups: ["胸", "大腿", "背中", "肩", "腕"],
    },
    widgets: {
      limits: "AI 利用上限",
      usage: "AI 使用量",
      spend: "今月の支出",
      streak: "連続トレーニング",
      leftInWindow: "この枠の残り",
      today: "今日",
      tokens: "トークン",
      estimatedCost: "推定コスト約 {cost}",
      inMonth: "9 月の合計",
      month: "9 月",
      streakUnit: "日連続",
      days: "日",
    },
    artifact: {
      title: "Bottega 公式サイト · トップページ",
      viewCanvas: "Canvas を見る",
      closeCanvas: "Canvas を閉じる",
      viewDesign: "案を見る",
      artboard: "アートボード",
      page: "ページ {number}",
      askAgent: "Agent に聞く",
      zoom: "Canvas のズーム",
      play: "再生",
      stop: "停止",
      feedback: "Canvas で案を選び、コメントを付けて Agent に送信します。",
      boards: {
        desktop: {
          title: "デスクトップ版",
          description: "最初の画面で作業スペースとスマートフォンのプレビューを並べます。",
        },
        mobile: { title: "モバイル版", description: "製品プレビューを読みやすい1列にまとめます。" },
        dark: {
          title: "ダークテーマ",
          description: "製品のダーク配色とオンボーディングの壁紙を使います。",
        },
      },
    },
    heroArtifact: {
      title: "Weekend Atlas · App screens",
      viewDesign: "画面を見る",
      feedback: "画面にコメントして「Agent に送信」を選ぶと、その画面を修正します。",
      boards: {
        explore: {
          title: "Explore",
          description: "近くのルートを検索し、絞り込みタグとカードで一覧表示します。",
        },
        trail: {
          title: "Trail",
          description: "等高線マップ、距離・所要時間・標高差、メモ、Start walk をまとめています。",
        },
        saved: {
          title: "Saved",
          description: "保存したルートを歩いた順や候補ごとに絞り込めます。",
        },
      },
    },
    chats: {
      mobileAppDesign: {
        title: "モバイルアプリのデザイン",
        ask: "iPhone 向けに Weekend Atlas アプリをデザインして。Explore、Trail、Saved の 3 画面で。",
        trace: [
          "Weekend Atlas のルート情報と配色を確認",
          "Canvas に Explore・Trail・Saved の 3 画面を作成",
        ],
        reply: "3 つの画面を Canvas に置きました。再生を押すと Explore からルートを開けます。",
        status: "アプリ画面を調整中",
      },
      websiteDesign: {
        title: "Bottega 公式サイトをデザイン",
        ask: "製品プレビューを最初に見せ、ダウンロードボタンが見つけやすいトップページを作ってください。",
        trace: ["サイトの構成とアプリのブランドを確認", "Canvas にトップページの案を3つ作成"],
        reply: "トップページの案を Canvas にまとめました。再生を押すとテーマ切り替えを試せます。",
        status: "トップページを調整中",
      },
      settingsPanel: {
        title: "設定パネルを移行",
        ask: "backend 設定を Agents の下へ移し、deep link を維持して。",
        trace: ["components/settings の 9 ファイルを確認", "12 の呼び出し箇所を発見"],
        reply: "方法は 3 つ。違いは保存済みリンクの扱いだけです。",
        bullets: [
          "12 箇所の変更はいずれも機械的です。",
          "機械的でないのは 2 本の deep link と command palette 項目です。",
          "本当の問いは、古いリンクに何を約束するかです。",
        ],
        question: {
          eyebrow: "Main Agent · ルート戦略",
          text: "古い設定ルートはブックマークされています。どう移しますか？",
          options: [
            {
              label: "redirect を残す",
              description: "旧パスを新パスへ解決し、ブックマークと palette を維持。",
            },
            {
              label: "完全に改名",
              description: "最もきれいですが、保存されたリンクはすべて切れます。",
            },
            {
              label: "1 リリース併存",
              description: "今は 2 ルートを提供し、0.3.0 で旧ルートを削除。",
            },
          ],
        },
      },
      changelog: {
        title: "更新履歴を作成",
        ask: "今週のマージを更新履歴ページ向けに要約して。",
        trace: ["24 件の commit message を確認", "docs/changelog/README.md を編集"],
        reply: "6 項目です。マージ一覧ではなく、ひとつの物語として読めます。",
        bullets: [
          "6 項目、新しい順、各 1 行。",
          "内部リファクタ 2 件はまとめる——外部の人には影響がない。",
          "日付は絶対表記。更新履歴は数か月後にも読まれます。",
        ],
      },
      importTests: {
        title: "CLI import 経路をカバー",
        ask: "既存 CLI session の import に統合テストを追加して。",
        trace: ["import module を確認", "48 テストを実行"],
        reply: "すべて成功。これまで未検証だった経路にもテストができました。",
        bullets: [
          "新規 4 件を含む 48 テストが成功。",
          "壊れた session file は App ではなく import を失敗させます。",
          "Fixture は module の隣にあり、次の読者が見つけられます。",
        ],
      },
      onboarding: {
        title: "Onboarding 文を短縮",
        ask: "初回画面が説明書のようです。最初の Chat 前に必要な内容だけにして。",
        trace: ["Onboarding 4 画面を確認", "5 言語の onboarding.ts を編集"],
        reply: "削った内容はすべて、画面自身がすでに語っていました。",
        bullets: [
          "140 語から 42 語へ。",
          "権限説明を権限選択の場所へ移動。",
          "5 言語すべてを書き直し、英語から機械翻訳しない。",
        ],
      },
      updatePath: {
        title: "更新経路を監査",
        ask: "自動更新を追い、半分だけ落ちた Release がどこで人を止めるか教えて。",
        trace: ["3 つの更新状態を追跡", "updater suite を実行"],
        reply: "本物の穴が 1 つあり、不安定な回線で当たる場所です。",
        bullets: [
          "中断された install でボタンが永遠に Installing のまま。",
          "ほかは再起動で復旧し、download は ledger から再開。",
          "installer process 不在を pending ではなく failed phase として扱うべき。",
        ],
        status: "electron/main/updater.ts を確認中",
      },
      settingsRoutes: {
        title: "設定ルートを改名",
        ask: "ブックマークを壊さず /settings/backends を /settings/agents に変えて。",
        trace: ["12 の呼び出し箇所を発見", "12 ファイルを編集"],
        reply: "すべて改名し、ブックマークには気づかれません。",
        bullets: [
          "12 箇所を改名し、検索置換には頼っていません。",
          "旧ルートは redirect のため、ブックマークも palette も到達します。",
          "ルートテスト成功。",
        ],
      },
      iconGrid: {
        title: "2 つのアイコングリッドを比較",
        ask: "サイドバーのアイコンが Composer より 1px ずれて見えます。どちらが誤り？",
        trace: ["14 のアイコンスロットを計測", "sidebar-row.tsx を確認"],
        reply: "どちらも正しいです。ずれに見えるのは意図的な 1px の余白です。",
        bullets: [
          "どちらも正しく、スロットは両方 16px。",
          "サイドバーは 14px mark、Composer はスロットを満たします。",
          "見えているのはアイコンではなくスロットです。",
        ],
      },
      acp: {
        title: "ACP ハンドシェイクを説明",
        ask: "CLI 起動から最初の token までに起きることを説明して。",
        trace: ["ACP session module を確認", "6 メッセージを追跡"],
        reply: "最初の token まで 3 往復。その後は 1 本の stream です。",
        bullets: [
          "initialize — client が描画能力を宣言。",
          "session/new — CLI が作業ディレクトリで session を開始。",
          "session/prompt — 以後は同じ channel で streaming。",
        ],
      },
    },
    handoff: {
      chatTitle: "ナビゲーションの統一",
      userLabel: "あなた",
      request: "ナビゲーションを整理して、デスクトップでもモバイルでも使いやすくできますか？",
      reply:
        "Canvas でシンプルな案にまとめました。Codex に実装を、Kimi にモバイルのレイアウト確認を頼みます。",
      groupLabel: "{count} 個のサブエージェント",
      completed: "{count} 件完了",
      reel: {
        replay: "引き継ぎを再生",
        description: "Bottega が Codex と Kimi に作業を引き継ぎ、3 列目で Codex の会話を開きます。",
      },
      inspector: { parent: "親 Chat", completed: "完了", close: "サブエージェントの詳細を閉じる" },
      tasks: {
        codex: {
          title: "ナビゲーションを実装",
          summary: "Canvas のデザインを反映",
          intro:
            "Canvas の案に沿ってデスクトップ版のナビゲーションを実装し、キーボード操作を確認します。",
          report:
            "ナビゲーションを React で実装しました。選択、ホバー、フォーカス時の表示はデザインどおりで、各項目をキーボードで操作できます。",
        },
        kimi: {
          title: "モバイルのレイアウトを確認",
          summary: "コンパクトメニューを確認",
          intro: "狭い画面でメニューやタップ領域、ラベルの表示を確認します。",
          report:
            "メニューは幅 320 px に収まりました。長いラベルが一つだけ二行に折り返すため、短い名前を提案しました。",
        },
      },
    },
    build: {
      canvas: {
        chatTitle: "モバイルアプリのデザイン",
        request:
          "iPhone 向けに Weekend Atlas アプリをデザインして。Explore、Trail、Saved の 3 画面で。",
        reply: "3 つの画面を Canvas に置きました。Play を押すと Explore からルートを開けます。",
        link: "キャンバスを見る",
        feedback: "画面にコメントして「Agent に送信」を選ぶと、その画面を修正します。",
        author: "あなた",
        comment: "各カードに写真を入れて、歩く時間も表示して。",
        send: "Agent に送信",
      },
      device: {
        chatTitle: "iOS アプリのビルド",
        request: "Canvas のデザインからアプリを作って、iPhone で動かして。",
        reply:
          "Weekend Atlas を iPhone 18 Pro で実行中です。Explore、Trail、Saved を順にタップして、2 か所を直しました。",
        fixes: ["シートがルートを隠さなくなりました。", "長いルート名が切れずに折り返します。"],
      },
      browser: {
        chatTitle: "ランディングページ",
        request: "ランディングページを起動してブラウザーで開いて。",
        reply:
          "{url} で動いていて、ブラウザーパネルで開いています。ページのどこでもクリックして、直したい所を教えてください。",
        note: "アプリと同じ濃い緑にして、このボタンを大きくして。",
        tools: ["選択", "範囲", "描画", "消去"],
        attach: "添付",
      },
    },
    docs: {
      docs: {
        chatTitle: "パイロット展開",
        request: "ルートのパイロットの展開計画を書いて。",
        reply:
          "計画を文書にまとめました。最初の 6 ルート、パイロット前の確認事項、フィードバックの集め方です。",
        link: "文書を開く",
      },
      slides: {
        chatTitle: "パイロット資料",
        request: "展開計画を金曜用の短いスライドにして。",
        reply: "3 枚です。概要、ルートの探し方、最初の 6 ルート。",
        link: "スライドを開く",
      },
      sheets: {
        chatTitle: "パイロット管理表",
        request: "パイロットのルートを表で管理して。",
        reply: "6 ルートの距離・地形・写真数です。合計は 8 行目、2 ルートはまだ計画中です。",
        link: "表を開く",
      },
      base: {
        chatTitle: "8 月の支出",
        request: "このレシートを{table}に追加して。",
        reply:
          "Base の{table}に 16 行追加しました。合計は {sum} です。次からはどの Agent でも読めます。",
        link: "テーブルを開く",
      },
    },
    reviewUi: {
      chatTitle: "Weekend Atlas を検収",
      openMapLink: "検収マップを開く",
      viewerTitle: "Weekend Atlas · ルート詳細検収",
      viewerSubtitle: "iOS 26 · オフラインバンドル",
      themeLight: "ライト表示",
      themeDark: "ダーク表示",
      evidenceLabel: "証跡",
      verifiedBadge: "検証済み",
      testedBadge: "実測済み",
      chats: {
        journey: {
          request: "/review-ui Explore・Trail・Saved の主経路を実操作して検収マップを作って。",
          reply:
            "iPhone 18 Pro シミュレーターで主要 3 画面をライト／ダーク両方で撮影し、右側のブラウザーパネルでオフライン検収マップを開きました。",
        },
        branch: {
          request: "/review-ui オフライン再試行と保存リストの空状態も省かず確認して。",
          reply:
            "02 Trail 配下の例外分岐を展開しました。オフライン時はキャッシュ表示と再試行バーが機能し、空状態から Explore へ戻れます。",
        },
        evidence: {
          request: "/review-ui 検証できた点と環境制約で未検証の点を証跡レポートにまとめて。",
          reply:
            "REVIEW.md と journey.json を出力しました。5 状態の SHA-256 検証が完了し、サンドボックス認証のない実決済のみ未検証として明記しています。",
        },
      },
      screens: {
        explore: "ホーム一覧 · 402×874",
        trail: "詳細と保存 · 分岐起点",
        saved: "保存一覧 · オフライン対応",
      },
      edges: ["詳細へ", "保存"],
      branchPill: "↳ 分岐: オフライン再試行・空状態 (+2 ノード)",
      branchMeta: "実写 5 枚 · モック 0",
      branchPanelTitle: "02 Trail · 例外と境界分岐（2 件展開）",
      branchPanelTag: "実機キャプチャ",
      branches: [
        {
          title: "オフライン読み込み失敗",
          body: "取得済みの標高情報を残したまま上部に再試行バーを表示し、白画面を防ぎます。",
        },
        {
          title: "保存リストの空状態",
          body: "保存をすべて解除すると案内文と「ルートを探す」ボタンを表示し、01 Explore に戻ります。",
        },
      ],
      evidence: {
        title: "Evidence · 正直な証跡レポート",
        subtitle: "Weekend Atlas · commit 8d4f2a1 · iPhone 18 Pro (402×874)",
        fixtureBadge: "Fixture データ",
        verifiedHeading: "検証済み (3)",
        verified: [
          "Explore → Trail → Saved の画面遷移と保存状態の同期",
          "主要 3 画面のライト／ダーク実写キャプチャ（色反転なし）",
          "オフライン再試行からの復帰と保存空状態の導線を確認",
        ],
        unverifiedHeading: "未検証と環境制約 (2)",
        unverified: "Apple Pay の実決済コールバック（ローカルにサンドボックス認証なし）",
        limitation: "本番のリアルタイム天気 API ではなくローカル Fixture データで撮影",
        runtime: "runtime: Bottega Device Panel",
        checksum: "locale: ja · SHA-256 検証済み",
      },
    },
    baseVisual: {
      schemaLabel: "Chat に送られたレシートと、その隣の列で Base が記録した 1 行",
      chatLedger: "経費",
      askReceipt: "このレシートを記録して。",
      replyReceipt: "記録しました——{row}。",
      typesLabel: "列タイプ",
      columnTypes: [
        "テキスト",
        "数値",
        "日付",
        "選択",
        "チェックボックス",
        "URL",
        "位置",
        "添付",
        "数式",
        "関連レコード",
      ],
      schemaCaption:
        "Base はこの Chat の 3 番目の列であり、別のウィンドウではありません。ツール名は製品そのものです。base_describe が列と現在の revision を読み、base_insert_rows が呼び出し側の id でこの行を書きます。この台帳は下の 10 種類の列タイプのうち 4 つを使っています。",
      viewsLabel:
        "ひとつの Base がテーブル、リスト、カンバン、マップ、チャート、ギャラリーを順に切り替える様子",
      viewNames: ["テーブル", "リスト", "カンバン", "マップ", "チャート", "ギャラリー"],
      viewsCaption:
        "ビュータイプは 6 つで固定、それ以上はありません: table、list、kanban、map、chart、gallery。タブの下に複製は 1 つもなく、どのビューも同じ 18 行にフィルター、並べ替え、少しの設定を重ねているだけです。カンバンは選択列でレーンを分け、マップは位置列を、ギャラリーは添付列を参照します。",
      chatsLabel:
        "ひとつのワークスペースの 3 コマ：レシートを記録する Chat、行が落ちる Project Base、そこから月の合計を読み戻すもうひとつの Chat",
      chatMonthly: "月次支出",
      askMonthly: "先月はいくら使った？",
      replyMonthly: "{count} 件、合計 {sum} です。",
      baseOwner: "同じ Project Base",
      noteFile: "レシートを渡すだけ——\n行は Agent が書く",
      noteStore: "行が落ちるのは Base、\nこの Chat ではない",
      noteReuse: "別の Chat から聞き直す",
      noteSame: "合計は上の行から\n読み戻したもの",
      chatsCaption:
        "同じワークスペースの 3 コマを上から下へ。手書き以外はすべて製品そのままの文字です。最初の返答が挙げた行は、下の Base の 1 行目そのもの。最後の返答の合計は、その Base 自身のサマリー行です——2 つ目の Chat は答えを教わったのではなく、読み取っています。",
    },
  },
} satisfies CatalogShape<typeof en>;
