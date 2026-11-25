# `/program/` 差し替え手順

サーバーの `/program/` に、次のファイルとフォルダーをアップロードします。

- `index.php`
- `program-lp.css`
- `program-lp.js`
- `images/`（フォルダーごと）

既存のルートファイルはそのまま使用します。

- `/header.php`
- `/footer.php`
- `/css/style.css`

差し替え前に、現在の `/program/index.php` をバックアップしてください。

## 構成

`index.php` は既存サイトと同じ方法で `header.php` と `footer.php` を読み込み、その間だけにLPを表示します。LPのスタイルは `program-lp.css` に分離してあり、既存フッターへLP用の色や余白が適用されないようにしています。

ローカルの `index.html`、`styles.css`、`script.js` は制作確認用として残してあり、サーバーへの差し替え対象ではありません。
