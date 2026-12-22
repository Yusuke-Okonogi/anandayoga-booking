/* eslint-disable @next/next/no-img-element -- images are served exactly as on the PHP page (no optimisation pipeline) */
// RYT200 programme landing page, ported 1:1 from the renewed PHP page
// (reference/ryt200/index.php <main> + calendar modals; converted mechanically,
// see docs/ryt200-program-migration.md). Static markup only - behaviour lives in
// Ryt200Interactions (reveal animation, calendar modals).

export function Ryt200Landing() {
  return (
    <>
        <main className="page ryt200-lp">
          <section className="hero" id="top">
            <div className="hero__copy reveal">
              <p className="hero__lead">ヨガの本質を学び、自分らしい生き方へ</p>
              <div className="hero__title-row">
                <div>
                  <p className="hero__alliance">全米ヨガアライアンス</p>
                  <h1><strong>RYT200</strong><span>取得</span></h1>
                </div>
                <img className="hero__seal" src="/program/images/RYT200.png" alt="Registered Yoga Teacher RYT200" />
              </div>
              <div className="hero__badges">
                <span><i className="bi bi-geo-alt-fill" aria-hidden="true"></i>群馬・前橋開催</span>
                <span><i className="bi bi-book-half" aria-hidden="true"></i>初心者歓迎</span>
              </div>
              <div className="course-pick">
                <p>選べる2つのコース</p>
                <span><i className="bi bi-calendar3" aria-hidden="true"></i>木曜コース</span>
                <span><i className="bi bi-calendar3" aria-hidden="true"></i>日曜コース</span>
                <b>募集中！</b>
              </div>
            </div>
            <div className="hero__features reveal">
              <div><i className="bi bi-person-check" aria-hidden="true"></i><b>経験豊富な<br />講師</b></div>
              <div><i className="bi bi-book" aria-hidden="true"></i><b>ヨガの哲学・解剖学・<br />指導法まで学べる</b></div>
              <div><i className="bi bi-people" aria-hidden="true"></i><b>少人数制で<br />一人ひとり丁寧に指導</b></div>
            </div>
          </section>

          <img src="/program/images/joined_image1.jpg" alt="受講風景①" loading="lazy" />
      
      
          <section className="about image-section">
            <div className="about__copy reveal">
              <h2>学びは、<em>人生を</em><br /><em>豊かにする</em>一生ものの財産に。</h2>
              <p>Ananda Yoga Schoolが目指しているのは、<br />資格取得だけではありません。<br />ヨガの智慧を日常に活かし、<br />自分自身を整えながら、<br />その学びを周りの人へと<br />自然に分かち合える人を育てることです。</p>
            </div>
          </section>
      
          
      
          <section className="schedule image-section" id="schedule">
            <header className="section-head reveal"><span>⌁</span><h2>開催スケジュール</h2><p className="schedule-ribbon">2027年度受講生募集中</p></header>
            <div className="schedule-list">
              <article className="schedule-card"><div className="schedule-card__body"><h3>木曜・週1回コース</h3><p><i className="bi bi-clock" aria-hidden="true"></i><b>木曜 12:00〜17:00</b></p><p><i className="bi bi-calendar3" aria-hidden="true"></i><b>2027年5月27日〜<br />2027年12月9日</b></p><button className="calendar-button" type="button" data-modal-target="calendar-modal-thursday" aria-haspopup="dialog"><i className="bi bi-calendar3" aria-hidden="true"></i>開催カレンダーを見る <span aria-hidden="true">›</span></button></div><img src="/program/images/mokuyou.png" alt="瞑想する男性" /></article>
              <article className="schedule-card"><div className="schedule-card__body"><h3>日曜・月2回コース</h3><p><i className="bi bi-clock" aria-hidden="true"></i><b>日曜 10:00〜17:00</b></p><p><i className="bi bi-calendar3" aria-hidden="true"></i><b>2027年3月14日〜<br />2027年12月5日</b></p><button className="calendar-button" type="button" data-modal-target="calendar-modal-sunday" aria-haspopup="dialog"><i className="bi bi-calendar3" aria-hidden="true"></i>開催カレンダーを見る <span aria-hidden="true">›</span></button></div><img src="/program/images/nichiyou.png" alt="ヨガのポーズをとる女性" /></article>
            </div>
            <p className="schedule__note">あなたのペースで、無理なく学べるスケジュール。ご自身のライフスタイルに合わせてお選びください。</p>
          </section>
      <section className="hero-price-section" aria-label="受講料">
            <div className="tuition-card">
              <div className="tuition-card__benefit">
                <span>受講者特典</span>
                <b>受講期間中 月2回レギュラークラス受講可能</b>
              </div>
              <div className="tuition-card__price">
                <div className="tuition-card__label"><span>受講料</span><small>税抜</small></div>
                <div><strong>¥438,000</strong><small>（税込 ¥481,800）</small></div>
              </div>
              <div className="tuition-card__ornament" aria-hidden="true"><i className="bi bi-flower1"></i></div>
            </div>
          </section>

          <div className="application-cta" aria-label="養成講座のお申し込み方法">
            <a className="contact__button" href="https://docs.google.com/forms/d/e/1FAIpQLScvZKIgTpSHK9I5p7fIE4zP09jR2gLlClntVRhyyg88dnD_wA/viewform" target="_blank" rel="noopener">
              <svg className="contact__method-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v3H8z" /><path d="M6 5.5H4.5v15h15v-15H18" /><path d="M8 11h8M8 15h8" /></svg>
              <span>フォームからお申し込み</span>
              <svg className="contact__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </a>
            <div className="contact__or" aria-hidden="true"><span></span><b>または</b><span></span></div>
            <a className="contact__button contact__button--email" href="mailto:info@ananda-yogaschool.com?subject=RYT200%E9%A4%8A%E6%88%90%E8%AC%9B%E5%BA%A7%E5%8F%97%E8%AC%9B%E5%B8%8C%E6%9C%9B">
              <svg className="contact__method-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5h18v13H3z" /><path d="m3.5 6 8.5 7 8.5-7" /></svg>
              <span>メールでのお申し込み</span>
              <svg className="contact__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </a>
            <p className="contact__note">Google アカウントをお持ちでない方は、<br />メールでもお申し込みいただけます。</p>
          </div>

          <section className="voices">
            <header className="section-head reveal"><small>実際に学んだ方のリアルな声</small><h2>受講生の声</h2><i>Voice</i><p>Ananda Yoga Schoolで学ぶなかで、<br />それぞれの気づきや変化、感想を<br />シェアしていただきました。</p></header>
            <div className="voice-grid">
              <article className="voice-card voice-card--title reveal">
                <h3>ヨガの生理学<br />哲学を学んだ際の<br />気づき</h3>
              </article>
              <article className="voice-card reveal">
                <img src="/program/images/voice01.jpg" alt="受講生の手書きの感想" loading="lazy" />
                <p>マインドフルイーティングと消化酵素の関係を学んで、日々の食事に、できる事から取り入れたいと思いました。</p>
              </article>
              <article className="voice-card reveal">
                <img src="/program/images/voice02.jpg" alt="受講生の手書きの感想" loading="lazy" />
                <p>ヨガ哲学の勉強を続けて、毎回気付かされることが多い。実践することの大切さをいつも感じています。</p>
              </article>
              <article className="voice-card reveal">
                <img src="/program/images/voice03.jpg" alt="受講生の手書きの感想" loading="lazy" />
                <p>ヨガ哲学で学んだことを普段の生活の中で気をつけたいと思います。ヨガ哲学の奥深さに魅了されています。</p>
              </article>
              <article className="voice-card reveal">
                <img src="/program/images/voice04.jpg" alt="受講生の手書きの感想" loading="lazy" />
                <p>ヨガの生理学は興味深いことばかりで、とても丁寧に分かりやすく解説して下さり、楽しく受けることができました。</p>
              </article>
              <article className="voice-card reveal">
                <img src="/program/images/voice05.jpg" alt="受講生の手書きの感想" loading="lazy" />
                <p>ヨガの時だけでなく、普段の私たちの生活にすべてが繋がっているヨガ哲学は、大変勉強になりました。</p>
              </article>
            </div>
            <div className="change-card reveal"><h3>あなたも、きっと変われる。</h3><p>年齢も職業も、ヨガの経験もさまざまな方が学んでいます。<br />あなたの「なりたい未来」へつながる第一歩を、ここから始めてみませんか？</p></div>
          </section>
      
          <img src="/program/images/joined_image2.jpg" alt="受講風景②" loading="lazy" />
      
          <section className="contents image-section">
            <div className="purification">
              <header className="section-head reveal"><small>古典ヨガに欠かせない</small><h2>「浄化法」を学ぶ</h2><p>ヨガでは、身体や呼吸を整える前に「浄化」が大切だと考えられています。</p></header>
              <p className="ribbon purification-ribbon">Ananda Yoga Schoolでは、</p>
              <ul className="clean-list">
                <li><img src="/program/images/jaranethi.png" alt="ジャラネティ（鼻洗浄）" loading="lazy" /><span><strong>ジャラネティ</strong>（鼻洗浄）</span></li>
                <li><img src="/program/images/torataka.png" alt="トラタカ（ろうそくを見つめる浄化法）" loading="lazy" /><span><strong>トラタカ</strong>（目、心の浄化）等、</span></li>
                <li><img src="/program/images/sonota.png" alt="器に入ったハーブ" loading="lazy" /><span>その他、古典ヨガで<br />伝えられる浄化法</span></li>
              </ul>
              <p className="center-copy">などを安全に実践しながら学ぶことができます。</p>
              <div className="info-box reveal">
                <p>浄化法は、インドの伝統的なヨガを学ぶ上で欠かせない教えですが、<strong>日本のRYT200では実践まで学べるスクールは多くありません。</strong></p>
                <img src="/program/images/jokaho1.png" alt="瞑想する講師" loading="lazy" />
              </div>
            </div>
            <div className="teacher">
              <h2>世界で学び続けた講師だから伝えられる、<br /><em>ヨガの本質。</em></h2>
              <div className="teacher-intro reveal">
                <img src="/program/images/jokaho2.png" alt="世界各国でヨガを学んだ経験" loading="lazy" />
                <p>Ananda Yoga Schoolのメイン講師は、日本だけでなく、インドをはじめ、<strong>世界各国で長年にわたりヨガを学び続けてきました。</strong></p>
              </div>
              <div className="teacher-box reveal">
                <img src="/program/images/jokaho3.png" alt="現地の師からヨガを学ぶ講師" loading="lazy" />
                <div><p>現地で師から直接学び続けてきた経験をもとに、</p><ul><li><strong>「本には書かれていないヨガ」</strong></li><li><strong>「現地で受け継がれてきた智慧」</strong></li></ul><p>を、一人ひとりに丁寧にお伝えしています。</p></div>
              </div>
              <p className="teacher__end">知識だけではなく、実際に<strong>体験し、実践してきた</strong>からこそ伝えられる<strong>学び</strong>があります。</p>
            </div>
          </section>
      
          <section className="curriculum image-section" id="curriculum">
            <header className="section-head reveal"><small>Ananda Yoga SchoolのRYT200</small><h2>ヨガの本質を深く<br />学べるカリキュラム</h2><p>6つの分野をバランスよく学び、<br />実践力のあるヨガ指導者へ。</p></header>
            <div className="curriculum-list">
              <article><div><h3><b>01</b>呼吸法と瞑想法</h3><p>瞑想の目的や効果、種類を理解し、呼吸法と瞑想法を実践。心の動きをコントロールし、心身をリラックスさせる術を身につけます。</p><ul><li>チャクラ瞑想、トラタカ瞑想など</li><li>アヌローマヴィローマ、ウジャイ、ブラマリなど</li></ul></div><img src="/program/images/curriculum01.png" alt="瞑想法" /></article>
              <article><div><h3><b>02</b>ヨガ哲学</h3><p>インドの哲学講師から直接学んだヨガ哲学を「パタンジャリのヨガ・スートラ」を用いて、日常の例を交えながら分かりやすく読み解きます。</p><ul><li>ヨガの歴史・八支則・ナーディ</li><li>マントラ・プラーナ・チャクラなど</li></ul></div><img src="/program/images/curriculum02.png" alt="ヨガ・スートラ" /></article>
              <article><div><h3><b>03</b>アーサナと指導法</h3><p>60種類以上のアーサナについて、アライメント、アジャスト法、効果、禁忌、軽減法、プロップスの使い方を実践を通して学びます。</p><ul><li>レッスン構成とシークエンス</li><li>アジャストメント・話し方・軽減法</li></ul></div><img src="/program/images/curriculum03.png" alt="アーサナの指導" /></article>
              <article><div><h3><b>04</b>解剖学と生理学</h3><p>循環器、呼吸器、消化器、骨格、筋肉、内分泌系への効果を学び、安全な可動域と怪我をさせない指導法を身につけます。</p><ul><li>骨の構造と仕組み、骨格系</li><li>関節・筋組織・主要な筋肉</li></ul></div><img src="/program/images/curriculum04.png" alt="人体骨格" /></article>
              <article><div><h3><b>05</b>アーユルヴェーダ</h3><p>アーユルヴェーダと生理学に基づくヨギーの食事法、ドーシャ診断、3つのグナと食事が心身に与える影響を学びます。</p><ul><li>自分に合うライフスタイル</li><li>サトビック／ラジャスティック／タマスティック</li></ul></div><img src="/program/images/curriculum05.png" alt="アーユルヴェーダの食材" /></article>
              <article><div><h3><b>06</b>クリヤ（浄化法）</h3><p>体内と体外を浄化する伝統的なヨガのデトックス法。効果を理解し、講師の指導のもとで安全に体験します。</p><ul><li>ジャラネティ・トラタカ・ナウリ</li><li>カパルバティ・バスティなど</li></ul></div><img src="/program/images/curriculum06.png" alt="鼻洗浄用のネティポット" /></article>
            </div>
            <p className="curriculum__note">※その都度、実践する浄化法は違いますのでご了承ください。</p>
          </section>

          <img src="/program/images/joined_image3.jpg" alt="受講風景③" loading="lazy" />
      
          <section className="faq image-section" id="faq">
            <header className="section-head reveal"><h2>よくある質問</h2><p>皆さまからよくいただくご質問にお答えします。</p></header>
            <div className="faq-list">
              <article className="faq-card"><h3>初心者でも大丈夫？</h3><div className="faq-card__answer"><p>はい、大丈夫です。<br />Ananda Yoga SchoolのRYT200は、ヨガ未経験の方や初心者の方でも安心して学べるように、基礎から丁寧に学べるカリキュラムです。一つひとつ段階的に学んでいくため、経験がなくても無理なく受講できます。</p></div><img src="/program/images/shoshinsha.png" alt="安心してヨガを学ぶ女性" /></article>
              <article className="faq-card"><h3>体が硬くても大丈夫？</h3><div className="faq-card__answer"><p>もちろん大丈夫です。<br />ヨガは「体を柔らかくするため」ではなく、「今の自分と向き合うため」のものです。体の硬い方でも安心して学べるよう、無理のない指導を行っています。受講を通して少しずつ体の変化を感じられます。</p></div><img src="/program/images/karadakatai.png" alt="無理のないヨガのポーズ" /></article>
              <article className="faq-card"><h3>日程が合わない日があるけど受講できる？</h3><div className="faq-card__answer"><p>受講いただけます。<br />お仕事やご家庭の都合で参加できない日は、講義の動画アーカイブを残しておきますので、ご自身のタイミングで視聴して補講できます。</p></div><img src="/program/images/nitteiawanai.png" alt="動画アーカイブを視聴できるパソコン" /></article>
              <article className="faq-card"><h3>分割払いできる？</h3><div className="faq-card__answer"><p>はい、最大5回の分割払いに対応しています。ご自身のペースに合わせて無理なく受講をスタートできます。現金、もしくはお振り込みでお支払いいただけます。振込手数料は受講者様負担となりますのでご了承ください。</p></div><img src="/program/images/bunkatsubarai.png" alt="分割払いを表す財布とカード" /></article>
              <article className="faq-card"><h3>卒業後に教えられる？</h3><div className="faq-card__answer"><p>はい、卒業後はヨガインストラクターとして活動できます。講座では指導法やクラスの組み立て方も学ぶため、卒業後にレッスンを開催したり、スタジオやフィットネスクラブで活動したりすることが可能です。</p></div><img src="/program/images/sotsugyougo.png" alt="ヨガを指導するインストラクター" /></article>
              <article className="faq-card"><h3>RYT200って何？</h3><div className="faq-card__answer"><p>RYT200とは、「Registered Yoga Teacher 200」の略で、全米ヨガアライアンスが認定する国際的なヨガ指導者資格です。200時間の専門トレーニングを修了することで取得でき、世界中で広く認知されています。</p></div><img src="/program/images/RYT_bl.png" alt="RYT200認定ロゴ" /></article>
              <article className="faq-card"><h3>自分の年齢でも遅くない？</h3><div className="faq-card__answer"><p>まったく遅くありません。<br />RYT200には20代から60代以上まで、さまざまな年代の方が参加されています。学びたいと思った今がベストタイミングです。年齢に関係なく、ご自身のペースで安心して学んでいただけます。</p></div><img src="/program/images/nenrei.png" alt="幅広い年代の受講生" /></article>
            </div>
            <p className="faq__end">その他ご不明な点がございましたら、お気軽にお問い合わせください。</p>
          </section>

          <section className="paths image-section">
            <h2 className="band-title">卒業後の道は一つではありません。</h2>
            <div className="path-list">
              <article><img className="path__icon" src="/program/images/katsudo_icon.png" alt="" /><div><h3>インストラクターとして<br />活動する人</h3><p>ヨガを仕事にして、<br />多くの人の心と身体をサポート。</p></div><img className="path__photo" src="/program/images/katsudo.jpg" alt="ヨガマットとキャンドル" /></article>
              <article><img className="path__icon" src="/program/images/shigoto_icon.png" alt="" /><div><h3>今の仕事に<br />ヨガを取り入れる人</h3><p>日常のパフォーマンス向上や<br />ストレスケアに活かす。</p></div><img className="path__photo" src="/program/images/shigoto.jpg" alt="ノートとペン" /></article>
              <article><img className="path__icon" src="/program/images/kazoku_icon.png" alt="" /><div><h3>家族や地域に<br />ヨガを伝える人</h3><p>身近な人の健康や笑顔のために、<br />ヨガの大切さを広げていく。</p></div><img className="path__photo" src="/program/images/kazoku.jpg" alt="木製の家と植物" /></article>
              <article><img className="path__icon" src="/program/images/jinsei_icon.png" alt="" /><div><h3>自分自身の人生を<br />より豊かに歩む人</h3><p>心と身体のバランスを整え、<br />自分らしい生き方へ。</p></div><img className="path__photo" src="/program/images/jinsei.jpg" alt="本とコーヒーカップ" /></article>
            </div>
            <div className="possibility reveal">
              <h3>RYT200は、<br /><em>そのすべての可能性を広げる第一歩です。</em></h3>
              <div><span><i className="bi bi-book" aria-hidden="true"></i><b>ヨガの本質を<br />深く学ぶ</b></span><span><i className="bi bi-heart" aria-hidden="true"></i><b>心と身体を<br />整える</b></span><span><i className="bi bi-people" aria-hidden="true"></i><b>つながりと<br />学び合い</b></span><span><i className="bi bi-flower1" aria-hidden="true"></i><b>未来の可能性を<br />広げる</b></span></div>
              <p>あなたの一歩が、未来を変えるきっかけになります。一緒に、ヨガのある豊かな人生を歩んでいきましょう。</p>
            </div>
          </section>
      
          <section className="contact" id="contact">
            <img className="contact__logo" src="/program/images/RYT200.png" alt="Registered Yoga Teacher RYT200" width={164} height={164} />
            <div className="contact__divider" aria-hidden="true"><span></span><i className="bi bi-flower1"></i><span></span></div>
            <p className="contact__message">RYT200 ヨガ指導者養成講座への<br />お申し込みはこちらからお手続きいただけます。</p>
            <a className="contact__button" href="https://docs.google.com/forms/d/e/1FAIpQLScvZKIgTpSHK9I5p7fIE4zP09jR2gLlClntVRhyyg88dnD_wA/viewform" target="_blank" rel="noopener">
              <svg className="contact__method-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v3H8z" /><path d="M6 5.5H4.5v15h15v-15H18" /><path d="M8 11h8M8 15h8" /></svg>
              <span>フォームからお申し込み</span>
              <svg className="contact__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </a>
            <div className="contact__or" aria-hidden="true"><span></span><b>または</b><span></span></div>
            <a className="contact__button contact__button--email" href="mailto:info@ananda-yogaschool.com?subject=RYT200%E9%A4%8A%E6%88%90%E8%AC%9B%E5%BA%A7%E5%8F%97%E8%AC%9B%E5%B8%8C%E6%9C%9B">
              <svg className="contact__method-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5h18v13H3z" /><path d="m3.5 6 8.5 7 8.5-7" /></svg>
              <span>メールでのお申し込み</span>
              <svg className="contact__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </a>
            <p className="contact__note">Google アカウントをお持ちでない方は、<br />メールでもお申し込みいただけます。</p>
          </section>
        </main>
      
              <div id="calendar-modal-thursday" className="calendar-modal" role="dialog" aria-modal="true" aria-label="木曜コース開催カレンダー" aria-hidden="true">
                <button className="calendar-modal__backdrop" type="button" data-modal-close="" aria-label="モーダルを閉じる"></button>
                <div className="calendar-modal__content" role="document">
                  <button className="calendar-modal__close" type="button" data-modal-close="" aria-label="閉じる">×</button>
                  <img src="/img/calendar1.png" alt="木曜コース開催カレンダー" />
                </div>
              </div>
      
              <div id="calendar-modal-sunday" className="calendar-modal" role="dialog" aria-modal="true" aria-label="日曜コース開催カレンダー" aria-hidden="true">
                <button className="calendar-modal__backdrop" type="button" data-modal-close="" aria-label="モーダルを閉じる"></button>
                <div className="calendar-modal__content" role="document">
                  <button className="calendar-modal__close" type="button" data-modal-close="" aria-label="閉じる">×</button>
                  <img src="/img/calendar2.png" alt="日曜コース開催カレンダー" />
                </div>
              </div>
    </>
  );
}
