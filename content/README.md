# Content bank

Original practice items only. No Pearson questions, no question-bank content and no
recalled or "prediction" exam questions.

Layout: `content/<itemType>/<batch>.json`, each file a JSON array of items of that type.
Schemas live in `src/content/schemas.ts`; `pnpm validate:content` checks every file and
runs before each build.

Gap markup inside text: `{{answer}}` marks a blank; in Highlight Incorrect Words,
`{{spoken|displayed}}` marks a word the transcript shows wrongly.
