export type SeoData = {
  public_paths?: string[];
  pages: any[];
  articles: any[];
  reviews: any[];
  redirects: any[];
  integrations: {
    google_verification?: string;
    bing_verification?: string;
    ga_measurement_id?: string;
  };
};
export function emptySeo(): SeoData;
export function articleBody(text: string): string;
export function publicArticles(seo?: Partial<SeoData>): any[];
export function extendedPage(
  path: string,
  seo?: Partial<SeoData>,
): {
  heading: string;
  title: string;
  description: string;
  indexable: boolean;
  body: string;
  schema: Record<string, unknown>[];
} | null;
export function servicePurpose(service: { name: string; category: string }): string;
export const crawlerSources: { name: string; url: string; note: string }[];

export function serviceFaqs(service: any): [string, string][];
