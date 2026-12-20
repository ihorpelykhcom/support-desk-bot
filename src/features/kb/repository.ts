import type { D1Database } from '@cloudflare/workers-types';
import type { KbArticle } from '../../shared/types.ts';

export interface CreateKbArticleInput {
  category: string;
  title: string;
  keywords?: string;
  content: string;
}

export function rankArticles(articles: KbArticle[], query: string, limit = 5): KbArticle[] {
  if (!articles.length) return [];
  const tokens = String(query ?? '')
    .toLowerCase()
    .split(/[^a-zа-яіїєґ0-9]+/i)
    .filter((token) => token.length >= 2);

  if (!tokens.length) return articles.slice(0, limit);

  const scored = articles.map((article) => {
    const haystack = `${article.category} ${article.title} ${article.keywords} ${article.content}`.toLowerCase();
    const keywords = article.keywords.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (keywords.includes(token)) score += 3;
      if (article.title.toLowerCase().includes(token)) score += 2;
      if (haystack.includes(token)) score += 1;
    }
    return { article, score };
  });

  scored.sort((a, b) => b.score - a.score || a.article.id - b.article.id);
  const matched = scored.filter((item) => item.score > 0).map((item) => item.article);
  // Always provide top articles even when no keyword directly matched so AI has full service context.
  return (matched.length ? matched : articles).slice(0, limit);
}

export function createKbRepository(db: D1Database) {
  return {
    async listActive(): Promise<KbArticle[]> {
      const { results } = await db
        .prepare(`SELECT id, category, title, keywords, content
          FROM support_kb_articles WHERE active = 1 ORDER BY category, id`)
        .all<KbArticle>();
      return results;
    },

    async listAll(): Promise<KbArticle[]> {
      const { results } = await db
        .prepare(`SELECT id, category, title, keywords, content, active
          FROM support_kb_articles ORDER BY active DESC, category, id`)
        .all<KbArticle>();
      return results;
    },

    async findById(id: number): Promise<KbArticle | null> {
      return db
        .prepare('SELECT id, category, title, keywords, content, active FROM support_kb_articles WHERE id = ?')
        .bind(id)
        .first<KbArticle>();
    },

    async findRelevant(query: string, limit = 5): Promise<KbArticle[]> {
      const active = await this.listActive();
      return rankArticles(active, query, limit);
    },

    async create({ category, title, keywords = '', content }: CreateKbArticleInput): Promise<number> {
      const result = await db
        .prepare(`INSERT INTO support_kb_articles(category, title, keywords, content, active)
          VALUES (?, ?, ?, ?, 1)`)
        .bind(category, title, keywords, content)
        .run();
      return result.meta.last_row_id;
    },

    async toggleActive(id: number): Promise<void> {
      await db
        .prepare(`UPDATE support_kb_articles
          SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END, updated_at = unixepoch()
          WHERE id = ?`)
        .bind(id)
        .run();
    },
  };
}

export type KbRepository = ReturnType<typeof createKbRepository>;
