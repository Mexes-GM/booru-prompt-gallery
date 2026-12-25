import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="glass-effect">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  )
}

const LINK = "underline hover:text-primary-text"
const LIST = "list-disc pl-5 space-y-2 text-muted-foreground"

export function PrivacyJa() {
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-2">プライバシーポリシー</h1>
      <p className="text-muted-foreground mb-6">最終更新日：2026年7月11日</p>
      <div className="grid gap-6">
        <Section title="1. 概要">
          <p>Booru Prompt Gallery（以下「本アプリ」、「当方」）は、Booru系の画像掲示板を閲覧し、そのタグを整ったプロンプトに変換するツールです。<strong>データの最小化</strong>を基本方針としており、ほとんどの機能はアカウントなしで利用でき、データの大部分はお使いのブラウザの外に出ることはありません。</p>
          <p>このページでは、どのようなデータが保存され、どこに置かれ、どの第三者が関わるのかを正確に説明します。</p>
        </Section>
        <Section title="2. お使いの端末に保存されるデータ">
          <p>初期状態では、本アプリはすべてをブラウザの<strong>ローカルストレージ</strong>に保存します。アカウントは不要で、当方のサーバーには何も送信されません。</p>
          <ul className={LIST}>
            <li>お気に入り（ログインしていない場合）</li>
            <li>コピー履歴と最近使ったタグ</li>
            <li>プリセット、ブラックリスト、タグのウェイト、コンテンツフィルターの設定</li>
            <li>ソースの選択、カードの表示倍率、閉じたお知らせなどの画面設定</li>
          </ul>
          <p>これらはいつでも、ブラウザでこのドメインのサイトデータを消去することで、すべて削除できます。</p>
        </Section>
        <Section title="3. アカウントとクラウド同期（任意）">
          <p>ログインは完全に任意で、<strong>お気に入りと設定を複数の端末で同期する</strong>ためだけのものです。認証にはメールアドレスに送るパスワード不要の<strong>マジックリンク</strong>を使うため、当方がパスワードを扱ったり保存したりすることはありません。</p>
          <p><strong>収集する情報：</strong>収集するのは<strong>メールアドレス</strong>のみで、アカウントと同期されたお気に入りや設定を結び付ける一意の識別子としてだけ使用します。マーケティングには使用せず、販売も共有もしません。</p>
          <p><strong>保存場所：</strong>アカウントと同期データは、当方のデータ処理者である<strong>Supabase</strong>（ホスティング型のPostgreSQLプロバイダー）に保存されます。詳しくは<a href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>Supabaseのプライバシーポリシー</a>をご覧ください。</p>
        </Section>
        <Section title="4. アナリティクスと製品の利用状況">
          <p>当方は、本アプリの使われ方を理解し、開発の優先順位を決めるためにアナリティクスを使用します。このデータを販売したり、広告に使ったり、他のウェブサイトをまたいで追跡したりすることは<strong>ありません</strong>。</p>
          <ul className={LIST}>
            <li>
              <strong>PostHog（プロダクトアナリティクス）：</strong>機能の利用状況を把握するため、アプリ内の特定の操作イベントを記録します。PostHogは匿名のセッション識別子をブラウザのローカルストレージに保存します（トラッキングCookieではありません）。記録するイベントは次のとおりです。
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>実行した検索（検索語の長さ、ソース、シャッフルのオン・オフ。検索語の本文は記録<em>しません</em>）</li>
                <li>コピーしたプロンプト（AIで変換した文章か未変換のタグか、および取得元のソース。プロンプトの内容は記録<em>しません</em>）</li>
                <li>カテゴリ単位でコピーしたタグ（例：「外見」「服装」。タグの文字列は記録<em>しません</em>）</li>
                <li>ダウンロードした画像（取得元のソースのみ）</li>
                <li>AIによるタグ変換の開始と完了（プロバイダー名、成功・失敗。タグは記録<em>しません</em>）</li>
                <li>使用した機能：結合モード、バリエーションモード、分類を教える画面、動的タグを開いた・コピーした（<em>内容は一切記録されません</em>）</li>
                <li>お気に入りの追加・削除（<em>投稿IDや内容は記録せず、操作があったことだけを記録します</em>）</li>
                <li>フィードバックの送信（種類のみ：不具合・機能・その他。本文は記録<em>しません</em>）</li>
                <li>生成設定の切り替え（どの設定か、および切り替え後のオン・オフ）</li>
                <li>背景オプションの変更（選んだモード）</li>
                <li>取り込み機能の使用（ドラッグ＆ドロップかファイル選択か、ファイル形式）</li>
                <li>コンテンツフィルターの変更（SFW / NSFWの設定値）</li>
                <li>ソースの変更（選んだBooru）</li>
                <li>ログインの実行（メールアドレスや身元情報はPostHogに送信されません）</li>
              </ul>
            </li>
          </ul>
          <p><strong>ログインしていない</strong>場合、上記はすべて完全に匿名で、あなた個人と結び付けることはできません。<strong>ログインする</strong>と、問題の調査に役立てるため、利用状況データは匿名のアカウントID（ランダムなUUID）に関連付けられます。メールアドレスがPostHogに送信されることは<em>決して</em>ありません。</p>
          <p>PostHogはPostHog, Inc.が運営しています。このデータの取り扱いについては、同社の<a href="https://posthog.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>プライバシーポリシー</a>をご覧ください。</p>
          <p><strong>セッションリプレイ：</strong>画面上の不具合を調査するため、UIの使われ方（クリック、スクロール、レイアウト）を匿名化した映像として記録することもあります。このリプレイはプライバシーを保護するように設定されています。<strong>すべての画像は遮断され</strong>、記録されることはありません（Booruのサムネイルもフルサイズ画像も、NSFWのものを含めて、ブラウザの外に出ることはありません）。また、<strong>ページ上のテキストはすべてマスクされます</strong>（プロンプト、タグ、検索語、あらゆる入力欄は同じ大きさの塗りつぶしに置き換えられ、PostHogには送信されません）。記録されるページURLの検索クエリ文字列も、記録前に取り除かれます。</p>
        </Section>
        <Section title="5. エラートラッキング">
          <p>クラッシュの原因を調べるため、上記と同じサービスであるPostHogの<strong>エラートラッキング</strong>を使用します。診断データ（エラーの内容、スタックトレース、端末・ブラウザの基本情報など）は、<strong>実際にエラーが発生したときにのみ</strong>送信されます。通常の利用において、プロンプト、お気に入り、閲覧内容を送信することはありません。</p>
        </Section>
        <Section title="6. 第三者のBooru提供元">
          <p>画像とタグは外部の提供元（Danbooru、Gelbooru、e621、Floofgens、Aibooru、Rule34）から取得されます。閲覧の際、これらの提供元へのリクエスト（当方の画像プロキシを経由する場合もあります）により、通常のウェブリクエストの一部として、あなたのIPアドレスが提供元に知られる可能性があります。当方は提供元のデータの取り扱いを管理していないため、利用する提供元のプライバシーポリシーを確認することをおすすめします。</p>
        </Section>
        <Section title="7. Cookieとローカルストレージ">
          <p>広告用Cookieやサイト横断の追跡Cookieは使用しません。機能上必要なCookieとローカルストレージのみを、次の目的で使用します。</p>
          <ul className={LIST}>
            <li>ログイン状態を保ち、安全なセッションを維持する。</li>
            <li>設定とお気に入りを端末内に保存する。</li>
            <li>継続的な利用状況を把握できるよう、プロダクトアナリティクス（PostHog）用の匿名のセッション識別子を維持する。</li>
          </ul>
        </Section>
        <Section title="8. データの保存期間とあなたの権利">
          <p>端末内のデータは、あなたが消去するまで残ります。アカウントのデータは、アカウントが存在する間保持されます。あなたには、ご自身のデータを<strong>閲覧、訂正、削除</strong>する権利があります。</p>
          <p><strong>アカウントの書き出しと削除：</strong>アカウントメニュー（アバター）を開き、「データを書き出す」を選ぶと、当方が保存しているあなたのすべての情報をJSONでダウンロードできます。「アカウントを削除」を選ぶと、アカウントの記録、お気に入り、フォルダ、保存した絵師、同期された設定が完全に削除されます。ログアウトすると、同期された設定はそのブラウザから削除されます。不正利用防止のために保持するIPアドレスは、7日後（レート制限）または90日後（タグの提案）に削除されます。</p>
          <p><strong>プロダクトアナリティクスの拒否：</strong>PostHogはブラウザの<strong>Do Not Track</strong>シグナルに従います。コンテンツブロッカー（uBlock Originなど）でアナリティクスを遮断することもでき、その場合も本アプリは問題なくすべて動作します。このドメインのローカルストレージを消去すると、PostHogの匿名のセッション識別子もリセットされます。</p>
        </Section>
        <Section title="9. 年齢制限と成人向けコンテンツ">
          <p>対応している提供元の一部には、露骨な内容や成人向け（NSFW）のコンテンツがあります。本アプリは成人向けであり、このようなコンテンツを閲覧するには、お住まいの地域の法定年齢（18歳以上）に達している必要があります。該当する場合はコンテンツフィルターが有効になっていますが、何を表示するかはあなたの責任です。</p>
        </Section>
        <Section title="10. 変更とお問い合わせ">
          <p>当方は本ポリシーを更新することがあります。重要な変更は、上記の「最終更新日」に反映されます。<Link href="/terms" className={LINK}>利用規約</Link>もあわせてご覧ください。</p>
          <p>ご自身のデータや本ポリシーに関するご質問は、アプリ内の<strong>フィードバック</strong>からお寄せください。</p>
        </Section>
      </div>
    </main>
  )
}
