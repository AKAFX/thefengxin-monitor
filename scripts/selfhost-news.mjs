import { listFeedDigest } from '../server/worldmonitor/news/v1/list-feed-digest.ts';

const results = [];
for (const lang of ['en', 'zh']) {
  const response = await listFeedDigest({}, { variant: 'full', lang });
  const categories = Object.keys(response.categories ?? {});
  const items = Object.values(response.categories ?? {}).reduce(
    (sum, category) => sum + (category.items?.length ?? 0), 0,
  );
  results.push({
    lang, generatedAt: response.generatedAt, categories: categories.length,
    items, coverage: response.coverage,
  });
}
console.log(JSON.stringify({ news: results }, null, 2));
if (results.some(result => result.items === 0)) process.exitCode = 1;
